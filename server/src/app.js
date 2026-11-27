import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorHandler, requireAuth, requireAdmin, HttpError } from './lib.js';
import { auth, users } from './routes/auth.js';
import products from './routes/products.js';
import purchases from './routes/purchases.js';
import sales from './routes/sales.js';
import reports from './routes/reports.js';
import { customers, suppliers } from './routes/parties.js';
import stock from './routes/stock.js';
import expenses from './routes/expenses.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(here, '../uploads');
const CLIENT_DIST = path.resolve(here, '../../client/dist');

// Only raster images and PDFs; SVG is excluded because it can carry scripts.
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

// Photos go to Cloudinary when CLOUDINARY_URL is set (cloudinary://<api_key>:<api_secret>@<cloud_name>),
// otherwise to the server's disk (local development, tests).
function cloudinaryConfig() {
  if (!process.env.CLOUDINARY_URL) return null;
  const u = new URL(process.env.CLOUDINARY_URL);
  return { key: decodeURIComponent(u.username), secret: decodeURIComponent(u.password), cloud: u.hostname };
}

// Signed upload through Cloudinary's REST API (no SDK needed).
async function uploadToCloudinary(file, { key, secret, cloud }) {
  const params = { folder: 'arihant', timestamp: Math.floor(Date.now() / 1000) };
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&') + secret;
  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mimetype }), `upload${EXT[file.mimetype]}`);
  for (const [k, v] of Object.entries(params)) form.append(k, String(v));
  form.append('api_key', key);
  form.append('signature', crypto.createHash('sha1').update(toSign).digest('hex'));
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/auto/upload`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, `Photo upload failed: ${data.error?.message || `Cloudinary returned ${res.status}`}`);
  return data.secure_url;
}

function makeUpload(cloud) {
  return multer({
    storage: cloud ? multer.memoryStorage() : multer.diskStorage({
      destination: UPLOAD_DIR,
      filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + EXT[file.mimetype]),
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Only JPG, PNG, WebP or PDF files'))),
  });
}

export function createApp() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const cloud = cloudinaryConfig();
  const upload = makeUpload(cloud);
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'], upgradeInsecureRequests: null } },
    strictTransportSecurity: false, // set by the HTTPS proxy in production; breaks plain-HTTP LAN testing
  }));
  app.use(express.json({ limit: '3mb' }));
  app.use(cookieParser());

  const api = Router();
  api.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use('/auth', auth);
  api.use(requireAuth);
  api.use('/products', products);
  api.use('/sales', sales);
  api.use('/customers', customers);
  api.use('/suppliers', suppliers);
  api.use('/users', users);
  api.use('/purchases', requireAdmin, purchases);
  api.use('/reports', requireAdmin, reports);
  api.use('/stock', requireAdmin, stock);
  api.use('/expenses', requireAdmin, expenses);
  // ponytail: uploaded files are public under unguessable names/URLs; add signed delivery if invoices become sensitive.
  api.post('/uploads', requireAdmin, upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file');
    const url = cloud ? await uploadToCloudinary(req.file, cloud) : `/uploads/${req.file.filename}`;
    res.status(201).json({ url });
  });
  api.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  app.use('/api/v1', api);
  app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));
  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
