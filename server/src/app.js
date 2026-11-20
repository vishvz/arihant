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

const here = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(here, '../uploads');
const CLIENT_DIST = path.resolve(here, '../../client/dist');

// Only raster images and PDFs; SVG is excluded because it can carry scripts.
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + EXT[file.mimetype]),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Only JPG, PNG, WebP or PDF files'))),
});

export function createApp() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'], upgradeInsecureRequests: null } },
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
  // ponytail: uploaded files are served publicly under unguessable names; add auth if invoices become sensitive.
  api.post('/uploads', requireAdmin, upload.single('file'), (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file');
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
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
