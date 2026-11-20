import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { Product, StockMovement } from '../models.js';
import { fail, parse, oid, money, text, searchRx, requireAdmin, isAdmin, tx, moveStock, readXlsx, sendXlsx, paged, pageParams } from '../lib.js';

const r = Router();
export default r;

const productFields = {
  sku: z.string().trim().min(1).max(40).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).default('Saree'),
  fabric: text,
  colour: text,
  design: text,
  groupName: text,
  size: text,
  description: text,
  trackingMode: z.enum(['QUANTITY', 'UNIQUE']).default('QUANTITY'),
  images: z.array(z.string().max(300)).max(10).default([]),
  purchasePrice: money.default(0),
  sellingPrice: money,
  lowStockThreshold: z.number().int().min(0).default(2),
  isActive: z.boolean().default(true),
};
const createIn = z.object({ ...productFields, openingQty: z.number().int().min(0).default(0) });
const updateIn = z.object(productFields).partial();
const SALES_HIDDEN = '-purchasePrice -priceHistory';

r.get('/', async (req, res) => {
  const admin = isAdmin(req);
  const f = {};
  if (!(admin && req.query.archived === '1')) f.isActive = true;
  if (req.query.q) {
    const rx = searchRx(req.query.q);
    f.$or = ['sku', 'name', 'category', 'colour', 'fabric', 'design', 'groupName'].map((k) => ({ [k]: rx }));
  }
  if (req.query.category) f.category = String(req.query.category);
  if (req.query.lowStock === '1') f.$expr = { $lte: ['$stockQty', '$lowStockThreshold'] };
  if (req.query.inStock === '1') f.stockQty = { $gt: 0 };
  // Quick Sale feed: in-stock first, then most recently changed. Paged for infinite scroll.
  if (req.query.page && req.query.sort === 'recent') {
    const p = pageParams(req.query, ['recent'], ['recent', -1]);
    const hidden = admin ? ['_inStock'] : ['_inStock', 'purchasePrice', 'priceHistory'];
    const [r] = await Product.aggregate([
      { $match: f },
      { $set: { _inStock: { $gt: ['$stockQty', 0] } } },
      { $facet: {
        items: [{ $sort: { _inStock: -1, updatedAt: -1, _id: -1 } }, { $skip: p.skip }, { $limit: p.pageSize }, { $unset: hidden }],
        total: [{ $count: 'n' }],
      } },
    ]);
    return res.json({ items: r.items, total: r.total[0]?.n || 0, page: p.page, pageSize: p.pageSize });
  }
  if (req.query.page) {
    const sortable = ['name', 'sku', 'category', 'sellingPrice', 'stockQty', 'damagedQty', 'updatedAt'];
    return res.json(await paged(Product, f, req.query, sortable, ['name', 1], (q) => (admin ? q : q.select(SALES_HIDDEN))));
  }
  // Unpaged form (Quick Sale grid, pickers): capped list.
  const limit = Math.min(Number(req.query.limit) || 1000, 1000);
  const sort = req.query.sort === 'name' ? { name: 1 } : { updatedAt: -1 };
  const q = Product.find(f).sort(sort).limit(limit).lean();
  if (!admin) q.select(SALES_HIDDEN);
  res.json(await q);
});

r.get('/categories', async (_req, res) => {
  const found = await Product.distinct('category');
  res.json([...new Set(['Saree', 'Blouse', 'Dress Material', ...found])]);
});

const IMPORT_COLS = [
  { key: 'sku', label: 'SKU', width: 14 }, { key: 'name', label: 'Name', width: 28 }, { key: 'category', label: 'Category', width: 16 },
  { key: 'fabric', label: 'Fabric' }, { key: 'colour', label: 'Colour' }, { key: 'design', label: 'Design', width: 16 },
  { key: 'groupName', label: 'Group Name', width: 18 }, { key: 'size', label: 'Size', width: 8 }, { key: 'trackingMode', label: 'Tracking Mode', width: 16 },
  { key: 'purchasePrice', label: 'Purchase Price' }, { key: 'sellingPrice', label: 'Selling Price' },
  { key: 'lowStockThreshold', label: 'Low Stock Threshold', width: 20 }, { key: 'openingQty', label: 'Opening Qty' },
];

r.get('/import-template', requireAdmin, async (_req, res) => {
  await sendXlsx(res, 'products-template.xlsx', [
    { sku: 'SAR101', name: 'Red Banarasi Saree', category: 'Saree', fabric: 'Silk', colour: 'Red', design: 'Zari border', trackingMode: 'QUANTITY', purchasePrice: 1200, sellingPrice: 2500, lowStockThreshold: 2, openingQty: 10 },
    { sku: 'BLS101-M', name: 'Designer Blouse M', category: 'Blouse', fabric: 'Silk', colour: 'Green', groupName: 'Designer Blouse', size: 'M', trackingMode: 'QUANTITY', purchasePrice: 350, sellingPrice: 800, lowStockThreshold: 2, openingQty: 6 },
  ], IMPORT_COLS, 'Products');
});

r.get('/:id', async (req, res) => {
  parse(oid, req.params.id);
  const q = Product.findById(req.params.id).lean();
  if (!isAdmin(req)) q.select(SALES_HIDDEN);
  const product = await q;
  if (!product) fail(404, 'Product not found');
  res.json(product);
});

r.get('/:id/movements', requireAdmin, async (req, res) => {
  parse(oid, req.params.id);
  res.json(await paged(StockMovement, { productId: req.params.id }, req.query, ['createdAt'], ['createdAt', -1], (q) => q.populate('createdBy', 'name')));
});

r.post('/', requireAdmin, async (req, res) => {
  const { openingQty, ...data } = parse(createIn, req.body);
  const product = await tx(async (session) => {
    const [p] = await Product.create([data], { session });
    if (openingQty > 0) {
      return moveStock({ productId: p._id, type: 'OPENING', qtyChange: openingQty, reason: 'Opening stock', userId: req.user._id }, session);
    }
    return p;
  });
  res.status(201).json(product);
});

r.patch('/:id', requireAdmin, async (req, res) => {
  parse(oid, req.params.id);
  const data = parse(updateIn, req.body);
  const p = await Product.findById(req.params.id);
  if (!p) fail(404, 'Product not found');
  const priceChanged = (data.purchasePrice !== undefined && data.purchasePrice !== p.purchasePrice)
    || (data.sellingPrice !== undefined && data.sellingPrice !== p.sellingPrice);
  if (priceChanged) p.priceHistory.push({ purchasePrice: p.purchasePrice, sellingPrice: p.sellingPrice, changedAt: new Date(), changedBy: req.user._id });
  Object.assign(p, data);
  await p.save();
  res.json(p);
});

const adjustIn = z.object({
  mode: z.enum(['COUNT', 'CHANGE', 'DAMAGE', 'WRITE_OFF', 'UNDAMAGE']),
  qty: z.number().int(),
  reason: z.string().trim().min(3, 'give a reason').max(300),
});

// Weekly reconciliation and corrections. Never overwrites stock silently: every change is a movement with a reason.
r.post('/:id/adjust', requireAdmin, async (req, res) => {
  parse(oid, req.params.id);
  const { mode, qty, reason } = parse(adjustIn, req.body);
  if (mode !== 'CHANGE' && qty < 0) fail(400, 'Quantity cannot be negative');
  const product = await tx(async (session) => {
    const p = await Product.findById(req.params.id).session(session).lean();
    if (!p) fail(404, 'Product not found');
    const m = {
      COUNT: { type: 'ADJUSTMENT', qtyChange: qty - p.stockQty },
      CHANGE: { type: 'ADJUSTMENT', qtyChange: qty },
      DAMAGE: { type: 'DAMAGE', qtyChange: -qty, damagedChange: qty },
      WRITE_OFF: { type: 'DAMAGE', damagedChange: -qty },
      UNDAMAGE: { type: 'ADJUSTMENT', qtyChange: qty, damagedChange: -qty },
    }[mode];
    if (!m.qtyChange && !m.damagedChange) fail(400, 'Nothing to change');
    return moveStock({ productId: p._id, ...m, referenceType: 'Adjustment', reason, userId: req.user._id }, session);
  });
  res.json(product);
});

const toPaise = (v) => (v === undefined || v === '' ? 0 : Math.round(Number(v) * 100));
const toInt = (v) => (v === undefined || v === '' ? undefined : Number(v));

const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Bulk opening-stock load from Excel. All-or-nothing: any bad row rejects the whole file.
r.post('/import', requireAdmin, importUpload.single('file'), async (req, res) => {
  if (!req.file) fail(400, 'Choose an Excel (.xlsx) file');
  const rows = await readXlsx(req.file.buffer);
  if (!rows.length) fail(400, 'The Excel file has no product rows');
  const errors = [];
  const docs = [];
  const seen = new Set();
  rows.forEach((row) => {
    const { line } = row;
    const parsed = createIn.safeParse({
      sku: row.sku,
      name: row.name,
      category: row.category || undefined,
      fabric: row.fabric,
      colour: row.colour ?? row.color,
      design: row.design,
      groupName: row.groupname,
      size: row.size,
      description: row.description,
      trackingMode: (row.trackingmode || 'QUANTITY').toUpperCase(),
      purchasePrice: toPaise(row.purchaseprice),
      sellingPrice: toPaise(row.sellingprice),
      lowStockThreshold: toInt(row.lowstockthreshold),
      openingQty: toInt(row.openingqty) ?? 0,
    });
    if (!parsed.success) {
      const iss = parsed.error.issues[0];
      errors.push(`Row ${line}: ${iss.path.join('.')}: ${iss.message}`);
      return;
    }
    if (seen.has(parsed.data.sku)) errors.push(`Row ${line}: SKU ${parsed.data.sku} repeated in file`);
    seen.add(parsed.data.sku);
    docs.push(parsed.data);
  });
  const existing = await Product.find({ sku: { $in: [...seen] } }).select('sku').lean();
  for (const e of existing) errors.push(`SKU ${e.sku} already exists`);
  if (errors.length) return res.status(400).json({ error: `${errors.length} problem(s) in the file; nothing imported`, errors: errors.slice(0, 50) });

  const count = await tx(async (session) => {
    const created = await Product.insertMany(docs.map(({ openingQty, ...d }) => ({ ...d, stockQty: openingQty })), { session });
    const movements = created
      .map((p, i) => ({ productId: p._id, type: 'OPENING', qtyChange: docs[i].openingQty, reason: 'Opening stock (Excel import)', createdBy: req.user._id }))
      .filter((m) => m.qtyChange > 0);
    if (movements.length) await StockMovement.insertMany(movements, { session });
    return created.length;
  });
  res.status(201).json({ imported: count });
});
