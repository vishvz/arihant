import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, ExternalLink, IndianRupee, Loader2, PackageCheck, PackagePlus, Pencil, Search, Trash2, Truck, XCircle } from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDate, toInputDate, dateInputToIso, bucket, METHOD_LABEL } from '../lib.js';
import {
  Button, Card, Empty, ErrorState, ErrorText, Field, FileButton, FormSection, Input, Loading, MoneyInput, PageHeader, Pagination, Select,
  Modal, STATUS_LABEL, StatusBadge, Table, TableSkeleton, Td, Textarea, Toolbar, useAction, useConfirm, useToast,
} from '../ui.jsx';
import { useAuth, useShop } from '../App.jsx';

// Supplier payments: "Online" covers UPI; bank transfer kept separate for the ledger.
const PAY_METHODS = [['CASH', 'Cash'], ['UPI', 'Online / UPI'], ['BANK', 'Bank transfer']];

export function PurchaseList() {
  const [status, setStatus] = useState('');
  const list = useListQuery('/purchases', { status }, { sort: 'purchaseDate', dir: 'desc' });
  const { rows, error, loading, reload } = list;
  return (
    <div>
      <PageHeader title="Purchases" subtitle="Parcels ordered from suppliers and what has arrived">
        <Button to="/purchases/new" icon={PackagePlus}>New purchase</Button>
      </PageHeader>
      <Toolbar>
        <Select aria-label="Status" className="w-full sm:w-52" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).filter(([k]) => k !== 'COMPLETED').map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </Select>
      </Toolbar>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !rows ? <TableSkeleton cols={6} /> : rows?.length === 0 ? (
        <Card className="p-0">
          {status
            ? <Empty title={`No ${STATUS_LABEL[status].toLowerCase()} purchases`} action={<Button variant="outline" onClick={() => setStatus('')}>Show all</Button>} />
            : <Empty icon={Truck} title="No purchases yet" action={<Button to="/purchases/new" icon={PackagePlus}>New purchase</Button>}>Record a parcel when you order it from Surat, then receive it here when it arrives.</Empty>}
        </Card>
      ) : (
        <Table
          head={[{ label: 'Date', key: 'purchaseDate', firstDir: 'desc' }, { label: 'Purchase', key: 'purchaseNumber', firstDir: 'desc' }, 'Supplier', 'Parcel / LR', 'Received',
            { label: 'Amount', key: 'totalAmount', firstDir: 'desc' }, 'Paid', 'Balance', { label: 'Status', key: 'status' }]}
          titleCol={1} {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => {
            const got = p.items.reduce((s, i) => s + i.receivedQty + i.damagedQty, 0); // settled pieces, good + damaged
            const of = p.items.reduce((s, i) => s + i.orderedQty, 0);
            return (
              <tr key={p._id} className="transition-colors hover:bg-stone-50/70">
                <Td className="whitespace-nowrap text-stone-600">{fmtDate(p.purchaseDate)}</Td>
                <Td><Link to={`/purchases/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.purchaseNumber}</Link></Td>
                <Td className="whitespace-nowrap">{p.supplierId?.name}</Td>
                <Td className="text-stone-600">{p.parcelNumber || <span className="text-stone-300">None</span>}</Td>
                <Td className="whitespace-nowrap tabular-nums">{got} of {of}</Td>
                <Td className="whitespace-nowrap font-medium">{rupees(p.totalAmount)}</Td>
                <Td className="whitespace-nowrap text-stone-600">{rupees(p.paid)}</Td>
                <Td className={`whitespace-nowrap font-medium ${p.remaining > 0 ? 'text-sindoor' : 'text-stone-400'}`}>{rupees(p.remaining)}</Td>
                <Td><StatusBadge status={p.status} /></Td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}

// Search-and-pick a product. With `shop`, shows that shop's available pieces.
export function ProductPicker({ onPick, shop = '', inStockOnly = false, placeholder = 'Search a product by name or SKU to add it…' }) {
  const [q, setQ] = useState('');
  const extra = inStockOnly ? `&inStock=1${shop ? `&shop=${shop}` : ''}` : '';
  const { data } = useApi(q.trim().length >= 1 ? `/products?q=${encodeURIComponent(q.trim())}&limit=8${extra}` : null);
  return (
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute left-3 top-[20px] -translate-y-1/2 text-stone-400" aria-hidden="true" />
      <Input type="search" className="pl-9" aria-label="Add product line" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      {q && data && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-xl shadow-stone-900/10">
          {data.length === 0 && inStockOnly && <li className="px-3 py-2 text-sm text-stone-500">Nothing matching is available in this shop.</li>}
          {data.length === 0 && !inStockOnly && <li className="px-3 py-2 text-sm text-stone-500">No match. <Link to="/products/new" target="_blank" className="font-medium text-brand-700 underline">Create the product</Link> in a new tab, then search again.</li>}
          {data.map((p) => (
            <li key={p._id}>
              <button type="button" className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => { onPick(p); setQ(''); }}>
                <span><b className="font-medium">{p.sku}</b> <span className="text-stone-600">{p.name}</span></span>
                <span className="shrink-0 text-xs text-stone-500">{bucket(p, 'available', shop)} available</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const blank = () => ({ supplierId: '', invoiceNo: '', parcelNumber: '', purchaseDate: toInputDate(new Date()), status: 'IN_TRANSIT', transportCharges: 0, otherCharges: 0, notes: '', attachmentUrl: '', items: [], payAmount: '', payMethod: 'CASH' });

export function PurchaseForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState(id ? null : blank());
  const [loadError, setLoadError] = useState('');
  const suppliers = useApi('/suppliers');
  const { busy, error, setError, run } = useAction();
  const load = () => {
    setLoadError('');
    api(`/purchases/${id}`).then((p) => setForm({
      ...p, supplierId: p.supplierId?._id, purchaseDate: toInputDate(p.purchaseDate),
      items: p.items.map((i) => ({ productId: i.productId, sku: i.sku, name: i.name, orderedQty: i.orderedQty, unitCost: i.unitCost })),
    })).catch((e) => setLoadError(e.message));
  };
  useEffect(() => { if (id) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return loadError ? <ErrorState message={loadError} onRetry={load} /> : <Loading />;

  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? e.target.value : e });
  const setLine = (i, k, v) => setForm({ ...form, items: form.items.map((l, j) => (j === i ? { ...l, [k]: v } : l)) });
  const goods = form.items.reduce((s, l) => s + (Number(l.orderedQty) || 0) * (Number(l.unitCost) || 0), 0);
  const charges = (Number(form.transportCharges) || 0) + (Number(form.otherCharges) || 0);
  const pieces = form.items.reduce((s, l) => s + (Number(l.orderedQty) || 0), 0);
  const back = id ? `/purchases/${id}` : '/purchases';

  const submit = (e) => {
    e.preventDefault();
    if (!form.items.length) return setError('Add at least one product to the purchase');
    run(async () => {
      const body = {
        supplierId: form.supplierId, invoiceNo: form.invoiceNo, parcelNumber: form.parcelNumber,
        purchaseDate: new Date(form.purchaseDate + 'T12:00:00').toISOString(), status: form.status,
        transportCharges: Number(form.transportCharges) || 0, otherCharges: Number(form.otherCharges) || 0,
        notes: form.notes, attachmentUrl: form.attachmentUrl,
        items: form.items.map((l) => ({ productId: l.productId, orderedQty: Number(l.orderedQty), unitCost: Number(l.unitCost) || 0 })),
      };
      if (!id && Number(form.payAmount) > 0) {
        if (Number(form.payAmount) > goods + charges) throw new Error('Payment is more than the purchase total');
        body.payment = { amount: Number(form.payAmount), method: form.payMethod };
      }
      const saved = id ? await api(`/purchases/${id}`, { method: 'PATCH', body }) : await api('/purchases', { method: 'POST', body });
      toast(id ? 'Purchase saved' : `Purchase ${saved.purchaseNumber} created`);
      navigate(`/purchases/${saved._id}`);
    });
  };

  return (
    <form onSubmit={submit} className="pb-20">
      <PageHeader
        title={id ? `Edit ${form.purchaseNumber}` : 'New purchase'}
        subtitle="Stock changes only when the parcel is received"
        back={id ? { to: back, label: form.purchaseNumber } : { to: '/purchases', label: 'Purchases' }}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-4">
          <Card className="px-5 py-6 sm:px-8">
            <FormSection title="Parcel" description="Who sent it and how to identify it.">
              <Field label="Supplier" required>
                <Select value={form.supplierId} onChange={set('supplierId')} required>
                  <option value="">Choose a supplier</option>
                  {suppliers.data?.map((s) => <option key={s._id} value={s._id}>{s.name}{s.city ? ` (${s.city})` : ''}</option>)}
                </Select>
                {suppliers.data?.length === 0 && <Link to="/suppliers" className="mt-1 inline-block text-xs font-medium text-brand-700 underline">Add a supplier first</Link>}
              </Field>
              <Field label="Purchase date" required><Input type="date" value={form.purchaseDate} onChange={set('purchaseDate')} required /></Field>
              <Field label="Supplier invoice no."><Input value={form.invoiceNo} onChange={set('invoiceNo')} /></Field>
              <Field label="Parcel / LR no."><Input value={form.parcelNumber} onChange={set('parcelNumber')} /></Field>
              <Field label="Status">
                <Select value={form.status} onChange={set('status')}>
                  <option value="ORDERED">Ordered</option>
                  <option value="IN_TRANSIT">In transit (dispatched)</option>
                </Select>
              </Field>
              <Field label="Invoice or receipt photo">
                {form.attachmentUrl
                  ? <div className="flex h-10 items-center gap-3 text-sm"><a href={form.attachmentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 underline">View <ExternalLink size={13} /></a><button type="button" className="text-sindoor hover:underline" onClick={() => setForm({ ...form, attachmentUrl: '' })}>Remove</button></div>
                  : <FileButton label="Attach file" accept="image/*,application/pdf" onUploaded={(url) => setForm((f) => ({ ...f, attachmentUrl: url }))} />}
              </Field>
            </FormSection>
          </Card>
          <Card className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Products <span className="text-sindoor" aria-hidden="true">*</span></h2>
              <p className="text-sm text-stone-500">Search and add each design in the parcel.</p>
            </div>
            <ProductPicker onPick={(p) => setForm((f) => ({ ...f, items: [...f.items, { productId: p._id, sku: p.sku, name: p.name, orderedQty: 1, unitCost: p.purchasePrice || 0 }] }))} />
            {form.items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500">No products added yet.</p>
            ) : (
              <Table head={['Product', 'Qty', 'Unit cost', 'Line total', '']}>
                {form.items.map((l, i) => (
                  <tr key={i}>
                    <Td className="min-w-48"><b className="font-medium">{l.sku}</b> <span className="text-stone-600">{l.name}</span></Td>
                    <Td><Input type="number" min="1" aria-label={`Quantity for ${l.sku}`} className="w-20" value={l.orderedQty} onChange={(e) => setLine(i, 'orderedQty', e.target.value)} required /></Td>
                    <Td><div className="w-32"><MoneyInput aria-label={`Unit cost for ${l.sku}`} value={l.unitCost} onChange={(v) => setLine(i, 'unitCost', v)} /></div></Td>
                    <Td className="whitespace-nowrap font-medium">{rupees((Number(l.orderedQty) || 0) * (Number(l.unitCost) || 0))}</Td>
                    <Td><button type="button" aria-label={`Remove ${l.sku}`} className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-sindoor" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}><Trash2 size={16} /></button></Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card><Field label="Notes"><Textarea rows={3} value={form.notes} onChange={set('notes')} /></Field></Card>
        </div>
        {/* Bill summary: always visible beside the form on desktop. */}
        <Card className="h-fit space-y-4 lg:sticky lg:top-8">
          <h2 className="text-sm font-semibold text-stone-900">Bill</h2>
          <Field label="Transport / parcel charges"><MoneyInput value={form.transportCharges} onChange={set('transportCharges')} /></Field>
          <Field label="Other charges"><MoneyInput value={form.otherCharges} onChange={set('otherCharges')} /></Field>
          <dl className="space-y-1.5 border-t border-stone-100 pt-4 text-sm">
            <div className="flex justify-between"><dt className="text-stone-500">Goods ({pieces} pcs)</dt><dd>{rupees(goods)}</dd></div>
            <div className="flex justify-between"><dt className="text-stone-500">Charges</dt><dd>{rupees(charges)}</dd></div>
            <div className="flex justify-between border-t border-stone-100 pt-2 text-base font-semibold"><dt>Total</dt><dd>{rupees(goods + charges)}</dd></div>
          </dl>
          <p className="text-xs text-stone-500">Charges are spread over the pieces to work out each piece&rsquo;s landed cost.</p>
          {!id && (
            <div className="space-y-3 border-t border-stone-100 pt-4">
              <h3 className="text-sm font-semibold text-stone-900">Payment made now <span className="font-normal text-stone-500">(optional)</span></h3>
              <MoneyInput aria-label="Amount paid to supplier" value={form.payAmount} onChange={set('payAmount')} />
              <Select aria-label="Paid by" value={form.payMethod} onChange={set('payMethod')}>
                {PAY_METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
              <div className="flex justify-between text-sm"><span className="text-stone-500">Remaining to supplier</span><span className="font-semibold">{rupees(Math.max(0, goods + charges - (Number(form.payAmount) || 0)))}</span></div>
            </div>
          )}
        </Card>
      </div>
      <div className="sticky bottom-[calc(3.9rem+env(safe-area-inset-bottom))] z-10 md:bottom-0 -mx-4 mt-4 border-t border-stone-200/80 bg-cream/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy} icon={busy ? Loader2 : undefined}>{busy ? 'Saving…' : id ? 'Save changes' : 'Create purchase'}</Button>
          <Button variant="ghost" to={back}>Cancel</Button>
          {error && <div className="w-full sm:w-auto sm:flex-1"><ErrorText>{error}</ErrorText></div>}
        </div>
      </div>
    </form>
  );
}

export function PurchaseDetail() {
  const { id } = useParams();
  const { data: p, error, loading, reload } = useApi(`/purchases/${id}`);
  const { user } = useAuth();
  const [counts, setCounts] = useState({});
  const current = useShop();
  const [shop, setShop] = useState(current.shop); // header shop by default; '' when viewing both
  const [responsible, setResponsible] = useState('');
  const [paying, setPaying] = useState(false);
  const action = useAction();
  const toast = useToast();
  const confirm = useConfirm();
  if (loading && !p) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const pending = (l) => l.orderedQty - l.receivedQty - l.damagedQty;
  const open = ['ORDERED', 'IN_TRANSIT', 'PARTIAL'].includes(p.status);
  const nothingReceived = p.items.every((l) => l.receivedQty + l.damagedQty === 0);
  const totalPending = p.items.reduce((s, l) => s + pending(l), 0);
  const setCount = (lineId, k, v) => setCounts({ ...counts, [lineId]: { ...counts[lineId], [k]: v } });
  const entered = p.items.reduce((s, l) => s + (Number(counts[l._id]?.good) || 0) + (Number(counts[l._id]?.damaged) || 0), 0);

  const receive = (closeShort = false) => action.run(async () => {
    // Pieces typed in always need a shop, also when closing short; closing with nothing typed moves no stock.
    if (entered > 0 && !shop) throw new Error('Choose the shop receiving this parcel');
    const items = entered > 0 ? p.items.map((l) => ({ itemId: l._id, receivedQty: Number(counts[l._id]?.good) || 0, damagedQty: Number(counts[l._id]?.damaged) || 0 })) : [];
    await api(`/purchases/${id}/receive`, { method: 'POST', body: { items, closeShort, shop: shop || user.shops[0].code, responsible } });
    setCounts({});
    toast(closeShort ? 'Purchase closed' : `${entered} pieces received`);
    reload();
  });
  const closeShort = async () => {
    const ok = await confirm({
      title: 'Close this purchase?',
      body: `${totalPending} pending pieces will be treated as never arriving. The supplier bill stays the same; record a credit note if they refund you.`,
      confirmLabel: 'Close as short', danger: true,
    });
    if (ok) receive(true);
  };
  const changeStatus = async (status) => {
    if (status === 'CANCELLED') {
      const ok = await confirm({
        title: `Cancel ${p.purchaseNumber}?`, body: `It will no longer count towards the supplier balance.${p.paid ? ` ${rupees(p.paid)} already paid stays with the supplier as advance.` : ''} This cannot be undone.`,
        confirmLabel: 'Cancel purchase', cancelLabel: 'Keep purchase', danger: true,
      });
      if (!ok) return;
    }
    action.run(async () => {
      await api(`/purchases/${id}`, { method: 'PATCH', body: { status } });
      toast(status === 'CANCELLED' ? 'Purchase cancelled' : 'Marked in transit');
      reload();
    });
  };
  const fillAll = () => setCounts(Object.fromEntries(p.items.map((l) => [l._id, { good: pending(l), damaged: 0 }])));

  return (
    <div className="space-y-6">
      <PageHeader title={p.purchaseNumber} subtitle={`${p.supplierId?.name || 'Supplier'}, ${fmtDate(p.purchaseDate)}`} back={{ to: '/purchases', label: 'Purchases' }}>
        <StatusBadge status={p.status} />
        {p.status === 'ORDERED' && <Button variant="outline" icon={Truck} onClick={() => changeStatus('IN_TRANSIT')}>Mark in transit</Button>}
        {open && nothingReceived && <Button variant="outline" icon={Pencil} to={`/purchases/${id}/edit`}>Edit</Button>}
        {open && nothingReceived && <Button variant="danger" icon={XCircle} onClick={() => changeStatus('CANCELLED')}>Cancel purchase</Button>}
      </PageHeader>
      <Card>
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-stone-500">Supplier</dt><dd className="mt-0.5"><Link to={`/suppliers/${p.supplierId?._id}`} className="font-medium text-brand-700 hover:underline">{p.supplierId?.name}</Link></dd></div>
          <div><dt className="text-stone-500">Invoice no.</dt><dd className="mt-0.5">{p.invoiceNo || <span className="text-stone-400">Not entered</span>}</dd></div>
          <div><dt className="text-stone-500">Parcel / LR no.</dt><dd className="mt-0.5">{p.parcelNumber || <span className="text-stone-400">Not entered</span>}</dd></div>
          <div>
            <dt className="text-stone-500">Total bill</dt>
            <dd className="mt-0.5"><span className="font-semibold">{rupees(p.totalAmount)}</span> <span className="text-xs text-stone-500">incl. {rupees(p.transportCharges + p.otherCharges)} charges</span></dd>
          </div>
          <div><dt className="text-stone-500">Paid</dt><dd className="mt-0.5 font-medium">{rupees(p.paid)}</dd></div>
          <div>
            <dt className="text-stone-500">Remaining for this purchase</dt>
            <dd className={`mt-0.5 font-semibold ${p.remaining > 0 ? 'text-sindoor' : 'text-brand-700'}`}>{rupees(p.remaining)}</dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-2 flex items-end">
            {p.status !== 'CANCELLED' && p.remaining > 0 && <Button variant="outline" icon={IndianRupee} onClick={() => setPaying(true)}>Record payment</Button>}
          </div>
          {p.payments?.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-4">
              <dt className="text-stone-500">Payments</dt>
              <dd className="mt-1 flex flex-wrap gap-2">
                {p.payments.map((x) => <span key={x._id} className="rounded-md bg-stone-50 px-2 py-1 text-xs ring-1 ring-stone-200">{fmtDate(x.date)} · {METHOD_LABEL[x.method]} · <b>{rupees(x.amount)}</b></span>)}
              </dd>
            </div>
          )}
          {(p.attachmentUrl || p.notes) && (
            <div className="sm:col-span-2 lg:col-span-4">
              {p.attachmentUrl && <a href={p.attachmentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">View invoice attachment <ExternalLink size={13} /></a>}
              {p.notes && <p className="mt-1 text-stone-600">{p.notes}</p>}
            </div>
          )}
        </dl>
      </Card>

      <div>
        <h2 className="text-base font-semibold text-stone-900">{open ? 'Receive parcel' : 'Items'}</h2>
        {open && <p className="mb-3 text-sm text-stone-500">Purchasing is common for both shops. Choose which shop is receiving the parcel, count each product, then enter good and damaged pieces. Good pieces become Available in that shop; damaged pieces go to the damage register. Anything not entered stays pending.</p>}
        {open && (
          <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
            <Field label="Receiving shop" required>
              <Select value={shop} onChange={(e) => setShop(e.target.value)} required>
                <option value="">Choose shop</option>
                {user.shops.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="Checked by" hint="Recorded on damaged pieces"><Input value={responsible} onChange={(e) => setResponsible(e.target.value)} placeholder="Staff name (optional)" /></Field>
          </div>
        )}
        <div className={open ? '' : 'mt-3'}>
          <Table head={['Product', 'Ordered', 'Received', 'Damaged', 'Pending', 'Unit cost', 'Landed cost', ...(open ? ['Good now', 'Damaged now'] : [])]}>
            {p.items.map((l) => (
              <tr key={l._id}>
                <Td className="min-w-48"><b className="font-medium">{l.sku}</b> <span className="text-stone-600">{l.name}</span></Td>
                <Td>{l.orderedQty}</Td>
                <Td className="text-brand-700">{l.receivedQty}</Td>
                <Td className={l.damagedQty ? 'text-sindoor' : 'text-stone-300'}>{l.damagedQty}</Td>
                <Td className={pending(l) ? 'font-semibold' : 'text-stone-300'}>{pending(l)}</Td>
                <Td className="whitespace-nowrap">{rupees(l.unitCost)}</Td>
                <Td className="whitespace-nowrap">{rupees(l.landedUnitCost)}</Td>
                {open && (
                  <>
                    <Td><Input type="number" min="0" max={pending(l)} aria-label={`Good pieces for ${l.sku}`} className="w-20" disabled={!pending(l)} value={counts[l._id]?.good ?? ''} onChange={(e) => setCount(l._id, 'good', e.target.value)} /></Td>
                    <Td><Input type="number" min="0" max={pending(l)} aria-label={`Damaged pieces for ${l.sku}`} className="w-20" disabled={!pending(l)} value={counts[l._id]?.damaged ?? ''} onChange={(e) => setCount(l._id, 'damaged', e.target.value)} /></Td>
                  </>
                )}
              </tr>
            ))}
          </Table>
        </div>
        {open && (
          <div className="mt-4 space-y-3">
            <ErrorText>{action.error}</ErrorText>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={action.busy || entered === 0} icon={action.busy ? Loader2 : PackageCheck} onClick={() => receive(false)}>
                {action.busy ? 'Saving…' : entered ? `Receive ${entered} piece${entered === 1 ? '' : 's'}` : 'Receive pieces'}
              </Button>
              <Button variant="outline" icon={Check} onClick={fillAll}>Fill: all pending arrived good</Button>
              {p.status === 'PARTIAL' && <Button variant="ghost" onClick={closeShort}>Close as short</Button>}
            </div>
          </div>
        )}
      </div>
      {paying && <PayModal purchase={p} onClose={() => setPaying(false)} onDone={() => { setPaying(false); reload(); }} />}
    </div>
  );
}

function PayModal({ purchase, onClose, onDone }) {
  const [form, setForm] = useState({ amount: purchase.remaining, method: 'CASH', date: toInputDate(new Date()), note: '' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/purchases/${purchase._id}/payments`, { method: 'POST', body: { ...form, amount: Number(form.amount) || 0, date: dateInputToIso(form.date) } });
      toast('Payment recorded');
      onDone();
    });
  };
  return (
    <Modal title={`Pay for ${purchase.purchaseNumber}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-stone-600">Remaining: <b>{rupees(purchase.remaining)}</b></p>
        <Field label="Amount" required><MoneyInput value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} required /></Field>
        <Field label="Paid by"><Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{PAY_METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="UTR / cheque no. (optional)" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save payment'}</Button>
      </form>
    </Modal>
  );
}
