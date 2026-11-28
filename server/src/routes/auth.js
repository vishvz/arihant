import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User, SHOPS, SHOP_CODES } from '../models.js';
import { fail, parse, oid, requireAuth, requireAdmin } from '../lib.js';

const publicUser = (u) => ({ _id: u._id, name: u.name, username: u.username, role: u.role, defaultShop: u.defaultShop || null, isActive: u.isActive, shops: SHOPS });
const password = z.string().min(6, 'at least 6 characters').max(100);

export const auth = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});

auth.post('/login', loginLimiter, async (req, res) => {
  const { username, password: pw } = parse(z.object({ username: z.string().trim().min(1), password: z.string().min(1) }), req.body);
  const user = await User.findOne({ username });
  if (!user || !user.isActive || !(await bcrypt.compare(pw, user.passwordHash))) fail(401, 'Wrong username or password');
  const token = jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: '30d' });
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
  res.json(publicUser(user));
});

auth.post('/logout', (_req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

auth.get('/me', requireAuth, (req, res) => res.json(publicUser(req.user)));

auth.post('/password', requireAuth, async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body);
  const user = await User.findById(req.user._id);
  if (!(await bcrypt.compare(body.currentPassword, user.passwordHash))) fail(400, 'Current password is wrong');
  user.passwordHash = await bcrypt.hash(body.newPassword, 10);
  await user.save();
  res.json({ ok: true });
});

export const users = Router();
users.use(requireAdmin);

users.get('/', async (_req, res) => {
  res.json((await User.find().sort({ role: 1, name: 1 }).lean()).map(publicUser));
});

users.post('/', async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(1),
    username: z.string().trim().min(3),
    password,
    role: z.enum(['ADMIN', 'SALES']),
    defaultShop: z.enum(SHOP_CODES).nullish(),
  }), req.body);
  const user = await User.create({ ...body, passwordHash: await bcrypt.hash(body.password, 10) });
  res.status(201).json(publicUser(user));
});

users.patch('/:id', async (req, res) => {
  parse(oid, req.params.id);
  const body = parse(z.object({
    name: z.string().trim().min(1).optional(),
    username: z.string().trim().min(3).optional(),
    role: z.enum(['ADMIN', 'SALES']).optional(),
    defaultShop: z.enum(SHOP_CODES).nullish(),
    isActive: z.boolean().optional(),
    password: password.optional(),
  }), req.body);
  if (String(req.user._id) === req.params.id && (body.isActive === false || body.role === 'SALES')) {
    fail(400, 'You cannot disable or demote your own account');
  }
  const user = await User.findById(req.params.id);
  if (!user) fail(404, 'User not found');
  const { password: pw, ...rest } = body;
  Object.assign(user, rest);
  if (pw) user.passwordHash = await bcrypt.hash(pw, 10);
  await user.save();
  res.json(publicUser(user));
});
