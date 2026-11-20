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
const { User, Product, StockMovement } = await import('../src/models.js');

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
const stockOf = async (id) => (await Product.findById(id).lean());
let key = 0;
const sale = (who, items, extra = {}) => call(who, 'POST', '/sales', { idempotencyKey: `test-key-${++key}`, paymentMethod: 'CASH', items, ...extra });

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
  await ok('papa', 'POST', '/sales', { idempotencyKey: 'size-test-1', paymentMethod: 'UPI', items: [{ productId: m._id, qty: 1 }] });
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
  const part = await ok('admin', 'POST', `/purchases/${pur._id}/receive`, { items: [{ itemId: lineId, receivedQty: 10, damagedQty: 2 }] });
  assert.equal(part.status, 'PARTIAL');
  let p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, 18);
  assert.equal(p.damagedQty, 2, 'damaged pieces are not sellable');
  assert.equal(p.purchasePrice, 122500, 'landed cost becomes current cost');

  const tooMany = await call('admin', 'POST', `/purchases/${pur._id}/receive`, { items: [{ itemId: lineId, receivedQty: 9, damagedQty: 0 }] });
  assert.equal(tooMany.status, 409, 'cannot receive more than pending');

  const full = await ok('admin', 'POST', `/purchases/${pur._id}/receive`, { items: [{ itemId: lineId, receivedQty: 8, damagedQty: 0 }] });
  assert.equal(full.status, 'RECEIVED');
  const twice = await call('admin', 'POST', `/purchases/${pur._id}/receive`, { items: [{ itemId: lineId, receivedQty: 1, damagedQty: 0 }] });
  assert.equal(twice.status, 409);
  assert.equal((await stockOf(ctx.sar001)).stockQty, 26, 'stock increased exactly once per piece');

  const supDetail = await ok('admin', 'GET', `/suppliers/${sup._id}`);
  assert.equal(supDetail.balance, 20 * 120000 + 50000);
  await ok('admin', 'POST', `/suppliers/${sup._id}/payments`, { amount: 1000000, method: 'BANK' });
  assert.equal((await ok('admin', 'GET', `/suppliers/${sup._id}`)).balance, 20 * 120000 + 50000 - 1000000);
});

test('idempotent sale: double tap creates one sale, stock deducted once', async () => {
  const body = { idempotencyKey: 'double-tap-key', paymentMethod: 'CASH', items: [{ productId: ctx.sar001, qty: 1 }] };
  const [a, b] = await Promise.all([call('papa', 'POST', '/sales', body), call('papa', 'POST', '/sales', body)]);
  assert.ok(a.status < 300 && b.status < 300, `${a.status} ${b.status} ${JSON.stringify(b.data)}`);
  assert.equal(a.data.invoiceNumber, b.data.invoiceNumber);
  assert.equal((await stockOf(ctx.sar001)).stockQty, 25);
});

test('insufficient stock blocked with explanation; nothing partially deducted', async () => {
  const before = (await stockOf(ctx.sar001)).stockQty;
  const r = await sale('papa', [{ productId: ctx.sar001, qty: 1 }, { productId: ctx.sar001, qty: 999 }]);
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Not enough stock/);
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
  await ok('admin', 'POST', `/products/${ctx.sar001}/adjust`, { mode: 'UNDAMAGE', qty: 1, reason: 'repaired, approved for sale' });
  p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, before.stockQty + 1);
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
  assert.equal((await call('admin', 'POST', `/products/${ctx.sar001}/adjust`, { mode: 'COUNT', qty: 20, reason: '' })).status, 400);
  await ok('admin', 'POST', `/products/${ctx.sar001}/adjust`, { mode: 'COUNT', qty: 20, reason: 'weekly count' });
  const p = await stockOf(ctx.sar001);
  assert.equal(p.stockQty, 20);
  const moves = await StockMovement.find({ productId: ctx.sar001 }).lean();
  assert.equal(moves.reduce((s, m) => s + m.qtyChange, 0), p.stockQty, 'sum of movements = cached stock');
  assert.equal(moves.reduce((s, m) => s + m.damagedChange, 0), p.damagedQty);
});

test('paper slip entry is admin-only and cannot be entered twice', async () => {
  const body = { paymentMethod: 'CASH', items: [{ productId: ctx.sar001, qty: 1 }], paperSlipNo: 'P-0001', saleDate: '2026-11-01T10:00:00Z' };
  assert.equal((await call('papa', 'POST', '/sales', { ...body, idempotencyKey: 'paper-slip-a' })).status, 403);
  const a = await ok('admin', 'POST', '/sales', { ...body, idempotencyKey: 'paper-slip-b' });
  assert.equal(a.source, 'PAPER');
  const dup = await call('admin', 'POST', '/sales', { ...body, idempotencyKey: 'paper-slip-c' });
  assert.equal(dup.status, 409);
});

const COLS = ['sku', 'name', 'category', 'sellingPrice', 'purchasePrice', 'openingQty'].map((k) => ({ key: k, label: k }));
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
    { sku: 'NEW1', name: 'Saree, A', category: 'Saree', sellingPrice: 1000, purchasePrice: 500.5, openingQty: 3 },
    { sku: 'NEW2', name: 'Blouse B', category: 'Blouse', sellingPrice: 450, openingQty: 0 },
  ]);
  assert.equal(good.status, 201, JSON.stringify(good.data));
  assert.equal(good.data.imported, 2);
  const n1 = await Product.findOne({ sku: 'NEW1' }).lean();
  assert.equal(n1.name, 'Saree, A');
  assert.equal(n1.purchasePrice, 50050);
  assert.equal(n1.stockQty, 3);
  assert.ok(await StockMovement.exists({ productId: n1._id, type: 'OPENING', qtyChange: 3 }));
  const notExcel = new FormData();
  notExcel.append('file', new Blob(['sku,name']), 'x.csv');
  const r = await fetch(base + '/api/v1/products/import', { method: 'POST', headers: { Cookie: cookies.admin }, body: notExcel });
  assert.equal(r.status, 400);
});

test('reports and Excel export respond', async () => {
  const dash = await ok('admin', 'GET', '/reports/dashboard');
  assert.ok(dash.stock.products > 0);
  const stock = await ok('admin', 'GET', '/reports/stock');
  assert.ok(stock.totals.pieces > 0);
  for (const path of ['/reports/stock?format=xlsx', '/reports/products?format=xlsx', '/reports/parties?format=xlsx', '/sales?format=xlsx', '/products/import-template']) {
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
  const first = await ok('papa', 'GET', '/products?page=1&pageSize=5&sort=recent');
  assert.equal(first.items.length, 5);
  assert.ok(first.total > 5);
  assert.equal(first.items[0].purchasePrice, undefined, 'cost hidden from operator');
  const all = [];
  for (let page = 1; page <= Math.ceil(first.total / 5); page++) {
    all.push(...(await ok('papa', 'GET', `/products?page=${page}&pageSize=5&sort=recent`)).items);
  }
  assert.equal(all.length, first.total, 'infinite scroll reaches every product');
  assert.equal(new Set(all.map((p) => p._id)).size, all.length, 'no duplicates across pages');
  const firstOut = all.findIndex((p) => p.stockQty === 0);
  assert.ok(firstOut === -1 || all.slice(firstOut).every((p) => p.stockQty === 0), 'in-stock items come before out-of-stock');
});
