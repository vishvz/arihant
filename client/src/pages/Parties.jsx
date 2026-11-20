import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IndianRupee, MapPin, Pencil, Phone, Search, Store, UserPlus, Users } from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDate, toInputDate, dateInputToIso, METHOD_LABEL } from '../lib.js';
import {
  Badge, Button, Card, Empty, ErrorState, ErrorText, Field, Input, Loading, Modal, MoneyInput, PageHeader, Pagination, Select, Stat, StatStrip,
  StatusBadge, Table, TableSkeleton, Td, Textarea, Toolbar, useAction, useToast,
} from '../ui.jsx';

const META = {
  customers: {
    title: 'Customers', one: 'Customer', owes: 'Owes us (Udhaar)', payLabel: 'Record payment received', icon: Users,
    subtitle: 'People who buy from the shop, and any Udhaar they owe', empty: 'Customers are added here or straight from Quick Sale.',
  },
  suppliers: {
    title: 'Suppliers', one: 'Supplier', owes: 'We owe', payLabel: 'Record payment made', icon: Store,
    subtitle: 'Who you buy from, and what is still to be paid', empty: 'Add your Surat suppliers to start recording purchases.',
  },
};

const Balance = ({ value }) => (value < 0
  ? <span className="font-semibold text-brand-700">{rupees(-value)} <span className="text-xs font-normal text-stone-500">advance</span></span>
  : <span className={`font-semibold ${value > 0 ? 'text-sindoor' : 'text-stone-400'}`}>{rupees(value)}</span>);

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
      <PageHeader title={meta.title} subtitle={meta.subtitle}>
        <Button icon={UserPlus} onClick={() => setEditing({})}>Add {meta.one.toLowerCase()}</Button>
      </PageHeader>
      <Toolbar className="items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input type="search" className="pl-9" aria-label={`Search ${meta.title.toLowerCase()}`} placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="px-1 text-sm text-stone-600">
          {type === 'customers' ? 'Total Udhaar outstanding' : 'Total still to pay'}: <b className={totalDue ? 'text-sindoor' : 'text-stone-900'}>{rupees(totalDue)}</b>
        </div>
      </Toolbar>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !rows ? <TableSkeleton cols={4} /> : rows?.length === 0 ? (
        <Card className="p-0">
          {search
            ? <Empty icon={Search} title={`No ${meta.title.toLowerCase()} match “${search}”`} action={<Button variant="outline" onClick={() => setQ('')}>Clear search</Button>} />
            : <Empty icon={meta.icon} title={`No ${meta.title.toLowerCase()} yet`} action={<Button icon={UserPlus} onClick={() => setEditing({})}>Add {meta.one.toLowerCase()}</Button>}>{meta.empty}</Empty>}
        </Card>
      ) : (
        <Table
          head={[{ label: 'Name', key: 'name' }, { label: 'Phone', key: 'phone' }, type === 'suppliers' ? { label: 'City', key: 'city' } : 'Address',
            { label: meta.owes, key: 'balance', firstDir: 'desc' }]}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => (
            <tr key={p._id} className="transition-colors hover:bg-stone-50/70">
              <Td className="min-w-40"><Link to={`/${type}/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.name}</Link>{!p.isActive && <span className="ml-2"><Badge>Inactive</Badge></span>}</Td>
              <Td className="whitespace-nowrap text-stone-600">{p.phone || <span className="text-stone-300">None</span>}</Td>
              <Td className="max-w-xs truncate text-stone-600">{(type === 'suppliers' ? p.city : p.address) || <span className="text-stone-300">None</span>}</Td>
              <Td className="whitespace-nowrap"><Balance value={p.balance} /></Td>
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
  const toast = useToast();
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { name: form.name, phone: form.phone, city: form.city, address: form.address, notes: form.notes, openingBalance: Number(form.openingBalance) || 0, isActive: form.isActive };
      if (party._id) await api(`/${type}/${party._id}`, { method: 'PATCH', body });
      else await api(`/${type}`, { method: 'POST', body });
      toast(party._id ? `${form.name} saved` : `${form.name} added`);
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`${party._id ? 'Edit' : 'Add'} ${META[type].one.toLowerCase()}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" required><Input value={form.name} onChange={set('name')} required autoFocus /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" hint={type === 'customers' ? 'Used to send WhatsApp bills' : undefined}><Input inputMode="tel" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="City"><Input value={form.city} onChange={set('city')} /></Field>
        </div>
        <Field label="Address"><Textarea value={form.address} onChange={set('address')} /></Field>
        <Field label="Opening balance" hint={type === 'customers' ? 'Old Udhaar they already owe' : 'Amount already owed to this supplier'}>
          <MoneyInput value={form.openingBalance} onChange={set('openingBalance')} />
        </Field>
        <Field label="Notes"><Textarea value={form.notes} onChange={set('notes')} /></Field>
        {party._id && <label className="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Active</label>}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : party._id ? 'Save changes' : `Add ${META[type].one.toLowerCase()}`}</Button>
      </form>
    </Modal>
  );
}

const Section = ({ title, hint, children }) => (
  <section>
    <div className="mb-3">
      <h2 className="text-base font-semibold text-stone-900">{title}</h2>
      {hint && <p className="text-sm text-stone-500">{hint}</p>}
    </div>
    {children}
  </section>
);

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
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const contact = [p.phone && [Phone, p.phone], (p.city || p.address) && [MapPin, [p.address, p.city].filter(Boolean).join(', ')]].filter(Boolean);
  return (
    <div className="space-y-8">
      <PageHeader title={p.name} subtitle={meta.one} back={{ to: `/${type}`, label: meta.title }}>
        {!p.isActive && <Badge>Inactive</Badge>}
        <Button variant="outline" icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>
        <Button icon={IndianRupee} onClick={() => setPaying(true)}>{meta.payLabel}</Button>
      </PageHeader>
      <div className="grid gap-3 lg:grid-cols-4">
        <Card className="space-y-2 text-sm">
          {contact.length ? contact.map(([Icon, text]) => (
            <div key={text} className="flex items-start gap-2 text-stone-700"><Icon size={15} className="mt-0.5 shrink-0 text-stone-400" aria-hidden="true" />{text}</div>
          )) : <p className="text-stone-400">No contact details. <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setEditing(true)}>Add them</button></p>}
          {p.notes && <p className="border-t border-stone-100 pt-2 text-xs text-stone-500">{p.notes}</p>}
        </Card>
        <StatStrip className="grid-cols-1 sm:grid-cols-3 lg:col-span-3">
          <Stat label={type === 'suppliers' ? 'Total purchases' : 'Total Udhaar'} value={rupees(p.charged)} />
          <Stat label="Paid" value={rupees(p.paid)} />
          <Stat label={p.balance < 0 ? (type === 'customers' ? 'Advance with us' : 'Paid in advance') : meta.owes} value={rupees(Math.abs(p.balance))} tone={p.balance > 0 ? 'red' : 'brand'} />
        </StatStrip>
      </div>
      <Section title="Ledger" hint={type === 'customers' ? 'Udhaar bills and the payments against them.' : 'Purchase bills and the payments made.'}>
        {ledger.error ? <ErrorState message={ledger.error} onRetry={ledger.reload} /> : !ledger.rows ? <TableSkeleton rows={3} cols={5} /> : (
          <Table
            head={[{ label: 'Date', key: 'seq', firstDir: 'desc' }, 'Entry', { label: 'Amount', key: 'amount', firstDir: 'desc' }, 'Balance', 'Note']}
            {...ledger.sortProps} footer={<Pagination {...ledger.pageProps} />}
          >
            {ledger.rows.map((l) => (
              <tr key={l.seq}>
                <Td className="whitespace-nowrap text-stone-600">{fmtDate(l.date)}</Td>
                <Td className="whitespace-nowrap">{l.type === 'PAYMENT' ? `Payment (${METHOD_LABEL[l.ref]})` : l.type === 'OPENING' ? 'Opening balance'
                  : type === 'suppliers' ? <Link className="font-medium text-brand-700 hover:underline" to={`/purchases/${l.refId}`}>{l.ref}</Link> : `Sale ${l.ref}`}</Td>
                <Td className={`whitespace-nowrap ${l.amount < 0 ? 'text-brand-700' : ''}`}>{rupees(l.amount)}</Td>
                <Td className="whitespace-nowrap font-semibold">{rupees(l.balance)}</Td>
                <Td className="text-xs text-stone-500">{l.note}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {type === 'customers' && (
        <Section title="Bills" hint="Every bill for this customer, whatever the payment method.">
          {!bills.rows ? <TableSkeleton rows={3} cols={5} /> : bills.rows.length === 0 ? <Card className="p-0"><Empty title="No bills yet">Pick this customer at checkout in Quick Sale to track their purchases.</Empty></Card> : (
            <Table
              head={[{ label: 'Date', key: 'saleDate', firstDir: 'desc' }, { label: 'Invoice', key: 'invoiceNumber', firstDir: 'desc' }, 'Items',
                { label: 'Payment', key: 'paymentMethod' }, { label: 'Total', key: 'totalAmount', firstDir: 'desc' }, '']}
              {...bills.sortProps} footer={<Pagination {...bills.pageProps} />}
            >
              {bills.rows.map((b) => (
                <tr key={b._id} className={b.status === 'CANCELLED' ? 'text-stone-400' : ''}>
                  <Td className="whitespace-nowrap">{fmtDate(b.saleDate)}</Td>
                  <Td className="font-medium">{b.invoiceNumber}</Td>
                  <Td className="min-w-48 text-xs text-stone-600">{b.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</Td>
                  <Td>{METHOD_LABEL[b.paymentMethod]}</Td>
                  <Td className={`whitespace-nowrap font-semibold ${b.status === 'CANCELLED' ? 'line-through' : ''}`}>{rupees(b.totalAmount)}</Td>
                  <Td>{b.status === 'CANCELLED' && <Badge tone="red">Cancelled</Badge>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}
      {type === 'suppliers' && (
        <Section title="Purchases and parcels">
          {!purchases.rows ? <TableSkeleton rows={3} cols={5} /> : purchases.rows.length === 0 ? <Card className="p-0"><Empty title="No purchases yet" action={<Button to="/purchases/new">New purchase</Button>} /></Card> : (
            <Table
              head={[{ label: 'Date', key: 'purchaseDate', firstDir: 'desc' }, { label: 'Purchase', key: 'purchaseNumber', firstDir: 'desc' }, 'Parcel', 'Pieces',
                { label: 'Amount', key: 'totalAmount', firstDir: 'desc' }, { label: 'Status', key: 'status' }]}
              {...purchases.sortProps} footer={<Pagination {...purchases.pageProps} />}
            >
              {purchases.rows.map((x) => (
                <tr key={x._id}>
                  <Td className="whitespace-nowrap text-stone-600">{fmtDate(x.purchaseDate)}</Td>
                  <Td><Link to={`/purchases/${x._id}`} className="font-medium text-brand-700 hover:underline">{x.purchaseNumber}</Link></Td>
                  <Td className="text-stone-600">{x.parcelNumber}</Td>
                  <Td>{x.items.reduce((s, i) => s + i.orderedQty, 0)}</Td>
                  <Td className="whitespace-nowrap font-medium">{rupees(x.totalAmount)}</Td>
                  <Td><StatusBadge status={x.status} /></Td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}
      {paying && <PaymentModal type={type} party={p} onClose={() => setPaying(false)} onDone={reloadAll} />}
      {editing && <PartyModal type={type} party={p} onClose={() => setEditing(false)} onDone={reloadAll} />}
    </div>
  );
}

function PaymentModal({ type, party, onClose, onDone }) {
  const [form, setForm] = useState({ amount: Math.max(0, party.balance) || '', method: type === 'customers' ? 'CASH' : 'BANK', date: toInputDate(new Date()), note: '' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/${type}/${party._id}/payments`, { method: 'POST', body: { amount: Number(form.amount), method: form.method, date: dateInputToIso(form.date), note: form.note } });
      toast(`Payment of ${rupees(Number(form.amount))} saved`);
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={META[type].payLabel} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="rounded-lg bg-stone-50 px-3 py-2.5 text-sm text-stone-700">
          {party.balance < 0 ? <>{party.name} has <b>{rupees(-party.balance)}</b> paid in advance.</> : <>{party.name} has <b>{rupees(party.balance)}</b> outstanding.</>}
        </div>
        <Field label="Amount" required><MoneyInput value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Method">
            <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              {['CASH', 'UPI', 'BANK', 'CREDIT_NOTE'].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
            </Select>
          </Field>
          <Field label="Date" required><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></Field>
        </div>
        <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Optional" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save payment'}</Button>
      </form>
    </Modal>
  );
}
