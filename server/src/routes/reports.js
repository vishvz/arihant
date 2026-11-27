import { Router } from 'express';
import { Product, Sale, Payment, StockMovement, Customer, Supplier, Purchase, Expense, SHOP_CODES, BUCKETS, EXPENSE_CATEGORIES } from '../models.js';
import { dateRange, sendXlsx, pageParams, parse, shopCode, shopName } from '../lib.js';
import { withBalances } from './parties.js';

const r = Router(); // mounted behind requireAdmin
export default r;

const returned = (s) => s.items.reduce((a, i) => a + i.returnedQty * i.finalPrice, 0);
const shopOf = (q) => (q.shop ? parse(shopCode, q.shop) : null);
// One bucket for one shop, or all shops added up (as an aggregation expression).
const bucketExpr = (b, shop) => (shop ? { $ifNull: [`$stock.${shop}.${b}`, 0] } : { $add: SHOP_CODES.map((c) => ({ $ifNull: [`$stock.${c}.${b}`, 0] })) });
const bucketOf = (p, b, shop) => (shop ? p.stock?.[shop]?.[b] || 0 : SHOP_CODES.reduce((s, c) => s + (p.stock?.[c]?.[b] || 0), 0));

async function salesTotals(match) {
  const [x] = await Sale.aggregate([
    { $match: { status: 'COMPLETED', ...match } },
    { $unwind: '$items' },
    { $set: { kept: { $subtract: ['$items.qty', '$items.returnedQty'] } } },
    { $group: {
      _id: '$_id',
      net: { $sum: { $multiply: ['$kept', '$items.finalPrice'] } },
      profit: { $sum: { $multiply: ['$kept', { $subtract: ['$items.finalPrice', '$items.costSnapshot'] }] } },
    } },
    { $group: { _id: null, total: { $sum: '$net' }, profit: { $sum: '$profit' }, count: { $sum: 1 } } },
  ]);
  return x ? { total: x.total, profit: x.profit, count: x.count } : { total: 0, profit: 0, count: 0 };
}
async function expensesSince(from, shop) {
  const [x] = await Expense.aggregate([{ $match: { date: { $gte: from }, ...(shop && { shop }) } }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
  return x?.total || 0;
}

// Business-wide money owed both ways. Positive customer balance = udhaar, negative = advance paid to us.
async function partyPosition() {
  const [customers, suppliers] = await Promise.all([
    Customer.find().lean().then((l) => withBalances('CUSTOMER', l)),
    Supplier.find().lean().then((l) => withBalances('SUPPLIER', l)),
  ]);
  return {
    udhaar: customers.reduce((s, c) => s + Math.max(0, c.balance), 0),
    udhaarCustomers: customers.filter((c) => c.balance > 0).length,
    advance: customers.reduce((s, c) => s + Math.max(0, -c.balance), 0),
    advanceCustomers: customers.filter((c) => c.balance < 0).length,
    supplierPending: suppliers.reduce((s, c) => s + Math.max(0, c.balance), 0),
    topUdhaar: customers.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 5).map(({ _id, name, phone, balance }) => ({ _id, name, phone, balance })),
  };
}

r.get('/dashboard', async (req, res) => {
  const shop = shopOf(req.query);
  const today = new Date(req.query.today || new Date().setHours(0, 0, 0, 0));
  const month = new Date(req.query.month || new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const shopMatch = shop ? { shop } : {};
  const available = bucketExpr('available', shop);
  const [stockRow] = await Product.aggregate([
    { $match: { isActive: true } },
    { $group: {
      _id: null, products: { $sum: 1 },
      ...Object.fromEntries(BUCKETS.map((b) => [b, { $sum: bucketExpr(b, shop) }])),
      low: { $sum: { $cond: [{ $lte: [available, '$lowStockThreshold'] }, 1, 0] } },
    } },
  ]);
  const stock = stockRow || { products: 0, low: 0, ...Object.fromEntries(BUCKETS.map((b) => [b, 0])) };
  const [todaySales, monthSales, monthExpenses, parties, incoming, lowStock, recent] = await Promise.all([
    salesTotals({ saleDate: { $gte: today }, ...shopMatch }),
    salesTotals({ saleDate: { $gte: month }, ...shopMatch }),
    expensesSince(month, shop),
    partyPosition(),
    // Purchased pieces not yet received (central; not in any shop yet).
    Purchase.aggregate([
      { $match: { status: { $in: ['ORDERED', 'IN_TRANSIT', 'PARTIAL'] } } },
      { $unwind: '$items' },
      { $group: { _id: null, pieces: { $sum: { $subtract: ['$items.orderedQty', { $add: ['$items.receivedQty', '$items.damagedQty'] }] } } } },
    ]).then(([x]) => x?.pieces || 0),
    Product.aggregate([
      { $match: { isActive: true } },
      { $set: { available } },
      { $match: { $expr: { $lte: ['$available', '$lowStockThreshold'] } } },
      { $sort: { available: 1 } }, { $limit: 10 },
      { $project: { sku: 1, name: 1, colour: 1, available: 1, lowStockThreshold: 1, images: 1 } },
    ]),
    StockMovement.find(shopMatch).sort({ createdAt: -1 }).limit(30).populate('productId', 'sku name').populate('createdBy', 'name').lean(),
  ]);
  res.json({
    shop, stock: { ...stock, purchaseIncoming: incoming }, todaySales, monthSales,
    monthExpenses, monthNet: monthSales.profit - monthExpenses, parties, lowStock, recent,
  });
});

// ponytail: loads the period's sales into memory; fine for two shops, move to $group pipelines if years of data get slow.
r.get('/summary', async (req, res) => {
  const range = dateRange(req.query);
  const shop = shopOf(req.query);
  const sales = await Sale.find({ saleDate: range, ...(shop && { shop }) }).lean();
  const out = {
    bills: 0, cancelledBills: 0, gross: 0, discount: 0, returns: 0, net: 0, estGrossProfit: 0, avgBill: 0,
    byMethod: { CASH: 0, UPI: 0, UDHAAR: 0 },
    collected: { CASH: 0, UPI: 0, BANK: 0, CREDIT_NOTE: 0 },
    supplierPaid: 0,
    expenses: 0, expensesByCategory: Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, 0])), netProfit: 0,
  };
  for (const s of sales) {
    if (s.status === 'CANCELLED') { out.cancelledBills++; continue; }
    out.bills++;
    out.gross += s.totalAmount;
    const ret = returned(s);
    out.returns += ret;
    out.byMethod[s.paymentMethod] += s.totalAmount - ret;
    for (const i of s.items) {
      const kept = i.qty - i.returnedQty;
      out.discount += (i.listPrice - i.finalPrice) * i.qty;
      out.estGrossProfit += (i.finalPrice - i.costSnapshot) * kept;
    }
  }
  out.net = out.gross - out.returns;
  out.avgBill = out.bills ? Math.round(out.net / out.bills) : 0;
  // Payments are business-wide (customers and suppliers are shared by both shops).
  const payments = await Payment.find({ date: range }).lean();
  for (const p of payments) {
    if (p.partyType === 'CUSTOMER') out.collected[p.method] += p.amount;
    else out.supplierPaid += p.amount;
  }
  const expenses = await Expense.aggregate([{ $match: { date: range, ...(shop && { shop }) } }, { $group: { _id: '$category', total: { $sum: '$amount' } } }]);
  for (const e of expenses) { out.expensesByCategory[e._id] = e.total; out.expenses += e.total; }
  out.netProfit = out.estGrossProfit - out.expenses;
  res.json(out);
});

// Sales by product for a date range: grouped, sorted and paged inside MongoDB. Profit uses each sale's landed cost.
r.get('/products', async (req, res) => {
  const range = dateRange(req.query);
  const shop = shopOf(req.query);
  const base = [
    { $match: { saleDate: range, status: 'COMPLETED', ...(shop && { shop }) } },
    { $unwind: '$items' },
    { $set: { kept: { $subtract: ['$items.qty', '$items.returnedQty'] } } },
    { $group: {
      _id: '$items.productId', sku: { $first: '$items.sku' }, name: { $first: '$items.name' },
      qty: { $sum: '$kept' },
      value: { $sum: { $multiply: ['$kept', '$items.finalPrice'] } },
      cost: { $sum: { $multiply: ['$kept', '$items.costSnapshot'] } },
      profit: { $sum: { $multiply: ['$kept', { $subtract: ['$items.finalPrice', '$items.costSnapshot'] }] } },
    } },
    { $match: { qty: { $gt: 0 } } },
  ];
  const collation = { locale: 'en', strength: 2 };
  if (req.query.format === 'xlsx') {
    const rows = await Sale.aggregate([...base, { $sort: { value: -1 } }]).collation(collation);
    return sendXlsx(res, 'product-performance.xlsx', rows, [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Product' }, { key: 'qty', label: 'Qty sold' },
      { key: 'value', label: 'Sales value', money: true }, { key: 'cost', label: 'Purchase cost', money: true }, { key: 'profit', label: 'Profit', money: true },
    ]);
  }
  const p = pageParams(req.query, ['sku', 'name', 'qty', 'value', 'profit'], ['value', -1]);
  const [result] = await Sale.aggregate([...base, { $facet: {
    items: [{ $sort: { [p.key]: p.dir, _id: 1 } }, { $skip: p.skip }, { $limit: p.pageSize }],
    total: [{ $count: 'n' }],
  } }]).collation(collation);
  res.json({ items: result.items, total: result.total[0]?.n || 0, page: p.page, pageSize: p.pageSize });
});

// Slow movers: pieces on the shelf that sold little or nothing in the last N days, costliest stock first.
r.get('/slow-moving', async (req, res) => {
  const shop = shopOf(req.query);
  const days = Math.min(365, Math.max(7, parseInt(req.query.days, 10) || 60));
  const maxSold = Math.max(0, parseInt(req.query.maxSold, 10) || 0);
  const since = new Date(Date.now() - days * 864e5);
  const sold = await Sale.aggregate([
    { $match: { status: 'COMPLETED', saleDate: { $gte: since }, ...(shop && { shop }) } },
    { $unwind: '$items' },
    { $group: { _id: '$items.productId', qty: { $sum: { $subtract: ['$items.qty', '$items.returnedQty'] } }, last: { $max: '$saleDate' } } },
  ]);
  const soldBy = new Map(sold.map((s) => [String(s._id), s]));
  const products = await Product.find({ isActive: true }).select('sku name categories colour stock purchasePrice sellingPrice createdAt').lean();
  const rows = products
    .map((p) => {
      const s = soldBy.get(String(p._id));
      const available = bucketOf(p, 'available', shop);
      return { _id: p._id, sku: p.sku, name: p.name, categories: p.categories, available, soldQty: s?.qty || 0, lastSold: s?.last || null, stockValue: available * p.purchasePrice, addedOn: p.createdAt };
    })
    .filter((p) => p.available > 0 && p.soldQty <= maxSold)
    .sort((a, b) => b.stockValue - a.stockValue);
  if (req.query.format === 'xlsx') {
    return sendXlsx(res, 'slow-moving.xlsx', rows, [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Product', width: 28 }, { key: 'available', label: 'On shelf' },
      { key: 'soldQty', label: `Sold in ${days} days`, width: 18 }, { key: 'stockValue', label: 'Stock value (cost)', money: true },
    ]);
  }
  res.json({ days, items: rows.slice(0, 200), total: rows.length, value: rows.reduce((s, x) => s + x.stockValue, 0) });
});

r.get('/stock', async (req, res) => {
  const shop = shopOf(req.query);
  const products = await Product.find({ isActive: true }).sort({ name: 1 }).select('-priceHistory').lean();
  let rows = products.map((p) => {
    const b = Object.fromEntries(BUCKETS.map((k) => [k, bucketOf(p, k, shop)]));
    return {
      ...p, ...b, category: (p.categories || []).join(', '), shopSplit: SHOP_CODES.map((c) => `${c}: ${p.stock?.[c]?.available || 0}`).join(' / '),
      stockValue: b.available * p.purchasePrice, retailValue: b.available * p.sellingPrice, low: b.available <= p.lowStockThreshold,
    };
  });
  if (req.query.lowOnly === '1') rows = rows.filter((p) => p.low);
  if (req.query.format === 'xlsx') {
    return sendXlsx(res, `stock${shop ? `-${shop}` : ''}.xlsx`, rows, [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Product', width: 28 }, { key: 'category', label: 'Category', width: 18 },
      { key: 'available', label: 'Available' }, { key: 'reserved', label: 'Reserved' }, { key: 'damaged', label: 'Damaged' },
      { key: 'inTransit', label: 'In transit' }, { key: 'sold', label: 'Sold' }, { key: 'lowStockThreshold', label: 'Low at' },
      ...(shop ? [] : [{ key: 'shopSplit', label: 'Available by shop', width: 20 }]),
      { key: 'purchasePrice', label: 'Cost', money: true }, { key: 'sellingPrice', label: 'Price', money: true },
      { key: 'stockValue', label: 'Stock value (cost)', money: true }, { key: 'low', label: 'Low stock' },
    ], shop ? shopName(shop).slice(0, 30) : 'All shops');
  }
  const totals = rows.reduce((t, p) => {
    for (const b of BUCKETS) t[b] += p[b];
    t.stockValue += p.stockValue; t.retailValue += p.retailValue;
    return t;
  }, { ...Object.fromEntries(BUCKETS.map((b) => [b, 0])), stockValue: 0, retailValue: 0 });
  res.json({ totals, products: rows });
});

r.get('/parties', async (req, res) => {
  const [customers, suppliers] = await Promise.all([
    Customer.find().lean().then((l) => withBalances('CUSTOMER', l)),
    Supplier.find().lean().then((l) => withBalances('SUPPLIER', l)),
  ]);
  const open = (l) => l.filter((p) => p.balance !== 0).sort((a, b) => b.balance - a.balance);
  if (req.query.format === 'xlsx') {
    const rows = [
      ...open(customers).map((p) => ({ ...p, kind: p.balance > 0 ? 'Customer udhaar (owes us)' : 'Customer advance (we hold)', balance: Math.abs(p.balance) })),
      ...open(suppliers).map((p) => ({ ...p, kind: 'Supplier (we owe)' })),
    ];
    return sendXlsx(res, 'outstanding.xlsx', rows, [
      { key: 'kind', label: 'Type', width: 26 }, { key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'balance', label: 'Amount', money: true },
    ]);
  }
  res.json({ customers: open(customers), suppliers: open(suppliers) });
});
