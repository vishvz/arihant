# Arihant Inventory: Revised Spec + Build Plan

## Context
Source documents: `Arihant_Inventory_System_Documentation.pdf` (MVP spec v1.0) and an 8-panel WhatsApp mockup. The folder has no code yet. A review found contradictions, gaps and possible simplifications. The user answered the open decisions. This file locks those decisions and lays out the build phases.

**No code is written until the user explicitly says to start.** Approving this plan does not start coding.

## 1. Locked decisions
| # | Topic | Decision |
|---|---|---|
| D1 | Discounts | Papa can edit the final price per line, with no cap. Each sale line stores `listPrice` and `finalPrice`. Reports show the total discount given. |
| D2 | Login | Username + password for both roles. bcrypt hash. JWT in an httpOnly cookie with a long session (30 days) so papa rarely re-logs in. Login is rate-limited. |
| D3 | GST | Plain receipt for now. Check with the CA before launch. No tax fields until that check. |
| D4 | Blouse sizes | Each size is its own product and SKU (e.g. `BLS010-M`). Optional `groupName` and `size` fields. No `productVariants` collection. |
| D5 | Purchases | Two steps. Create the purchase as ORDERED or IN_TRANSIT (stock unchanged), then receive it with counted and damaged quantities. Partial receipt is allowed. |
| D6 | Payment | One method per bill: CASH, UPI or UDHAAR. Udhaar requires a customer. |
| D7 | Insufficient stock | Always block the sale. Admin fixes the stock with a reasoned adjustment. Stock never goes negative. |

## 2. Spec corrections (apply to the PDF and mockup)
- Mockup 3: SAR001 tracking type changes to "Quantity".
- Mockup 7: the "Profit" label changes to "Est. Gross Profit".
- Mockup 2: the button changes to "Save Purchase". Receiving is a separate screen (D5).
- Mockup 7: "Export Excel" becomes "Export CSV".
- Dashboard "Total Products" counts active products only.

## 3. Data model (MongoDB, 9 collections)
Money is stored in integer paise. Every stock change writes a `stockMovements` row and updates the cached quantity in the **same transaction**.

- **users**: name, username (unique), passwordHash, role `ADMIN|SALES`, isActive
- **products**: sku (unique), name, category, fabric, colour, design, groupName?, size?, trackingMode `QUANTITY|UNIQUE`, images[], purchasePrice, sellingPrice, lowStockThreshold, **stockQty**, **damagedQty**, isActive
- **suppliers**: name, phone, city, address, notes, openingBalance, isActive
- **customers**: name, phone, address, openingBalance, notes, isActive
- **purchases**: purchaseNumber (unique), supplierId, invoiceNo, parcelNumber, purchaseDate, status `ORDERED|IN_TRANSIT|PARTIAL|RECEIVED|CANCELLED`, transportCharges, otherCharges, items[] {productId, orderedQty, receivedQty, damagedQty, unitCost, landedUnitCost}, totalAmount, attachmentUrl, createdBy
  - Items are embedded rather than a separate collection: always read together, max ~50 lines.
- **sales**: invoiceNumber (unique), idempotencyKey (unique), saleDate, customerId?, paymentMethod, items[] {productId, qty, listPrice, finalPrice, costSnapshot}, totalAmount, status `COMPLETED|CANCELLED`, source `APP|PAPER`, paperSlipNo?, createdBy
- **payments**: direction `IN|OUT`, partyType `CUSTOMER|SUPPLIER`, partyId, referenceType?, referenceId?, amount, method, date, note, createdBy
- **stockMovements**: productId, type `OPENING|PURCHASE_RECEIVE|SALE|SALE_CANCEL|RETURN_RESTOCK|RETURN_DAMAGED|DAMAGE|ADJUSTMENT`, qtyChange, damagedChange, referenceType, referenceId, reason, createdBy, createdAt
- **counters**: `{_id: "invoice"|"purchase", seq}`. Incremented atomically for gap-free numbers.

Separate audit logs are skipped: `stockMovements` already tracks stock. Price changes go in a small `priceHistory` array on the product.

**Rules**
- Landed cost: transport + other charges are split across lines by line value. `landedUnitCost` feeds `costSnapshot`.
- Customer balance = openingBalance + Udhaar sales − payments IN. It is always calculated, never stored.
- Supplier balance = openingBalance + received purchase value − payments OUT. It is always calculated, never stored.
- Receive: the new receivedQty + damagedQty for a line cannot exceed orderedQty. Movements are created only for the newly received amount, so receiving the same thing twice adds nothing.
- Cancel sale: status changes to CANCELLED and SALE_CANCEL movements are added back. The original record is never deleted.
- Paper slips: `source: PAPER` and `paperSlipNo` (unique). This blocks duplicate entry during reconciliation.

## 4. API (`/api/v1`, role checked on the server)
- Auth: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- Products (ADMIN write, SALES read without cost fields): `GET /products?q=`, `POST /products`, `PATCH /products/:id`, `POST /products/import` (CSV)
- Stock (ADMIN): `GET /stock/movements?productId=`, `POST /stock/adjustments`
- Suppliers and customers (ADMIN, except SALES can search customers for Udhaar): CRUD, plus `GET /:id/ledger`
- Purchases (ADMIN): `POST /purchases`, `PATCH /purchases/:id`, `POST /purchases/:id/receive`, `GET /purchases`
- Sales: `POST /sales` (both roles), `GET /sales` (SALES sees only their own), `POST /sales/:id/cancel` (ADMIN), `POST /sales/:id/return` (ADMIN, restock or damaged)
- Payments (ADMIN): `POST /payments`
- Reports (ADMIN): `GET /reports/summary`, `/reports/stock`, `/reports/sales`, `/reports/parties`, all with `?format=csv`

## 5. Stack and layout
- **Client:** React + Vite + Tailwind. shadcn/ui components are added only when a screen needs them. PWA through `vite-plugin-pwa`.
- **Server:** Node + Express + Mongoose + zod validation + bcrypt + jsonwebtoken + express-rate-limit.
- **Database:** MongoDB Atlas. Local development uses a single-node replica set (transactions need it).
- **Images:** Cloudinary, with uploads signed by the server.
- **Deploy:** one service. Express serves `client/dist` on a single host (Render or Railway), with Atlas for the database. Backups: a nightly `mongodump` to off-site storage, because the Atlas M0 free tier has no automatic backups.
- **Tests:** `node:test` + `mongodb-memory-server` (replica set mode) for stock and transaction logic.

```
client/src/{pages,components,lib}
server/src/{modules/<area>/{routes,service,model}.js, middleware, lib}
```

## 6. Build phases
Each phase ends with its exit check passing before the next phase starts.

| Phase | Build | Exit check |
|---|---|---|
| 0 Setup | Repo, env, DB connection, counters, users, login and roles, admin layout shell, seed admin and sales users | Admin and papa log in. SALES gets 403 on an admin route. |
| 1 Products + opening stock | Product CRUD, photos, search, CSV import, OPENING movements, stock adjustment with reason, movement history | Import a sample CSV. Each balance traces to its movements. |
| 2 Purchases | Supplier CRUD, purchase create (ORDERED/IN_TRANSIT), receive screen (partial, damaged), landed cost, supplier payments, supplier ledger | Receive the same parcel twice: stock rises once. Partial receipt leaves status PARTIAL. |
| 3 Quick Sale | Phone screen: search, photo cards, recent products, cart, editable price, Cash/UPI/Udhaar, customer picker, invoice number, success screen, own recent sales, idempotency key | Papa completes a sale on his phone in about 15 seconds. A double tap creates one sale. Overselling is blocked. |
| 4 Reconciliation + reports | Sales list, cancel, return, customer payments and ledger, paper-slip entry, dashboard cards, payment summary, low stock, est. gross profit, CSV export | Admin reconciles one test week. Every number matches. |
| 5 Hardening | Nightly backup + restore test, rate limits, PWA install, offline banner, usability pass with papa | Restore works. All acceptance tests pass. |

Charts (sales trend, category donut) come after phase 5, if still wanted.

## 7. Verification
- Automated tests (`node:test`) cover each item in the acceptance checklist (PDF p12, adapted):
  - repeated vs unique SKU
  - independent sizes
  - partial and duplicate receive
  - sale deducts stock once
  - idempotent sale
  - overselling blocked
  - Udhaar raises customer balance and leaves cash/UPI unchanged
  - later payment lowers the balance
  - damaged return is not sellable
  - cancel adds stock back and keeps the original
  - adjustment requires a reason
- Manual checks: run the client + server locally and walk through mockup scenes 1–7 with demo data. Test the Quick Sale screen in a mobile viewport (Chrome DevTools), then on papa's real phone.

## 8. Before launch (not code)
- Confirm GST requirements with the CA (D3).
- Count physical stock and photograph hard-to-identify pieces.
- Print numbered paper backup slips.
- Train papa on Quick Sale only.
