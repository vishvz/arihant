import { Router } from 'express';
import { Product, Sale, Payment, StockMovement, Customer, Supplier } from '../models.js';
import { dateRange, sendXlsx, pageParams } from '../lib.js';
import { withBalances } from './parties.js';

const r = Router(); // mounted behind requireAdmin
export default r;

const returned = (s) => s.items.reduce((a, i) => a + i.returnedQty * i.finalPrice, 0);

r.get('/dashboard', async (req, res) => {
  const today = new Date(req.query.today || new Date().setHours(0, 0, 0, 0));
  const month = new Date(req.query.month || new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [stock = { products: 0, pieces: 0, damaged: 0, low: 0 }] = await Product.aggregate([
    { $match: { isActive: true } },
    { $group: {
      _id: null, products: { $sum: 1 }, pieces: { $sum: '$stockQty' }, damaged: { $sum: '$damagedQty' },
      low: { $sum: { $cond: [{ $lte: ['$stockQty', '$lowStockThreshold'] }, 1, 0] } },
    } },
  ]);
  const salesSince = async (from) => (await Sale.aggregate([
    { $match: { status: 'COMPLETED', saleDate: { $gte: from } } },
    { $group: { _id: null, total: { $sum: '$totalAmount' }, count: { $sum: 1 } } },
  ]))[0] || { total: 0, count: 0 };
  const [todaySales, monthSales, lowStock, recent] = await Promise.all([
    salesSince(today),
    salesSince(month),
    Product.find({ isActive: true, $expr: { $lte: ['$stockQty', '$lowStockThreshold'] } }).sort({ stockQty: 1 }).limit(10).select('sku name colour stockQty lowStockThreshold images').lean(),
    StockMovement.find().sort({ createdAt: -1 }).limit(30).populate('productId', 'sku name').populate('createdBy', 'name').lean(),
  ]);
  res.json({ stock, todaySales, monthSales, lowStock, recent });
});

// ponytail: loads the period's sales into memory; fine for a single shop, move to $group pipelines if years of data get slow.
r.get('/summary', async (req, res) => {
  const range = dateRange(req.query);
  const sales = await Sale.find({ saleDate: range }).lean();
  const out = {
    bills: 0, cancelledBills: 0, gross: 0, discount: 0, returns: 0, net: 0, estGrossProfit: 0, avgBill: 0,
    byMethod: { CASH: 0, UPI: 0, UDHAAR: 0 },
    collected: { CASH: 0, UPI: 0, BANK: 0, CREDIT_NOTE: 0 },
    supplierPaid: 0,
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
  const payments = await Payment.find({ date: range }).lean();
  for (const p of payments) {
    if (p.partyType === 'CUSTOMER') out.collected[p.method] += p.amount;
    else out.supplierPaid += p.amount;
  }
  res.json(out);
});

// Sales by product for a date range: grouped, sorted and paged inside MongoDB.
r.get('/products', async (req, res) => {
  const range = dateRange(req.query);
  const base = [
    { $match: { saleDate: range, status: 'COMPLETED' } },
    { $unwind: '$items' },
    { $set: { kept: { $subtract: ['$items.qty', '$items.returnedQty'] } } },
    { $group: {
      _id: '$items.productId', sku: { $first: '$items.sku' }, name: { $first: '$items.name' },
      qty: { $sum: '$kept' },
      value: { $sum: { $multiply: ['$kept', '$items.finalPrice'] } },
      profit: { $sum: { $multiply: ['$kept', { $subtract: ['$items.finalPrice', '$items.costSnapshot'] }] } },
    } },
    { $match: { qty: { $gt: 0 } } },
  ];
  const collation = { locale: 'en', strength: 2 };
  if (req.query.format === 'xlsx') {
    const rows = await Sale.aggregate([...base, { $sort: { value: -1 } }]).collation(collation);
    return sendXlsx(res, 'product-performance.xlsx', rows, [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Product' }, { key: 'qty', label: 'Qty sold' },
      { key: 'value', label: 'Sales value', money: true }, { key: 'profit', label: 'Est. gross profit', money: true },
    ]);
  }
  const p = pageParams(req.query, ['sku', 'name', 'qty', 'value', 'profit'], ['value', -1]);
  const [result] = await Sale.aggregate([...base, { $facet: {
    items: [{ $sort: { [p.key]: p.dir, _id: 1 } }, { $skip: p.skip }, { $limit: p.pageSize }],
    total: [{ $count: 'n' }],
  } }]).collation(collation);
  res.json({ items: result.items, total: result.total[0]?.n || 0, page: p.page, pageSize: p.pageSize });
});

r.get('/stock', async (req, res) => {
  const f = { isActive: true };
  if (req.query.lowOnly === '1') f.$expr = { $lte: ['$stockQty', '$lowStockThreshold'] };
  const products = await Product.find(f).sort({ category: 1, name: 1 }).select('-priceHistory').lean();
  const rows = products.map((p) => ({
    ...p, stockValue: p.stockQty * p.purchasePrice, retailValue: p.stockQty * p.sellingPrice, low: p.stockQty <= p.lowStockThreshold,
  }));
  if (req.query.format === 'xlsx') {
    return sendXlsx(res, 'stock.xlsx', rows, [
      { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Product' }, { key: 'category', label: 'Category' },
      { key: 'stockQty', label: 'Sellable' }, { key: 'damagedQty', label: 'Damaged' }, { key: 'lowStockThreshold', label: 'Low at' },
      { key: 'purchasePrice', label: 'Cost', money: true }, { key: 'sellingPrice', label: 'Price', money: true },
      { key: 'stockValue', label: 'Stock value (cost)', money: true }, { key: 'low', label: 'Low stock' },
    ]);
  }
  const totals = rows.reduce((t, p) => ({
    pieces: t.pieces + p.stockQty, damaged: t.damaged + p.damagedQty, stockValue: t.stockValue + p.stockValue, retailValue: t.retailValue + p.retailValue,
  }), { pieces: 0, damaged: 0, stockValue: 0, retailValue: 0 });
  res.json({ totals, products: rows });
});

r.get('/parties', async (req, res) => {
  const [customers, suppliers] = await Promise.all([
    Customer.find().lean().then((l) => withBalances('CUSTOMER', l)),
    Supplier.find().lean().then((l) => withBalances('SUPPLIER', l)),
  ]);
  const open = (l) => l.filter((p) => p.balance !== 0).sort((a, b) => b.balance - a.balance);
  if (req.query.format === 'xlsx') {
    const rows = [...open(customers).map((p) => ({ ...p, kind: 'Customer (owes us)' })), ...open(suppliers).map((p) => ({ ...p, kind: 'Supplier (we owe)' }))];
    return sendXlsx(res, 'outstanding.xlsx', rows, [
      { key: 'kind', label: 'Type' }, { key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'balance', label: 'Outstanding', money: true },
    ]);
  }
  res.json({ customers: open(customers), suppliers: open(suppliers) });
});
