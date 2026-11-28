// Usage: npm run migrate   (safe to run more than once)
// Converts data saved before the two-shop update so nothing has to be deleted:
// - products: stockQty/damagedQty -> stock.S1.available/damaged, category -> categories, sold from sales
// - stock movements: qtyChange/damagedChange -> shop S1 + change {available, damaged, sold}
// - sales without a shop -> S1
// - every damaged piece gets an open damage-register entry
// Everything old lands in Shop 1 (Arihant Saree & Blouse); move pieces to Choli with Transfers.
import mongoose from 'mongoose';
import { connectDb } from '../src/lib.js';
import { Damage } from '../src/models.js';

await connectDb();
const db = mongoose.connection.db;
const products = db.collection('products');
const moves = db.collection('stockmovements');
const sales = db.collection('sales');

// Sold pieces move with the sale lines: sale +n, cancel/return −n.
const soldOf = (m) => {
  if (m.type === 'SALE' || m.type === 'SALE_CANCEL' || m.type === 'RETURN_RESTOCK') return -(m.qtyChange || 0);
  if (m.type === 'RETURN_DAMAGED') return -(m.damagedChange || 0);
  return 0;
};

let movesDone = 0;
for await (const m of moves.find({ shop: { $exists: false } })) {
  const change = {};
  if (m.qtyChange) change.available = m.qtyChange;
  if (m.damagedChange) change.damaged = m.damagedChange;
  const sold = soldOf(m);
  if (sold) change.sold = sold;
  await moves.updateOne({ _id: m._id }, { $set: { shop: 'S1', change }, $unset: { qtyChange: '', damagedChange: '' } });
  movesDone++;
}

const salesDone = (await sales.updateMany({ shop: { $exists: false } }, { $set: { shop: 'S1', paidNow: 0 } })).modifiedCount;

let productsDone = 0;
let damageRows = 0;
for await (const p of products.find({ $or: [{ stock: { $exists: false } }, { stockQty: { $exists: true } }] })) {
  const [agg] = await moves.aggregate([
    { $match: { productId: p._id, shop: 'S1' } },
    { $group: { _id: null, sold: { $sum: { $ifNull: ['$change.sold', 0] } } } },
  ]).toArray();
  // $inc, not $set: if the new app already saved stock for this product (receipts, counts, a stray save
  // that wrote zeros), those numbers are kept and the old pieces are added on top.
  const inc = { 'stock.S1.available': p.stockQty || 0, 'stock.S1.damaged': p.damagedQty || 0 };
  if (!p.stock?.S1?.sold) inc['stock.S1.sold'] = Math.max(0, agg?.sold || 0);
  for (const c of ['S1', 'S2']) for (const b of ['available', 'reserved', 'damaged', 'inTransit', 'sold']) {
    if (p.stock?.[c]?.[b] === undefined && inc[`stock.${c}.${b}`] === undefined) inc[`stock.${c}.${b}`] = 0;
  }
  const set = {};
  // The old single category always wins over the ['Saree'] default a new-app save may have written.
  if (p.category) set.categories = [p.category];
  else if (!p.categories?.length) set.categories = ['Saree'];
  for (const k of ['subcategory', 'brand', 'workType']) if (p[k] === undefined) set[k] = '';
  await products.updateOne({ _id: p._id }, { $inc: inc, ...(Object.keys(set).length && { $set: set }), $unset: { stockQty: '', damagedQty: '', category: '' } });
  if (p.damagedQty > 0 && !(await Damage.exists({ productId: p._id }))) {
    await Damage.create({
      productId: p._id, sku: p.sku, name: p.name, shop: 'S1', qty: p.damagedQty, unitCost: p.purchasePrice || 0,
      reason: 'Damaged before the two-shop update (check and decide)', source: 'MANUAL',
    });
    damageRows++;
  }
  productsDone++;
}

console.log(`Migrated ${productsDone} products, ${movesDone} stock movements, ${salesDone} sales; opened ${damageRows} damage entries.`);
await mongoose.disconnect();
