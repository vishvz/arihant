import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarDays, IndianRupee, Layers, Package, PackagePlus, Plus, ShoppingBag } from 'lucide-react';
import { rupees, useApi, startOfDay, fmtDateTime, MOVE_LABEL } from '../lib.js';
import { Button, Card, Empty, ErrorState, Loading, PageHeader, Stat, StatStrip, Thumb } from '../ui.jsx';
import { useAuth } from '../App.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  const now = new Date();
  const today = startOfDay().toISOString();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const { data, error, loading, reload } = useApi(`/reports/dashboard?today=${encodeURIComponent(today)}&month=${encodeURIComponent(month)}`);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const { stock, todaySales, monthSales, lowStock, recent } = data;
  return (
    <div className="space-y-6">
      <PageHeader title={`Namaste, ${user.name}`} subtitle={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
        <Button to="/purchases/new" variant="outline" icon={PackagePlus}>Add purchase</Button>
        <Button to="/products/new" variant="outline" icon={Plus}>Add product</Button>
        <Button to="/sell" icon={ShoppingBag}>Quick Sale</Button>
      </PageHeader>
      <StatStrip className="grid-cols-2 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <Stat icon={Package} label="Active products" value={stock.products} />
        <Stat icon={Layers} label="Sellable pieces" value={stock.pieces} sub={stock.damaged ? `${stock.damaged} damaged` : null} />
        <Stat icon={IndianRupee} label="Today's sales" value={rupees(todaySales.total)} sub={`${todaySales.count} bill${todaySales.count === 1 ? "" : "s"}`} />
        <Stat icon={CalendarDays} label="This month" value={rupees(monthSales.total)} sub={`${monthSales.count} bill${monthSales.count === 1 ? "" : "s"}`} />
        <Stat icon={AlertTriangle} label="Low stock" value={stock.low} tone={stock.low ? 'red' : 'brand'} />
      </StatStrip>
      <div className="grid items-start gap-6 lg:grid-cols-2">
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
                  <span className={`text-sm font-bold ${p.stockQty === 0 ? 'text-sindoor' : 'text-gold-600'}`}>{p.stockQty} left</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {/* Fixed height: the list scrolls inside the card instead of growing the page. */}
        <Card className="flex h-[26rem] min-w-0 flex-col p-0">
          <div className="flex shrink-0 items-center justify-between border-b border-stone-100 px-5 py-3.5">
            <h2 className="text-base font-semibold text-stone-900">Recent stock activity</h2>
            <span className="text-xs text-stone-500">Last {recent.length} changes</span>
          </div>
          {recent.length === 0 ? <Empty title="No stock changes yet">Sales, purchases and adjustments will appear here.</Empty> : (
            <ul className="min-h-0 flex-1 divide-y divide-stone-100 overflow-y-auto overscroll-contain">
              {recent.map((m) => (
                <li key={m._id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${m.qtyChange < 0 ? 'bg-red-50 text-sindoor' : 'bg-brand-50 text-brand-700'}`} aria-hidden="true">
                    {m.qtyChange < 0 ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link to={`/products/${m.productId?._id}`} className="block truncate text-sm font-medium text-stone-900 hover:text-brand-700">{m.productId?.name}</Link>
                    <div className="truncate text-xs text-stone-500">{MOVE_LABEL[m.type]} by {m.createdBy?.name || 'system'}, {fmtDateTime(m.createdAt)}</div>
                  </div>
                  <span className={`whitespace-nowrap text-sm font-semibold ${m.qtyChange < 0 ? 'text-sindoor' : 'text-brand-700'}`}>
                    {m.qtyChange > 0 ? '+' : ''}{m.qtyChange || 0}
                    {m.damagedChange ? <span className="ml-1 text-xs font-normal text-stone-500">({m.damagedChange > 0 ? '+' : ''}{m.damagedChange} dmg)</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
