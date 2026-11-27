import { useState } from 'react';
import { Pencil, Plus, WalletCards } from 'lucide-react';
import { api, rupees, useListQuery, fmtDate, toInputDate, dateInputToIso, addDays, EXPENSE_LABEL, METHOD_LABEL } from '../lib.js';
import {
  Button, Card, Empty, ErrorState, ErrorText, ExportButton, Field, Input, Modal, MoneyInput, PageHeader, Pagination, Select, Stat, StatStrip,
  Table, TableSkeleton, Td, Toolbar, useAction, useToast,
} from '../ui.jsx';
import { ShopSwitch, useShop } from '../App.jsx';

const monthStart = () => { const d = new Date(); return toInputDate(new Date(d.getFullYear(), d.getMonth(), 1)); };

export default function Expenses() {
  const { shop, setShop, shops, name } = useShop('shop.filter', true);
  const [range, setRange] = useState({ from: monthStart(), to: toInputDate(new Date()) });
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState(null); // {} = new
  const filters = {
    shop, category,
    from: new Date(range.from + 'T00:00:00').toISOString(),
    to: addDays(new Date(range.to + 'T00:00:00'), 1).toISOString(),
  };
  const list = useListQuery('/expenses', filters, { sort: 'date', dir: 'desc' });
  const summary = list.data?.summary;
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
  qs.set('format', 'xlsx');
  const top = summary ? Object.entries(summary.byCategory).sort((a, b) => b[1] - a[1]).slice(0, 3) : [];
  return (
    <div>
      <PageHeader title="Expenses" subtitle="Daily shop expenses, by shop and category">
        <ExportButton href={`/api/v1/expenses?${qs}`}>Export Excel</ExportButton>
        <Button icon={Plus} onClick={() => setEditing({})}>Add expense</Button>
      </PageHeader>
      <ShopSwitch value={shop} onChange={setShop} shops={shops} allowAll className="mb-3 max-w-full overflow-x-auto" />
      <Toolbar>
        <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
        <Field label="Category">
          <Select className="w-48" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {Object.entries(EXPENSE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
      </Toolbar>
      {summary && (
        <StatStrip className="mb-4 grid-cols-2 lg:grid-cols-4">
          <Stat icon={WalletCards} label="Total" value={rupees(summary.total)} sub={shop ? `${name(shop)} only` : 'Both shops + common'} />
          {top.map(([k, v]) => <Stat key={k} label={EXPENSE_LABEL[k]} value={rupees(v)} />)}
        </StatStrip>
      )}
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.rows ? <TableSkeleton cols={6} /> : list.rows?.length === 0 ? (
        <Card className="p-0"><Empty icon={WalletCards} title="No expenses in this period" action={<Button icon={Plus} onClick={() => setEditing({})}>Add expense</Button>}>Rent, electricity, salary, packaging and other costs. They reduce net profit in reports.</Empty></Card>
      ) : (
        <Table
          head={[{ label: 'Date', key: 'date', firstDir: 'desc' }, { label: 'Category', key: 'category' }, { label: 'Shop', key: 'shop' }, 'Note', 'Paid by', { label: 'Amount', key: 'amount', firstDir: 'desc', align: 'right' }, '']}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {list.rows?.map((e) => (
            <tr key={e._id}>
              <Td className="whitespace-nowrap text-stone-600">{fmtDate(e.date)}</Td>
              <Td className="whitespace-nowrap font-medium">{EXPENSE_LABEL[e.category]}</Td>
              <Td className="whitespace-nowrap text-xs">{e.shop === 'COMMON' ? 'Common' : name(e.shop)}</Td>
              <Td className="min-w-40 text-xs text-stone-600">{e.note}</Td>
              <Td className="text-xs">{METHOD_LABEL[e.method]}</Td>
              <Td className="whitespace-nowrap text-right font-semibold">{rupees(e.amount)}</Td>
              <Td><Button variant="ghost" icon={Pencil} aria-label="Edit expense" onClick={() => setEditing(e)} /></Td>
            </tr>
          ))}
        </Table>
      )}
      {editing && <ExpenseModal expense={editing} shops={shops} defaultShop={shop} onClose={() => setEditing(null)} onDone={() => { setEditing(null); list.reload(); }} />}
    </div>
  );
}

function ExpenseModal({ expense, shops, defaultShop, onClose, onDone }) {
  const isNew = !expense._id;
  const [form, setForm] = useState({
    date: toInputDate(expense.date || new Date()), shop: expense.shop || defaultShop || shops[0].code, category: expense.category || 'OTHER',
    amount: expense.amount ?? '', method: expense.method || 'CASH', note: expense.note || '',
  });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? e.target.value : e });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { ...form, amount: Number(form.amount) || 0, date: dateInputToIso(form.date) };
      await api(isNew ? '/expenses' : `/expenses/${expense._id}`, { method: isNew ? 'POST' : 'PATCH', body });
      toast(isNew ? 'Expense added' : 'Expense saved');
      onDone();
    });
  };
  return (
    <Modal title={isNew ? 'Add expense' : 'Edit expense'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" required><Input type="date" value={form.date} onChange={set('date')} required /></Field>
          <Field label="Amount" required><MoneyInput value={form.amount} onChange={set('amount')} required /></Field>
        </div>
        <Field label="Category" required>
          <Select value={form.category} onChange={set('category')}>{Object.entries(EXPENSE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </Field>
        <Field label="Shop" hint="Common = shared by both shops (e.g. one accountant)">
          <Select value={form.shop} onChange={set('shop')}>
            {shops.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            <option value="COMMON">Common (both shops)</option>
          </Select>
        </Field>
        <Field label="Paid by">
          <Select value={form.method} onChange={set('method')}>{['CASH', 'UPI', 'BANK'].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select>
        </Field>
        <Field label="Note"><Input value={form.note} onChange={set('note')} placeholder="e.g. November rent, bill no." /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : isNew ? 'Add expense' : 'Save changes'}</Button>
      </form>
    </Modal>
  );
}
