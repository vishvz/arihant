import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, ArrowRight, BookmarkCheck, Loader2, PackageCheck, Plus, Search, Trash2, TriangleAlert, Undo2, XCircle } from 'lucide-react';
import { api, rupees, useListQuery, fmtDate, fmtDateTime, DAMAGE_STATUS } from '../lib.js';
import {
  Badge, Button, Card, Empty, ErrorState, ErrorText, ExportButton, Field, Input, Modal, PageHeader, Pagination, Select, Table, TableSkeleton, Td, Toolbar,
  useAction, useConfirm, useToast,
} from '../ui.jsx';
import { useShop } from '../App.jsx';
import { ProductPicker } from './Purchases.jsx';

const TABS = [['transfers', 'Transfers'], ['bookings', 'Booked (reserved)'], ['damage', 'Damage register']];

export default function Stock() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'transfers';
  const shopState = useShop();
  return (
    <div>
      <PageHeader title="Transfers & damage" subtitle="Move stock between shops, hold pieces for customers, and track damaged pieces" />
      <div role="tablist" aria-label="Stock sections" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200">
        {TABS.map(([k, label]) => (
          <button
            key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? 'border-brand-700 text-brand-800' : 'border-transparent text-stone-500 hover:text-stone-800'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'transfers' && <Transfers {...shopState} />}
      {tab === 'bookings' && <Bookings {...shopState} />}
      {tab === 'damage' && <DamageRegister {...shopState} />}
    </div>
  );
}

const TRANSFER_TONE = { SENT: 'blue', RECEIVED: 'green', CANCELLED: 'red' };
const TRANSFER_LABEL = { SENT: 'On the way', RECEIVED: 'Received', CANCELLED: 'Cancelled' };

function Transfers({ shop, shops, name }) {
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useListQuery('/stock/transfers', { shop, status }, { sort: 'createdAt', dir: 'desc' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const confirm = useConfirm();
  const receive = (t) => run(async () => {
    await api(`/stock/transfers/${t._id}/receive`, { method: 'POST', body: {} });
    toast(`${t.transferNumber} received in ${name(t.toShop)}`);
    list.reload();
  });
  const cancel = async (t) => {
    const ok = await confirm({ title: `Cancel ${t.transferNumber}?`, body: `Pieces go back to Available in ${name(t.fromShop)}.`, confirmLabel: 'Cancel transfer', danger: true });
    if (!ok) return;
    run(async () => {
      await api(`/stock/transfers/${t._id}/cancel`, { method: 'POST', body: { reason: 'Cancelled by admin' } });
      toast('Transfer cancelled');
      list.reload();
    });
  };
  return (
    <div>
      <Toolbar>
        <Select aria-label="Status" className="w-full sm:w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All transfers</option>
          {Object.entries(TRANSFER_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <Button icon={Plus} className="ml-auto" onClick={() => setCreating(true)}>New transfer</Button>
      </Toolbar>
      <p className="mb-3 text-xs text-stone-500">Sent pieces leave Available in the sending shop and show as In transit at the receiving shop. They can be sold only after the receiving shop taps Received.</p>
      <ErrorText>{error}</ErrorText>
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.rows ? <TableSkeleton cols={6} /> : list.rows?.length === 0 ? (
        <Card className="p-0"><Empty icon={ArrowLeftRight} title="No transfers" action={<Button icon={Plus} onClick={() => setCreating(true)}>New transfer</Button>}>Send stock from one shop to the other.</Empty></Card>
      ) : (
        <Table head={[{ label: 'Sent', key: 'createdAt', firstDir: 'desc' }, 'No.', 'Route', 'Items', 'Status', '']} titleCol={1} {...list.sortProps} footer={<Pagination {...list.pageProps} />}>
          {list.rows?.map((t) => (
            <tr key={t._id}>
              <Td className="whitespace-nowrap text-xs text-stone-500">{fmtDateTime(t.createdAt)}<div>{t.createdBy?.name}</div></Td>
              <Td className="font-medium">{t.transferNumber}</Td>
              <Td className="whitespace-nowrap text-xs">{name(t.fromShop)} <ArrowRight size={12} className="inline" aria-label="to" /> {name(t.toShop)}</Td>
              <Td className="min-w-48 text-xs">{t.items.map((i) => `${i.sku} × ${i.qty}`).join(', ')}{t.note && <div className="text-stone-500">{t.note}</div>}</Td>
              <Td><Badge tone={TRANSFER_TONE[t.status]}>{TRANSFER_LABEL[t.status]}</Badge>{t.receivedAt && t.status === 'RECEIVED' && <div className="text-xs text-stone-500">{fmtDate(t.receivedAt)}</div>}</Td>
              <Td>
                {t.status === 'SENT' && (
                  <div className="flex justify-end gap-1">
                    <Button disabled={busy} icon={PackageCheck} onClick={() => receive(t)}>Received</Button>
                    <Button variant="dangerGhost" disabled={busy} icon={XCircle} onClick={() => cancel(t)} aria-label={`Cancel ${t.transferNumber}`} />
                  </div>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {creating && <NewTransfer shops={shops} initialFrom={shop || shops[0].code} onClose={() => setCreating(false)} onDone={() => { setCreating(false); list.reload(); }} />}
    </div>
  );
}

function NewTransfer({ shops, initialFrom, onClose, onDone }) {
  const [form, setForm] = useState({ fromShop: initialFrom, toShop: shops.find((s) => s.code !== initialFrom).code, note: '', items: [] });
  const { busy, error, run } = useAction();
  const toast = useToast();
  // Lines were picked against the old shop's stock, so changing the sending shop starts the list again.
  const setFrom = (fromShop) => setForm({ ...form, fromShop, toShop: shops.find((s) => s.code !== fromShop).code, items: [] });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!form.items.length) throw new Error('Add at least one product');
      const t = await api('/stock/transfers', { method: 'POST', body: { ...form, items: form.items.map((i) => ({ productId: i.productId, qty: Number(i.qty) })) } });
      toast(`${t.transferNumber} sent`);
      onDone();
    });
  };
  return (
    <Modal title="New transfer" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From shop"><Select value={form.fromShop} onChange={(e) => setFrom(e.target.value)}>{shops.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</Select></Field>
          <Field label="To shop"><Input value={shops.find((s) => s.code === form.toShop).name} disabled /></Field>
        </div>
        <ProductPicker key={form.fromShop} shop={form.fromShop} inStockOnly placeholder="Search a product to send…" onPick={(p) => setForm((f) => (f.items.some((i) => i.productId === p._id) ? f : { ...f, items: [...f.items, { productId: p._id, sku: p.sku, name: p.name, max: p.stock?.[f.fromShop]?.available || 0, qty: 1 }] }))} />
        {form.items.length > 0 && (
          <Table head={['Product', 'Available', 'Send', '']}>
            {form.items.map((l, i) => (
              <tr key={l.productId}>
                <Td><b className="font-medium">{l.sku}</b> <span className="text-stone-600">{l.name}</span></Td>
                <Td>{l.max}</Td>
                <Td><Input type="number" min="1" max={l.max} className="w-20" aria-label={`Pieces of ${l.sku}`} value={l.qty} onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)) })} required /></Td>
                <Td><button type="button" aria-label={`Remove ${l.sku}`} className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-sindoor" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}><Trash2 size={16} /></button></Td>
              </tr>
            ))}
          </Table>
        )}
        <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. sent with Raju (optional)" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} icon={busy ? Loader2 : ArrowLeftRight} className="w-full">{busy ? 'Sending…' : 'Send transfer'}</Button>
      </form>
    </Modal>
  );
}

function Bookings({ shop, name }) {
  const [status, setStatus] = useState('ACTIVE');
  const list = useListQuery('/stock/reservations', { shop, status }, { sort: 'createdAt', dir: 'desc' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const release = (b) => run(async () => {
    await api(`/stock/reservations/${b._id}/release`, { method: 'POST', body: {} });
    toast(`${b.qty} × ${b.sku} back to Available in ${name(b.shop)}`);
    list.reload();
  });
  return (
    <div>
      <Toolbar>
        <Select aria-label="Status" className="w-full sm:w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="ACTIVE">Active bookings</option>
          <option value="RELEASED">Released</option>
        </Select>
      </Toolbar>
      <p className="mb-3 text-xs text-stone-500">Book pieces from a product page (Book button). When the customer comes, tap Release, then sell from Quick Sale.</p>
      <ErrorText>{error}</ErrorText>
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.rows ? <TableSkeleton cols={6} /> : list.rows?.length === 0 ? (
        <Card className="p-0"><Empty icon={BookmarkCheck} title={status === 'ACTIVE' ? 'No active bookings' : 'Nothing released yet'}>Open a product and tap Book to hold pieces for a customer.</Empty></Card>
      ) : (
        <Table head={[{ label: 'Booked', key: 'createdAt', firstDir: 'desc' }, 'Product', 'Shop', 'Pieces', 'Customer', '']} titleCol={1} {...list.sortProps} footer={<Pagination {...list.pageProps} />}>
          {list.rows?.map((b) => (
            <tr key={b._id}>
              <Td className="whitespace-nowrap text-xs text-stone-500">{fmtDateTime(b.createdAt)}</Td>
              <Td><Link to={`/products/${b.productId}`} className="font-medium hover:text-brand-700">{b.sku}</Link> <span className="text-stone-600">{b.name}</span></Td>
              <Td className="whitespace-nowrap text-xs">{name(b.shop)}</Td>
              <Td className="font-semibold">{b.qty}</Td>
              <Td>{b.customerName}{b.customerId?.phone && <span className="ml-1 text-xs text-stone-500">{b.customerId.phone}</span>}{b.note && <div className="text-xs text-stone-500">{b.note}</div>}</Td>
              <Td>{b.status === 'ACTIVE' ? <Button variant="outline" disabled={busy} icon={Undo2} onClick={() => release(b)}>Release</Button> : <span className="text-xs text-stone-500">Released {fmtDate(b.releasedAt)}</span>}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

const DAMAGE_TONE = { PENDING: 'red', REPAIRED: 'green', RETURNED: 'blue', WRITTEN_OFF: 'gray' };
const SOURCE_LABEL = { MANUAL: 'Found in shop', PURCHASE: 'Arrived damaged', RETURN: 'Customer return' };

function DamageRegister({ shop, name }) {
  const [status, setStatus] = useState('PENDING');
  const [q, setQ] = useState('');
  const [resolving, setResolving] = useState(null);
  const filters = { shop, status, q: q.trim() };
  const list = useListQuery('/stock/damages', filters, { sort: 'date', dir: 'desc' });
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
  qs.set('format', 'xlsx');
  return (
    <div>
      <Toolbar>
        <div className="relative w-full sm:w-64">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input type="search" className="pl-9" aria-label="Search damage register" placeholder="SKU, product, reason, staff…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Outcome" className="w-full sm:w-52" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All entries</option>
          {Object.entries(DAMAGE_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <div className="ml-auto"><ExportButton href={`/api/v1/stock/damages?${qs}`}>Export Excel</ExportButton></div>
      </Toolbar>
      <p className="mb-3 text-xs text-stone-500">Damaged pieces are never sellable. Mark them Repaired (back to Available), Returned to supplier, or Written off.</p>
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.rows ? <TableSkeleton cols={8} /> : list.rows?.length === 0 ? (
        <Card className="p-0"><Empty icon={TriangleAlert} title="No damage entries">Pieces marked damaged on a product page, in a parcel, or in a customer return show up here.</Empty></Card>
      ) : (
        <Table head={[{ label: 'Date', key: 'date', firstDir: 'desc' }, { label: 'Product', key: 'sku' }, 'Shop', { label: 'Qty', key: 'qty', firstDir: 'desc' }, 'Reason', 'Cost', 'Responsible', { label: 'Outcome', key: 'status' }]} titleCol={1} {...list.sortProps} footer={<Pagination {...list.pageProps} />}>
          {list.rows?.map((d) => (
            <tr key={d._id}>
              <Td className="whitespace-nowrap text-xs text-stone-500">{fmtDate(d.date)}</Td>
              <Td className="min-w-40"><Link to={`/products/${d.productId}`} className="font-medium hover:text-brand-700">{d.sku}</Link><div className="text-xs text-stone-600">{d.name}</div></Td>
              <Td className="whitespace-nowrap text-xs">{name(d.shop)}</Td>
              <Td className="font-semibold">{d.qty}</Td>
              <Td className="min-w-40 text-xs">{d.reason}<div className="text-stone-500">{SOURCE_LABEL[d.source]}</div></Td>
              <Td className="whitespace-nowrap text-xs">{rupees(d.unitCost)} each<div className="font-medium">{rupees(d.unitCost * d.qty)}</div></Td>
              <Td className="text-xs">{d.responsible || <span className="text-stone-300">—</span>}</Td>
              <Td>
                {d.status === 'PENDING'
                  ? <Button variant="outline" onClick={() => setResolving(d)}>Decide</Button>
                  : <div><Badge tone={DAMAGE_TONE[d.status]}>{DAMAGE_STATUS[d.status]}</Badge>{d.resolvedNote && <div className="mt-0.5 text-xs text-stone-500">{d.resolvedNote}</div>}</div>}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {resolving && <ResolveDamage damage={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); list.reload(); }} />}
    </div>
  );
}

function ResolveDamage({ damage, onClose, onDone }) {
  const [form, setForm] = useState({ status: 'REPAIRED', note: '', qty: damage.qty });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const help = {
    REPAIRED: 'Pieces go back to Available and can be sold again.',
    RETURNED: 'Pieces leave stock. Record any supplier credit on the supplier page.',
    WRITTEN_OFF: 'Pieces leave stock as a loss.',
  };
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/stock/damages/${damage._id}/resolve`, { method: 'POST', body: { ...form, qty: Number(form.qty) } });
      toast(`${form.qty} × ${damage.sku}: ${DAMAGE_STATUS[form.status].toLowerCase()}`);
      onDone();
    });
  };
  return (
    <Modal title={`${damage.qty} × ${damage.sku} damaged`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-stone-600">{damage.reason}</p>
        <Field label="What happened to it?" hint={help[form.status]}>
          <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            {['REPAIRED', 'RETURNED', 'WRITTEN_OFF'].map((k) => <option key={k} value={k}>{DAMAGE_STATUS[k]}</option>)}
          </Select>
        </Field>
        {damage.qty > 1 && (
          <Field label="How many pieces" hint={`Out of ${damage.qty}. The rest stay pending, so you can decide them separately.`}>
            <Input type="number" min="1" max={damage.qty} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required />
          </Field>
        )}
        <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. tailor fixed border, sent back with parcel" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save outcome'}</Button>
      </form>
    </Modal>
  );
}
