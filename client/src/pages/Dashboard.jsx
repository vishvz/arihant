import { Link } from 'react-router-dom';
import {
  ArrowDownRight, ArrowLeftRight, ArrowUpRight, BookmarkCheck, CheckCircle2, ChevronRight, HandCoins, PackagePlus, PackageSearch, Plus,
  ShoppingBag, TriangleAlert, Truck,
} from 'lucide-react';
import { rupees, useApi, startOfDay, fmtDateTime, MOVE_LABEL, BUCKETS, moveSummary } from '../lib.js';
import { Button, Card, ErrorState, Loading, PageHeader, Thumb } from '../ui.jsx';
import { useAuth, useShop } from '../App.jsx';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Things someone has to act on, most urgent first. Only the ones that apply are shown.
function attentionItems(stock, parties) {
  return [
    stock.inTransit > 0 && { to: '/stock?tab=transfers', icon: ArrowLeftRight, tone: 'sky', text: `${plural(stock.inTransit, 'piece')} on the way from the other shop`, action: 'Receive' },
    stock.damaged > 0 && { to: '/stock?tab=damage', icon: TriangleAlert, tone: 'red', text: `${plural(stock.damaged, 'damaged piece')} waiting for a decision`, action: 'Decide' },
    stock.low > 0 && { to: '/products?lowStock=1', icon: PackageSearch, tone: 'gold', text: `${plural(stock.low, 'product')} running low`, action: 'See list' },
    parties.udhaar > 0 && { to: '/customers', icon: HandCoins, tone: 'red', text: `${rupees(parties.udhaar)} udhaar to collect from ${plural(parties.udhaarCustomers, 'customer')}`, action: 'Customers' },
    parties.supplierPending > 0 && { to: '/suppliers', icon: Truck, tone: 'gold', text: `${rupees(parties.supplierPending)} to pay suppliers`, action: 'Suppliers' },
    stock.reserved > 0 && { to: '/stock?tab=bookings', icon: BookmarkCheck, tone: 'gray', text: `${plural(stock.reserved, 'piece')} booked for customers`, action: 'Bookings' },
    stock.purchaseIncoming > 0 && { to: '/purchases', icon: PackagePlus, tone: 'gray', text: `${plural(stock.purchaseIncoming, 'piece')} ordered, not received yet`, action: 'Purchases' },
  ].filter(Boolean);
}
const TONE = { red: 'bg-red-50 text-sindoor', gold: 'bg-amber-50 text-amber-700', sky: 'bg-sky-50 text-sky-700', gray: 'bg-stone-100 text-stone-600' };

function Figure({ label, value, sub, tone }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-stone-500">{label}</div>
      <div className={`mt-0.5 truncate text-lg font-semibold tracking-tight ${tone === 'red' ? 'text-sindoor' : 'text-stone-900'}`}>{value}</div>
      {sub && <div className="truncate text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { shop, name } = useShop();
  const now = new Date();
  const today = startOfDay().toISOString();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const qs = new URLSearchParams({ today, month, ...(shop && { shop }) });
  const { data, error, loading, reload } = useApi(`/reports/dashboard?${qs}`);
  const where = shop ? name(shop) : 'Both shops';
  const header = (
    <PageHeader title={`Namaste, ${user.name}`} subtitle={`${where} · ${now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}>
      <Button to="/purchases/new" variant="outline" icon={PackagePlus}>Add purchase</Button>
      <Button to="/products/new" variant="outline" icon={Plus}>Add product</Button>
      <span className="hidden md:inline-flex"><Button to="/sell" icon={ShoppingBag}>Quick Sale</Button></span>
    </PageHeader>
  );
  if (loading && !data) return <div>{header}<Loading /></div>;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const { stock, todaySales, monthSales, monthExpenses, monthNet, parties, lowStock, recent } = data;
  const todo = attentionItems(stock, parties);

  return (
    <div className="space-y-5">
      {header}

      <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <Card className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-sm text-stone-500">Today&rsquo;s sales</div>
              <div className="text-4xl font-semibold tracking-tight text-stone-900">{rupees(todaySales.total)}</div>
              <div className="text-sm text-stone-500">{plural(todaySales.count, 'bill')} · profit {rupees(todaySales.profit)}</div>
            </div>
            <Button to="/sales" variant="ghost" className="shrink-0">All sales<ChevronRight size={16} aria-hidden="true" /></Button>
          </div>
          <div className="grid grid-cols-3 gap-3 border-t border-stone-100 pt-4">
            <Figure label="This month" value={rupees(monthSales.total)} sub={plural(monthSales.count, 'bill')} />
            <Figure label="Expenses" value={rupees(monthExpenses)} sub={<Link to="/expenses" className="text-brand-700 hover:underline">Add / view</Link>} />
            <Figure label="Net profit" value={rupees(monthNet)} tone={monthNet < 0 ? 'red' : undefined} sub={shop ? 'excl. common' : 'after expenses'} />
          </div>
        </Card>

        <Card className="p-0">
          <h2 className="px-5 pb-2 pt-4 text-base font-semibold text-stone-900">Needs attention</h2>
          {todo.length === 0 ? (
            <p className="flex items-center gap-2 px-5 pb-5 text-sm text-brand-800"><CheckCircle2 size={18} aria-hidden="true" />All clear. Nothing waiting.</p>
          ) : (
            <ul className="divide-y divide-stone-100 border-t border-stone-100">
              {todo.map((t) => (
                <li key={t.to}>
                  <Link to={t.to} className="flex min-h-14 items-center gap-3 px-5 py-2.5 transition-colors hover:bg-stone-50 active:bg-stone-100">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${TONE[t.tone]}`} aria-hidden="true"><t.icon size={18} /></span>
                    <span className="min-w-0 flex-1 text-sm text-stone-800">{t.text}</span>
                    <span className="flex shrink-0 items-center text-sm font-medium text-brand-700">{t.action}<ChevronRight size={16} aria-hidden="true" /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section aria-labelledby="stock-h">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 id="stock-h" className="text-base font-semibold text-stone-900">Stock</h2>
          <Link to="/products" className="text-sm font-medium text-brand-700 hover:underline">{plural(stock.products, 'product')}</Link>
        </div>
        <div className="grid grid-cols-5 divide-x divide-stone-100 overflow-hidden rounded-xl border border-stone-200/80 bg-white shadow-xs">
          {BUCKETS.map(([k, label]) => (
            <div key={k} className="min-w-0 px-2 py-3 text-center sm:px-4 sm:text-left">
              <div className={`text-xl font-semibold tracking-tight sm:text-2xl ${k === 'damaged' && stock[k] ? 'text-sindoor' : stock[k] ? 'text-stone-900' : 'text-stone-300'}`}>{stock[k]}</div>
              <div className="truncate text-[11px] text-stone-500 sm:text-xs">{label}</div>
            </div>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-stone-500">Only Available can be sold.</p>
      </section>

      <section aria-labelledby="money-h">
        <h2 id="money-h" className="mb-2 text-base font-semibold text-stone-900">Money owed <span className="text-xs font-normal text-stone-500">(both shops)</span></h2>
        <div className="grid grid-cols-3 gap-3 rounded-xl border border-stone-200/80 bg-white p-4 shadow-xs">
          <Figure label="Udhaar to collect" value={rupees(parties.udhaar)} tone={parties.udhaar ? 'red' : undefined} sub={plural(parties.udhaarCustomers, 'customer')} />
          <Figure label="Advance we hold" value={rupees(parties.advance)} sub={plural(parties.advanceCustomers, 'customer')} />
          <Figure label="To pay suppliers" value={rupees(parties.supplierPending)} sub={<Link to="/suppliers" className="text-brand-700 hover:underline">Suppliers</Link>} />
        </div>
        {parties.topUdhaar.length > 0 && (
          <ul className="mt-2 divide-y divide-stone-100 rounded-xl border border-stone-200/80 bg-white shadow-xs">
            {parties.topUdhaar.map((c) => (
              <li key={c._id}>
                <Link to={`/customers/${c._id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-stone-50">
                  <span className="min-w-0 truncate text-sm font-medium">{c.name}<span className="ml-2 text-xs font-normal text-stone-500">{c.phone}</span></span>
                  <span className="text-sm font-semibold text-sindoor">{rupees(c.balance)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card className="p-0">
          <div className="flex items-center justify-between px-5 pb-2 pt-4">
            <h2 className="text-base font-semibold text-stone-900">Running low</h2>
            <Link to="/products?lowStock=1" className="text-sm font-medium text-brand-700 hover:underline">See all</Link>
          </div>
          {lowStock.length === 0 ? <p className="px-5 pb-5 text-sm text-stone-500">All products are above their low-stock level.</p> : (
            <ul className="max-h-[22rem] divide-y divide-stone-100 overflow-y-auto border-t border-stone-100">
              {lowStock.map((p) => (
                <li key={p._id}>
                  <Link to={`/products/${p._id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-stone-50">
                    <Thumb src={p.images?.[0]} alt="" colour={p.colour} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{p.name}</span><span className="text-xs text-stone-500">{p.sku}</span></span>
                    <span className={`shrink-0 text-sm font-semibold ${p.available === 0 ? 'text-sindoor' : 'text-amber-700'}`}>{p.available === 0 ? 'Out' : `${p.available} left`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-0">
          <h2 className="px-5 pb-2 pt-4 text-base font-semibold text-stone-900">Recent stock activity</h2>
          {recent.length === 0 ? <p className="px-5 pb-5 text-sm text-stone-500">Sales, purchases and adjustments will appear here.</p> : (
            <ul className="max-h-[22rem] divide-y divide-stone-100 overflow-y-auto overscroll-contain border-t border-stone-100">
              {recent.map((m) => {
                const down = (m.change?.available || 0) < 0;
                return (
                  <li key={m._id} className="flex gap-3 px-5 py-2.5">
                    <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${down ? 'bg-red-50 text-sindoor' : 'bg-brand-50 text-brand-700'}`} aria-hidden="true">
                      {down ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <Link to={`/products/${m.productId?._id}`} className="min-w-0 truncate text-sm font-medium text-stone-900 hover:text-brand-700">{m.productId?.name}</Link>
                        <span className="shrink-0 text-xs font-medium text-stone-700">{moveSummary(m.change)}</span>
                      </div>
                      <div className="text-xs text-stone-500">{MOVE_LABEL[m.type] || m.type}{!shop && ` · ${name(m.shop)}`} · {fmtDateTime(m.createdAt)}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
