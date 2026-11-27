import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarDays, HandCoins, IndianRupee, Layers, PackagePlus, PiggyBank, Plus, ShoppingBag, Truck, WalletCards,
} from 'lucide-react';
import { rupees, useApi, startOfDay, fmtDateTime, MOVE_LABEL, BUCKETS, moveSummary } from '../lib.js';
import { Button, Card, Empty, ErrorState, Loading, PageHeader, Stat, StatStrip, Thumb } from '../ui.jsx';
import { ShopSwitch, useAuth, useShop } from '../App.jsx';

const bills = (n) => `${n} bill${n === 1 ? '' : 's'}`;

export default function Dashboard() {
  const { user } = useAuth();
  const { shop, setShop, shops, name } = useShop('shop.filter', true);
  const now = new Date();
  const today = startOfDay().toISOString();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const qs = new URLSearchParams({ today, month, ...(shop && { shop }) });
  const { data, error, loading, reload } = useApi(`/reports/dashboard?${qs}`);
  const header = (
    <PageHeader title={`Namaste, ${user.name}`} subtitle={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
      <Button to="/purchases/new" variant="outline" icon={PackagePlus}>Add purchase</Button>
      <Button to="/products/new" variant="outline" icon={Plus}>Add product</Button>
      <Button to="/sell" icon={ShoppingBag}>Quick Sale</Button>
    </PageHeader>
  );
  const switcher = <ShopSwitch value={shop} onChange={setShop} shops={shops} allowAll className="max-w-full overflow-x-auto" />;
  if (loading && !data) return <div className="space-y-6">{header}{switcher}<Loading /></div>;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const { stock, todaySales, monthSales, monthExpenses, monthNet, parties, lowStock, recent } = data;
  const where = shop ? name(shop) : 'both shops';
  return (
    <div className="space-y-6">
      {header}
      {switcher}

      <section aria-label={`Sales and profit, ${where}`}>
        <StatStrip className="grid-cols-2 lg:grid-cols-4">
          <Stat icon={IndianRupee} label="Today's sales" value={rupees(todaySales.total)} sub={bills(todaySales.count)} />
          <Stat icon={CalendarDays} label="This month's sales" value={rupees(monthSales.total)} sub={bills(monthSales.count)} />
          <Stat icon={WalletCards} label="Month expenses" value={rupees(monthExpenses)} sub={<Link to="/expenses" className="hover:underline">Add / view</Link>} />
          <Stat icon={PiggyBank} label="Month net profit" value={rupees(monthNet)} tone={monthNet < 0 ? 'red' : 'brand'} sub={`Gross ${rupees(monthSales.profit)} − expenses`} />
        </StatStrip>
      </section>

      <section aria-label="Money owed (both shops)">
        <StatStrip className="grid-cols-1 sm:grid-cols-3">
          <Stat icon={HandCoins} label="Customer udhaar (to collect)" value={rupees(parties.udhaar)} tone={parties.udhaar ? 'red' : 'brand'} sub={`${parties.udhaarCustomers} customer${parties.udhaarCustomers === 1 ? '' : 's'}`} />
          <Stat icon={PiggyBank} label="Customer advance (we hold)" value={rupees(parties.advance)} sub={`${parties.advanceCustomers} customer${parties.advanceCustomers === 1 ? '' : 's'}`} />
          <Stat icon={Truck} label="Supplier pending (to pay)" value={rupees(parties.supplierPending)} tone={parties.supplierPending ? 'gold' : 'brand'} sub={<Link to="/suppliers" className="hover:underline">See suppliers</Link>} />
        </StatStrip>
      </section>

      <section aria-label={`Stock, ${where}`}>
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-stone-900">Stock in {where}</h2>
          <span className="text-xs text-stone-500">{stock.products} active products · {stock.purchaseIncoming} pieces ordered, not received</span>
        </div>
        <StatStrip className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          {BUCKETS.map(([k, label, hint]) => (
            <Stat key={k} icon={k === 'available' ? Layers : undefined} label={label} value={stock[k]} sub={hint}
              tone={k === 'damaged' && stock[k] ? 'red' : 'brand'} />
          ))}
          <Stat icon={AlertTriangle} label="Low stock" value={stock.low} tone={stock.low ? 'red' : 'brand'} sub="products at or below limit" />
        </StatStrip>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Card className="h-[26rem] min-w-0 overflow-y-auto">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-stone-900">Running low</h2>
            <Link to="/products?lowStock=1" className="text-sm font-medium text-brand-700 hover:underline">See all</Link>
          </div>
          {lowStock.length === 0 ? <p className="text-sm text-stone-500">All products above their low-stock level.</p> : (
            <ul className="divide-y divide-stone-100">
              {lowStock.map((p) => (
                <li key={p._id} className="flex items-center gap-3 py-2">
                  <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} />
                  <Link to={`/products/${p._id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">{p.name}<span className="ml-2 text-xs text-stone-500">{p.sku}</span></Link>
                  <span className={`text-sm font-bold ${p.available === 0 ? 'text-sindoor' : 'text-gold-600'}`}>{p.available} left</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="h-[26rem] min-w-0 overflow-y-auto">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-stone-900">Biggest udhaar</h2>
            <Link to="/customers" className="text-sm font-medium text-brand-700 hover:underline">All customers</Link>
          </div>
          {parties.topUdhaar.length === 0 ? <p className="text-sm text-stone-500">No customer owes money.</p> : (
            <ul className="divide-y divide-stone-100">
              {parties.topUdhaar.map((c) => (
                <li key={c._id} className="flex items-center justify-between gap-3 py-2.5">
                  <Link to={`/customers/${c._id}`} className="min-w-0 truncate text-sm font-medium hover:underline">{c.name}<span className="ml-2 text-xs text-stone-500">{c.phone}</span></Link>
                  <span className="text-sm font-bold text-sindoor">{rupees(c.balance)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {/* Fixed height: the list scrolls inside the card instead of growing the page. */}
        <Card className="flex h-[26rem] min-w-0 flex-col p-0">
          <div className="flex shrink-0 items-center justify-between border-b border-stone-100 px-5 py-3.5">
            <h2 className="text-base font-semibold text-stone-900">Recent stock activity</h2>
            <span className="text-xs text-stone-500">Last {recent.length}</span>
          </div>
          {recent.length === 0 ? <Empty title="No stock changes yet">Sales, purchases and adjustments will appear here.</Empty> : (
            <ul className="min-h-0 flex-1 divide-y divide-stone-100 overflow-y-auto overscroll-contain">
              {recent.map((m) => {
                const down = (m.change?.available || 0) < 0;
                return (
                  <li key={m._id} className="flex items-center gap-3 px-5 py-2.5">
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${down ? 'bg-red-50 text-sindoor' : 'bg-brand-50 text-brand-700'}`} aria-hidden="true">
                      {down ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link to={`/products/${m.productId?._id}`} className="block truncate text-sm font-medium text-stone-900 hover:text-brand-700">{m.productId?.name}</Link>
                      <div className="truncate text-xs text-stone-500">{MOVE_LABEL[m.type]} · {name(m.shop)} · {m.createdBy?.name || 'system'}, {fmtDateTime(m.createdAt)}</div>
                    </div>
                    <span className="max-w-[40%] text-right text-xs font-medium text-stone-700">{moveSummary(m.change)}</span>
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
