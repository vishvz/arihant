// Usage: npm run restore -- <backupDir> <targetDb> [--force]
// Replaces every collection in <targetDb> with the backup. Restoring into the live DB requires --force.
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
const { EJSON } = mongoose.mongo.BSON;
import { dbNameFromUri } from '../src/lib.js';

const [dir, target, flag] = process.argv.slice(2);
if (!dir || !target) {
  console.error('Usage: npm run restore -- <backupDir> <targetDb> [--force]');
  process.exit(1);
}
if (target === dbNameFromUri(process.env.MONGODB_URI) && flag !== '--force') {
  console.error(`Refusing to overwrite live DB "${target}" without --force. Restore into a test DB first.`);
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI, { dbName: target });
const db = mongoose.connection.db;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const name = path.basename(file, '.json');
  const docs = EJSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'), { relaxed: false });
  await db.collection(name).deleteMany({});
  if (docs.length) await db.collection(name).insertMany(docs);
  console.log(`${name}: ${docs.length}`);
}
await mongoose.disconnect();
console.log(`Restored into "${target}". Copy ${path.join(dir, 'uploads')} to server/uploads if needed.`);
