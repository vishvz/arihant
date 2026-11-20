import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, PackageCheck, PackagePlus, Pencil, Search, Trash2, Truck, XCircle } from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDate, toInputDate } from '../lib.js';
import { Badge, Button, Card, Empty, ErrorText, Field, FileButton, Input, Loading, MoneyInput, PageHeader, Pagination, Select, STATUS_TONE, Table, Td, Textarea, useAction } from '../ui.jsx';

export function PurchaseList() {
  const [status, setStatus] = useState('');
  const list = useListQuery('/purchases', { status }, { sort: 'purchaseDate', dir: 'desc' });
  const { rows, error, loading } = list;
  return (
    <div>
      <PageHeader title="Purchases">
        <Button to="/purchases/new" icon={PackagePlus}>New purchase</Button>
      </PageHeader>
      <Select aria-label="Status" className="mb-4 max-w-[200px]" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {['ORDERED', 'IN_TRANSIT', 'PARTIAL', 'RECEIVED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
      </Select>
      <ErrorText>{error}</ErrorText>
      {loading && !rows ? <Loading /> : rows?.length === 0 ? <Empty>No purchases yet.</Empty> : (
        <Table
          head={[{ label: 'Date', key: 'purchaseDate', firstDir: 'desc' }, { label: 'Purchase', key: 'purchaseNumber', firstDir: 'desc' }, 'Supplier', 'Parcel / LR', 'Pieces',
            { label: 'Amount', key: 'totalAmount', firstDir: 'desc' }, { label: 'Status', key: 'status' }]}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => (
            <tr key={p._id}>
              <Td className="whitespace-nowrap">{fmtDate(p.purchaseDate)}</Td>
              <Td><Link to={`/purchases/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.purchaseNumber}</Link></Td>
              <Td>{p.supplierId?.name}</Td>
              <Td>{p.parcelNumber}</Td>
              <Td>{p.items.reduce((s, i) => s + i.receivedQty, 0)} / {p.items.reduce((s, i) => s + i.orderedQty, 0)}</Td>
              <Td>{rupees(p.totalAmount)}</Td>
              <Td><Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge></Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

function ProductPicker({ onPick }) {
  const [q, setQ] = useState('');
  const { data } = useApi(q.trim().length >= 1 ? `/products?q=${encodeURIComponent(q.trim())}&limit=8` : null);
  return (
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute left-3 top-[20px] -translate-y-1/2 text-stone-400" aria-hidden="true" />
      <Input className="pl-9" aria-label="Add product line" placeholder="Search product by name or SKU to add a line…" value={q} onChange={(e) => setQ(e.target.value)} />
      {q && data && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-lg">
          {data.length === 0 && <li className="px-3 py-2 text-sm text-stone-500">No match. <Link to="/products/new" target="_blank" className="underline">Create product</Link></li>}
          {data.map((p) => (
            <li key={p._id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => { onPick(p); setQ(''); }}>
                <b>{p.sku}</b> {p.name} <span className="text-stone-500">({p.stockQty} in stock)</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const blank = () => ({ supplierId: '', invoiceNo: '', parcelNumber: '', purchaseDate: toInputDate(new Date()), status: 'IN_TRANSIT', transportCharges: 0, otherCharges: 0, notes: '', attachmentUrl: '', items: [] });

export function PurchaseForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(id ? null : blank());
  const suppliers = useApi('/suppliers');
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    if (!id) return;
    api(`/purchases/${id}`).then((p) => setForm({
      ...p, supplierId: p.supplierId?._id, purchaseDate: toInputDate(p.purchaseDate),
      items: p.items.map((i) => ({ productId: i.productId, sku: i.sku, name: i.name, orderedQty: i.orderedQty, unitCost: i.unitCost })),
    })).catch((e) => setError(e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? e.target.value : e });
  const setLine = (i, k, v) => setForm({ ...form, items: form.items.map((l, j) => (j === i ? { ...l, [k]: v } : l)) });
  const goods = form.items.reduce((s, l) => s + (Number(l.orderedQty) || 0) * (Number(l.unitCost) || 0), 0);
  const total = goods + (Number(form.transportCharges) || 0) + (Number(form.otherCharges) || 0);

  const submit = (e) => {
    e.preventDefault();
    if (!form.items.length) return setError('Add at least one product line');
    run(async () => {
      const body = {
        supplierId: form.supplierId, invoiceNo: form.invoiceNo, parcelNumber: form.parcelNumber,
        purchaseDate: new Date(form.purchaseDate + 'T12:00:00').toISOString(), status: form.status,
        transportCharges: Number(form.transportCharges) || 0, otherCharges: Number(form.otherCharges) || 0,
        notes: form.notes, attachmentUrl: form.attachmentUrl,
        items: form.items.map((l) => ({ productId: l.productId, orderedQty: Number(l.orderedQty), unitCost: Number(l.unitCost) || 0 })),
      };
      const saved = id ? await api(`/purchases/${id}`, { method: 'PATCH', body }) : await api('/purchases', { method: 'POST', body });
      navigate(`/purchases/${saved._id}`);
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <PageHeader title={id ? `Edit ${form.purchaseNumber}` : 'New purchase'} back={id ? { to: `/purchases/${id}`, label: form.purchaseNumber } : { to: '/purchases', label: 'Purchases' }} />
      <Card className="grid gap-3 sm:grid-cols-3">
        <Field label="Supplier">
          <Select value={form.supplierId} onChange={set('supplierId')} required>
            <option value="">Choose…</option>
            {suppliers.data?.map((s) => <option key={s._id} value={s._id}>{s.name}{s.city ? ` (${s.city})` : ''}</option>)}
          </Select>
          {suppliers.data?.length === 0 && <Link to="/suppliers" className="text-xs underline">Add a supplier first</Link>}
        </Field>
        <Field label="Supplier invoice no."><Input value={form.invoiceNo} onChange={set('invoiceNo')} /></Field>
        <Field label="Parcel / LR no."><Input value={form.parcelNumber} onChange={set('parcelNumber')} /></Field>
        <Field label="Purchase date"><Input type="date" value={form.purchaseDate} onChange={set('purchaseDate')} required /></Field>
        <Field label="Status" hint="Stock changes only when you receive the parcel">
          <Select value={form.status} onChange={set('status')}>
            <option value="ORDERED">Ordered</option>
            <option value="IN_TRANSIT">In transit / dispatched</option>
          </Select>
        </Field>
        <Field label="Invoice / receipt photo">
          {form.attachmentUrl
            ? <div className="flex items-center gap-2 text-sm"><a href={form.attachmentUrl} target="_blank" rel="noreferrer" className="underline">View</a><button type="button" className="text-red-700" onClick={() => setForm({ ...form, attachmentUrl: '' })}>Remove</button></div>
            : <FileButton label="Attach" accept="image/*,application/pdf" onUploaded={(url) => setForm((f) => ({ ...f, attachmentUrl: url }))} />}
        </Field>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-base font-semibold text-stone-900">Products</h2>
        <ProductPicker onPick={(p) => setForm((f) => ({ ...f, items: [...f.items, { productId: p._id, sku: p.sku, name: p.name, orderedQty: 1, unitCost: p.purchasePrice || 0 }] }))} />
        {form.items.length > 0 && (
          <Table head={['Product', 'Qty', 'Unit cost', 'Total', '']}>
            {form.items.map((l, i) => (
              <tr key={i}>
                <Td><b>{l.sku}</b> <span className="text-stone-600">{l.name}</span></Td>
                <Td><Input type="number" min="1" aria-label={`Quantity for ${l.sku}`} className="w-20" value={l.orderedQty} onChange={(e) => setLine(i, 'orderedQty', e.target.value)} required /></Td>
                <Td><div className="w-32"><MoneyInput aria-label={`Unit cost for ${l.sku}`} value={l.unitCost} onChange={(v) => setLine(i, 'unitCost', v)} /></div></Td>
                <Td>{rupees((Number(l.orderedQty) || 0) * (Number(l.unitCost) || 0))}</Td>
                <Td><button type="button" aria-label={`Remove ${l.sku}`} className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-sindoor" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}><Trash2 size={16} /></button></Td>
              </tr>
            ))}
          </Table>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Transport / parcel charges"><MoneyInput value={form.transportCharges} onChange={set('transportCharges')} /></Field>
          <Field label="Other charges"><MoneyInput value={form.otherCharges} onChange={set('otherCharges')} /></Field>
          <div className="rounded-lg bg-brand-50 p-3 text-right">
            <div className="text-sm text-stone-600">Total bill</div>
            <div className="text-2xl font-bold text-brand-800">{rupees(total)}</div>
            <div className="text-xs text-stone-500">Charges are spread into each piece's landed cost</div>
          </div>
        </div>
        <Field label="Notes"><Textarea value={form.notes} onChange={set('notes')} /></Field>
      </Card>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-3">
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save Purchase'}</Button>
        <Button variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
      </div>
    </form>
  );
}

export function PurchaseDetail() {
  const { id } = useParams();
  const { data: p, error, loading, reload } = useApi(`/purchases/${id}`);
  const [counts, setCounts] = useState({});
  const action = useAction();
  if (loading && !p) return <Loading />;
  if (error) return <ErrorText>{error}</ErrorText>;
  const pending = (l) => l.orderedQty - l.receivedQty - l.damagedQty;
  const open = ['ORDERED', 'IN_TRANSIT', 'PARTIAL'].includes(p.status);
  const nothingReceived = p.items.every((l) => l.receivedQty + l.damagedQty === 0);
  const setCount = (lineId, k, v) => setCounts({ ...counts, [lineId]: { ...counts[lineId], [k]: v } });

  const receive = (closeShort = false) => action.run(async () => {
    const items = p.items.map((l) => ({ itemId: l._id, receivedQty: Number(counts[l._id]?.good) || 0, damagedQty: Number(counts[l._id]?.damaged) || 0 }));
    await api(`/purchases/${id}/receive`, { method: 'POST', body: { items, closeShort } });
    setCounts({});
    reload();
  });
  const changeStatus = (status) => action.run(async () => {
    if (status === 'CANCELLED' && !window.confirm('Cancel this purchase? It will no longer count towards the supplier balance.')) return;
    await api(`/purchases/${id}`, { method: 'PATCH', body: { status } });
    reload();
  });
  const fillAll = () => setCounts(Object.fromEntries(p.items.map((l) => [l._id, { good: pending(l), damaged: 0 }])));

  return (
    <div className="space-y-4">
      <PageHeader title={`${p.purchaseNumber}`} back={{ to: '/purchases', label: 'Purchases' }}>
        <Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge>
        {p.status === 'ORDERED' && <Button variant="outline" icon={Truck} onClick={() => changeStatus('IN_TRANSIT')}>Mark in transit</Button>}
        {open && nothingReceived && <Button variant="outline" icon={Pencil} to={`/purchases/${id}/edit`}>Edit</Button>}
        {open && nothingReceived && <Button variant="danger" icon={XCircle} onClick={() => changeStatus('CANCELLED')}>Cancel purchase</Button>}
      </PageHeader>
      <Card className="grid gap-2 text-sm sm:grid-cols-4">
        <div><div className="text-sm text-stone-600">Supplier</div><Link to={`/suppliers/${p.supplierId?._id}`} className="font-medium underline">{p.supplierId?.name}</Link></div>
        <div><div className="text-sm text-stone-600">Date</div>{fmtDate(p.purchaseDate)}</div>
        <div><div className="text-sm text-stone-600">Invoice / Parcel</div>{p.invoiceNo || '—'} / {p.parcelNumber || '—'}</div>
        <div><div className="text-sm text-stone-600">Total bill</div><b>{rupees(p.totalAmount)}</b> <span className="text-xs text-stone-500">(transport {rupees(p.transportCharges)}{p.otherCharges ? `, other ${rupees(p.otherCharges)}` : ''})</span></div>
        {p.attachmentUrl && <a href={p.attachmentUrl} target="_blank" rel="noreferrer" className="text-brand-700 underline">View invoice attachment</a>}
        {p.notes && <div className="sm:col-span-3 text-stone-600">{p.notes}</div>}
      </Card>

      {open && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <b>Receiving:</b> open the parcel, count each product, then enter good and damaged pieces below. Only good pieces become sellable.
          Pieces not entered stay pending for a later delivery.
        </div>
      )}
      <Table head={['Product', 'Ordered', 'Received', 'Damaged', 'Pending', 'Unit cost', 'Landed cost', ...(open ? ['Good now', 'Damaged now'] : [])]}>
        {p.items.map((l) => (
          <tr key={l._id}>
            <Td><b>{l.sku}</b> <span className="text-stone-600">{l.name}</span></Td>
            <Td>{l.orderedQty}</Td>
            <Td className="text-brand-700">{l.receivedQty}</Td>
            <Td className="text-red-700">{l.damagedQty || ''}</Td>
            <Td className="font-bold">{pending(l) || ''}</Td>
            <Td>{rupees(l.unitCost)}</Td>
            <Td>{rupees(l.landedUnitCost)}</Td>
            {open && (
              <>
                <Td><Input type="number" min="0" max={pending(l)} aria-label={`Good pieces for ${l.sku}`} className="w-20" disabled={!pending(l)} value={counts[l._id]?.good ?? ''} onChange={(e) => setCount(l._id, 'good', e.target.value)} /></Td>
                <Td><Input type="number" min="0" max={pending(l)} aria-label={`Damaged pieces for ${l.sku}`} className="w-20" disabled={!pending(l)} value={counts[l._id]?.damaged ?? ''} onChange={(e) => setCount(l._id, 'damaged', e.target.value)} /></Td>
              </>
            )}
          </tr>
        ))}
      </Table>
      <ErrorText>{action.error}</ErrorText>
      {open && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon={Check} onClick={fillAll}>All pending arrived in good condition</Button>
          <Button disabled={action.busy} icon={PackageCheck} onClick={() => receive(false)}>{action.busy ? 'Saving…' : 'Confirm received'}</Button>
          {p.status === 'PARTIAL' && (
            <Button variant="ghost" onClick={() => window.confirm('Close this purchase? Pending pieces will be treated as never arriving.') && receive(true)}>Close as short</Button>
          )}
        </div>
      )}
    </div>
  );
}
