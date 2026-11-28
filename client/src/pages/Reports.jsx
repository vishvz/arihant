import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { rupees, useApi, useListQuery, toInputDate, addDays, startOfDay, fmtDate, METHOD_LABEL, EXPENSE_LABEL, BUCKETS } from '../lib.js';
import { Card, ErrorState, ExportButton, Field, Input, Loading, Pagination, Empty, PageHeader, Select, Stat, StatStrip, Table, TableSkeleton, Td, Toolbar } from '../ui.jsx';
import { useShop } from '../App.jsx';

const PRESETS = {
  Today: () => [new Date(), new Date()],
  'Last 7 days': () => [addDays(new Date(), -6), new Date()],
  'This month': () => [new Date(new Date().getFullYear(), new Date().getMonth(), 1), new Date()],
};


export default function Reports() {
  const { shop, name } = useShop();
  const [range, setRange] = useState({ from: toInputDate(addDays(new Date(), -6)), to: toInputDate(new Date()) });
  const [slowDays, setSlowDays] = useState('60');
  const qs = new URLSearchParams({
    from: startOfDay(new Date(range.from + 'T00:00:00')).toISOString(),
    to: addDays(startOfDay(new Date(range.to + 'T00:00:00')), 1).toISOString(),
    ...(shop && { shop }),
  });
  const shopQs = shop ? `shop=${shop}` : '';
  const summary = useApi(`/reports/summary?${qs}`);
  const perf = useListQuery('/reports/products', { from: qs.get('from'), to: qs.get('to'), shop }, { sort: 'value', dir: 'desc' });
  const stock = useApi(`/reports/stock?${shopQs}`);
  const slow = useApi(`/reports/slow-moving?days=${slowDays}${shop ? `&shop=${shop}` : ''}`);
  const parties = useApi('/reports/parties');
  const preset = (k) => { const [f, t] = PRESETS[k](); setRange({ from: toInputDate(f), to: toInputDate(t) }); };
  const s = summary.data;
  const active = Object.keys(PRESETS).find((k) => { const [f, t] = PRESETS[k](); return toInputDate(f) === range.from && toInputDate(t) === range.to; });

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" subtitle="Sales, money and stock for the period you pick. Stock and balances are as of now." />
      <Toolbar className="mb-0">
        <div className="flex w-full flex-wrap gap-1 sm:w-auto" role="group" aria-label="Date range">
          {Object.keys(PRESETS).map((k) => (
            <button
              key={k} type="button" aria-pressed={active === k} onClick={() => preset(k)}
              className={`h-10 rounded-lg px-3 text-sm font-medium transition-colors ${active === k ? 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200' : 'text-stone-600 hover:bg-stone-100'}`}
            >{k}</button>
          ))}
        </div>
        <Field label="From" className="w-[calc(50%-0.375rem)] sm:w-40"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To" className="w-[calc(50%-0.375rem)] sm:w-40"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
      </Toolbar>

      {summary.error ? <ErrorState message={summary.error} onRetry={summary.reload} /> : !s ? <Loading /> : (
        <>
          <StatStrip className="grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Net sales" value={rupees(s.net)} sub={`Gross ${rupees(s.gross)}`} />
            <Stat label="Returns" value={rupees(s.returns)} tone={s.returns ? 'red' : 'brand'} />
            <Stat label="Discounts given" value={rupees(s.discount)} tone="gold" />
            <Stat label="Gross profit" value={rupees(s.estGrossProfit)} sub="Sales minus actual purchase cost" />
            <Stat label="Expenses" value={rupees(s.expenses)} tone={s.expenses ? 'red' : 'brand'} sub={shop ? `${name(shop)} only` : 'Incl. common'} />
            <Stat label="Net profit" value={rupees(s.netProfit)} tone={s.netProfit < 0 ? 'red' : 'brand'} sub={`${s.bills} bills, avg ${rupees(s.avgBill)}${s.cancelledBills ? `, ${s.cancelledBills} cancelled` : ''}`} />
          </StatStrip>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <h2 className="mb-2 text-base font-semibold text-stone-900">Expenses by category</h2>
              {s.expenses === 0 ? <p className="text-sm text-stone-500">No expenses in this period. <Link to="/expenses" className="font-medium text-brand-700 underline">Add expenses</Link></p> : (
                <dl className="grid grid-cols-2 gap-y-1 text-sm">
                  {Object.entries(s.expensesByCategory).filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt>{EXPENSE_LABEL[k]}</dt><dd className="text-right font-semibold">{rupees(v)}</dd></Fragment>)}
                </dl>
              )}
            </Card>
            <Card>
              <h2 className="mb-2 text-base font-semibold text-stone-900">Sales by payment</h2>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                {Object.entries(s.byMethod).map(([k, v]) => <Fragment key={k}><dt>{METHOD_LABEL[k]} sales</dt><dd className="text-right font-semibold">{rupees(v)}</dd></Fragment>)}
              </dl>
            </Card>
            <Card>
              <h2 className="mb-2 text-base font-semibold text-stone-900">Money movement <span className="text-xs font-normal text-stone-500">(both shops)</span></h2>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                {Object.entries(s.collected).filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt>Udhaar collected ({METHOD_LABEL[k]})</dt><dd className="text-right font-semibold">{rupees(v)}</dd></Fragment>)}
                {!shop && <><dt>Cash received (cash sales + udhaar collected in cash)</dt><dd className="text-right font-semibold">{rupees(s.byMethod.CASH + s.collected.CASH)}</dd></>}
                <dt>Paid to suppliers</dt><dd className="text-right font-semibold">{rupees(s.supplierPaid)}</dd>
              </dl>
            </Card>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-stone-900">Product-wise profit</h2>
                <p className="text-xs text-stone-500">Sort by Qty sold to see best sellers. Profit uses each piece&rsquo;s actual landed purchase cost.</p>
              </div>
              <ExportButton href={`/api/v1/reports/products?${qs}&format=xlsx`} />
            </div>
            {!perf.rows ? <TableSkeleton rows={4} cols={5} /> : perf.rows.length === 0 ? <Card className="p-0"><Empty title="No sales in this period">Pick a wider date range to see how products are selling.</Empty></Card> : (
              <Table
                head={[{ label: 'SKU', key: 'sku' }, { label: 'Product', key: 'name' }, { label: 'Qty sold', key: 'qty', firstDir: 'desc' },
                  { label: 'Sales value', key: 'value', firstDir: 'desc' }, 'Purchase cost', { label: 'Profit', key: 'profit', firstDir: 'desc' }, 'Margin']}
                {...perf.sortProps} footer={<Pagination {...perf.pageProps} />}
              >
                {perf.rows?.map((p) => (
                  <tr key={p._id}>
                    <Td><Link to={`/products/${p._id}`} className="hover:text-brand-700">{p.sku}</Link></Td><Td>{p.name}</Td><Td>{p.qty}</Td><Td>{rupees(p.value)}</Td>
                    <Td className="text-stone-600">{rupees(p.cost)}</Td><Td className={`font-medium ${p.profit < 0 ? 'text-sindoor' : ''}`}>{rupees(p.profit)}</Td>
                    <Td className="text-xs text-stone-600">{p.value ? `${Math.round((p.profit / p.value) * 100)}%` : ''}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </>
      )}

      <div>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Slow-moving stock</h2>
            <p className="text-xs text-stone-500">On the shelf but not sold in the chosen period. Costliest stock first.</p>
          </div>
          <div className="flex items-end gap-2">
            <Select aria-label="Not sold in" className="w-40" value={slowDays} onChange={(e) => setSlowDays(e.target.value)}>
              {['30', '60', '90', '180'].map((d) => <option key={d} value={d}>Not sold in {d} days</option>)}
            </Select>
            <ExportButton href={`/api/v1/reports/slow-moving?days=${slowDays}${shop ? `&shop=${shop}` : ''}&format=xlsx`} />
          </div>
        </div>
        {!slow.data ? <TableSkeleton rows={3} cols={4} /> : slow.data.items.length === 0 ? <Card className="p-0"><Empty title="No slow movers">Every product on the shelf sold at least once in {slowDays} days.</Empty></Card> : (
          <>
            <p className="mb-2 text-sm text-stone-600">{slow.data.total} products, {rupees(slow.data.value)} at cost.</p>
            <Table head={['Product', 'On shelf', 'Last sold', 'Stock value (cost)']}>
              {slow.data.items.slice(0, 25).map((p) => (
                <tr key={p._id}>
                  <Td><Link to={`/products/${p._id}`} className="font-medium hover:text-brand-700">{p.sku}</Link> <span className="text-stone-600">{p.name}</span></Td>
                  <Td>{p.available}</Td>
                  <Td className="text-xs text-stone-500">{p.lastSold ? fmtDate(p.lastSold) : `Not in ${slowDays} days`}</Td>
                  <Td className="font-medium">{rupees(p.stockValue)}</Td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900">Stock {shop ? `in ${name(shop)}` : '(both shops)'}</h2>
          <ExportButton href={`/api/v1/reports/stock?format=xlsx${shop ? `&shop=${shop}` : ''}`} />
        </div>
        {stock.data && (
          <StatStrip className="grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
            {BUCKETS.map(([k, label]) => <Stat key={k} label={label} value={stock.data.totals[k]} tone={k === 'damaged' && stock.data.totals[k] ? 'red' : 'brand'} />)}
            <Stat label="Value (cost)" value={rupees(stock.data.totals.stockValue)} sub="Available pieces" />
            <Stat label="Value (selling)" value={rupees(stock.data.totals.retailValue)} tone="gold" />
          </StatStrip>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900">Outstanding balances</h2>
          <ExportButton href="/api/v1/reports/parties?format=xlsx" />
        </div>
        {parties.data && (
          <div className="grid gap-4 md:grid-cols-2">
            <Table head={['Customer', 'Udhaar (owes us)', 'Advance (we hold)']}>
              {parties.data.customers.length === 0 && <tr><Td className="text-stone-500">No customer owes money or holds advance.</Td><Td /><Td /></tr>}
              {parties.data.customers.map((c) => (
                <tr key={c._id}>
                  <Td><Link className="underline" to={`/customers/${c._id}`}>{c.name}</Link></Td>
                  <Td className="font-semibold text-sindoor">{c.balance > 0 ? rupees(c.balance) : ''}</Td>
                  <Td className="font-semibold text-brand-700">{c.balance < 0 ? rupees(-c.balance) : ''}</Td>
                </tr>
              ))}
            </Table>
            <Table head={['Supplier', 'We owe']}>
              {parties.data.suppliers.length === 0 && <tr><Td className="text-stone-500">Nothing owed to suppliers.</Td><Td /></tr>}
              {parties.data.suppliers.map((c) => <tr key={c._id}><Td><Link className="underline" to={`/suppliers/${c._id}`}>{c.name}</Link></Td><Td className="font-semibold">{rupees(c.balance)}</Td></tr>)}
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
