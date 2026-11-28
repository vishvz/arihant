import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { User, Product, StockMovement, Counter, Damage, SHOPS, SHOP_CODES, BUCKETS } from './models.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    fail(400, `${i.path.join('.') || 'input'}: ${i.message}`);
  }
  return r.data;
}

export const oid = z.string().regex(/^[a-f\d]{24}$/i, 'invalid id');
export const money = z.number().int().min(0);
export const text = z.string().trim().max(500).optional().default('');
export const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const searchRx = (q) => new RegExp(escapeRx(String(q).trim()), 'i');

export function errorHandler(err, req, res, _next) {
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || err.keyPattern || {}).join(', ') || 'value';
    return res.status(409).json({ error: `Duplicate ${field}` });
  }
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: err.message });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File too large (max 8 MB)' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.message });
}

// --- auth ---
export async function requireAuth(req, _res, next) {
  const token = req.cookies?.token;
  if (!token) fail(401, 'Please log in');
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); } catch { fail(401, 'Session expired, please log in'); }
  const user = await User.findById(payload.sub).select('-passwordHash').lean();
  if (!user || !user.isActive) fail(401, 'Account disabled');
  req.user = user;
  next();
}
export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'ADMIN') fail(403, 'Admin only');
  next();
}
export const isAdmin = (req) => req.user?.role === 'ADMIN';

// --- db ---
// Database name comes from the URI path, e.g. mongodb+srv://user:pass@host/arihant
export const dbNameFromUri = (uri) => new URL(uri).pathname.replace(/^\//, '');

export async function connectDb(uri = process.env.MONGODB_URI) {
  if (!dbNameFromUri(uri)) throw new Error('MONGODB_URI must include the database name, e.g. ...mongodb.net/arihant');
  await mongoose.connect(uri);
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).init()));
}

// Runs fn inside a MongoDB transaction; retried automatically on transient conflicts.
export async function tx(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

// Gap-free sequence: increment is rolled back if the surrounding transaction aborts.
export async function nextNumber(name, prefix, session) {
  const c = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, new: true, session });
  return `${prefix}-${String(c.seq).padStart(4, '0')}`;
}

export const shopCode = z.enum(SHOP_CODES);
export const shopName = (code) => SHOPS.find((s) => s.code === code)?.name || code;

// Aggregation expressions over the cached stock buckets. shop = null means both shops added up.
export const bucketExpr = (b, shop) => (shop
  ? { $ifNull: [`$stock.${shop}.${b}`, 0] }
  : { $add: SHOP_CODES.map((c) => ({ $ifNull: [`$stock.${c}.${b}`, 0] })) });
// Low = at or below the alert level, but only where the product is actually stocked
// (has ever had a piece in any bucket there). Sarees never kept at the Choli shop are not "out".
export const lowExpr = (shop) => ({ $and: [
  { $lte: [bucketExpr('available', shop), '$lowStockThreshold'] },
  { $gt: [{ $add: BUCKETS.map((b) => bucketExpr(b, shop)) }, 0] },
] });
const BUCKET_LABEL = { available: 'available', reserved: 'reserved', damaged: 'damaged', inTransit: 'in transit', sold: 'sold' };

/**
 * The only way stock changes. `change` holds per-bucket deltas for one shop, e.g. a sale is
 * { available: -1, sold: 1 }. Atomically guards every bucket against going negative and
 * writes the ledger row in the same transaction.
 */
export async function moveStock({ productId, shop, type, change, referenceType, referenceId, reason, userId, requireActive = false }, session) {
  if (!SHOP_CODES.includes(shop)) fail(400, 'Choose a shop');
  const delta = Object.fromEntries(BUCKETS.map((b) => [b, change[b] || 0]).filter(([, v]) => v));
  const cond = { _id: productId };
  const inc = {};
  for (const [b, v] of Object.entries(delta)) {
    inc[`stock.${shop}.${b}`] = v;
    if (v < 0) cond[`stock.${shop}.${b}`] = { $gte: -v };
  }
  if (requireActive) cond.isActive = true;
  const product = await Product.findOneAndUpdate(cond, { $inc: inc }, { new: true, session });
  if (!product) {
    const p = await Product.findById(productId).session(session).lean();
    if (!p) fail(404, 'Product not found');
    if (requireActive && !p.isActive) fail(409, `${p.name} (${p.sku}) is archived`);
    const [b, v] = Object.entries(delta).find(([k, n]) => n < 0 && (p.stock?.[shop]?.[k] || 0) < -n);
    const have = p.stock?.[shop]?.[b] || 0;
    fail(409, `Not enough stock for ${p.name} (${p.sku}) in ${shopName(shop)}: only ${have} ${BUCKET_LABEL[b]}, need ${-v}`);
  }
  await StockMovement.create([{ productId, shop, type, change: delta, referenceType, referenceId, reason, createdBy: userId }], { session });
  return product;
}

// Moves pieces into the damaged bucket and opens a Damage register row for them.
export async function recordDamage({ productId, shop, qty, change, type = 'DAMAGE', source = 'MANUAL', reason, responsible = '', referenceType, referenceId, userId, date, unitCost }, session) {
  const p = await moveStock({ productId, shop, type, change, referenceType, referenceId, reason, userId }, session);
  await Damage.create([{
    productId, sku: p.sku, name: p.name, shop, qty, reason, responsible, source, referenceId,
    unitCost: unitCost ?? p.purchasePrice, date: date || new Date(), createdBy: userId,
  }], { session });
  return p;
}

// --- pagination + sorting ---
// ?page=1&pageSize=25&sort=name&dir=asc. Unknown sort keys fall back to the default.
export function pageParams(q, sortable, [defaultKey, defaultDir]) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(q.pageSize, 10) || 25));
  const key = sortable.includes(q.sort) ? q.sort : defaultKey;
  const dir = q.dir === 'asc' ? 1 : q.dir === 'desc' ? -1 : defaultDir;
  return { page, pageSize, skip: (page - 1) * pageSize, key, dir };
}

// Runs one page of a query plus a count. `shape` can add select/populate to the query.
export async function paged(Model, filter, q, sortable, defaultSort, shape = (query) => query) {
  const p = pageParams(q, sortable, defaultSort);
  const query = shape(Model.find(filter))
    .sort({ [p.key]: p.dir, _id: p.dir })
    .collation({ locale: 'en', strength: 2 }) // case-insensitive text sort
    .skip(p.skip).limit(p.pageSize).lean();
  const [items, total] = await Promise.all([query, Model.countDocuments(filter)]);
  return { items, total, page: p.page, pageSize: p.pageSize };
}

// Same response shape for lists that must be sorted in memory (e.g. computed balances).
export function pageArray(rows, q, sortable, defaultSort) {
  const p = pageParams(q, sortable, defaultSort);
  const cmp = (a, b) => {
    const x = a[p.key] ?? ''; const y = b[p.key] ?? '';
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { sensitivity: 'base' })) * p.dir;
  };
  return { items: [...rows].sort(cmp).slice(p.skip, p.skip + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize };
}

// --- reports helpers ---
export function dateRange(q) {
  const from = q.from ? new Date(q.from) : new Date(0);
  const to = q.to ? new Date(q.to) : new Date(Date.now() + 864e5);
  if (Number.isNaN(+from) || Number.isNaN(+to)) fail(400, 'Bad date range');
  return { $gte: from, $lt: to };
}

// --- Excel ---
export async function buildXlsx(sheetName, rows, cols) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.label, key: c.key, width: c.width || Math.max(12, c.label.length + 4) }));
  for (const r of rows) {
    ws.addRow(Object.fromEntries(cols.map((c) => [c.key, c.money ? (r[c.key] ?? 0) / 100 : (r[c.key] ?? '')])));
  }
  cols.forEach((c, i) => { if (c.money) ws.getColumn(i + 1).numFmt = '₹#,##0.00'; });
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B5C44' } };
  return wb.xlsx.writeBuffer();
}

export async function sendXlsx(res, filename, rows, cols, sheetName = 'Sheet1') {
  const buf = await buildXlsx(sheetName, rows, cols);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(Buffer.from(buf));
}

// First worksheet -> array of { normalisedHeader: stringValue }.
export async function readXlsx(buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { fail(400, 'Could not read the file. Save it as Excel (.xlsx) and try again.'); }
  const ws = wb.worksheets[0];
  if (!ws) fail(400, 'The Excel file has no sheets');
  const text = (v) => {
    if (v == null) return '';
    if (typeof v === 'object') {
      if ('result' in v) return text(v.result);
      if ('text' in v) return String(v.text);
      if (v.richText) return v.richText.map((t) => t.text).join('');
      if (v instanceof Date) return v.toISOString();
    }
    return String(v).trim();
  };
  const headers = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => { headers[col] = text(cell.value).toLowerCase().replace(/[\s_]/g, ''); });
  const rows = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const obj = {};
    row.eachCell({ includeEmpty: true }, (cell, col) => { if (headers[col]) obj[headers[col]] = text(cell.value); });
    if (Object.values(obj).some((v) => v !== '')) rows.push({ line: n, ...obj });
  });
  return rows;
}
