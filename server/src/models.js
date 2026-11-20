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
  isActive: { type: Boolean, default: true },
}, timestamps));

export const Product = model('Product', new Schema({
  sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, default: 'Saree', trim: true },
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
  stockQty: { type: Number, default: 0, min: 0 }, // cached; stockMovements is the ledger
  damagedQty: { type: Number, default: 0, min: 0 },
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
  customerId: { type: ObjectId, ref: 'Customer', default: null },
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
  createdBy: { type: ObjectId, ref: 'User' },
}, timestamps));

export const StockMovement = model('StockMovement', new Schema({
  productId: { type: ObjectId, ref: 'Product', required: true, index: true },
  type: {
    type: String, required: true,
    enum: ['OPENING', 'PURCHASE_RECEIVE', 'SALE', 'SALE_CANCEL', 'RETURN_RESTOCK', 'RETURN_DAMAGED', 'DAMAGE', 'ADJUSTMENT'],
  },
  qtyChange: { type: Number, default: 0 },
  damagedChange: { type: Number, default: 0 },
  referenceType: String,
  referenceId: ObjectId,
  reason: String,
  createdBy: { type: ObjectId, ref: 'User' },
}, { timestamps: { createdAt: true, updatedAt: false } }));

export const Counter = model('Counter', new Schema({ _id: String, seq: Number }, { versionKey: false }));
