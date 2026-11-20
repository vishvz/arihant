// Usage: npm run backup  -> backups/<timestamp>/{<collection>.json, uploads/}
// No mongodump needed: exports every collection as Extended JSON (keeps ObjectIds and dates exact).
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
const { EJSON } = mongoose.mongo.BSON;
import { UPLOAD_DIR } from '../src/app.js';

const root = path.resolve(import.meta.dirname, '../../backups');
const dir = path.join(root, new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(dir, { recursive: true });

await mongoose.connect(process.env.MONGODB_URI);
const db = mongoose.connection.db;
for (const { name } of await db.listCollections().toArray()) {
  const docs = await db.collection(name).find().toArray();
  fs.writeFileSync(path.join(dir, `${name}.json`), EJSON.stringify(docs, { relaxed: false }));
  console.log(`${name}: ${docs.length}`);
}
await mongoose.disconnect();

if (fs.existsSync(UPLOAD_DIR)) fs.cpSync(UPLOAD_DIR, path.join(dir, 'uploads'), { recursive: true });
console.log(`Backup written to ${dir}`);
