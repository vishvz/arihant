import { useEffect, useState } from 'react';
import { ChevronDown, FilePen, ReceiptText, RotateCcw, Search, ShoppingBag, XCircle } from 'lucide-react';
import { api, rupees, useListQuery, fmtDateTime, toInputDate, addDays, startOfDay, METHOD_LABEL } from '../lib.js';
import {
  Badge, Button, Card, Empty, ErrorState, ExportButton, ErrorText, Field, Input, Modal, PageHeader, Pagination, Select, Table, TableSkeleton, Td, Toolbar,
  useAction, useToast,
} from '../ui.jsx';
import { useShop } from '../App.jsx';

const PRESETS = [
  ['Today', () => [new Date(), new Date()]],
  ['Last 7 days', () => [addDays(new Date(), -6), new Date()]],
  ['This month', () => [new Date(new Date().getFullYear(), new Date().getMonth(), 1), new Date()]],
];

export default function Sales() {
  const { shop, name } = useShop();
  const [range, setRange] = useState({ from: toInputDate(addDays(new Date(), -6)), to: toInputDate(new Date()) });
  const [filter, setFilter] = useState({ q: '', paymentMethod: '', status: '' });
  const [open, setOpen] = useState(null);
  const [modal, setModal] = useState(null);
  const [search, setSearch] = useState(''); // debounced copy of filter.q so typing doesn't fire a request per key
  useEffect(() => { const t = setTimeout(() => setSearch(filter.q.trim()), 300); return () => clearTimeout(t); }, [filter.q]);
  const params = {
    from: startOfDay(new Date(range.from + 'T00:00:00')).toISOString(),
    to: addDays(startOfDay(new Date(range.to + 'T00:00:00')), 1).toISOString(),
    q: search, paymentMethod: filter.paymentMethod, status: filter.status, shop,
  };
  const list = useListQuery('/sales', params, { sort: 'saleDate', dir: 'desc' });
  const { data, rows, error, loading, reload } = list;
  const exportQs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const filtered = Boolean(filter.q || filter.paymentMethod || filter.status);
  const activePreset = PRESETS.find(([, fn]) => { const [f, t] = fn(); return toInputDate(f) === range.from && toInputDate(t) === range.to; })?.[0];

  return (
    <div>
      <PageHeader title="Sales" subtitle="Every bill, from the counter and from paper slips">
        <Button variant="outline" icon={FilePen} to="/sell?paper=1">Enter paper slip</Button>
        <ExportButton href={`/api/v1/sales?${exportQs}&format=xlsx`} />
      </PageHeader>
      <Toolbar>
        <div className="flex w-full flex-wrap gap-1 sm:w-auto" role="group" aria-label="Date range">
          {PRESETS.map(([label, fn]) => (
            <button
              key={label} type="button" aria-pressed={activePreset === label}
              onClick={() => { const [f, t] = fn(); setRange({ from: toInputDate(f), to: toInputDate(t) }); }}
              className={`h-10 rounded-lg px-3 text-sm font-medium transition-colors ${activePreset === label ? 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200' : 'text-stone-600 hover:bg-stone-100'}`}
            >{label}</button>
          ))}
        </div>
        <Field label="From" className="w-[calc(50%-0.375rem)] sm:w-40"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To" className="w-[calc(50%-0.375rem)] sm:w-40"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
        <div className="relative w-full sm:w-56">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input type="search" className="pl-9" aria-label="Search sales" placeholder="Invoice, slip no, SKU" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        </div>
        <Select aria-label="Payment method" className="w-[calc(50%-0.375rem)] sm:w-36" value={filter.paymentMethod} onChange={(e) => setFilter({ ...filter, paymentMethod: e.target.value })}>
          <option value="">Any payment</option><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="UDHAAR">Udhaar</option>
        </Select>
        <Select aria-label="Status" className="w-[calc(50%-0.375rem)] sm:w-36" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="">Any status</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option>
        </Select>
      </Toolbar>
      {data?.summary && (
        <p className="mb-3 text-sm text-stone-600" aria-live="polite">
          <b className="font-semibold text-stone-900">{data.summary.bills}</b> completed bill{data.summary.bills === 1 ? '' : 's'} totalling <b className="font-semibold text-stone-900">{rupees(data.summary.total)}</b>
        </p>
      )}
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !rows ? <TableSkeleton cols={6} /> : rows?.length === 0 ? (
        <Card className="p-0">
          {filtered
            ? <Empty icon={Search} title="No sales match these filters" action={<Button variant="outline" onClick={() => setFilter({ q: '', paymentMethod: '', status: '' })}>Clear filters</Button>} />
            : <Empty icon={ReceiptText} title="No sales in this period" action={<Button to="/sell" icon={ShoppingBag}>Open Quick Sale</Button>}>Pick a wider date range, or record a sale.</Empty>}
        </Card>
      ) : (
        <Table
          head={[{ label: 'When', key: 'saleDate', firstDir: 'desc' }, { label: 'Invoice', key: 'invoiceNumber', firstDir: 'desc' }, 'Items', 'Customer',
            { label: 'Payment', key: 'paymentMethod' }, { label: 'Total', key: 'totalAmount', firstDir: 'desc' }, 'By', '']}
          titleCol={1} {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((s) => {
            const returned = s.items.reduce((a, i) => a + i.returnedQty * i.finalPrice, 0);
            const isOpen = open === s._id;
            return [
              <tr key={s._id} className={`cursor-pointer transition-colors hover:bg-stone-50/70 ${isOpen ? 'bg-stone-50/70' : ''} ${s.status === 'CANCELLED' ? 'text-stone-400' : ''}`} onClick={() => setOpen(isOpen ? null : s._id)}>
                <Td className="whitespace-nowrap text-xs text-stone-500">{fmtDateTime(s.saleDate)}</Td>
                <Td className="whitespace-nowrap font-medium">{s.invoiceNumber}{!shop && <div className="text-xs font-normal text-stone-500">{name(s.shop)}</div>}{s.source === 'PAPER' && <div><Badge tone="gold">Slip {s.paperSlipNo}</Badge></div>}</Td>
                <Td className="min-w-40 max-w-xs text-xs text-stone-600"><span className="line-clamp-2">{s.items.map((i) => `${i.sku} × ${i.qty}`).join(', ')}</span></Td>
                <Td className="whitespace-nowrap">{s.customerId?.name || <span className="text-stone-400">Walk-in</span>}</Td>
                <Td>{METHOD_LABEL[s.paymentMethod]}{s.paidNow > 0 && <div className="text-xs text-stone-500">{rupees(s.paidNow)} paid now</div>}</Td>
                <Td className="whitespace-nowrap font-semibold">
                  <span className={s.status === 'CANCELLED' ? 'line-through' : ''}>{rupees(s.totalAmount)}</span>
                  {returned > 0 && <div className="text-xs font-normal text-sindoor">−{rupees(returned)} returned</div>}
                </Td>
                <Td className="text-xs">{s.createdBy?.name}</Td>
                <Td className="whitespace-nowrap text-right">
                  {s.status !== 'COMPLETED' && <Badge tone="red">Cancelled</Badge>}
                  <button type="button" aria-expanded={isOpen} aria-label={isOpen ? `Hide ${s.invoiceNumber} details` : `Show ${s.invoiceNumber} details`} className="ml-2 rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
                    <ChevronDown size={16} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                </Td>
              </tr>,
              isOpen && (
                <tr key={s._id + '-d'} className="bg-stone-50/70">
                  <td colSpan={8} className="px-4 pb-4 pt-1">
                    <div className="rounded-lg border border-stone-200 bg-white">
                      <table className="w-full text-sm">
                        <thead className="text-xs text-stone-500"><tr><th className="px-3 py-2 text-left font-medium">Item</th><th className="px-3 py-2 text-left font-medium">Qty</th><th className="px-3 py-2 text-left font-medium">Price</th><th className="px-3 py-2 text-left font-medium">Cost</th></tr></thead>
                        <tbody className="divide-y divide-stone-100">
                          {s.items.map((i) => (
                            <tr key={i._id}>
                              <td className="px-3 py-2"><b className="font-medium">{i.sku}</b> <span className="text-stone-600">{i.name}</span></td>
                              <td className="px-3 py-2">{i.qty}{i.returnedQty ? <span className="text-sindoor"> ({i.returnedQty} returned)</span> : ''}</td>
                              <td className="whitespace-nowrap px-3 py-2">{rupees(i.finalPrice)}{i.finalPrice !== i.listPrice && <span className="ml-1 text-xs text-stone-400 line-through">{rupees(i.listPrice)}</span>}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-xs text-stone-500">{rupees(i.costSnapshot)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {s.cancelReason && <p className="mt-3 text-sm text-sindoor">Cancelled: {s.cancelReason}</p>}
                    {s.status === 'COMPLETED' && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button variant="outline" icon={RotateCcw} onClick={() => setModal({ kind: 'return', sale: s })}>Return items</Button>
                        <Button variant="danger" icon={XCircle} onClick={() => setModal({ kind: 'cancel', sale: s })}>Cancel sale</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ),
            ];
          })}
        </Table>
      )}
      {modal?.kind === 'cancel' && <CancelModal sale={modal.sale} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'return' && <ReturnModal sale={modal.sale} onClose={() => setModal(null)} onDone={reload} />}
    </div>
  );
}

function CancelModal({ sale, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/sales/${sale._id}/cancel`, { method: 'POST', body: { reason } });
      toast(`${sale.invoiceNumber} cancelled; pieces are back in stock`);
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`Cancel ${sale.invoiceNumber}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="text-sm text-stone-600">All unreturned pieces go back to stock. The bill stays in history, marked cancelled. This cannot be undone.</p>
        {sale.paidNow > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">{rupees(sale.paidNow)} paid at the counter stays on {sale.customerId?.name || 'the customer'}&rsquo;s account as advance. Refund it from the customer page if you give the cash back.</p>}
        <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} autoFocus placeholder="e.g. entered by mistake" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" variant="dangerSolid" disabled={busy} className="w-full">{busy ? 'Cancelling…' : 'Cancel sale'}</Button>
      </form>
    </Modal>
  );
}

function ReturnModal({ sale, onClose, onDone }) {
  const [qty, setQty] = useState({});
  const [disposition, setDisposition] = useState('RESTOCK');
  const [reason, setReason] = useState('');
  const [responsible, setResponsible] = useState('');
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    const items = Object.entries(qty).map(([itemId, q]) => ({ itemId, qty: Number(q) })).filter((i) => i.qty > 0);
    run(async () => {
      if (!items.length) throw new Error('Enter how many pieces came back');
      await api(`/sales/${sale._id}/return`, { method: 'POST', body: { items, disposition, reason, responsible } });
      const n = items.reduce((s, i) => s + i.qty, 0);
      toast(`Return recorded: ${n} piece${n === 1 ? '' : 's'} ${disposition === 'RESTOCK' ? 'back on sale' : 'added to damage register'}`);
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`Return from ${sale.invoiceNumber}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="divide-y divide-stone-100 rounded-lg border border-stone-200">
          {sale.items.map((i) => {
            const max = i.qty - i.returnedQty;
            return (
              <div key={i._id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0"><b className="font-medium">{i.sku}</b> <span className="text-stone-600">{i.name}</span><span className="block text-xs text-stone-500">{max ? `Up to ${max} can come back` : 'Already fully returned'}</span></span>
                <Input type="number" min="0" max={max} disabled={!max} aria-label={`Pieces returned of ${i.sku}`} className="w-20 shrink-0" value={qty[i._id] ?? ''} onChange={(e) => setQty({ ...qty, [i._id]: e.target.value })} />
              </div>
            );
          })}
        </div>
        <Field label="Condition">
          <Select value={disposition} onChange={(e) => setDisposition(e.target.value)}>
            <option value="RESTOCK">Good: put back on sale</option>
            <option value="DAMAGED">Damaged: goes to damage register, not for sale</option>
          </Select>
        </Field>
        {disposition === 'DAMAGED' && <Field label="Checked by"><Input value={responsible} onChange={(e) => setResponsible(e.target.value)} placeholder="Staff name (optional)" /></Field>}
        <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder="e.g. wrong colour" /></Field>
        {sale.paymentMethod === 'UDHAAR' && <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">The returned value comes off the customer&rsquo;s Udhaar automatically.</p>}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Record return'}</Button>
      </form>
    </Modal>
  );
}
