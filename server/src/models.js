import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ObjectId = Schema.Types.ObjectId;

// All money is integer paise (₹1 = 100).
const paise = { type: Number, default: 0, validate: { validator: Number.isInteger, message: '{PATH} must be whole paise' } };
const timestamps = { timestamps: true };

export const User = model('User', new Schema({
  name: { type: String, required: true, trim: true },
  username: { type: String, required: true, unique: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['ADMIN', 'SALES'], required: true },
  defaultShop: { type: String, default: null }, // shop the app opens on for this login
  isActive: { type: Boolean, default: true },
}, timestamps));

// Shop codes. Two fixed shops; purchasing is central, stock and sales are per shop.
export const SHOPS = [{ code: 'S1', name: 'Arihant Saree & Blouse', short: 'Saree & Blouse' }, { code: 'S2', name: 'Choli by Arihant', short: 'Choli' }];
export const SHOP_CODES = SHOPS.map((s) => s.code);
// Every piece of a product in a shop sits in exactly one bucket. Only `available` can be sold.
export const BUCKETS = ['available', 'reserved', 'damaged', 'inTransit', 'sold'];
const count = { type: Number, default: 0, min: 0 };
const bucket = new Schema(Object.fromEntries(BUCKETS.map((b) => [b, count])), { _id: false });
const shopStock = new Schema(Object.fromEntries(SHOP_CODES.map((c) => [c, { type: bucket, default: () => ({}) }])), { _id: false });

export const Product = model('Product', new Schema({
  sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  categories: { type: [String], default: ['Saree'] },
  subcategory: { type: String, default: '' },
  brand: { type: String, default: '' },
  workType: { type: String, default: '' },
  fabric: String,
  colour: String,
  design: String,
  groupName: String, // links sizes of the same blouse design
  size: String,
  description: String,
  trackingMode: { type: String, enum: ['QUANTITY', 'UNIQUE'], default: 'QUANTITY' },
  images: [String],
  purchasePrice: paise, // latest landed cost
  sellingPrice: paise,
  lowStockThreshold: { type: Number, default: 2, min: 0 },
  stock: { type: shopStock, default: () => ({}) }, // cached per shop; stockMovements is the ledger
  isActive: { type: Boolean, default: true },
  priceHistory: [{ purchasePrice: Number, sellingPrice: Number, changedAt: Date, changedBy: { type: ObjectId, ref: 'User' } }],
}, timestamps));

const partyFields = {
  name: { type: String, required: true, trim: true },
  phone: { type: String, trim: true, default: '' },
  city: { type: String, trim: true, default: '' },
  address: { type: String, trim: true, default: '' },
  notes: { type: String, default: '' },
  openingBalance: paise, // positive = they owe us (customer) / we owe them (supplier)
  isActive: { type: Boolean, default: true },
};
export const Supplier = model('Supplier', new Schema(partyFields, timestamps));
export const Customer = model('Customer', new Schema(partyFields, timestamps));

const purchaseItem = new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true },
  sku: String,
  name: String,
  orderedQty: { type: Number, required: true, min: 1 },
  receivedQty: { type: Number, default: 0 },
  damagedQty: { type: Number, default: 0 },
  unitCost: paise,
  landedUnitCost: paise,
});
export const Purchase = model('Purchase', new Schema({
  purchaseNumber: { type: String, required: true, unique: true },
  supplierId: { type: ObjectId, ref: 'Supplier', required: true },
  invoiceNo: { type: String, default: '' },
  parcelNumber: { type: String, default: '' },
  purchaseDate: { type: Date, default: Date.now },
  status: { type: String, enum: ['ORDERED', 'IN_TRANSIT', 'PARTIAL', 'RECEIVED', 'CANCELLED'], default: 'IN_TRANSIT' },
  transportCharges: paise,
  otherCharges: paise,
  items: [purchaseItem],
  totalAmount: paise,
  notes: { type: String, default: '' },
  attachmentUrl: { type: String, default: '' },
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

const saleItem = new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true },
  sku: String,
  name: String,
  qty: { type: Number, required: true, min: 1 },
  listPrice: paise,
  finalPrice: paise,
  costSnapshot: paise,
  returnedQty: { type: Number, default: 0 },
});
const saleSchema = new Schema({
  invoiceNumber: { type: String, required: true, unique: true },
  idempotencyKey: { type: String, required: true, unique: true },
  saleDate: { type: Date, default: Date.now, index: true },
  shop: { type: String, enum: SHOP_CODES, required: true, index: true },
  customerId: { type: ObjectId, ref: 'Customer', default: null },
  paidNow: paise, // part payment taken at the counter on an Udhaar bill (also stored as a Payment)
  paymentMethod: { type: String, enum: ['CASH', 'UPI', 'UDHAAR'], required: true },
  items: [saleItem],
  totalAmount: paise,
  status: { type: String, enum: ['COMPLETED', 'CANCELLED'], default: 'COMPLETED' },
  cancelReason: String,
  source: { type: String, enum: ['APP', 'PAPER'], default: 'APP' },
  paperSlipNo: String,
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps);
saleSchema.index({ paperSlipNo: 1 }, { unique: true, partialFilterExpression: { paperSlipNo: { $type: 'string' } } });
export const Sale = model('Sale', saleSchema);

export const Payment = model('Payment', new Schema({
  direction: { type: String, enum: ['IN', 'OUT'], required: true },
  partyType: { type: String, enum: ['CUSTOMER', 'SUPPLIER'], required: true },
  partyId: { type: ObjectId, required: true, index: true },
  amount: { ...paise, min: 1 },
  method: { type: String, enum: ['CASH', 'UPI', 'BANK', 'CREDIT_NOTE'], required: true },
  date: { type: Date, default: Date.now },
  note: { type: String, default: '' },
  referenceType: String,
  referenceId: { type: ObjectId, index: true },
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

export const StockMovement = model('StockMovement', new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true, index: true },
  shop: { type: String, enum: SHOP_CODES, required: true },
  type: {
    type: String, required: true,
    enum: ['OPENING', 'PURCHASE_RECEIVE', 'SALE', 'SALE_CANCEL', 'RETURN_RESTOCK', 'RETURN_DAMAGED', 'DAMAGE', 'ADJUSTMENT',
      'TRANSFER_OUT', 'TRANSFER_INCOMING', 'TRANSFER_IN', 'TRANSFER_CANCEL', 'RESERVE', 'RELEASE', 'DAMAGE_REPAIRED', 'DAMAGE_RETURNED', 'DAMAGE_WRITTEN_OFF'],
  },
  change: { type: new Schema(Object.fromEntries(BUCKETS.map((b) => [b, { type: Number, default: 0 }])), { _id: false }), default: () => ({}) },
  referenceType: String,
  referenceId: ObjectId,
  reason: String,
  createdBy: { type: ObjectId, ref: 'User' },
}, { timestamps: { createdAt: true, updatedAt: false } }));

const lineItem = new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true },
  sku: String,
  name: String,
  qty: { type: Number, required: true, min: 1 },
});
export const Transfer = model('Transfer', new Schema({
  transferNumber: { type: String, required: true, unique: true },
  fromShop: { type: String, enum: SHOP_CODES, required: true },
  toShop: { type: String, enum: SHOP_CODES, required: true },
  items: [lineItem],
  status: { type: String, enum: ['SENT', 'RECEIVED', 'CANCELLED'], default: 'SENT' },
  note: { type: String, default: '' },
  receivedAt: Date,
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

export const Reservation = model('Reservation', new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true },
  sku: String,
  name: String,
  shop: { type: String, enum: SHOP_CODES, required: true },
  qty: { type: Number, required: true, min: 1 },
  customerId: { type: ObjectId, ref: 'Customer', default: null },
  customerName: { type: String, default: '' },
  note: { type: String, default: '' },
  status: { type: String, enum: ['ACTIVE', 'RELEASED'], default: 'ACTIVE' },
  releasedAt: Date,
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

export const DAMAGE_OUTCOMES = ['REPAIRED', 'RETURNED', 'WRITTEN_OFF'];
export const Damage = model('Damage', new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true, index: true },
  sku: String,
  name: String,
  shop: { type: String, enum: SHOP_CODES, required: true },
  qty: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true },
  date: { type: Date, default: Date.now },
  unitCost: paise, // purchase cost per piece when it was damaged
  responsible: { type: String, default: '' }, // staff member, free text (not every staff has a login)
  source: { type: String, enum: ['MANUAL', 'PURCHASE', 'RETURN'], default: 'MANUAL' },
  referenceId: ObjectId,
  status: { type: String, enum: ['PENDING', ...DAMAGE_OUTCOMES], default: 'PENDING' },
  resolvedAt: Date,
  resolvedNote: { type: String, default: '' },
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

export const EXPENSE_CATEGORIES = ['RENT', 'ELECTRICITY', 'SALARY', 'PACKAGING', 'TRANSPORT', 'REPAIRS', 'MARKETING', 'OTHER'];
export const Expense = model('Expense', new Schema({
  date: { type: Date, default: Date.now, index: true },
  shop: { type: String, enum: [...SHOP_CODES, 'COMMON'], required: true },
  category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
  amount: { ...paise, min: 1 },
  method: { type: String, enum: ['CASH', 'UPI', 'BANK'], default: 'CASH' },
  note: { type: String, default: '' },
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

export const Counter = model('Counter', new Schema({ _id: String, seq: Number }, { versionKey: false }));
