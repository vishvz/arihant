// Acceptance checklist (PDF p12) against an in-memory replica set. Never touches Atlas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

process.env.JWT_SECRET = 'test-secret';
process.env.UPLOAD_DIR = (await import('node:os')).tmpdir() + '/arihant-test-uploads';
const { createApp } = await import('../src/app.js');
const { connectDb } = await import('../src/lib.js');
const { User, Product, StockMovement, Damage } = await import('../src/models.js');

let repl, server, base;
const cookies = {};

async function call(who, method, path, body) {
  const res = await fetch(base + '/api/v1' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookies[who] || '' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}
const ok = async (...args) => {
  const r = await call(...args);
  assert.ok(r.status < 300, `${args[1]} ${args[2]} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
// Bucket counts of one product in one shop (defaults to Shop 1).
const stockOf = async (id, shop = 'S1') => {
  const p = await Product.findById(id).lean();
  return { ...p, ...p.stock[shop], stockQty: p.stock[shop].available, damagedQty: p.stock[shop].damaged };
};
let key = 0;
const sale = (who, items, extra = {}) => call(who, 'POST', '/sales', { idempotencyKey: `test-key-${++key}`, shop: 'S1', paymentMethod: 'CASH', items, ...extra });

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await connectDb(repl.getUri('arihant_test'));
  await User.create([
    { name: 'Admin', username: 'admin', passwordHash: await bcrypt.hash('secret1', 4), role: 'ADMIN' },
    { name: 'Papa', username: 'papa', passwordHash: await bcrypt.hash('secret2', 4), role: 'SALES' },
  ]);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
  for (const [who, pw] of [['admin', 'secret1'], ['papa', 'secret2']]) {
    const res = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: who, password: pw }) });
    assert.equal(res.status, 200);
    cookies[who] = res.headers.get('set-cookie').split(';')[0];
  }
});

after(async () => {
  server?.close();
  await mongoose.disconnect();
  await repl?.stop();
});

const ctx = {};

test('roles: sales operator is blocked from admin routes and cost data', async () => {
  assert.equal((await call('papa', 'GET', '/purchases')).status, 403);
  assert.equal((await call('papa', 'GET', '/reports/summary')).status, 403);
  assert.equal((await call('papa', 'POST', '/products', { sku: 'X', name: 'X', sellingPrice: 1 })).status, 403);
  assert.equal((await call('nobody', 'GET', '/products')).status, 401);
  assert.equal((await call('admin', 'POST', '/auth/login', { username: 'admin', password: 'wrong' })).status, 401);
});

test('repeated design: one SKU holds many pieces; sale reduces balance', async () => {
  const p = await ok('admin', 'POST', '/products', { sku: 'sar001', name: 'Red Banarasi', sellingPrice: 250000, purchasePrice: 120000, openingQty: 10 });
  assert.equal(p.sku, 'SAR001');
  ctx.sar001 = p._id;
  const s = await sale('papa', [{ productId: p._id, qty: 2 }]);
  assert.equal(s.status, 201);
  assert.equal(s.data.totalAmount, 500000);
  assert.equal(s.data.items[0].costSnapshot, undefined, 'operator must not see cost');
  assert.equal((await stockOf(p._id)).stockQty, 8);
  const list = await ok('papa', 'GET', '/products');
  assert.equal(list[0].purchasePrice, undefined, 'operator product list hides cost');
});

test('unique design: own SKU, sold as one piece, then out of stock', async () => {
  const p = await ok('admin', 'POST', '/products', { sku: 'SAR002', name: 'Exclusive Pink', trackingMode: 'UNIQUE', sellingPrice: 320000, openingQty: 1 });
  assert.equal((await sale('papa', [{ productId: p._id, qty: 1 }])).status, 201);
  const again = await sale('papa', [{ productId: p._id, qty: 1 }]);
  assert.equal(again.status, 409);
  assert.match(again.data.error, /only 0 available/);
});

test('blouse sizes have independent stock', async () => {
  const m = await ok('admin', 'POST', '/products', { sku: 'BLS1-M', name: 'Blouse M', groupName: 'Blouse 1', size: 'M', sellingPrice: 80000, openingQty: 3 });
  const l = await ok('admin', 'POST', '/products', { sku: 'BLS1-L', name: 'Blouse L', groupName: 'Blouse 1', size: 'L', sellingPrice: 80000, openingQty: 5 });
  await ok('papa', 'POST', '/sales', { idempotencyKey: 'size-test-1', shop: 'S1', paymentMethod: 'UPI', items: [{ productId: m._id, qty: 1 }] });
  assert.equal((await stockOf(m._id)).stockQty, 2);
  assert.equal((await stockOf(l._id)).stockQty, 5);
});

test('purchase: in-transit does not change stock; partial then full receive; duplicate blocked', async () => {
  const sup = await ok('admin', 'POST', '/suppliers', { name: 'Surat Textile', city: 'Surat' });
  ctx.supplier = sup._id;
  const pur = await ok('admin', 'POST', '/purchases', {
    supplierId: sup._id, parcelNumber: 'STPL-7845', status: 'IN_TRANSIT', transportCharges: 50000,
    items: [{ productId: ctx.sar001, orderedQty: 20, unitCost: 120000 }],
  });
  assert.equal(pur.totalAmount, 20 * 120000 + 50000);
  assert.equal(pur.items[0].landedUnitCost, 120000 + 2500);
  assert.equal((await stockOf(ctx.sar001)).stockQty, 8, 'in transit: no stock change');

  const lineId = pur.items[0]._id;
  assert.equal((await call('admin', 'POST', `/purchases/${pur._id}/receive`, { items: [{ itemId: lineId, receivedQty: 1 }] })).status, 400, 'shop required');
  const part = await ok('admin', 'POST', `/purchases/${pur._id}/receive`, { shop: 'S1', items: [{ itemId: lineId, receivedQty: 10, damagedQty: 2 }] });
  assert.equal(part.status, 'PARTIAL');
  let p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, 18);
  assert.equal(p.damagedQty, 2, 'damaged pieces are not sellable');
  const reg = await Damage.findOne({ productId: ctx.sar001, source: 'PURCHASE' }).lean();
  assert.equal(reg.qty, 2);
  assert.equal(reg.status, 'PENDING');
  assert.equal(reg.unitCost, 122500, 'damage register keeps landed purchase cost');
  assert.equal(p.purchasePrice, 122500, 'landed cost becomes current cost');

  const tooMany = await call('admin', 'POST', `/purchases/${pur._id}/receive`, { shop: 'S1', items: [{ itemId: lineId, receivedQty: 9, damagedQty: 0 }] });
  assert.equal(tooMany.status, 409, 'cannot receive more than pending');

  const full = await ok('admin', 'POST', `/purchases/${pur._id}/receive`, { shop: 'S1', items: [{ itemId: lineId, receivedQty: 8, damagedQty: 0 }] });
  assert.equal(full.status, 'RECEIVED');
  const twice = await call('admin', 'POST', `/purchases/${pur._id}/receive`, { shop: 'S1', items: [{ itemId: lineId, receivedQty: 1, damagedQty: 0 }] });
  assert.equal(twice.status, 409);
  assert.equal((await stockOf(ctx.sar001)).stockQty, 26, 'stock increased exactly once per piece');

  const supDetail = await ok('admin', 'GET', `/suppliers/${sup._id}`);
  assert.equal(supDetail.balance, 20 * 120000 + 50000);
  await ok('admin', 'POST', `/suppliers/${sup._id}/payments`, { amount: 1000000, method: 'BANK' });
  assert.equal((await ok('admin', 'GET', `/suppliers/${sup._id}`)).balance, 20 * 120000 + 50000 - 1000000);
});

test('idempotent sale: double tap creates one sale, stock deducted once', async () => {
  const body = { idempotencyKey: 'double-tap-key', shop: 'S1', paymentMethod: 'CASH', items: [{ productId: ctx.sar001, qty: 1 }] };
  const [a, b] = await Promise.all([call('papa', 'POST', '/sales', body), call('papa', 'POST', '/sales', body)]);
  assert.ok(a.status < 300 && b.status < 300, `${a.status} ${b.status} ${JSON.stringify(b.data)}`);
  assert.equal(a.data.invoiceNumber, b.data.invoiceNumber);
  assert.equal((await stockOf(ctx.sar001)).stockQty, 25);
});

test('insufficient stock blocked with explanation; nothing partially deducted', async () => {
  const before = (await stockOf(ctx.sar001)).stockQty;
  const r = await sale('papa', [{ productId: ctx.sar001, qty: 1 }, { productId: ctx.sar001, qty: 999 }]);
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Not enough stock.*only \d+ available/);
  assert.equal((await stockOf(ctx.sar001)).stockQty, before, 'transaction rolled back');
});

test('udhaar: raises customer balance, not cash/UPI; later payment lowers it', async () => {
  assert.equal((await sale('papa', [{ productId: ctx.sar001, qty: 1 }], { paymentMethod: 'UDHAAR' })).status, 400, 'customer required');
  const c = await ok('papa', 'POST', '/customers', { name: 'Meena', phone: '9876500001', openingBalance: 99999 });
  const summaryBefore = await ok('admin', 'GET', '/reports/summary');
  const s = await sale('papa', [{ productId: ctx.sar001, qty: 1, finalPrice: 230000 }], { paymentMethod: 'UDHAAR', customerId: c._id });
  assert.equal(s.status, 201);
  let cust = await ok('admin', 'GET', `/customers/${c._id}`);
  assert.equal(cust.openingBalance, 0, 'operator cannot set opening balance');
  assert.equal(cust.balance, 230000);
  const summary = await ok('admin', 'GET', '/reports/summary');
  assert.equal(summary.byMethod.CASH, summaryBefore.byMethod.CASH);
  assert.equal(summary.byMethod.UDHAAR - summaryBefore.byMethod.UDHAAR, 230000);
  assert.equal(summary.discount - summaryBefore.discount, 20000, 'edited price is recorded as discount');
  await ok('admin', 'POST', `/customers/${c._id}/payments`, { amount: 100000, method: 'UPI' });
  cust = await ok('admin', 'GET', `/customers/${c._id}`);
  assert.equal(cust.balance, 130000);
  const ledgerPage = await ok('admin', 'GET', `/customers/${c._id}/ledger?page=1`);
  assert.equal(ledgerPage.items.filter((l) => l.type === 'PAYMENT').length, 1, 'payment history kept');
  assert.equal(ledgerPage.items[0].balance, cust.balance, 'newest ledger row carries the current balance');
  ctx.udhaarSale = s.data;
  ctx.customer = c._id;
});

test('damaged return is not sellable until admin moves it back', async () => {
  const before = await stockOf(ctx.sar001);
  const sold = ctx.udhaarSale;
  await ok('admin', 'POST', `/sales/${sold._id}/return`, { items: [{ itemId: sold.items[0]._id, qty: 1 }], disposition: 'DAMAGED', reason: 'torn border' });
  let p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, before.stockQty);
  assert.equal(p.damagedQty, before.damagedQty + 1);
  assert.equal((await ok('admin', 'GET', `/customers/${ctx.customer}`)).balance, 130000 - 230000, 'return credits udhaar customer');
  const reg = await Damage.findOne({ productId: ctx.sar001, source: 'RETURN' }).lean();
  assert.equal(reg.status, 'PENDING');
  await ok('admin', 'POST', `/stock/damages/${reg._id}/resolve`, { status: 'REPAIRED', note: 'border stitched' });
  assert.equal((await call('admin', 'POST', `/stock/damages/${reg._id}/resolve`, { status: 'WRITTEN_OFF' })).status, 409, 'resolves once');
  p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, before.stockQty + 1);
  assert.equal(p.damagedQty, before.damagedQty);
});

test('cancel: original stays auditable, reversal movement recorded', async () => {
  const s = (await sale('papa', [{ productId: ctx.sar001, qty: 3 }])).data;
  const before = (await stockOf(ctx.sar001)).stockQty;
  assert.equal((await call('papa', 'POST', `/sales/${s._id}/cancel`, { reason: 'mistake' })).status, 403);
  const c = await ok('admin', 'POST', `/sales/${s._id}/cancel`, { reason: 'wrong product' });
  assert.equal(c.status, 'CANCELLED');
  assert.equal((await stockOf(ctx.sar001)).stockQty, before + 3);
  assert.equal((await call('admin', 'POST', `/sales/${s._id}/cancel`, { reason: 'again' })).status, 409);
  assert.ok(await StockMovement.exists({ referenceId: s._id, type: 'SALE_CANCEL' }));
});

test('weekly reconciliation: count adjustment needs reason; ledger explains balance', async () => {
  assert.equal((await call('admin', 'POST', `/products/${ctx.sar001}/adjust`, { shop: 'S1', mode: 'COUNT', qty: 20, reason: '' })).status, 400);
  await ok('admin', 'POST', `/products/${ctx.sar001}/adjust`, { shop: 'S1', mode: 'COUNT', qty: 20, reason: 'weekly count' });
  const p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, 20);
  const moves = await StockMovement.find({ productId: ctx.sar001, shop: 'S1' }).lean();
  for (const b of ['available', 'reserved', 'damaged', 'inTransit', 'sold']) {
    assert.equal(moves.reduce((s, m) => s + (m.change?.[b] || 0), 0), p[b], `sum of ${b} movements = cached ${b}`);
  }
});

test('paper slip entry is admin-only and cannot be entered twice', async () => {
  const body = { shop: 'S1', paymentMethod: 'CASH', items: [{ productId: ctx.sar001, qty: 1 }], paperSlipNo: 'P-0001', saleDate: '2026-11-01T10:00:00Z' };
  assert.equal((await call('papa', 'POST', '/sales', { ...body, idempotencyKey: 'paper-slip-a' })).status, 403);
  const a = await ok('admin', 'POST', '/sales', { ...body, idempotencyKey: 'paper-slip-b' });
  assert.equal(a.source, 'PAPER');
  const dup = await call('admin', 'POST', '/sales', { ...body, idempotencyKey: 'paper-slip-c' });
  assert.equal(dup.status, 409);
});

const COLS = ['sku', 'name', 'categories', 'sellingPrice', 'purchasePrice', 'openingQty', 'shop'].map((k) => ({ key: k, label: k }));
async function uploadXlsx(rows) {
  const { buildXlsx } = await import('../src/lib.js');
  const fd = new FormData();
  fd.append('file', new Blob([await buildXlsx('Products', rows, COLS)]), 'products.xlsx');
  const res = await fetch(base + '/api/v1/products/import', { method: 'POST', headers: { Cookie: cookies.admin }, body: fd });
  return { status: res.status, data: await res.json() };
}

test('Excel import is all-or-nothing and creates opening movements', async () => {
  const bad = await uploadXlsx([
    { sku: 'NEW1', name: 'Saree A', sellingPrice: 1000, openingQty: 3 },
    { sku: 'SAR001', name: 'Dup', sellingPrice: 10, openingQty: 1 },
  ]);
  assert.equal(bad.status, 400);
  assert.match(bad.data.errors.join(), /SAR001 already exists/);
  assert.equal(await Product.exists({ sku: 'NEW1' }), null);
  const good = await uploadXlsx([
    { sku: 'NEW1', name: 'Saree, A', categories: 'Saree, Wedding', sellingPrice: 1000, purchasePrice: 500.5, openingQty: 3, shop: 'S2' },
    { sku: 'NEW2', name: 'Blouse B', categories: 'Blouse', sellingPrice: 450, openingQty: 0 },
  ]);
  assert.equal(good.status, 201, JSON.stringify(good.data));
  assert.equal(good.data.imported, 2);
  const n1 = await Product.findOne({ sku: 'NEW1' }).lean();
  assert.equal(n1.name, 'Saree, A');
  assert.equal(n1.purchasePrice, 50050);
  assert.deepEqual(n1.categories, ['Saree', 'Wedding']);
  assert.equal(n1.stock.S2.available, 3);
  assert.equal(n1.stock.S1.available, 0);
  assert.ok(await StockMovement.exists({ productId: n1._id, shop: 'S2', type: 'OPENING', 'change.available': 3 }));
  const notExcel = new FormData();
  notExcel.append('file', new Blob(['sku,name']), 'x.csv');
  const r = await fetch(base + '/api/v1/products/import', { method: 'POST', headers: { Cookie: cookies.admin }, body: notExcel });
  assert.equal(r.status, 400);
});

test('reports and Excel export respond', async () => {
  const dash = await ok('admin', 'GET', '/reports/dashboard');
  assert.ok(dash.stock.products > 0);
  const stock = await ok('admin', 'GET', '/reports/stock');
  assert.ok(stock.totals.available > 0);
  for (const path of ['/reports/stock?format=xlsx', '/reports/stock?shop=S2&format=xlsx', '/reports/slow-moving?format=xlsx', '/stock/damages?format=xlsx', '/expenses?format=xlsx', '/reports/products?format=xlsx', '/reports/parties?format=xlsx', '/sales?format=xlsx', '/products/import-template']) {
    const res = await fetch(base + '/api/v1' + path, { headers: { Cookie: cookies.admin } });
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), /spreadsheetml/, path);
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.equal(String.fromCharCode(bytes[0], bytes[1]), 'PK', `${path} is a zip/xlsx`);
  }
  const parties = await ok('admin', 'GET', '/reports/parties');
  assert.ok(parties.suppliers.length >= 1);
});

test('pagination and sorting: pages, totals, sort direction, sales summary across pages', async () => {
  const p1 = await ok('admin', 'GET', '/products?page=1&pageSize=5&sort=sellingPrice&dir=desc');
  assert.equal(p1.items.length, 5);
  assert.equal(p1.page, 1);
  assert.ok(p1.total > 5, 'total counts every product');
  const prices = p1.items.map((p) => p.sellingPrice);
  assert.deepEqual(prices, [...prices].sort((a, b) => b - a), 'sorted by price desc');
  const p2 = await ok('admin', 'GET', '/products?page=2&pageSize=5&sort=sellingPrice&dir=desc');
  assert.ok(p2.items.every((p) => !p1.items.some((x) => x._id === p._id)), 'page 2 has different rows');
  const byName = await ok('admin', 'GET', '/products?page=1&pageSize=100&sort=name&dir=asc');
  const names = byName.items.map((p) => p.name.toLowerCase());
  assert.deepEqual(names, [...names].sort(), 'name sort is case-insensitive A-Z');
  const bogus = await ok('admin', 'GET', '/products?page=1&sort=passwordHash');
  assert.ok(Array.isArray(bogus.items), 'unknown sort key falls back to default');
  assert.ok(Array.isArray(await ok('papa', 'GET', '/products')), 'unpaged list unchanged for Quick Sale');

  const sales = await ok('admin', 'GET', '/sales?page=1&pageSize=5');
  const all = await ok('admin', 'GET', '/sales');
  const done = all.filter((s) => s.status === 'COMPLETED');
  assert.equal(sales.total, all.length);
  assert.equal(sales.summary.bills, done.length, 'summary counts completed bills on every page');
  assert.equal(sales.summary.total, done.reduce((t, s) => t + s.totalAmount, 0));

  const custs = await ok('admin', 'GET', '/customers?page=1&pageSize=5&sort=balance&dir=desc');
  const bal = custs.items.map((c) => c.balance);
  assert.deepEqual(bal, [...bal].sort((a, b) => b - a), 'customers sorted by computed balance');

  const perf = await ok('admin', 'GET', '/reports/products?page=1&pageSize=5&sort=qty&dir=desc');
  assert.ok(perf.items.length <= 5 && perf.total >= perf.items.length, JSON.stringify(perf));
  assert.deepEqual(perf.items.map((x) => x.qty), [...perf.items.map((x) => x.qty)].sort((a, b) => b - a), 'performance sorted in MongoDB');
  const prod = (await ok('admin', 'GET', '/products?page=1&pageSize=1&sort=name&dir=asc')).items[0];
  const moves = await ok('admin', 'GET', `/products/${prod._id}/movements?page=1&pageSize=50`);
  assert.ok(Array.isArray(moves.items) && moves.total >= moves.items.length);
});

test('Quick Sale feed: paged, in-stock first, operator never sees cost', async () => {
  const first = await ok('papa', 'GET', '/products?page=1&pageSize=5&sort=recent&shop=S1');
  assert.equal(first.items.length, 5);
  assert.ok(first.total > 5);
  assert.equal(first.items[0].purchasePrice, undefined, 'cost hidden from operator');
  const all = [];
  for (let page = 1; page <= Math.ceil(first.total / 5); page++) {
    all.push(...(await ok('papa', 'GET', `/products?page=${page}&pageSize=5&sort=recent&shop=S1`)).items);
  }
  assert.equal(all.length, first.total, 'infinite scroll reaches every product');
  assert.equal(new Set(all.map((p) => p._id)).size, all.length, 'no duplicates across pages');
  const avail = (p) => p.stock.S1.available;
  const firstOut = all.findIndex((p) => avail(p) === 0);
  assert.ok(firstOut === -1 || all.slice(firstOut).every((p) => avail(p) === 0), 'in-stock items come before out-of-stock');
});

test('two shops: stock and sales are separate; selling from the wrong shop is blocked', async () => {
  const p = await ok('admin', 'POST', '/products', { sku: 'CHL1', name: 'Mirror Choli', categories: ['Choli', 'Navratri'], workType: 'Mirror work', sellingPrice: 150000, openingQty: 4, openingShop: 'S2' });
  ctx.choli = p._id;
  assert.equal(p.stock.S2.available, 4);
  const wrong = await sale('papa', [{ productId: p._id, qty: 1 }]); // shop S1
  assert.equal(wrong.status, 409, 'S1 has none even though S2 has 4');
  assert.match(wrong.data.error, /Arihant Saree & Blouse: only 0 available/);
  assert.equal((await sale('papa', [{ productId: p._id, qty: 1 }], { shop: 'S2' })).status, 201);
  const after = await stockOf(p._id, 'S2');
  assert.equal(after.available, 3);
  assert.equal(after.sold, 1);
  assert.equal((await call('papa', 'POST', '/sales', { idempotencyKey: 'no-shop-1', paymentMethod: 'CASH', items: [{ productId: p._id, qty: 1 }] })).status, 400, 'shop required');
  const s2Sales = await ok('admin', 'GET', '/sales?shop=S2');
  assert.ok(s2Sales.length >= 1 && s2Sales.every((x) => x.shop === 'S2'));
});

test('reserved and damaged pieces are never sellable; release makes them sellable again', async () => {
  const id = ctx.choli; // S2: 3 available
  const c = await ok('admin', 'POST', '/customers', { name: 'Kavita' });
  const b = await ok('admin', 'POST', '/stock/reservations', { productId: id, shop: 'S2', qty: 2, customerId: c._id });
  assert.equal(b.customerName, 'Kavita');
  await ok('admin', 'POST', '/stock/damages', { productId: id, shop: 'S2', qty: 1, reason: 'mirror broken', responsible: 'Ramesh' });
  let s = await stockOf(id, 'S2');
  assert.deepEqual([s.available, s.reserved, s.damaged], [0, 2, 1]);
  assert.equal((await sale('papa', [{ productId: id, qty: 1 }], { shop: 'S2' })).status, 409, 'reserved + damaged not sellable');
  const reg = (await ok('admin', 'GET', '/stock/damages?shop=S2&status=PENDING')).items.find((d) => String(d.productId) === String(id));
  assert.equal(reg.responsible, 'Ramesh');
  await ok('admin', 'POST', `/stock/reservations/${b._id}/release`, {});
  assert.equal((await call('admin', 'POST', `/stock/reservations/${b._id}/release`, {})).status, 409, 'release once');
  s = await stockOf(id, 'S2');
  assert.deepEqual([s.available, s.reserved], [2, 0]);
  assert.equal((await sale('papa', [{ productId: id, qty: 2 }], { shop: 'S2' })).status, 201);
  await ok('admin', 'POST', `/stock/damages/${reg._id}/resolve`, { status: 'WRITTEN_OFF', note: 'not repairable' });
  s = await stockOf(id, 'S2');
  assert.deepEqual([s.available, s.damaged, s.sold], [0, 0, 3]);
});

test('transfer: pieces in transit are not sellable at either shop until received', async () => {
  const id = ctx.sar001;
  const s1Before = (await stockOf(id, 'S1')).available;
  assert.equal((await call('admin', 'POST', '/stock/transfers', { fromShop: 'S1', toShop: 'S1', items: [{ productId: id, qty: 1 }] })).status, 400);
  const t = await ok('admin', 'POST', '/stock/transfers', { fromShop: 'S1', toShop: 'S2', items: [{ productId: id, qty: 3 }] });
  assert.equal(t.status, 'SENT');
  assert.equal(t.items[0].sku, 'SAR001');
  assert.equal((await stockOf(id, 'S1')).available, s1Before - 3);
  assert.equal((await stockOf(id, 'S2')).inTransit, 3);
  assert.equal((await sale('papa', [{ productId: id, qty: 1 }], { shop: 'S2' })).status, 409, 'in-transit not sellable at destination');
  await ok('admin', 'POST', `/stock/transfers/${t._id}/receive`, {});
  assert.equal((await call('admin', 'POST', `/stock/transfers/${t._id}/receive`, {})).status, 409, 'receive once');
  const s2 = await stockOf(id, 'S2');
  assert.deepEqual([s2.available, s2.inTransit], [3, 0]);
  const t2 = await ok('admin', 'POST', '/stock/transfers', { fromShop: 'S2', toShop: 'S1', items: [{ productId: id, qty: 1 }] });
  await ok('admin', 'POST', `/stock/transfers/${t2._id}/cancel`, { reason: 'sent by mistake' });
  assert.equal((await stockOf(id, 'S2')).available, 3, 'cancel puts pieces back at source');
  assert.equal((await stockOf(id, 'S1')).inTransit, 0);
});

test('variants: one form creates a SKU per colour and size, each with its own stock', async () => {
  const out = await ok('admin', 'POST', '/products/variants', {
    baseSku: 'BLX', name: 'Silk Blouse', categories: ['Blouse'], sellingPrice: 90000, openingShop: 'S2',
    variants: [{ colour: 'Red', size: 'M', openingQty: 2 }, { colour: 'Red', size: 'L', openingQty: 1 }, { colour: 'Navy Blue', size: 'M', openingQty: 0 }],
  });
  assert.deepEqual(out.map((p) => p.sku), ['BLX-RED-M', 'BLX-RED-L', 'BLX-NAVYBLUE-M']);
  assert.ok(out.every((p) => p.groupName === 'Silk Blouse'));
  assert.deepEqual(out.map((p) => p.stock.S2.available), [2, 1, 0]);
  assert.equal(out[2].name, 'Silk Blouse Navy Blue M');
});

test('udhaar part payment and advance: balance shows what is owed or held', async () => {
  const c = await ok('papa', 'POST', '/customers', { name: 'Sunita' });
  const s = await sale('papa', [{ productId: ctx.sar001, qty: 1, finalPrice: 200000 }], { paymentMethod: 'UDHAAR', customerId: c._id, paidNow: 50000, paidNowMethod: 'UPI' });
  assert.equal(s.status, 201, JSON.stringify(s.data));
  assert.equal(s.data.paidNow, 50000);
  assert.equal((await ok('papa', 'GET', `/customers/${c._id}`)).balance, 150000, 'operator sees udhaar left');
  assert.equal((await sale('papa', [{ productId: ctx.sar001, qty: 1 }], { paidNow: 100 })).status, 400, 'part payment only on udhaar');
  await ok('papa', 'POST', `/customers/${c._id}/payments`, { amount: 200000, method: 'CASH' });
  assert.equal((await ok('admin', 'GET', `/customers/${c._id}`)).balance, -50000, 'paid more than owed = advance');
  assert.equal((await call('papa', 'POST', `/customers/${c._id}/payments`, { amount: 100, method: 'BANK' })).status, 400, 'operator: cash/UPI only');
  const dash = await ok('admin', 'GET', '/reports/dashboard');
  assert.ok(dash.parties.advance >= 150000, 'Meena (return credit) + Sunita advances');
});

test('purchase payment at order: supplier remaining balance per purchase', async () => {
  const pur = await ok('admin', 'POST', '/purchases', {
    supplierId: ctx.supplier, status: 'ORDERED', items: [{ productId: ctx.choli, orderedQty: 5, unitCost: 60000 }],
    payment: { amount: 100000, method: 'UPI' },
  });
  let d = await ok('admin', 'GET', `/purchases/${pur._id}`);
  assert.deepEqual([d.paid, d.remaining], [100000, 200000]);
  await ok('admin', 'POST', `/purchases/${pur._id}/payments`, { amount: 50000, method: 'CASH' });
  d = await ok('admin', 'GET', `/purchases/${pur._id}`);
  assert.equal(d.remaining, 150000);
  assert.equal(d.payments.length, 2);
  const dash = await ok('admin', 'GET', '/reports/dashboard');
  assert.ok(dash.stock.purchaseIncoming >= 5, 'ordered pieces show as incoming');
});

test('expenses: shop-wise records reduce net profit', async () => {
  const from = '2026-01-01', to = '2100-01-01';
  const before = await ok('admin', 'GET', `/reports/summary?from=${from}&to=${to}&shop=S1`);
  await ok('admin', 'POST', '/expenses', { shop: 'S1', category: 'RENT', amount: 1500000, note: 'Nov rent' });
  await ok('admin', 'POST', '/expenses', { shop: 'S2', category: 'ELECTRICITY', amount: 200000 });
  assert.equal((await call('admin', 'POST', '/expenses', { shop: 'S1', category: 'PARTY', amount: 1 })).status, 400);
  assert.equal((await call('papa', 'GET', '/expenses')).status, 403);
  const after = await ok('admin', 'GET', `/reports/summary?from=${from}&to=${to}&shop=S1`);
  assert.equal(after.expenses - before.expenses, 1500000, 'S1 filter excludes S2 expense');
  assert.equal(after.netProfit, after.estGrossProfit - after.expenses);
  const list = await ok('admin', 'GET', '/expenses?page=1');
  assert.equal(list.summary.total, 1700000);
  const s2 = await ok('admin', 'GET', '/reports/dashboard?shop=S2');
  assert.equal(s2.shop, 'S2');
  assert.ok(s2.monthExpenses >= 200000);
  const slow = await ok('admin', 'GET', '/reports/slow-moving?days=30');
  assert.ok(slow.items.every((x) => x.available > 0 && x.soldQty === 0));
});

test('migrate script converts pre-two-shop data in place and is safe to rerun', async () => {
  const { execFileSync } = await import('node:child_process');
  const db = mongoose.connection.db;
  const _id = new mongoose.Types.ObjectId();
  const saleId = new mongoose.Types.ObjectId();
  await db.collection('products').insertOne({ _id, sku: 'OLD1', name: 'Old Saree', category: 'Saree', stockQty: 3, damagedQty: 2, purchasePrice: 50000, sellingPrice: 90000, lowStockThreshold: 1, isActive: true, images: [], priceHistory: [] });
  await db.collection('stockmovements').insertMany([
    { productId: _id, type: 'OPENING', qtyChange: 6, damagedChange: 0 },
    { productId: _id, type: 'SALE', qtyChange: -1, damagedChange: 0, referenceId: saleId },
    { productId: _id, type: 'DAMAGE', qtyChange: -2, damagedChange: 2 },
  ]);
  await db.collection('sales').insertOne({ _id: saleId, invoiceNumber: 'OLD-INV', idempotencyKey: 'old-sale-key', paymentMethod: 'CASH', status: 'COMPLETED', items: [], totalAmount: 0, saleDate: new Date() });
  const run = () => execFileSync(process.execPath, ['scripts/migrate-shops.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, MONGODB_URI: repl.getUri('arihant_test') } }).toString();
  assert.match(run(), /Migrated 1 products, 3 stock movements, 1 sales; opened 1 damage/);
  assert.match(run(), /Migrated 0 products, 0 stock movements, 0 sales; opened 0 damage/, 'second run changes nothing');
  const p = await stockOf(_id);
  assert.deepEqual([p.available, p.damaged, p.sold], [3, 2, 1]);
  assert.deepEqual(p.categories, ['Saree']);
  assert.equal(p.stockQty, 3, 'old field gone; helper alias only');
  assert.equal((await db.collection('products').findOne({ _id })).stockQty, undefined);
  assert.equal((await db.collection('sales').findOne({ _id: saleId })).shop, 'S1');
  const moves = await StockMovement.find({ productId: _id }).lean();
  for (const b of ['available', 'damaged', 'sold']) assert.equal(moves.reduce((s, m) => s + (m.change?.[b] || 0), 0), p[b], `${b} ledger matches`);
  assert.equal((await Damage.findOne({ productId: _id })).status, 'PENDING');
  assert.equal((await sale('papa', [{ productId: _id, qty: 3 }])).status, 201, 'migrated stock is sellable in Shop 1');
});

test('filters: per-shop low stock ignores products never kept there; stock sort works for one shop and both', async () => {
  const sareeOnlyS1 = await ok('admin', 'POST', '/products', { sku: 'LOWT1', name: 'Low Test Saree', sellingPrice: 1000, lowStockThreshold: 5, openingQty: 2, openingShop: 'S1' });
  const lowS1 = await ok('admin', 'GET', '/products?page=1&pageSize=100&lowStock=1&shop=S1');
  const lowS2 = await ok('admin', 'GET', '/products?page=1&pageSize=100&lowStock=1&shop=S2');
  assert.ok(lowS1.items.some((p) => p._id === sareeOnlyS1._id), 'low in the shop that stocks it');
  assert.ok(!lowS2.items.some((p) => p._id === sareeOnlyS1._id), 'not "out" in a shop that never had it');
  const both = await ok('admin', 'GET', '/products?page=1&pageSize=100&lowStock=1&inStock=1');
  assert.ok(both.items.every((p) => p.stock.S1.available + p.stock.S2.available > 0), 'low + in-stock combine');
  for (const shop of ['S1', 'S2', '']) {
    const r = await ok('admin', 'GET', `/products?page=1&pageSize=100&sort=available&dir=desc${shop ? `&shop=${shop}` : ''}`);
    const n = r.items.map((p) => (shop ? p.stock[shop].available : p.stock.S1.available + p.stock.S2.available));
    assert.deepEqual(n, [...n].sort((a, b) => b - a), `sorted by available (${shop || 'both'})`);
    assert.equal(r.items[0]._sort, undefined, 'helper field hidden');
  }
});

test('damage: part of a lot can be repaired and the rest written off', async () => {
  const p = await ok('admin', 'POST', '/products', { sku: 'DMG5', name: 'Five damaged', sellingPrice: 1000, openingQty: 5, openingShop: 'S2' });
  await ok('admin', 'POST', '/stock/damages', { productId: p._id, shop: 'S2', qty: 5, reason: 'water damage' });
  const d = (await ok('admin', 'GET', `/stock/damages?productId=${p._id}`)).items[0];
  assert.equal((await call('admin', 'POST', `/stock/damages/${d._id}/resolve`, { status: 'REPAIRED', qty: 6 })).status, 400);
  await ok('admin', 'POST', `/stock/damages/${d._id}/resolve`, { status: 'REPAIRED', qty: 3 });
  await ok('admin', 'POST', `/stock/damages/${d._id}/resolve`, { status: 'WRITTEN_OFF' });
  const s = await stockOf(p._id, 'S2');
  assert.deepEqual([s.available, s.damaged], [3, 0]);
  const rows = (await ok('admin', 'GET', `/stock/damages?productId=${p._id}`)).items;
  assert.deepEqual(rows.map((r) => `${r.status}:${r.qty}`).sort(), ['REPAIRED:3', 'WRITTEN_OFF:2']);
});

test('purchase payments cannot exceed the bill; transfer shows as incoming at the receiving shop', async () => {
  const pur = await ok('admin', 'POST', '/purchases', { supplierId: ctx.supplier, status: 'ORDERED', items: [{ productId: ctx.choli, orderedQty: 1, unitCost: 10000 }] });
  assert.equal((await call('admin', 'POST', `/purchases/${pur._id}/payments`, { amount: 10001, method: 'CASH' })).status, 400);
  await ok('admin', 'POST', `/purchases/${pur._id}/payments`, { amount: 10000, method: 'CASH' });
  assert.equal((await call('admin', 'POST', `/purchases/${pur._id}/payments`, { amount: 1, method: 'CASH' })).status, 400, 'fully paid');
  const t = await ok('admin', 'POST', '/stock/transfers', { fromShop: 'S1', toShop: 'S2', items: [{ productId: ctx.sar001, qty: 1 }] });
  assert.ok(await StockMovement.exists({ referenceId: t._id, shop: 'S2', type: 'TRANSFER_INCOMING' }));
  const c = await ok('admin', 'POST', `/stock/transfers/${t._id}/cancel`, { reason: 'test' });
  assert.equal(c.receivedAt, undefined, 'cancelled transfer has no received date');
});
