// Transfers between shops, customer bookings (reserved stock) and the damage register.
import { Router } from 'express';
import { z } from 'zod';
import { Product, Transfer, Reservation, Damage, Customer, DAMAGE_OUTCOMES } from '../models.js';
import { fail, parse, oid, text, tx, nextNumber, moveStock, recordDamage, paged, shopCode, shopName, dateRange, sendXlsx, searchRx } from '../lib.js';

const r = Router(); // mounted behind requireAdmin
export default r;

const reason = z.string().trim().min(3, 'give a reason').max(300);
const products = async (ids, session) => {
  const list = await Product.find({ _id: { $in: ids } }).session(session).select('sku name').lean();
  const byId = new Map(list.map((p) => [String(p._id), p]));
  return (id) => byId.get(String(id)) || fail(400, 'Unknown product');
};

// --- transfers: available(from) -> inTransit(to) -> available(to) on receipt ---
r.get('/transfers', async (req, res) => {
  const f = {};
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.shop) { const s = parse(shopCode, req.query.shop); f.$or = [{ fromShop: s }, { toShop: s }]; }
  res.json(await paged(Transfer, f, req.query, ['createdAt', 'transferNumber', 'status'], ['createdAt', -1], (q) => q.populate('createdBy', 'name')));
});

r.post('/transfers', async (req, res) => {
  const body = parse(z.object({
    fromShop: shopCode, toShop: shopCode, note: text,
    items: z.array(z.object({ productId: oid, qty: z.number().int().min(1) })).min(1).max(100),
  }), req.body);
  if (body.fromShop === body.toShop) fail(400, 'Choose two different shops');
  const transfer = await tx(async (session) => {
    const get = await products(body.items.map((i) => i.productId), session);
    const _id = (await Transfer.create([{ transferNumber: await nextNumber('transfer', 'TRF', session), ...body, items: [], createdBy: req.user._id }], { session }))[0]._id;
    const items = [];
    for (const it of body.items) {
      const p = get(it.productId);
      const ref = { productId: it.productId, referenceType: 'Transfer', referenceId: _id, userId: req.user._id, reason: `Transfer to ${shopName(body.toShop)}` };
      await moveStock({ ...ref, shop: body.fromShop, type: 'TRANSFER_OUT', change: { available: -it.qty } }, session);
      await moveStock({ ...ref, shop: body.toShop, type: 'TRANSFER_INCOMING', change: { inTransit: it.qty }, reason: `In transit from ${shopName(body.fromShop)}` }, session);
      items.push({ productId: it.productId, sku: p.sku, name: p.name, qty: it.qty });
    }
    return Transfer.findByIdAndUpdate(_id, { items }, { new: true, session });
  });
  res.status(201).json(transfer);
});

// Receive or cancel a transfer that is still on the way. Each runs once: status guards a repeat.
async function settleTransfer(req, to) {
  parse(oid, req.params.id);
  const note = to === 'CANCELLED' ? parse(z.object({ reason }), req.body).reason : '';
  return tx(async (session) => {
    const t = await Transfer.findOneAndUpdate({ _id: req.params.id, status: 'SENT' }, { status: to, ...(to === 'RECEIVED' && { receivedAt: new Date() }) }, { new: true, session });
    if (!t) fail(409, 'Transfer is not on the way (already received or cancelled)');
    for (const it of t.items) {
      const ref = { productId: it.productId, referenceType: 'Transfer', referenceId: t._id, userId: req.user._id };
      if (to === 'RECEIVED') {
        await moveStock({ ...ref, shop: t.toShop, type: 'TRANSFER_IN', change: { inTransit: -it.qty, available: it.qty }, reason: `Received ${t.transferNumber}` }, session);
      } else {
        await moveStock({ ...ref, shop: t.toShop, type: 'TRANSFER_CANCEL', change: { inTransit: -it.qty }, reason: `Cancelled ${t.transferNumber}: ${note}` }, session);
        await moveStock({ ...ref, shop: t.fromShop, type: 'TRANSFER_CANCEL', change: { available: it.qty }, reason: `Cancelled ${t.transferNumber}: ${note}` }, session);
      }
    }
    return t;
  });
}
r.post('/transfers/:id/receive', async (req, res) => res.json(await settleTransfer(req, 'RECEIVED')));
r.post('/transfers/:id/cancel', async (req, res) => res.json(await settleTransfer(req, 'CANCELLED')));

// --- bookings: available -> reserved; release puts them back so they can be sold ---
r.get('/reservations', async (req, res) => {
  const f = { status: req.query.status || 'ACTIVE' };
  if (req.query.shop) f.shop = parse(shopCode, req.query.shop);
  if (req.query.productId) f.productId = parse(oid, req.query.productId);
  res.json(await paged(Reservation, f, req.query, ['createdAt', 'name'], ['createdAt', -1], (q) => q.populate('customerId', 'name phone').populate('createdBy', 'name')));
});

r.post('/reservations', async (req, res) => {
  const body = parse(z.object({
    productId: oid, shop: shopCode, qty: z.number().int().min(1), customerId: oid.nullish(), customerName: text, note: text,
  }), req.body);
  const out = await tx(async (session) => {
    let customerName = body.customerName;
    if (body.customerId) {
      const c = await Customer.findById(body.customerId).session(session).lean();
      if (!c) fail(400, 'Customer not found');
      customerName = c.name;
    }
    if (!customerName) fail(400, 'Choose a customer or type a name');
    const [b] = await Reservation.create([{ ...body, customerName, createdBy: req.user._id }], { session });
    const p = await moveStock({
      productId: body.productId, shop: body.shop, type: 'RESERVE', change: { available: -body.qty, reserved: body.qty },
      referenceType: 'Reservation', referenceId: b._id, reason: `Booked for ${customerName}`, userId: req.user._id,
    }, session);
    b.sku = p.sku; b.name = p.name;
    return b.save({ session });
  });
  res.status(201).json(out);
});

r.post('/reservations/:id/release', async (req, res) => {
  parse(oid, req.params.id);
  const out = await tx(async (session) => {
    const b = await Reservation.findOneAndUpdate({ _id: req.params.id, status: 'ACTIVE' }, { status: 'RELEASED', releasedAt: new Date() }, { new: true, session });
    if (!b) fail(409, 'Booking already released');
    await moveStock({
      productId: b.productId, shop: b.shop, type: 'RELEASE', change: { reserved: -b.qty, available: b.qty },
      referenceType: 'Reservation', referenceId: b._id, reason: `Booking released (${b.customerName})`, userId: req.user._id,
    }, session);
    return b;
  });
  res.json(out);
});

// --- damage register ---
const damageFilter = (q) => {
  const f = {};
  if (q.status) f.status = String(q.status);
  if (q.shop) f.shop = parse(shopCode, q.shop);
  if (q.productId) f.productId = parse(oid, q.productId);
  if (q.from || q.to) f.date = dateRange(q);
  if (q.q) f.$or = [{ sku: searchRx(q.q) }, { name: searchRx(q.q) }, { reason: searchRx(q.q) }, { responsible: searchRx(q.q) }];
  return f;
};
const STATUS_LABEL = { PENDING: 'Pending', REPAIRED: 'Repaired', RETURNED: 'Returned to supplier', WRITTEN_OFF: 'Written off' };

r.get('/damages', async (req, res) => {
  const f = damageFilter(req.query);
  if (req.query.format === 'xlsx') {
    const rows = await Damage.find(f).sort({ date: -1 }).lean();
    return sendXlsx(res, 'damage-register.xlsx', rows.map((d) => ({
      ...d, date: new Date(d.date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }), shop: shopName(d.shop),
      status: STATUS_LABEL[d.status], loss: d.unitCost * d.qty,
    })), [
      { key: 'date', label: 'Date' }, { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Product', width: 28 }, { key: 'shop', label: 'Shop', width: 22 },
      { key: 'qty', label: 'Qty' }, { key: 'reason', label: 'Reason', width: 30 }, { key: 'unitCost', label: 'Purchase cost', money: true },
      { key: 'loss', label: 'Total cost', money: true }, { key: 'responsible', label: 'Responsible', width: 18 },
      { key: 'status', label: 'Outcome', width: 20 }, { key: 'resolvedNote', label: 'Note', width: 24 },
    ], 'Damage register');
  }
  const page = await paged(Damage, f, req.query, ['date', 'sku', 'qty', 'status'], ['date', -1], (q) => q.populate('createdBy', 'name'));
  res.json(page);
});

r.post('/damages', async (req, res) => {
  const body = parse(z.object({
    productId: oid, shop: shopCode, qty: z.number().int().min(1), reason, responsible: text, date: z.coerce.date().optional(),
  }), req.body);
  const out = await tx((session) => recordDamage({ ...body, change: { available: -body.qty, damaged: body.qty }, userId: req.user._id }, session));
  res.status(201).json(out);
});

// Outcome of a damaged lot: repaired pieces go back on sale; returned/written-off leave stock.
r.post('/damages/:id/resolve', async (req, res) => {
  parse(oid, req.params.id);
  const body = parse(z.object({ status: z.enum(DAMAGE_OUTCOMES), note: text, qty: z.number().int().min(1).optional() }), req.body);
  const out = await tx(async (session) => {
    let d = await Damage.findOne({ _id: req.params.id, status: 'PENDING' }).session(session);
    if (!d) fail(409, 'Already resolved');
    const qty = body.qty ?? d.qty;
    if (qty > d.qty) fail(400, `Only ${d.qty} pieces in this entry`);
    const outcome = { status: body.status, resolvedNote: body.note, resolvedAt: new Date() };
    if (qty < d.qty) {
      // Part of the lot: the rest stays pending, the decided pieces get their own row.
      d.qty -= qty;
      await d.save({ session });
      const { _id, createdAt, updatedAt, ...rest } = d.toObject();
      [d] = await Damage.create([{ ...rest, qty, ...outcome }], { session });
    } else {
      Object.assign(d, outcome);
      await d.save({ session });
    }
    const change = body.status === 'REPAIRED' ? { damaged: -qty, available: qty } : { damaged: -qty };
    await moveStock({
      productId: d.productId, shop: d.shop, type: `DAMAGE_${body.status}`, change,
      referenceType: 'Damage', referenceId: d._id, reason: `${STATUS_LABEL[body.status]}${body.note ? `: ${body.note}` : ''}`, userId: req.user._id,
    }, session);
    return d;
  });
  res.json(out);
});
