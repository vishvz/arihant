import { useEffect, useState } from 'react';
import { ChevronDown, FilePen, RotateCcw, XCircle } from 'lucide-react';
import { api, rupees, useListQuery, fmtDateTime, toInputDate, addDays, startOfDay, METHOD_LABEL } from '../lib.js';
import { Badge, Button, Empty, ExportButton, ErrorText, Field, Input, Loading, Modal, PageHeader, Pagination, Select, STATUS_TONE, Table, Td, useAction } from '../ui.jsx';

export default function Sales() {
  const [range, setRange] = useState({ from: toInputDate(addDays(new Date(), -6)), to: toInputDate(new Date()) });
  const [filter, setFilter] = useState({ q: '', paymentMethod: '', status: '' });
  const [open, setOpen] = useState(null);
  const [modal, setModal] = useState(null);
  const [search, setSearch] = useState(''); // debounced copy of filter.q so typing doesn't fire a request per key
  useEffect(() => { const t = setTimeout(() => setSearch(filter.q.trim()), 300); return () => clearTimeout(t); }, [filter.q]);
  const params = {
    from: startOfDay(new Date(range.from + 'T00:00:00')).toISOString(),
    to: addDays(startOfDay(new Date(range.to + 'T00:00:00')), 1).toISOString(),
    q: search, paymentMethod: filter.paymentMethod, status: filter.status,
  };
  const list = useListQuery('/sales', params, { sort: 'saleDate', dir: 'desc' });
  const { data, rows, error, loading, reload } = list;
  const exportQs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));

  return (
    <div>
      <PageHeader title="Sales">
        <Button variant="outline" icon={FilePen} to="/sell?paper=1">Enter paper slip</Button>
        <ExportButton href={`/api/v1/sales?${exportQs}&format=xlsx`} />
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
        <Field label="Search"><Input type="search" placeholder="Invoice, slip no, SKU" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} /></Field>
        <Field label="Payment">
          <Select value={filter.paymentMethod} onChange={(e) => setFilter({ ...filter, paymentMethod: e.target.value })}>
            <option value="">All</option><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="UDHAAR">Udhaar</option>
          </Select>
        </Field>
        <Field label="Status">
          <Select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
            <option value="">All</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option>
          </Select>
        </Field>
      </div>
      {data?.summary && <p className="mb-3 text-sm">{data.summary.bills} completed bill{data.summary.bills === 1 ? '' : 's'} totalling <b>{rupees(data.summary.total)}</b></p>}
      <ErrorText>{error}</ErrorText>
      {loading && !rows ? <Loading /> : rows?.length === 0 ? <Empty>No sales in this period.</Empty> : (
        <Table
          head={[{ label: 'When', key: 'saleDate', firstDir: 'desc' }, { label: 'Invoice', key: 'invoiceNumber', firstDir: 'desc' }, 'Items', 'Customer',
            { label: 'Payment', key: 'paymentMethod' }, { label: 'Total', key: 'totalAmount', firstDir: 'desc' }, 'By', '']}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((s) => {
            const returned = s.items.reduce((a, i) => a + i.returnedQty * i.finalPrice, 0);
            return [
              <tr key={s._id} className={`cursor-pointer hover:bg-brand-50/50 ${s.status === 'CANCELLED' ? 'opacity-60' : ''}`} onClick={() => setOpen(open === s._id ? null : s._id)}>
                <Td className="whitespace-nowrap text-xs">{fmtDateTime(s.saleDate)}</Td>
                <Td className="font-medium">{s.invoiceNumber}{s.source === 'PAPER' && <div><Badge tone="gold">Slip {s.paperSlipNo}</Badge></div>}</Td>
                <Td className="text-xs">{s.items.map((i) => `${i.sku}×${i.qty}`).join(', ')}</Td>
                <Td>{s.customerId?.name || <span className="text-stone-400">Walk-in</span>}</Td>
                <Td>{METHOD_LABEL[s.paymentMethod]}</Td>
                <Td className="font-bold">{rupees(s.totalAmount)}{returned > 0 && <div className="text-xs font-normal text-red-700">−{rupees(returned)} returned</div>}</Td>
                <Td className="text-xs">{s.createdBy?.name}</Td>
                <Td className="whitespace-nowrap">
                  {s.status !== 'COMPLETED' && <Badge tone={STATUS_TONE[s.status]}>Cancelled</Badge>}
                  <button type="button" aria-expanded={open === s._id} aria-label={open === s._id ? 'Hide details' : 'Show details'} className="ml-2 rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"><ChevronDown size={16} className={`transition-transform ${open === s._id ? 'rotate-180' : ''}`} /></button>
                </Td>
              </tr>,
              open === s._id && (
                <tr key={s._id + '-d'} className="bg-stone-50">
                  <td colSpan={8} className="px-3 py-3">
                    <table className="mb-3 w-full text-sm">
                      <tbody>
                        {s.items.map((i) => (
                          <tr key={i._id}>
                            <td className="py-1"><b>{i.sku}</b> {i.name}</td>
                            <td>× {i.qty}{i.returnedQty ? <span className="text-red-700"> ({i.returnedQty} returned)</span> : ''}</td>
                            <td>{rupees(i.finalPrice)}{i.finalPrice !== i.listPrice && <span className="ml-1 text-xs text-stone-500 line-through">{rupees(i.listPrice)}</span>}</td>
                            <td className="text-xs text-stone-500">cost {rupees(i.costSnapshot)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {s.cancelReason && <p className="mb-2 text-sm text-red-700">Cancelled: {s.cancelReason}</p>}
                    {s.status === 'COMPLETED' && (
                      <div className="flex gap-2">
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
  return (
    <Modal title={`Cancel ${sale.invoiceNumber}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/sales/${sale._id}/cancel`, { method: 'POST', body: { reason } }); onDone(); onClose(); }); }}>
        <p className="text-sm">All unreturned pieces go back to stock. The sale stays in history marked cancelled.</p>
        <Field label="Reason (required)"><Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} autoFocus /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" variant="danger" disabled={busy} className="w-full">{busy ? 'Cancelling…' : 'Cancel sale'}</Button>
      </form>
    </Modal>
  );
}

function ReturnModal({ sale, onClose, onDone }) {
  const [qty, setQty] = useState({});
  const [disposition, setDisposition] = useState('RESTOCK');
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const items = Object.entries(qty).map(([itemId, q]) => ({ itemId, qty: Number(q) })).filter((i) => i.qty > 0);
    run(async () => {
      if (!items.length) throw new Error('Enter how many pieces came back');
      await api(`/sales/${sale._id}/return`, { method: 'POST', body: { items, disposition, reason } });
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`Return from ${sale.invoiceNumber}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        {sale.items.map((i) => {
          const max = i.qty - i.returnedQty;
          return (
            <div key={i._id} className="flex items-center justify-between gap-3 text-sm">
              <span><b>{i.sku}</b> {i.name} <span className="text-stone-500">(max {max})</span></span>
              <Input type="number" min="0" max={max} disabled={!max} aria-label={`Pieces returned of ${i.sku}`} className="w-20" value={qty[i._id] ?? ''} onChange={(e) => setQty({ ...qty, [i._id]: e.target.value })} />
            </div>
          );
        })}
        <Field label="Condition">
          <Select value={disposition} onChange={(e) => setDisposition(e.target.value)}>
            <option value="RESTOCK">Good: put back for sale</option>
            <option value="DAMAGED">Damaged: keep aside, not sellable</option>
          </Select>
        </Field>
        <Field label="Reason (required)"><Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        {sale.paymentMethod === 'UDHAAR' && <p className="text-xs text-stone-500">Returned value is taken off the customer's Udhaar automatically.</p>}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Record return'}</Button>
      </form>
    </Modal>
  );
}
