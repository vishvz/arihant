import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Sale, Customer } from '../models.js';
import { fail, parse, oid, money, searchRx, requireAdmin, isAdmin, tx, nextNumber, moveStock, dateRange, sendXlsx, paged } from '../lib.js';

const r = Router();
export default r;

const saleIn = z.object({
  idempotencyKey: z.string().min(8).max(100),
  paymentMethod: z.enum(['CASH', 'UPI', 'UDHAAR']),
  customerId: oid.nullish(),
  items: z.array(z.object({ productId: oid, qty: z.number().int().min(1), finalPrice: money.optional() })).min(1).max(100),
  paperSlipNo: z.string().trim().min(1).max(40).optional(),
  saleDate: z.coerce.date().optional(),
});

async function present(id, admin) {
  const q = Sale.findById(id).populate('customerId', 'name phone').populate('createdBy', 'name').lean();
  if (!admin) q.select('-items.costSnapshot');
  return q;
}

r.post('/', async (req, res) => {
  const data = parse(saleIn, req.body);
  const admin = isAdmin(req);
  if (!admin && (data.paperSlipNo || data.saleDate)) fail(403, 'Only admin can enter paper slips');
  if (data.paymentMethod === 'UDHAAR' && !data.customerId) fail(400, 'Choose a customer for Udhaar');

  // Same key = same cart (double tap / reconnect): return the sale already made.
  const dup = await Sale.findOne({ idempotencyKey: data.idempotencyKey }).select('_id').lean();
  if (dup) return res.json(await present(dup._id, admin));

  const _id = new mongoose.Types.ObjectId();
  try {
    await tx(async (session) => {
      if (data.customerId && !(await Customer.exists({ _id: data.customerId, isActive: true }).session(session))) fail(400, 'Customer not found');
      const items = [];
      for (const it of data.items) {
        const p = await moveStock({
          productId: it.productId, type: 'SALE', qtyChange: -it.qty, referenceType: 'Sale', referenceId: _id,
          reason: data.paperSlipNo ? `Paper slip ${data.paperSlipNo}` : 'Sale', userId: req.user._id, requireActive: true,
        }, session);
        items.push({
          productId: p._id, sku: p.sku, name: p.name, qty: it.qty,
          listPrice: p.sellingPrice, finalPrice: it.finalPrice ?? p.sellingPrice, costSnapshot: p.purchasePrice,
        });
      }
      const invoiceNumber = await nextNumber('invoice', 'INV', session);
      await Sale.create([{
        _id, invoiceNumber, idempotencyKey: data.idempotencyKey,
        saleDate: data.saleDate || new Date(),
        customerId: data.customerId || null,
        paymentMethod: data.paymentMethod,
        items,
        totalAmount: items.reduce((s, i) => s + i.finalPrice * i.qty, 0),
        source: data.paperSlipNo ? 'PAPER' : 'APP',
        paperSlipNo: data.paperSlipNo,
        createdBy: req.user._id,
      }], { session });
    });
  } catch (e) {
    if (e.code === 11000 && e.keyPattern?.idempotencyKey) {
      const existing = await Sale.findOne({ idempotencyKey: data.idempotencyKey }).select('_id').lean();
      return res.json(await present(existing._id, admin));
    }
    if (e.code === 11000 && e.keyPattern?.paperSlipNo) fail(409, `Paper slip ${data.paperSlipNo} already entered`);
    throw e;
  }
  res.status(201).json(await present(_id, admin));
});

r.get('/', async (req, res) => {
  const admin = isAdmin(req);
  const f = {};
  if (req.query.from || req.query.to) f.saleDate = dateRange(req.query);
  if (!admin) f.createdBy = req.user._id; // operator sees only own sales
  else if (req.query.createdBy) f.createdBy = parse(oid, req.query.createdBy);
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.paymentMethod) f.paymentMethod = String(req.query.paymentMethod);
  if (req.query.customerId) f.customerId = parse(oid, req.query.customerId);
  if (req.query.q) f.$or = [{ invoiceNumber: searchRx(req.query.q) }, { paperSlipNo: searchRx(req.query.q) }, { 'items.sku': searchRx(req.query.q) }];
  if (admin && req.query.page && req.query.format !== 'xlsx') {
    const result = await paged(Sale, f, req.query, ['saleDate', 'invoiceNumber', 'totalAmount', 'paymentMethod'], ['saleDate', -1],
      (q) => q.populate('customerId', 'name phone').populate('createdBy', 'name'));
    // Totals across every page of the filter (aggregate needs real ObjectIds, find() casts them itself).
    const match = { ...f, status: 'COMPLETED' };
    for (const k of ['createdBy', 'customerId']) if (match[k]) match[k] = new mongoose.Types.ObjectId(String(match[k]));
    if (f.status && f.status !== 'COMPLETED') match.status = '__none__';
    const [sum = { count: 0, total: 0 }] = await Sale.aggregate([{ $match: match }, { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$totalAmount' } } }]);
    return res.json({ ...result, summary: { bills: sum.count, total: sum.total } });
  }
  const q = Sale.find(f).sort({ saleDate: -1 }).limit(admin ? 2000 : 30).populate('customerId', 'name phone').populate('createdBy', 'name').lean();
  if (!admin) q.select('-items.costSnapshot');
  const sales = await q;
  if (admin && req.query.format === 'xlsx') {
    return sendXlsx(res, 'sales.xlsx', sales.map((s) => ({
      invoice: s.invoiceNumber, date: new Date(s.saleDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      customer: s.customerId?.name || '', method: s.paymentMethod, items: s.items.map((i) => `${i.sku} x${i.qty}`).join('; '),
      total: s.totalAmount, returned: s.items.reduce((a, i) => a + i.returnedQty * i.finalPrice, 0),
      status: s.status, source: s.source, slip: s.paperSlipNo || '', by: s.createdBy?.name || '',
    })), [
      { key: 'invoice', label: 'Invoice' }, { key: 'date', label: 'Date' }, { key: 'customer', label: 'Customer' },
      { key: 'method', label: 'Payment' }, { key: 'items', label: 'Items' }, { key: 'total', label: 'Total', money: true },
      { key: 'returned', label: 'Returned', money: true }, { key: 'status', label: 'Status' }, { key: 'source', label: 'Source' },
      { key: 'slip', label: 'Paper slip' }, { key: 'by', label: 'Entered by' },
    ]);
  }
  res.json(sales);
});

r.get('/:id', async (req, res) => {
  parse(oid, req.params.id);
  const sale = await present(req.params.id, isAdmin(req));
  if (!sale || (!isAdmin(req) && String(sale.createdBy?._id) !== String(req.user._id))) fail(404, 'Sale not found');
  res.json(sale);
});

// Cancel: never deletes; puts remaining (unreturned) pieces back with SALE_CANCEL movements.
r.post('/:id/cancel', requireAdmin, async (req, res) => {
  parse(oid, req.params.id);
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'give a reason') }), req.body);
  await tx(async (session) => {
    const s = await Sale.findById(req.params.id).session(session);
    if (!s) fail(404, 'Sale not found');
    if (s.status === 'CANCELLED') fail(409, 'Sale already cancelled');
    for (const line of s.items) {
      const back = line.qty - line.returnedQty;
      if (back > 0) {
        await moveStock({ productId: line.productId, type: 'SALE_CANCEL', qtyChange: back, referenceType: 'Sale', referenceId: s._id, reason: `Cancel ${s.invoiceNumber}: ${reason}`, userId: req.user._id }, session);
      }
    }
    s.status = 'CANCELLED';
    s.cancelReason = reason;
    await s.save({ session });
  });
  res.json(await present(req.params.id, true));
});

// Return: restock (sellable) or damaged (not sellable until admin moves it back).
r.post('/:id/return', requireAdmin, async (req, res) => {
  parse(oid, req.params.id);
  const body = parse(z.object({
    items: z.array(z.object({ itemId: oid, qty: z.number().int().min(1) })).min(1),
    disposition: z.enum(['RESTOCK', 'DAMAGED']),
    reason: z.string().trim().min(3, 'give a reason'),
  }), req.body);
  await tx(async (session) => {
    const s = await Sale.findById(req.params.id).session(session);
    if (!s) fail(404, 'Sale not found');
    if (s.status !== 'COMPLETED') fail(409, 'Only completed sales can be returned');
    for (const it of body.items) {
      const line = s.items.id(it.itemId);
      if (!line) fail(400, 'Item not in this sale');
      const max = line.qty - line.returnedQty;
      if (it.qty > max) fail(409, `${line.sku}: only ${max} can be returned`);
      line.returnedQty += it.qty;
      const restock = body.disposition === 'RESTOCK';
      await moveStock({
        productId: line.productId, type: restock ? 'RETURN_RESTOCK' : 'RETURN_DAMAGED',
        qtyChange: restock ? it.qty : 0, damagedChange: restock ? 0 : it.qty,
        referenceType: 'Sale', referenceId: s._id, reason: `Return ${s.invoiceNumber}: ${body.reason}`, userId: req.user._id,
      }, session);
    }
    await s.save({ session });
  });
  res.json(await present(req.params.id, true));
});
