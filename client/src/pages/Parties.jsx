import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IndianRupee, Pencil, Search, UserPlus } from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDate, toInputDate, dateInputToIso, METHOD_LABEL } from '../lib.js';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, MoneyInput, PageHeader, Pagination, Select, STATUS_TONE, Stat, StatStrip, Table, Td, Textarea, useAction } from '../ui.jsx';

const META = {
  customers: { title: 'Customers', one: 'Customer', owes: 'Owes us (Udhaar)', payLabel: 'Record payment received' },
  suppliers: { title: 'Suppliers', one: 'Supplier', owes: 'We owe', payLabel: 'Record payment made' },
};

export function PartyList({ type }) {
  const meta = META[type];
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const list = useListQuery(`/${type}`, { q: search }, { sort: 'name' });
  const { data, rows, error, loading, reload } = list;
  const totalDue = data?.summary?.outstanding ?? 0;
  return (
    <div>
      <PageHeader title={meta.title}>
        <Button icon={UserPlus} onClick={() => setEditing({})}>Add {meta.one.toLowerCase()}</Button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="relative w-full max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input className="pl-9" aria-label="Search" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="text-sm">Total outstanding: <b className="text-red-700">{rupees(totalDue)}</b></div>
      </div>
      <ErrorText>{error}</ErrorText>
      {loading && !rows ? <Loading /> : rows?.length === 0 ? <Empty>{search ? 'No match.' : 'None yet.'}</Empty> : (
        <Table
          head={[{ label: 'Name', key: 'name' }, { label: 'Phone', key: 'phone' }, type === 'suppliers' ? { label: 'City', key: 'city' } : 'Address',
            { label: meta.owes, key: 'balance', firstDir: 'desc' }]}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => (
            <tr key={p._id}>
              <Td><Link to={`/${type}/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.name}</Link></Td>
              <Td>{p.phone}</Td>
              <Td>{type === 'suppliers' ? p.city : p.address}</Td>
              <Td className={`font-semibold ${p.balance > 0 ? 'text-sindoor' : 'text-stone-500'}`}>{p.balance < 0 ? <>{rupees(-p.balance)} <span className="text-xs font-normal">advance</span></> : rupees(p.balance)}</Td>
            </tr>
          ))}
        </Table>
      )}
      {editing && <PartyModal type={type} party={editing} onClose={() => setEditing(null)} onDone={reload} />}
    </div>
  );
}

function PartyModal({ type, party, onClose, onDone }) {
  const [form, setForm] = useState({ name: '', phone: '', city: '', address: '', notes: '', openingBalance: 0, isActive: true, ...party });
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { name: form.name, phone: form.phone, city: form.city, address: form.address, notes: form.notes, openingBalance: Number(form.openingBalance) || 0, isActive: form.isActive };
      if (party._id) await api(`/${type}/${party._id}`, { method: 'PATCH', body });
      else await api(`/${type}`, { method: 'POST', body });
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`${party._id ? 'Edit' : 'Add'} ${META[type].one}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><Input value={form.name} onChange={set('name')} required autoFocus /></Field>
        <Field label="Phone"><Input inputMode="tel" value={form.phone} onChange={set('phone')} /></Field>
        <Field label="City"><Input value={form.city} onChange={set('city')} /></Field>
        <Field label="Address"><Textarea value={form.address} onChange={set('address')} /></Field>
        <Field label="Opening balance" hint={type === 'customers' ? 'Old Udhaar they already owe' : 'Amount already owed to supplier'}>
          <MoneyInput value={form.openingBalance} onChange={set('openingBalance')} />
        </Field>
        <Field label="Notes"><Textarea value={form.notes} onChange={set('notes')} /></Field>
        {party._id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Active</label>}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save'}</Button>
      </form>
    </Modal>
  );
}

export function PartyDetail({ type }) {
  const { id } = useParams();
  const meta = META[type];
  const { data: p, error, loading, reload } = useApi(`/${type}/${id}`);
  const ledger = useListQuery(`/${type}/${id}/ledger`, {}, { sort: 'seq', dir: 'desc' });
  const purchases = useListQuery(type === 'suppliers' ? '/purchases' : null, { supplierId: id }, { sort: 'purchaseDate', dir: 'desc' });
  const bills = useListQuery(type === 'customers' ? '/sales' : null, { customerId: id }, { sort: 'saleDate', dir: 'desc' });
  const reloadAll = () => { reload(); ledger.reload(); };
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  if (loading && !p) return <Loading />;
  if (error) return <ErrorText>{error}</ErrorText>;
  return (
    <div className="space-y-6">
      <PageHeader title={p.name} back={{ to: `/${type}`, label: meta.title }}>
        <Button variant="outline" icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>
        <Button icon={IndianRupee} onClick={() => setPaying(true)}>{meta.payLabel}</Button>
      </PageHeader>
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="text-sm">
          {p.phone && <div>{p.phone}</div>}
          {p.city && <div>{p.city}</div>}
          {p.address && <div className="text-stone-500">{p.address}</div>}
          {p.notes && <div className="mt-2 text-xs text-stone-500">{p.notes}</div>}
          {!p.isActive && <Badge>Inactive</Badge>}
        </Card>
        <StatStrip className="grid-cols-3 sm:col-span-3">
          <Stat label={type === 'suppliers' ? 'Total purchases' : 'Total Udhaar'} value={rupees(p.charged)} />
        <Stat label="Paid" value={rupees(p.paid)} />
        <Stat label={p.balance < 0 ? (type === 'customers' ? 'Advance with us' : 'Paid in advance') : meta.owes} value={rupees(Math.abs(p.balance))} tone={p.balance > 0 ? 'red' : 'brand'} />
        </StatStrip>
      </div>
      <div>
        <h2 className="mb-2 text-base font-semibold text-stone-900">Ledger</h2>
        <Table
          head={[{ label: 'Date', key: 'seq', firstDir: 'desc' }, 'Entry', { label: 'Amount', key: 'amount', firstDir: 'desc' }, 'Balance', 'Note']}
          {...ledger.sortProps} footer={<Pagination {...ledger.pageProps} />}
        >
          {ledger.rows?.map((l) => (
            <tr key={l.seq}>
              <Td className="whitespace-nowrap">{fmtDate(l.date)}</Td>
              <Td>{l.type === 'PAYMENT' ? `Payment (${METHOD_LABEL[l.ref]})` : l.type === 'OPENING' ? 'Opening balance'
                : type === 'suppliers' ? <Link className="underline" to={`/purchases/${l.refId}`}>{l.ref}</Link> : `Sale ${l.ref}`}</Td>
              <Td className={l.amount < 0 ? 'text-brand-700' : ''}>{rupees(l.amount)}</Td>
              <Td className="font-semibold">{rupees(l.balance)}</Td>
              <Td className="text-xs text-stone-500">{l.note}</Td>
            </tr>
          ))}
        </Table>
      </div>
      {type === 'customers' && bills.rows && (
        <div>
          <h2 className="mb-2 text-base font-semibold text-stone-900">Bills <span className="font-normal text-stone-500">(all payment methods)</span></h2>
          {bills.rows.length === 0 ? <Card><Empty>No bills for this customer yet.</Empty></Card> : (
            <Table
              head={[{ label: 'Date', key: 'saleDate', firstDir: 'desc' }, { label: 'Invoice', key: 'invoiceNumber', firstDir: 'desc' }, 'Items',
                { label: 'Payment', key: 'paymentMethod' }, { label: 'Total', key: 'totalAmount', firstDir: 'desc' }, '']}
              {...bills.sortProps} footer={<Pagination {...bills.pageProps} />}
            >
              {bills.rows.map((b) => (
                <tr key={b._id} className={b.status === 'CANCELLED' ? 'opacity-60' : ''}>
                  <Td className="whitespace-nowrap">{fmtDate(b.saleDate)}</Td>
                  <Td className="font-medium">{b.invoiceNumber}</Td>
                  <Td className="text-xs">{b.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</Td>
                  <Td>{METHOD_LABEL[b.paymentMethod]}</Td>
                  <Td className="font-semibold">{rupees(b.totalAmount)}</Td>
                  <Td>{b.status === 'CANCELLED' && <Badge tone="red">Cancelled</Badge>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}
      {type === 'suppliers' && purchases.rows && (
        <div>
          <h2 className="mb-2 text-base font-semibold text-stone-900">Purchases &amp; parcels</h2>
          <Table
            head={[{ label: 'Date', key: 'purchaseDate', firstDir: 'desc' }, { label: 'Purchase', key: 'purchaseNumber', firstDir: 'desc' }, 'Parcel', 'Pieces',
              { label: 'Amount', key: 'totalAmount', firstDir: 'desc' }, { label: 'Status', key: 'status' }]}
            {...purchases.sortProps} footer={<Pagination {...purchases.pageProps} />}
          >
            {purchases.rows.map((x) => (
              <tr key={x._id}>
                <Td>{fmtDate(x.purchaseDate)}</Td>
                <Td><Link to={`/purchases/${x._id}`} className="text-brand-800 underline">{x.purchaseNumber}</Link></Td>
                <Td>{x.parcelNumber}</Td>
                <Td>{x.items.reduce((s, i) => s + i.orderedQty, 0)}</Td>
                <Td>{rupees(x.totalAmount)}</Td>
                <Td><Badge tone={STATUS_TONE[x.status]}>{x.status.replace('_', ' ')}</Badge></Td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      {paying && <PaymentModal type={type} party={p} onClose={() => setPaying(false)} onDone={reloadAll} />}
      {editing && <PartyModal type={type} party={p} onClose={() => setEditing(false)} onDone={reloadAll} />}
    </div>
  );
}

function PaymentModal({ type, party, onClose, onDone }) {
  const [form, setForm] = useState({ amount: Math.max(0, party.balance) || '', method: type === 'customers' ? 'CASH' : 'BANK', date: toInputDate(new Date()), note: '' });
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/${type}/${party._id}/payments`, { method: 'POST', body: { amount: Number(form.amount), method: form.method, date: dateInputToIso(form.date), note: form.note } });
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={META[type].payLabel} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm">{party.balance < 0 ? <>{party.name} has <b>{rupees(-party.balance)}</b> paid in advance.</> : <>{party.name} has <b>{rupees(party.balance)}</b> outstanding.</>}</p>
        <Field label="Amount"><MoneyInput value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} required /></Field>
        <Field label="Method">
          <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            {['CASH', 'UPI', 'BANK', 'CREDIT_NOTE'].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </Select>
        </Field>
        <Field label="Date"><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></Field>
        <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save payment'}</Button>
      </form>
    </Modal>
  );
}
