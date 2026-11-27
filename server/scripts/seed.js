// Creates the first admin + sales users and demo data. Safe to re-run: does nothing if users exist.
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb, tx, moveStock } from '../src/lib.js';
import { User, Product, Supplier, Customer } from '../src/models.js';

await connectDb();

if (await User.exists({})) {
  console.log('Users already exist, seed skipped.');
  await mongoose.disconnect();
  process.exit(0);
}

const [admin] = await User.create([
  { name: 'Admin', username: '9000000001', passwordHash: await bcrypt.hash('admin123', 10), role: 'ADMIN' },
  { name: 'Papa', username: '9000000002', passwordHash: await bcrypt.hash('papa123', 10), role: 'SALES' },
]);

await Supplier.create({ name: 'Surat Textile Supplier', phone: '9198765432', city: 'Surat' });
await Customer.create([
  { name: 'Walk-in Credit', notes: 'Default account for Udhaar when customer is unknown' },
  { name: 'Meena Ben', phone: '9876500001' },
]);

const rs = (n) => n * 100;
const demo = [
  { sku: 'SAR001', name: 'Red Banarasi Saree', categories: ['Saree'], fabric: 'Silk', colour: 'Red', purchasePrice: rs(1200), sellingPrice: rs(2500), qty: 10 },
  { sku: 'SAR002', name: 'Exclusive Pink Saree', categories: ['Saree'], fabric: 'Silk', colour: 'Pink', trackingMode: 'UNIQUE', purchasePrice: rs(1500), sellingPrice: rs(3200), qty: 1 },
  { sku: 'SAR003', name: 'Green Kanjivaram Saree', categories: ['Saree'], fabric: 'Silk', colour: 'Green', purchasePrice: rs(2200), sellingPrice: rs(4500), qty: 4 },
  { sku: 'SAR004', name: 'Yellow Cotton Saree', categories: ['Saree'], fabric: 'Cotton', colour: 'Yellow', purchasePrice: rs(450), sellingPrice: rs(900), qty: 2 },
  ...['S', 'M', 'L', 'XL'].map((size, i) => ({
    sku: `BLS001-${size}`, name: `Designer Blouse ${size}`, categories: ['Blouse'], colour: 'Green',
    groupName: 'Designer Blouse', size, shop: 'S2', purchasePrice: rs(350), sellingPrice: rs(800), qty: [3, 6, 6, 1][i],
  })),
  { sku: 'CHL001', name: 'Navratri Mirror Choli', categories: ['Choli', 'Navratri'], workType: 'Mirror work', colour: 'Orange', purchasePrice: rs(1800), sellingPrice: rs(3500), qty: 6, shop: 'S2' },
  { sku: 'DRM001', name: 'Cotton Dress Material', categories: ['Dress Material'], fabric: 'Cotton', colour: 'Blue', purchasePrice: rs(600), sellingPrice: rs(1200), qty: 5 },
];
for (const { qty, shop = 'S1', ...p } of demo) {
  await tx(async (session) => {
    const [doc] = await Product.create([p], { session });
    await moveStock({ productId: doc._id, shop, type: 'OPENING', change: { available: qty }, reason: 'Opening stock (seed)', userId: admin._id }, session);
  });
}

console.log('Seeded. Admin 9000000001 / admin123, Sales 9000000002 / papa123 — change these passwords.');
await mongoose.disconnect();
