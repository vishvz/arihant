import { Router } from 'express';
import { z } from 'zod';
import { Expense, EXPENSE_CATEGORIES, SHOP_CODES } from '../models.js';
import { fail, parse, oid, money, text, paged, dateRange, sendXlsx, shopName } from '../lib.js';

const r = Router(); // mounted behind requireAdmin
export default r;

const expenseIn = z.object({
  date: z.coerce.date().optional(),
  shop: z.enum([...SHOP_CODES, 'COMMON']),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: money.min(1, 'amount must be more than 0'),
  method: z.enum(['CASH', 'UPI', 'BANK']).default('CASH'),
  note: text,
});

const filter = (q) => {
  const f = {};
  if (q.from || q.to) f.date = dateRange(q);
  if (q.shop) f.shop = String(q.shop);
  if (q.category) f.category = String(q.category);
  return f;
};

r.get('/', async (req, res) => {
  const f = filter(req.query);
  if (req.query.format === 'xlsx') {
    const rows = await Expense.find(f).sort({ date: -1 }).lean();
    return sendXlsx(res, 'expenses.xlsx', rows.map((e) => ({
      ...e, date: new Date(e.date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }), shop: e.shop === 'COMMON' ? 'Common' : shopName(e.shop),
    })), [
      { key: 'date', label: 'Date' }, { key: 'shop', label: 'Shop', width: 22 }, { key: 'category', label: 'Category', width: 14 },
      { key: 'amount', label: 'Amount', money: true }, { key: 'method', label: 'Paid by' }, { key: 'note', label: 'Note', width: 30 },
    ], 'Expenses');
  }
  const page = await paged(Expense, f, req.query, ['date', 'amount', 'category', 'shop'], ['date', -1], (q) => q.populate('createdBy', 'name'));
  const byCategory = await Expense.aggregate([{ $match: f }, { $group: { _id: '$category', total: { $sum: '$amount' } } }]);
  res.json({ ...page, summary: { total: byCategory.reduce((s, c) => s + c.total, 0), byCategory: Object.fromEntries(byCategory.map((c) => [c._id, c.total])) } });
});

r.post('/', async (req, res) => {
  const data = parse(expenseIn, req.body);
  res.status(201).json(await Expense.create({ ...data, date: data.date || new Date(), createdBy: req.user._id }));
});

// Corrections only; expenses are never deleted so the books stay traceable.
r.patch('/:id', async (req, res) => {
  parse(oid, req.params.id);
  const e = await Expense.findByIdAndUpdate(req.params.id, parse(expenseIn.partial(), req.body), { new: true, runValidators: true });
  if (!e) fail(404, 'Expense not found');
  res.json(e);
});

