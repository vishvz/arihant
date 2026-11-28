import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { Purchase, Product, Supplier, Payment } from '../models.js';
import { fail, parse, oid, money, text, tx, nextNumber, moveStock, paged, shopCode, recordDamage } from '../lib.js';

const r = Router(); // mounted behind requireAdmin
export default r;

const purchaseIn = z.object({
  supplierId: oid,
  invoiceNo: text,
  parcelNumber: text,
  purchaseDate: z.coerce.date().optional(),
  status: z.enum(['ORDERED', 'IN_TRANSIT']).default('IN_TRANSIT'),
  transportCharges: money.default(0),
  otherCharges: money.default(0),
  notes: text,
  attachmentUrl: text,
  items: z.array(z.object({ productId: oid, orderedQty: z.number().int().min(1), unitCost: money })).min(1).max(200),
  // Money paid to the supplier when the order is placed (optional). Later payments go on the purchase or supplier page.
  payment: z.object({ amount: money, method: z.enum(['CASH', 'UPI', 'BANK']) }).optional(),
});
const patchIn = purchaseIn.omit({ payment: true }).partial().extend({ status: z.enum(['ORDERED', 'IN_TRANSIT', 'CANCELLED']).optional() });

// Spreads transport + other charges over lines by line value, giving each line a landed unit cost.
async function buildLines(data, session) {
  const products = await Product.find({ _id: { $in: data.items.map((i) => i.productId) } }).session(session).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const goods = data.items.reduce((s, i) => s + i.orderedQty * i.unitCost, 0);
  const charges = (data.transportCharges || 0) + (data.otherCharges || 0);
  const items = data.items.map((i) => {
    const p = byId.get(String(i.productId));
    if (!p) fail(400, 'Unknown product in purchase');
    const share = goods ? (charges * i.orderedQty * i.unitCost) / goods : 0;
    return { productId: p._id, sku: p.sku, name: p.name, orderedQty: i.orderedQty, unitCost: i.unitCost, landedUnitCost: i.unitCost + Math.round(share / i.orderedQty) };
  });
  return { items, totalAmount: goods + charges };
}

const anyReceived = (p) => p.items.some((i) => i.receivedQty + i.damagedQty > 0);

async function payPurchase(p, { amount, method, note = '', date }, userId, session) {
  await Payment.create([{
    direction: 'OUT', partyType: 'SUPPLIER', partyId: p.supplierId, amount, method, date: date || new Date(),
    note: note || `For ${p.purchaseNumber}`, referenceType: 'Purchase', referenceId: p._id, createdBy: userId,
  }], { session });
}

// Map purchaseId -> amount paid against it.
async function paidFor(ids) {
  const rows = await Payment.aggregate([
    { $match: { referenceType: 'Purchase', referenceId: { $in: ids.map((i) => new mongoose.Types.ObjectId(String(i))) } } },
    { $group: { _id: '$referenceId', paid: { $sum: '$amount' } } },
  ]);
  return new Map(rows.map((x) => [String(x._id), x.paid]));
}
const withPaid = async (list) => {
  const paid = await paidFor(list.map((p) => p._id));
  return list.map((p) => {
    const amt = paid.get(String(p._id)) || 0;
    return { ...p, paid: amt, remaining: p.status === 'CANCELLED' ? 0 : p.totalAmount - amt };
  });
};

r.get('/', async (req, res) => {
  const f = {};
  if (req.query.supplierId) f.supplierId = parse(oid, req.query.supplierId);
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.page) {
    const page = await paged(Purchase, f, req.query, ['purchaseDate', 'purchaseNumber', 'totalAmount', 'status'], ['purchaseDate', -1], (q) => q.populate('supplierId', 'name city'));
    return res.json({ ...page, items: await withPaid(page.items) });
  }
  res.json(await withPaid(await Purchase.find(f).sort({ purchaseDate: -1, createdAt: -1 }).limit(500).populate('supplierId', 'name city').lean()));
});

r.get('/:id', async (req, res) => {
  parse(oid, req.params.id);
  const p = await Purchase.findById(req.params.id).populate('supplierId', 'name city phone').populate('createdBy', 'name').lean();
  if (!p) fail(404, 'Purchase not found');
  const [out] = await withPaid([p]);
  out.payments = await Payment.find({ referenceType: 'Purchase', referenceId: p._id }).sort({ date: 1 }).populate('createdBy', 'name').lean();
  res.json(out);
});

r.post('/', async (req, res) => {
  const { payment, ...data } = parse(purchaseIn, req.body);
  if (!(await Supplier.exists({ _id: data.supplierId }))) fail(400, 'Supplier not found');
  const purchase = await tx(async (session) => {
    const lines = await buildLines(data, session);
    if (payment?.amount > lines.totalAmount) fail(400, 'Payment is more than the purchase total');
    const purchaseNumber = await nextNumber('purchase', 'PUR', session);
    const [p] = await Purchase.create([{ ...data, ...lines, purchaseDate: data.purchaseDate || new Date(), purchaseNumber, createdBy: req.user._id }], { session });
    if (payment?.amount) await payPurchase(p, { ...payment, date: p.purchaseDate }, req.user._id, session);
    return p;
  });
  res.status(201).json(purchase);
});

r.patch('/:id', async (req, res) => {
  parse(oid, req.params.id);
  const data = parse(patchIn, req.body);
  const purchase = await tx(async (session) => {
    const p = await Purchase.findById(req.params.id).session(session);
    if (!p) fail(404, 'Purchase not found');
    if (['CANCELLED', 'RECEIVED'].includes(p.status)) fail(409, `Purchase is ${p.status.toLowerCase()} and cannot be edited`);
    const safeKeys = ['notes', 'attachmentUrl', 'invoiceNo', 'parcelNumber'];
    if (anyReceived(p) && Object.keys(data).some((k) => !safeKeys.includes(k))) {
      fail(409, 'Goods already received; only invoice no, parcel no, notes and attachment can change');
    }
    if (data.supplierId && !(await Supplier.exists({ _id: data.supplierId }).session(session))) fail(400, 'Supplier not found');
    Object.assign(p, data);
    if (data.items || data.transportCharges !== undefined || data.otherCharges !== undefined) {
      const items = data.items || p.items.map((i) => ({ productId: i.productId, orderedQty: i.orderedQty, unitCost: i.unitCost }));
      Object.assign(p, await buildLines({ items, transportCharges: p.transportCharges, otherCharges: p.otherCharges }, session));
    }
    await p.save({ session });
    return p;
  });
  res.json(purchase);
});

// Pay (part of) a purchase. Shows on the supplier ledger as a normal payment.
r.post('/:id/payments', async (req, res) => {
  parse(oid, req.params.id);
  const body = parse(z.object({ amount: money.min(1, 'amount must be more than 0'), method: z.enum(['CASH', 'UPI', 'BANK']), date: z.coerce.date().optional(), note: text }), req.body);
  await tx(async (session) => {
    const p = await Purchase.findById(req.params.id).session(session);
    if (!p) fail(404, 'Purchase not found');
    if (p.status === 'CANCELLED') fail(409, 'Purchase is cancelled');
    const paid = (await paidFor([p._id])).get(String(p._id)) || 0;
    if (paid + body.amount > p.totalAmount) fail(400, `Only ${(p.totalAmount - paid) / 100} rupees left to pay on this purchase`);
    await payPurchase(p, body, req.user._id, session);
  });
  res.status(201).json({ ok: true });
});

const receiveIn = z.object({
  shop: shopCode, // purchasing is central; goods land in the shop that receives the parcel
  responsible: z.string().trim().max(100).default(''),
  items: z.array(z.object({ itemId: oid, receivedQty: z.number().int().min(0), damagedQty: z.number().int().min(0).default(0) })).default([]),
  closeShort: z.boolean().default(false), // mark complete even though some pieces never arrived
});

// Adds only the newly counted pieces. Receiving the same parcel twice cannot exceed ordered qty.
r.post('/:id/receive', async (req, res) => {
  parse(oid, req.params.id);
  const body = parse(receiveIn, req.body);
  const purchase = await tx(async (session) => {
    const p = await Purchase.findById(req.params.id).session(session);
    if (!p) fail(404, 'Purchase not found');
    if (p.status === 'CANCELLED') fail(409, 'Purchase is cancelled');
    if (p.status === 'RECEIVED') fail(409, 'Purchase already fully received');
    let changed = false;
    for (const it of body.items) {
      const add = it.receivedQty + it.damagedQty;
      if (!add) continue;
      const line = p.items.id(it.itemId);
      if (!line) fail(400, 'Line not in this purchase');
      const pending = line.orderedQty - line.receivedQty - line.damagedQty;
      if (add > pending) fail(409, `${line.sku}: only ${pending} pending, cannot receive ${add}`);
      line.receivedQty += it.receivedQty;
      line.damagedQty += it.damagedQty;
      const ref = { productId: line.productId, shop: body.shop, referenceType: 'Purchase', referenceId: p._id, userId: req.user._id };
      let product;
      if (it.receivedQty) product = await moveStock({ ...ref, type: 'PURCHASE_RECEIVE', change: { available: it.receivedQty }, reason: `Received ${p.purchaseNumber}` }, session);
      if (it.damagedQty) {
        product = await recordDamage({
          ...ref, qty: it.damagedQty, type: 'PURCHASE_RECEIVE', change: { damaged: it.damagedQty }, source: 'PURCHASE', unitCost: line.landedUnitCost,
          reason: `Damaged in parcel ${p.purchaseNumber}`, responsible: body.responsible,
        }, session);
      }
      if (it.receivedQty > 0 && product.purchasePrice !== line.landedUnitCost) {
        await Product.updateOne({ _id: product._id }, {
          $set: { purchasePrice: line.landedUnitCost },
          $push: { priceHistory: { purchasePrice: product.purchasePrice, sellingPrice: product.sellingPrice, changedAt: new Date(), changedBy: req.user._id } },
        }, { session });
      }
      changed = true;
    }
    if (!changed && !body.closeShort) fail(400, 'Enter at least one received or damaged quantity');
    const complete = p.items.every((l) => l.receivedQty + l.damagedQty >= l.orderedQty);
    p.status = complete || body.closeShort ? 'RECEIVED' : 'PARTIAL';
    await p.save({ session });
    return p;
  });
  res.json(purchase);
});
