import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { Product, StockMovement, BUCKETS } from '../models.js';
import { fail, parse, oid, money, text, searchRx, requireAdmin, isAdmin, tx, moveStock, readXlsx, sendXlsx, paged, pageParams, shopCode, bucketExpr, lowExpr } from '../lib.js';

const r = Router();
export default r;

const productFields = {
  sku: z.string().trim().min(1).max(40).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(1).max(200),
  categories: z.array(z.string().trim().min(1).max(60)).min(1, 'choose at least one category').max(10).default(['Saree']),
  subcategory: text,
  brand: text,
  workType: text,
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
const createIn = z.object({ ...productFields, openingQty: z.number().int().min(0).default(0), openingShop: shopCode.default('S1') });
const updateIn = z.object(productFields).partial();
const SALES_HIDDEN = '-purchasePrice -priceHistory';

r.get('/', async (req, res) => {
  const admin = isAdmin(req);
  const f = {};
  if (!(admin && req.query.archived === '1')) f.isActive = true;
  const shop = req.query.shop ? parse(shopCode, req.query.shop) : null;
  if (req.query.q) {
    const rx = searchRx(req.query.q);
    f.$or = ['sku', 'name', 'categories', 'subcategory', 'brand', 'workType', 'colour', 'fabric', 'design', 'groupName'].map((k) => ({ [k]: rx }));
  }
  if (req.query.category) f.categories = String(req.query.category);
  const exprs = [];
  if (req.query.lowStock === '1') exprs.push(lowExpr(shop));
  if (req.query.inStock === '1') exprs.push({ $gt: [bucketExpr('available', shop), 0] });
  if (exprs.length) f.$expr = exprs.length === 1 ? exprs[0] : { $and: exprs };
  const hidden = admin ? ['_sort'] : ['_sort', 'purchasePrice', 'priceHistory'];
  // Quick Sale feed: in-stock first, then most recently changed. Paged for infinite scroll.
  if (req.query.page && req.query.sort === 'recent') {
    const p = pageParams(req.query, ['recent'], ['recent', -1]);
    const [out] = await Product.aggregate([
      { $match: f },
      { $set: { _sort: { $gt: [bucketExpr('available', shop), 0] } } },
      { $facet: {
        items: [{ $sort: { _sort: -1, updatedAt: -1, _id: -1 } }, { $skip: p.skip }, { $limit: p.pageSize }, { $unset: hidden }],
        total: [{ $count: 'n' }],
      } },
    ]);
    return res.json({ items: out.items, total: out.total[0]?.n || 0, page: p.page, pageSize: p.pageSize });
  }
  // Stock columns sort by the chosen shop's bucket, or both shops added up.
  if (req.query.page && BUCKETS.includes(req.query.sort)) {
    const p = pageParams(req.query, BUCKETS, ['available', -1]);
    const [out] = await Product.aggregate([
      { $match: f },
      { $set: { _sort: bucketExpr(p.key, shop) } },
      { $facet: {
        items: [{ $sort: { _sort: p.dir, name: 1, _id: 1 } }, { $skip: p.skip }, { $limit: p.pageSize }, { $unset: hidden }],
        total: [{ $count: 'n' }],
      } },
    ]);
    return res.json({ items: out.items, total: out.total[0]?.n || 0, page: p.page, pageSize: p.pageSize });
  }
  if (req.query.page) {
    const sortable = ['name', 'sku', 'categories', 'sellingPrice', 'updatedAt'];
    return res.json(await paged(Product, f, req.query, sortable, ['name', 1], (q) => (admin ? q : q.select(SALES_HIDDEN))));
  }
  // Unpaged form (pickers): capped list.
  const limit = Math.min(Number(req.query.limit) || 1000, 1000);
  const sort = req.query.sort === 'name' ? { name: 1 } : { updatedAt: -1 };
  const q = Product.find(f).sort(sort).limit(limit).lean();
  if (!admin) q.select(SALES_HIDDEN);
  res.json(await q);
});

// Suggestions for the product form's pick lists.
r.get('/options', async (_req, res) => {
  const [categories, subcategories, brands, workTypes] = await Promise.all(['categories', 'subcategory', 'brand', 'workType'].map((k) => Product.distinct(k)));
  const merge = (defaults, found) => [...new Set([...defaults, ...found.filter(Boolean)])];
  res.json({
    categories: merge(['Saree', 'Blouse', 'Choli', 'Lehenga', 'Dress Material'], categories),
    subcategories: merge([], subcategories),
    brands: merge([], brands),
    workTypes: merge(['Plain', 'Embroidered', 'Mirror work', 'Zari', 'Printed', 'Sequins'], workTypes),
  });
});

const IMPORT_COLS = [
  { key: 'sku', label: 'SKU', width: 14 }, { key: 'name', label: 'Name', width: 28 }, { key: 'categories', label: 'Categories', width: 20 },
  { key: 'subcategory', label: 'Subcategory', width: 16 }, { key: 'brand', label: 'Brand', width: 16 }, { key: 'workType', label: 'Work Type', width: 16 },
  { key: 'fabric', label: 'Fabric' }, { key: 'colour', label: 'Colour' }, { key: 'design', label: 'Design', width: 16 },
  { key: 'groupName', label: 'Group Name', width: 18 }, { key: 'size', label: 'Size', width: 8 }, { key: 'trackingMode', label: 'Tracking Mode', width: 16 },
  { key: 'purchasePrice', label: 'Purchase Price' }, { key: 'sellingPrice', label: 'Selling Price' },
  { key: 'lowStockThreshold', label: 'Low Stock Threshold', width: 20 }, { key: 'openingQty', label: 'Opening Qty' }, { key: 'shop', label: 'Shop', width: 8 },
];

r.get('/import-template', requireAdmin, async (_req, res) => {
  await sendXlsx(res, 'products-template.xlsx', [
    { sku: 'SAR101', name: 'Red Banarasi Saree', categories: 'Saree, Wedding', subcategory: 'Banarasi', brand: 'Arihant', workType: 'Zari', fabric: 'Silk', colour: 'Red', design: 'Zari border', trackingMode: 'QUANTITY', purchasePrice: 1200, sellingPrice: 2500, lowStockThreshold: 2, openingQty: 10, shop: 'S1' },
    { sku: 'BLS101-M', name: 'Designer Blouse M', categories: 'Blouse', workType: 'Embroidered', fabric: 'Silk', colour: 'Green', groupName: 'Designer Blouse', size: 'M', trackingMode: 'QUANTITY', purchasePrice: 350, sellingPrice: 800, lowStockThreshold: 2, openingQty: 6, shop: 'S2' },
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
  const f = { productId: req.params.id };
  if (req.query.shop) f.shop = parse(shopCode, req.query.shop);
  res.json(await paged(StockMovement, f, req.query, ['createdAt'], ['createdAt', -1], (q) => q.populate('createdBy', 'name')));
});

const opening = (p, shop, qty, userId, session) => moveStock({ productId: p._id, shop, type: 'OPENING', change: { available: qty }, reason: 'Opening stock', userId }, session);

r.post('/', requireAdmin, async (req, res) => {
  const { openingQty, openingShop, ...data } = parse(createIn, req.body);
  const product = await tx(async (session) => {
    const [p] = await Product.create([data], { session });
    return openingQty > 0 ? opening(p, openingShop, openingQty, req.user._id, session) : p;
  });
  res.status(201).json(product);
});

const skuPart = (s) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8);

// One form, many variants: every colour x size becomes its own SKU sharing a group name,
// so each variant keeps its own stock in each shop.
r.post('/variants', requireAdmin, async (req, res) => {
  const { sku: _sku, ...fields } = productFields;
  const body = parse(z.object({
    ...fields,
    baseSku: z.string().trim().min(1).max(30).transform((s) => s.toUpperCase()),
    openingShop: shopCode.default('S1'),
    variants: z.array(z.object({
      colour: z.string().trim().max(40).default(''),
      size: z.string().trim().max(20).default(''),
      openingQty: z.number().int().min(0).default(0),
    })).min(2, 'add at least two variants').max(100),
  }), req.body);
  const { baseSku, openingShop, variants, ...base } = body;
  const docs = variants.map((v) => ({
    ...base,
    sku: [baseSku, v.colour && skuPart(v.colour), v.size && skuPart(v.size)].filter(Boolean).join('-'),
    name: [base.name, v.colour, v.size].filter(Boolean).join(' '),
    colour: v.colour || base.colour,
    size: v.size || base.size,
    groupName: base.groupName || base.name,
    openingQty: v.openingQty,
  }));
  if (new Set(docs.map((d) => d.sku)).size !== docs.length) fail(400, 'Two variants would get the same SKU; use different colour/size names');
  const created = await tx(async (session) => {
    const out = [];
    for (const { openingQty, ...d } of docs) {
      const [p] = await Product.create([d], { session });
      out.push(openingQty > 0 ? await opening(p, openingShop, openingQty, req.user._id, session) : p);
    }
    return out;
  });
  res.status(201).json(created);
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
  shop: shopCode,
  mode: z.enum(['COUNT', 'CHANGE']),
  qty: z.number().int(),
  reason: z.string().trim().min(3, 'give a reason').max(300),
});

// Weekly count of the available bucket. Damage, bookings and transfers have their own screens.
// Never overwrites stock silently: every change is a movement with a reason.
r.post('/:id/adjust', requireAdmin, async (req, res) => {
  parse(oid, req.params.id);
  const { shop, mode, qty, reason } = parse(adjustIn, req.body);
  if (mode === 'COUNT' && qty < 0) fail(400, 'Quantity cannot be negative');
  const product = await tx(async (session) => {
    const p = await Product.findById(req.params.id).session(session).lean();
    if (!p) fail(404, 'Product not found');
    const available = mode === 'COUNT' ? qty - (p.stock?.[shop]?.available || 0) : qty;
    if (!available) fail(400, 'Nothing to change');
    return moveStock({ productId: p._id, shop, type: 'ADJUSTMENT', change: { available }, referenceType: 'Adjustment', reason, userId: req.user._id }, session);
  });
  res.json(product);
});

const toPaise = (v) => (v === undefined || v === '' ? 0 : Math.round(Number(v) * 100));
const toInt = (v) => (v === undefined || v === '' ? undefined : Number(v));
const toList = (v) => (v ? String(v).split(',').map((c) => c.trim()).filter(Boolean) : undefined);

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
      categories: toList(row.categories || row.category),
      subcategory: row.subcategory,
      brand: row.brand,
      workType: row.worktype,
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
      openingShop: (row.shop || 'S1').toUpperCase(),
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
    const created = await Product.insertMany(docs.map(({ openingQty, openingShop, ...d }) => ({ ...d, stock: { [openingShop]: { available: openingQty } } })), { session });
    const movements = created
      .map((p, i) => ({ productId: p._id, shop: docs[i].openingShop, type: 'OPENING', change: { available: docs[i].openingQty }, reason: 'Opening stock (Excel import)', createdBy: req.user._id }))
      .filter((m) => m.change.available > 0);
    if (movements.length) await StockMovement.insertMany(movements, { session });
    return created.length;
  });
  res.status(201).json({ imported: count });
});
