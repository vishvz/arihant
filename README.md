# Arihant Inventory

Inventory and quick-sale app for Arihant Saree & Blouse. React (Vite) client, Express + MongoDB server. See `PLAN.md` for the decisions behind it.

## First-time setup

```sh
npm run install:all
cp server/.env.example server/.env   # then fill in MONGODB_URI and JWT_SECRET
npm run seed                         # creates admin + sales users and demo products (skips if users exist)
```

Atlas: allow your IP under **Network Access**.

## Run

| Command | What it does |
|---|---|
| `npm run dev` | Server on :4000 and Vite on :5173 with hot reload. Open http://localhost:5173 |
| `npm run build && npm start` | Production mode: one server on :4000 serves the app and the API |
| `npm test` | Acceptance tests against an in-memory MongoDB (never touches Atlas) |
| `npm run backup` | Exports every collection + uploaded photos to `backups/<timestamp>/` |
| `npm run restore --prefix server -- <backupDir> <dbName>` | Loads a backup into `<dbName>`. Overwriting the live DB needs `--force` |

Papa's phone on the same Wi-Fi: open `http://<this-PC's-IP>:4000` after `npm run build && npm start`.
"Add to home screen" (PWA install) needs HTTPS, so it works after deployment, not on the LAN.

## Seed logins (change them in Users)

- Admin: `9000000001` / `admin123`
- Sales (papa): `9000000002` / `papa123`

## Starting fresh before launch

The seed and test clicks leave demo data (sample products, INV-0001, PUR-0001). Before real use, delete the `arihant`
database in Atlas (Browse Collections → drop database), run `npm run seed`, delete the demo products,
then load real stock with **Products → Import Excel** (download the template there).

## Notes

- Money is stored as integer paise. Stock only changes through stock movements; every product's stock equals the
  sum of its ledger rows.
- Two shops (`S1` Arihant Saree & Blouse, `S2` Choli by Arihant, defined in `server/src/models.js`). Each product
  keeps per-shop buckets: available, reserved, damaged, inTransit, sold. Only `available` can be sold. Purchases,
  customers and suppliers are shared; a parcel is received into one shop.
- One shop picker in the header drives every page (stored per phone; each login can have a "Works at" default).
  "Both shops" is view-only; selling and receiving use one shop.
- Data saved before the two-shop update: run `npm run migrate` once (backup first). It moves old stock into
  Shop 1, converts movements, sales and categories, and opens damage-register entries. Safe to rerun.
- Product photos and invoice files go to Cloudinary when `CLOUDINARY_URL` is set in `server/.env`
  (`cloudinary://<api_key>:<api_secret>@<cloud_name>`). Without it they are saved in `server/uploads/` (not in git;
  include that folder in backups).
- Windows Smart App Control blocks rollup's native binary, so `client/package.json` overrides rollup with
  `@rollup/wasm-node`.
