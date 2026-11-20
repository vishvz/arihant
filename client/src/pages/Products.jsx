import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, FileSpreadsheet, Loader2, Pencil, Plus, Search, SlidersHorizontal, Upload } from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDateTime, MOVE_LABEL } from '../lib.js';
import {
  Badge, Button, Card, Empty, ExportButton, Pagination, ErrorText, Field, FileButton, Input, Loading, Modal, MoneyInput, PageHeader, Select, Table, Td, Textarea, Thumb, useAction,
} from '../ui.jsx';

export function ProductList() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [importing, setImporting] = useState(false);
  const category = params.get('category') || '';
  const lowStock = params.get('lowStock') === '1';
  const archived = params.get('archived') === '1';
  const list = useListQuery('/products', {
    q: params.get('q') || '', category, lowStock: lowStock && '1', archived: archived && '1',
  }, { sort: 'name' });
  const { rows, error, loading, reload } = list;
  const { data: categories } = useApi('/products/categories');
  const set = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  useEffect(() => {
    const t = setTimeout(() => set('q', q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PageHeader title="Products">
        <Button variant="outline" icon={Upload} onClick={() => setImporting(true)}>Import Excel</Button>
        <ExportButton href="/api/v1/reports/stock?format=xlsx">Export Excel</ExportButton>
        <Button to="/products/new" icon={Plus}>Add product</Button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative w-full max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input className="pl-9" aria-label="Search products" placeholder="Search name, SKU, colour, fabric…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Category" className="max-w-[180px]" value={category} onChange={(e) => set('category', e.target.value)}>
          <option value="">All categories</option>
          {categories?.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lowStock} onChange={(e) => set('lowStock', e.target.checked ? '1' : '')} /> Low stock</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={(e) => set('archived', e.target.checked ? '1' : '')} /> Include archived</label>
      </div>
      <ErrorText>{error}</ErrorText>
      {loading && !rows ? <Loading /> : rows?.length === 0 ? <Empty>No products found.</Empty> : (
        <Table
          head={[{ label: 'Product', key: 'name' }, { label: 'Category', key: 'category' }, { label: 'Price', key: 'sellingPrice', firstDir: 'desc' },
            { label: 'Stock', key: 'stockQty' }, { label: 'Damaged', key: 'damagedQty', firstDir: 'desc' }, '']}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => (
            <tr key={p._id} className={p.isActive ? '' : 'opacity-50'}>
              <Td>
                <div className="flex items-center gap-3">
                <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} />
                <div>
                <Link to={`/products/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.name}</Link>
                <div className="text-xs text-stone-500">{[p.sku, p.size && `Size ${p.size}`, p.colour].filter(Boolean).join(', ')}</div>
                </div>
                </div>
              </Td>
              <Td>{p.category}{p.trackingMode === 'UNIQUE' && <div><Badge>Unique design</Badge></div>}</Td>
              <Td>{rupees(p.sellingPrice)}</Td>
              <Td>
                <span className="font-bold">{p.stockQty}</span>
                {p.stockQty <= p.lowStockThreshold && <span className="ml-2"><Badge tone={p.stockQty ? 'gold' : 'red'}>{p.stockQty ? 'Low' : 'Out'}</Badge></span>}
              </Td>
              <Td>{p.damagedQty || ''}</Td>
              <Td>{!p.isActive && <Badge>Archived</Badge>}</Td>
            </tr>
          ))}
        </Table>
      )}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={reload} />}
    </div>
  );
}

function ImportModal({ onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [details, setDetails] = useState([]);
  const { busy, error, run } = useAction();
  const submit = () => run(async () => {
    setDetails([]);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/v1/products/import', { method: 'POST', body: fd, credentials: 'same-origin' });
    const data = await res.json();
    if (!res.ok) {
      setDetails(data.errors || []);
      throw new Error(data.error || 'Import failed');
    }
    setResult(data.imported);
    onDone();
  });
  return (
    <Modal title="Import products from Excel" onClose={onClose} wide>
      {result != null ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-brand-800"><CheckCircle2 size={18} aria-hidden="true" />Imported {result} products with their opening stock.</p>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <ol className="list-decimal space-y-1 pl-5 text-stone-600">
            <li>Download the template and fill one row per SKU. Prices are in rupees.</li>
            <li>Upload the filled file. If any row has a problem, nothing is imported, so you can fix it and retry.</li>
          </ol>
          <ExportButton href="/api/v1/products/import-template">Download template</ExportButton>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-stone-300 px-4 py-8 text-center hover:border-brand-600">
            <FileSpreadsheet size={28} strokeWidth={1.5} className="text-brand-700" aria-hidden="true" />
            <span className="font-medium text-stone-800">{file ? file.name : 'Choose Excel file (.xlsx)'}</span>
            <span className="text-xs text-stone-500">{file ? `${Math.round(file.size / 1024)} KB` : 'Click to browse'}</span>
            <input type="file" className="sr-only" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files[0] || null)} />
          </label>
          <ErrorText>{error}</ErrorText>
          {details.length > 0 && <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-red-700">{details.map((d) => <li key={d}>{d}</li>)}</ul>}
          <Button disabled={!file || busy} icon={busy ? Loader2 : Upload} onClick={submit}>{busy ? 'Importing…' : 'Import products'}</Button>
        </div>
      )}
    </Modal>
  );
}

const EMPTY = {
  sku: '', name: '', category: 'Saree', fabric: '', colour: '', design: '', groupName: '', size: '', description: '',
  trackingMode: 'QUANTITY', images: [], purchasePrice: '', sellingPrice: '', lowStockThreshold: 2, isActive: true, openingQty: 0,
};

export function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(id ? null : EMPTY);
  const { data: categories } = useApi('/products/categories');
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    if (id) api(`/products/${id}`).then((p) => setForm({ ...EMPTY, ...p })).catch((e) => setError(e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const body = {
        sku: form.sku, name: form.name, category: form.category, fabric: form.fabric, colour: form.colour, design: form.design,
        groupName: form.groupName, size: form.size, description: form.description, trackingMode: form.trackingMode, images: form.images,
        purchasePrice: Number(form.purchasePrice) || 0, sellingPrice: Number(form.sellingPrice) || 0,
        lowStockThreshold: Number(form.lowStockThreshold) || 0, isActive: form.isActive,
      };
      const saved = id
        ? await api(`/products/${id}`, { method: 'PATCH', body })
        : await api('/products', { method: 'POST', body: { ...body, openingQty: Number(form.openingQty) || 0 } });
      navigate(`/products/${saved._id}`);
    });
  };

  return (
    <form onSubmit={submit}>
      <PageHeader title={id ? 'Edit product' : 'Add product'} back={id ? { to: `/products/${id}`, label: form.name || 'Product' } : { to: '/products', label: 'Products' }} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="space-y-3">
          <h2 className="text-base font-semibold text-stone-900">Photos</h2>
          <div className="flex flex-wrap gap-2">
            {form.images.map((src) => (
              <div key={src} className="relative">
                <Thumb src={src} alt={form.name} colour={form.colour} className="h-24 w-24" />
                <button type="button" aria-label="Remove photo" onClick={() => setForm({ ...form, images: form.images.filter((x) => x !== src) })} className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-red-600 text-sm text-white">×</button>
              </div>
            ))}
          </div>
          <FileButton label="Add photo" capture="environment" onUploaded={(url) => setForm((f) => ({ ...f, images: [...f.images, url] }))} />
          <p className="text-xs text-stone-500">Photos help papa pick the right piece quickly.</p>
        </Card>
        <Card className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
          <Field label="Product name"><Input value={form.name} onChange={set('name')} required /></Field>
          <Field label="SKU" hint="One SKU per design / size"><Input value={form.sku} onChange={set('sku')} required className="uppercase" /></Field>
          <Field label="Category">
            <Input list="categories" value={form.category} onChange={set('category')} required />
            <datalist id="categories">{categories?.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Tracking type" hint="Unique = one-off design, usually 1 piece">
            <Select value={form.trackingMode} onChange={set('trackingMode')}>
              <option value="QUANTITY">Quantity (repeated pieces)</option>
              <option value="UNIQUE">Unique design</option>
            </Select>
          </Field>
          <Field label="Fabric"><Input value={form.fabric} onChange={set('fabric')} /></Field>
          <Field label="Colour"><Input value={form.colour} onChange={set('colour')} /></Field>
          <Field label="Design / pattern"><Input value={form.design} onChange={set('design')} /></Field>
          <Field label="Size" hint="For blouses: S, M, L, XL, XXL"><Input value={form.size} onChange={set('size')} /></Field>
          <Field label="Group" hint="Same name for all sizes of one design"><Input value={form.groupName} onChange={set('groupName')} /></Field>
          <Field label="Low-stock alert at"><Input type="number" min="0" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} /></Field>
          <Field label="Purchase cost"><MoneyInput value={form.purchasePrice} onChange={set('purchasePrice')} /></Field>
          <Field label="Selling price"><MoneyInput value={form.sellingPrice} onChange={set('sellingPrice')} required /></Field>
          {!id && <Field label="Opening stock (counted pieces)"><Input type="number" min="0" value={form.openingQty} onChange={set('openingQty')} /></Field>}
          <Field label="Description" className="sm:col-span-2"><Textarea value={form.description} onChange={set('description')} /></Field>
          {id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Active (untick to archive)</label>}
        </Card>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save Product'}</Button>
        <Button variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
      </div>
      <div className="mt-3"><ErrorText>{error}</ErrorText></div>
    </form>
  );
}

export function ProductDetail() {
  const { id } = useParams();
  const product = useApi(`/products/${id}`);
  const moves = useListQuery(`/products/${id}/movements`, {}, { sort: 'createdAt', dir: 'desc' });
  const [adjusting, setAdjusting] = useState(false);
  if (product.loading && !product.data) return <Loading />;
  if (product.error) return <ErrorText>{product.error}</ErrorText>;
  const p = product.data;
  const reload = () => { product.reload(); moves.reload(); };
  return (
    <div className="space-y-6">
      <PageHeader title={p.name} back={{ to: '/products', label: 'Products' }}>
        <Button variant="outline" icon={SlidersHorizontal} onClick={() => setAdjusting(true)}>Adjust stock</Button>
        <Button to={`/products/${id}/edit`} icon={Pencil}>Edit</Button>
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="flex gap-4 md:col-span-2">
          <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} className="h-32 w-32" />
          <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-stone-500">SKU</dt><dd className="font-medium">{p.sku}</dd>
            <dt className="text-stone-500">Category</dt><dd>{p.category}</dd>
            <dt className="text-stone-500">Tracking</dt><dd>{p.trackingMode === 'UNIQUE' ? 'Unique design' : 'Quantity'}</dd>
            {p.fabric && <><dt className="text-stone-500">Fabric</dt><dd>{p.fabric}</dd></>}
            {p.colour && <><dt className="text-stone-500">Colour</dt><dd>{p.colour}</dd></>}
            {p.size && <><dt className="text-stone-500">Size</dt><dd>{p.size} {p.groupName && <span className="text-stone-500">({p.groupName})</span>}</dd></>}
            <dt className="text-stone-500">Cost (landed)</dt><dd>{rupees(p.purchasePrice)}</dd>
            <dt className="text-stone-500">Selling price</dt><dd className="font-bold">{rupees(p.sellingPrice)}</dd>
            {!p.isActive && <><dt /><dd><Badge>Archived</Badge></dd></>}
          </dl>
        </Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
          <Card><div className="text-sm text-stone-600">Sellable</div><div className="text-3xl font-semibold tracking-tight text-stone-900">{p.stockQty}</div></Card>
          <Card><div className="text-sm text-stone-600">Damaged</div><div className="text-3xl font-semibold tracking-tight text-sindoor">{p.damagedQty}</div></Card>
        </div>
      </div>
      <div>
        <h2 className="mb-2 text-base font-semibold text-stone-900">Stock ledger</h2>
        <p className="mb-2 text-xs text-stone-500">Every change to this product's stock. All rows together add up to the current stock.</p>
        {moves.loading && !moves.rows ? <Loading /> : (
          <Table head={[{ label: 'When', key: 'createdAt', firstDir: 'desc' }, 'Type', 'Sellable', 'Damaged', 'Reason', 'By']} {...moves.sortProps} footer={<Pagination {...moves.pageProps} />}>
            {moves.rows?.map((m) => (
              <tr key={m._id}>
                <Td className="whitespace-nowrap text-xs">{fmtDateTime(m.createdAt)}</Td>
                <Td>{MOVE_LABEL[m.type]}</Td>
                <Td className={m.qtyChange < 0 ? 'text-red-700' : 'text-brand-700'}>{m.qtyChange ? (m.qtyChange > 0 ? '+' : '') + m.qtyChange : ''}</Td>
                <Td>{m.damagedChange ? (m.damagedChange > 0 ? '+' : '') + m.damagedChange : ''}</Td>
                <Td className="text-xs">{m.reason}</Td>
                <Td className="text-xs">{m.createdBy?.name}</Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
      {p.priceHistory?.length > 0 && (
        <div>
          <h2 className="mb-2 text-base font-semibold text-stone-900">Price history</h2>
          <Table head={['Changed', 'Old cost', 'Old price']}>
            {[...p.priceHistory].reverse().map((h) => (
              <tr key={h._id}><Td>{fmtDateTime(h.changedAt)}</Td><Td>{rupees(h.purchasePrice)}</Td><Td>{rupees(h.sellingPrice)}</Td></tr>
            ))}
          </Table>
        </div>
      )}
      {adjusting && <AdjustModal product={p} onClose={() => setAdjusting(false)} onDone={reload} />}
    </div>
  );
}

const MODES = {
  COUNT: { label: 'Physical count', help: 'Enter the number of sellable pieces you counted. The difference is recorded.' },
  CHANGE: { label: 'Add / remove pieces', help: 'Positive adds, negative removes sellable pieces.' },
  DAMAGE: { label: 'Mark pieces damaged', help: 'Moves sellable pieces to damaged.' },
  UNDAMAGE: { label: 'Damaged back to sellable', help: 'Approve repaired / returned pieces for sale.' },
  WRITE_OFF: { label: 'Write off damaged', help: 'Removes damaged pieces (thrown away, returned to supplier).' },
};

function AdjustModal({ product, onClose, onDone }) {
  const [form, setForm] = useState({ mode: 'COUNT', qty: product.stockQty, reason: '' });
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/products/${product._id}/adjust`, { method: 'POST', body: { ...form, qty: Number(form.qty) } });
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`Adjust stock: ${product.sku}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm">Now: <b>{product.stockQty}</b> sellable, <b>{product.damagedQty}</b> damaged.</p>
        <Field label="What happened" hint={MODES[form.mode].help}>
          <Select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value, qty: e.target.value === 'COUNT' ? product.stockQty : 1 })}>
            {Object.entries(MODES).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </Select>
        </Field>
        <Field label={form.mode === 'COUNT' ? 'Counted sellable pieces' : 'Pieces'}>
          <Input type="number" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required />
        </Field>
        <Field label="Reason (required)"><Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. weekly count, stain found" required minLength={3} /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Record adjustment'}</Button>
      </form>
    </Modal>
  );
}
