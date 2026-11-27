import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Customer, Supplier, Sale, Purchase, Payment } from '../models.js';
import { fail, parse, oid, money, text, searchRx, requireAdmin, isAdmin, pageArray } from '../lib.js';

const BILLED_STATUSES = ['IN_TRANSIT', 'PARTIAL', 'RECEIVED']; // supplier invoice counts once goods are dispatched
const returnedValue = { $sum: { $map: { input: '$items', as: 'i', in: { $multiply: ['$$i.returnedQty', '$$i.finalPrice'] } } } };

/** Map of partyId -> { charged, paid }. Balances are always derived, never stored. */
export async function partyTotals(partyType, ids) {
  const idFilter = ids ? { $in: ids.map((i) => new mongoose.Types.ObjectId(String(i))) } : { $ne: null };
  const charged = partyType === 'CUSTOMER'
    ? await Sale.aggregate([
      { $match: { paymentMethod: 'UDHAAR', status: 'COMPLETED', customerId: idFilter } },
      { $group: { _id: '$customerId', total: { $sum: { $subtract: ['$totalAmount', returnedValue] } } } },
    ])
    : await Purchase.aggregate([
      { $match: { status: { $in: BILLED_STATUSES }, supplierId: idFilter } },
      { $group: { _id: '$supplierId', total: { $sum: '$totalAmount' } } },
    ]);
  const paid = await Payment.aggregate([
    { $match: { partyType, partyId: idFilter } },
    { $group: { _id: '$partyId', total: { $sum: '$amount' } } },
  ]);
  const out = new Map();
  const get = (id) => out.get(String(id)) || out.set(String(id), { charged: 0, paid: 0 }).get(String(id));
  for (const c of charged) get(c._id).charged = c.total;
  for (const p of paid) get(p._id).paid = p.total;
  return out;
}

export async function withBalances(partyType, parties) {
  const totals = await partyTotals(partyType, parties.map((p) => p._id));
  return parties.map((p) => {
    const t = totals.get(String(p._id)) || { charged: 0, paid: 0 };
    return { ...p, charged: t.charged, paid: t.paid, balance: p.openingBalance + t.charged - t.paid };
  });
}

async function ledger(partyType, party) {
  const rows = [{ date: party.createdAt, type: 'OPENING', ref: 'Opening balance', amount: party.openingBalance }];
  if (partyType === 'CUSTOMER') {
    const sales = await Sale.find({ customerId: party._id, paymentMethod: 'UDHAAR', status: 'COMPLETED' }).lean();
    for (const s of sales) {
      const ret = s.items.reduce((a, i) => a + i.returnedQty * i.finalPrice, 0);
      rows.push({ date: s.saleDate, type: 'SALE', ref: s.invoiceNumber, refId: s._id, amount: s.totalAmount - ret, note: ret ? `incl. return −${ret / 100}` : '' });
    }
  } else {
    const purchases = await Purchase.find({ supplierId: party._id, status: { $in: BILLED_STATUSES } }).lean();
    for (const p of purchases) rows.push({ date: p.purchaseDate, type: 'PURCHASE', ref: p.purchaseNumber, refId: p._id, amount: p.totalAmount, note: p.parcelNumber ? `Parcel ${p.parcelNumber}` : '' });
  }
  const payments = await Payment.find({ partyType, partyId: party._id }).populate('createdBy', 'name').lean();
  for (const p of payments) rows.push({ date: p.date, type: 'PAYMENT', ref: p.method, refId: p._id, amount: -p.amount, note: p.note });
  const [opening, ...rest] = rows;
  rest.sort((a, b) => new Date(a.date) - new Date(b.date));
  rows.splice(0, rows.length, opening, ...rest); // opening balance always first
  let running = 0;
  rows.forEach((row, i) => { row.seq = i; row.balance = running += row.amount; }); // seq = chronological position
  return rows;
}

const partyIn = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(20).optional().default(''),
  city: text,
  address: text,
  notes: text,
  openingBalance: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

function partyRouter(Model, partyType) {
  const r = Router();
  const isCustomer = partyType === 'CUSTOMER';
  // The sales operator may search and quick-add customers for Udhaar; everything else is admin.
  const operatorOk = isCustomer ? (_req, _res, next) => next() : requireAdmin;

  r.get('/', operatorOk, async (req, res) => {
    const f = req.query.archived === '1' && isAdmin(req) ? {} : { isActive: true };
    if (req.query.q) f.$or = [{ name: searchRx(req.query.q) }, { phone: searchRx(req.query.q) }];
    const list = await Model.find(f).sort({ name: 1 }).limit(1000).lean();
    if (!isAdmin(req)) return res.json(list.map(({ _id, name, phone }) => ({ _id, name, phone })));
    const rows = await withBalances(partyType, list);
    // ponytail: balances are computed, so sorting/paging happens in memory; fine for a few thousand parties.
    if (req.query.page) {
      const outstanding = rows.reduce((s, p) => s + Math.max(0, p.balance), 0); // across every page
      return res.json({ ...pageArray(rows, req.query, ['name', 'phone', 'city', 'balance'], ['name', 1]), summary: { outstanding } });
    }
    res.json(rows);
  });

  r.post('/', operatorOk, async (req, res) => {
    const data = parse(partyIn, req.body);
    if (!isAdmin(req)) data.openingBalance = 0;
    const party = await Model.create(data);
    res.status(201).json(party);
  });

  // Operator may look up one customer's udhaar/advance at the counter.
  r.get('/:id', operatorOk, async (req, res) => {
    parse(oid, req.params.id);
    const party = await Model.findById(req.params.id).lean();
    if (!party) fail(404, 'Not found');
    const [withBal] = await withBalances(partyType, [party]);
    if (!isAdmin(req)) return res.json({ _id: withBal._id, name: withBal.name, phone: withBal.phone, balance: withBal.balance });
    res.json(withBal);
  });

  // Running balances need the full history, so it is computed in full and then paged (newest first by default).
  r.get('/:id/ledger', requireAdmin, async (req, res) => {
    parse(oid, req.params.id);
    const party = await Model.findById(req.params.id).lean();
    if (!party) fail(404, 'Not found');
    res.json(pageArray(await ledger(partyType, party), req.query, ['seq', 'amount'], ['seq', -1]));
  });

  r.patch('/:id', requireAdmin, async (req, res) => {
    parse(oid, req.params.id);
    const party = await Model.findByIdAndUpdate(req.params.id, parse(partyIn.partial(), req.body), { new: true, runValidators: true });
    if (!party) fail(404, 'Not found');
    res.json(party);
  });

  // Operator may take a customer's udhaar payment or advance at the counter (cash/UPI, dated now).
  r.post('/:id/payments', operatorOk, async (req, res) => {
    parse(oid, req.params.id);
    const admin = isAdmin(req);
    const body = parse(z.object({
      amount: money.min(1, 'amount must be more than 0'),
      method: admin ? z.enum(['CASH', 'UPI', 'BANK', 'CREDIT_NOTE']) : z.enum(['CASH', 'UPI']),
      date: z.coerce.date().optional(),
      note: text,
    }), req.body);
    if (!admin) delete body.date;
    if (!(await Model.exists({ _id: req.params.id }))) fail(404, 'Not found');
    const payment = await Payment.create({
      ...body,
      date: body.date || new Date(),
      direction: isCustomer ? 'IN' : 'OUT',
      partyType,
      partyId: req.params.id,
      createdBy: req.user._id,
    });
    res.status(201).json(payment);
  });

  return r;
}

export const customers = partyRouter(Customer, 'CUSTOMER');
export const suppliers = partyRouter(Supplier, 'SUPPLIER');
