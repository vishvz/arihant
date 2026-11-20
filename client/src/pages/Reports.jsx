import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { rupees, useApi, useListQuery, toInputDate, addDays, startOfDay, METHOD_LABEL } from '../lib.js';
import { Card, ErrorState, ExportButton, Field, Input, Loading, Pagination, Empty, PageHeader, Stat, StatStrip, Table, TableSkeleton, Td, Toolbar } from '../ui.jsx';

const PRESETS = {
  Today: () => [new Date(), new Date()],
  'Last 7 days': () => [addDays(new Date(), -6), new Date()],
  'This month': () => [new Date(new Date().getFullYear(), new Date().getMonth(), 1), new Date()],
};


export default function Reports() {
  const [range, setRange] = useState({ from: toInputDate(addDays(new Date(), -6)), to: toInputDate(new Date()) });
  const qs = new URLSearchParams({
    from: startOfDay(new Date(range.from + 'T00:00:00')).toISOString(),
    to: addDays(startOfDay(new Date(range.to + 'T00:00:00')), 1).toISOString(),
  });
  const summary = useApi(`/reports/summary?${qs}`);
  const perf = useListQuery('/reports/products', { from: qs.get('from'), to: qs.get('to') }, { sort: 'value', dir: 'desc' });
  const stock = useApi('/reports/stock');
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
          <StatStrip className="grid-cols-2 md:grid-cols-4">
            <Stat label="Net sales" value={rupees(s.net)} sub={`Gross ${rupees(s.gross)} − returns ${rupees(s.returns)}`} />
            <Stat label="Bills" value={s.bills} sub={`Average bill ${rupees(s.avgBill)}${s.cancelledBills ? `, ${s.cancelledBills} cancelled` : ''}`} />
            <Stat label="Discounts given" value={rupees(s.discount)} tone="gold" />
            <Stat label="Est. gross profit" value={rupees(s.estGrossProfit)} sub="Sales minus cost of goods. Rent and salaries not included." />
          </StatStrip>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="mb-2 text-base font-semibold text-stone-900">Sales by payment</h2>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                {Object.entries(s.byMethod).map(([k, v]) => <Fragment key={k}><dt>{METHOD_LABEL[k]} sales</dt><dd className="text-right font-semibold">{rupees(v)}</dd></Fragment>)}
              </dl>
            </Card>
            <Card>
              <h2 className="mb-2 text-base font-semibold text-stone-900">Money movement</h2>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                {Object.entries(s.collected).filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt>Udhaar collected ({METHOD_LABEL[k]})</dt><dd className="text-right font-semibold">{rupees(v)}</dd></Fragment>)}
                <dt>Cash in hand from sales + collections</dt><dd className="text-right font-semibold">{rupees(s.byMethod.CASH + s.collected.CASH)}</dd>
                <dt>Paid to suppliers</dt><dd className="text-right font-semibold">{rupees(s.supplierPaid)}</dd>
              </dl>
            </Card>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">Product performance</h2>
              <ExportButton href={`/api/v1/reports/products?${qs}&format=xlsx`} />
            </div>
            {!perf.rows ? <TableSkeleton rows={4} cols={5} /> : perf.rows.length === 0 ? <Card className="p-0"><Empty title="No sales in this period">Pick a wider date range to see how products are selling.</Empty></Card> : (
              <Table
                head={[{ label: 'SKU', key: 'sku' }, { label: 'Product', key: 'name' }, { label: 'Qty sold', key: 'qty', firstDir: 'desc' },
                  { label: 'Sales value', key: 'value', firstDir: 'desc' }, { label: 'Est. gross profit', key: 'profit', firstDir: 'desc' }]}
                {...perf.sortProps} footer={<Pagination {...perf.pageProps} />}
              >
                {perf.rows?.map((p) => (
                  <tr key={p._id}><Td>{p.sku}</Td><Td>{p.name}</Td><Td>{p.qty}</Td><Td>{rupees(p.value)}</Td><Td>{rupees(p.profit)}</Td></tr>
                ))}
              </Table>
            )}
          </div>
        </>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900">Stock</h2>
          <ExportButton href="/api/v1/reports/stock?format=xlsx" />
        </div>
        {stock.data && (
          <StatStrip className="grid-cols-2 md:grid-cols-4">
            <Stat label="Sellable pieces" value={stock.data.totals.pieces} />
            <Stat label="Damaged pieces" value={stock.data.totals.damaged} tone="red" />
            <Stat label="Stock value (cost)" value={rupees(stock.data.totals.stockValue)} />
            <Stat label="Stock value (selling)" value={rupees(stock.data.totals.retailValue)} tone="gold" />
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
            <Table head={['Customer (Udhaar)', 'Owes us']}>
              {parties.data.customers.map((c) => <tr key={c._id}><Td><Link className="underline" to={`/customers/${c._id}`}>{c.name}</Link></Td><Td className="font-semibold">{rupees(c.balance)}</Td></tr>)}
            </Table>
            <Table head={['Supplier', 'We owe']}>
              {parties.data.suppliers.map((c) => <tr key={c._id}><Td><Link className="underline" to={`/suppliers/${c._id}`}>{c.name}</Link></Td><Td className="font-semibold">{rupees(c.balance)}</Td></tr>)}
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
