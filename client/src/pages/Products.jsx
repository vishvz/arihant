import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, FileSpreadsheet, Loader2, Pencil, Plus, Search, Shirt, SlidersHorizontal, Upload, X } from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDateTime, MOVE_LABEL } from '../lib.js';
import {
  Badge, Button, Card, Empty, ErrorState, ExportButton, Pagination, ErrorText, Field, FileButton, FormSection, Input, Loading, Modal, MoneyInput,
  PageHeader, Select, Table, TableSkeleton, Td, Textarea, Thumb, Toolbar, useAction, useToast,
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
  const filtered = Boolean(params.get('q') || category || lowStock || archived);
  const clearFilters = () => { setQ(''); setParams(new URLSearchParams(), { replace: true }); };

  return (
    <div>
      <PageHeader title="Products" subtitle={list.data ? `${list.data.total} ${filtered ? 'matching' : 'in the catalogue'}` : 'Your catalogue and stock levels'}>
        <Button variant="outline" icon={Upload} onClick={() => setImporting(true)}>Import Excel</Button>
        <ExportButton href="/api/v1/reports/stock?format=xlsx">Export Excel</ExportButton>
        <Button to="/products/new" icon={Plus}>Add product</Button>
      </PageHeader>
      <Toolbar>
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input type="search" className="pl-9" aria-label="Search products" placeholder="Search name, SKU, colour, fabric…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Category" className="w-full sm:w-48" value={category} onChange={(e) => set('category', e.target.value)}>
          <option value="">All categories</option>
          {categories?.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <label className="flex h-10 items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={lowStock} onChange={(e) => set('lowStock', e.target.checked ? '1' : '')} /> Low stock only</label>
        <label className="flex h-10 items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={archived} onChange={(e) => set('archived', e.target.checked ? '1' : '')} /> Include archived</label>
        {filtered && <Button variant="ghost" icon={X} className="ml-auto" onClick={clearFilters}>Clear filters</Button>}
      </Toolbar>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !rows ? <TableSkeleton cols={5} /> : rows?.length === 0 ? (
        <Card className="p-0">
          {filtered
            ? <Empty icon={Search} title="No products match" action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>}>Try a different name, SKU or colour.</Empty>
            : (
              <Empty icon={Shirt} title="No products yet" action={<div className="flex gap-2"><Button variant="outline" icon={Upload} onClick={() => setImporting(true)}>Import Excel</Button><Button to="/products/new" icon={Plus}>Add product</Button></div>}>
                Add products one by one, or import your opening stock from an Excel file.
              </Empty>
            )}
        </Card>
      ) : (
        <Table
          head={[{ label: 'Product', key: 'name' }, { label: 'Category', key: 'category' }, { label: 'Price', key: 'sellingPrice', firstDir: 'desc' },
            { label: 'Stock', key: 'stockQty' }, { label: 'Damaged', key: 'damagedQty', firstDir: 'desc' }, '']}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => (
            <tr key={p._id} className={`transition-colors hover:bg-stone-50/70 ${p.isActive ? '' : 'opacity-50'}`}>
              <Td>
                <div className="flex min-w-56 items-center gap-3">
                  <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} />
                  <div className="min-w-0">
                    <Link to={`/products/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.name}</Link>
                    <div className="truncate text-xs text-stone-500">{[p.sku, p.size && `Size ${p.size}`, p.colour].filter(Boolean).join(', ')}</div>
                  </div>
                </div>
              </Td>
              <Td className="whitespace-nowrap">{p.category}{p.trackingMode === 'UNIQUE' && <div><Badge>Unique design</Badge></div>}</Td>
              <Td className="whitespace-nowrap">{rupees(p.sellingPrice)}</Td>
              <Td className="whitespace-nowrap">
                <span className="font-semibold">{p.stockQty}</span>
                {p.stockQty <= p.lowStockThreshold && <span className="ml-2"><Badge tone={p.stockQty ? 'gold' : 'red'}>{p.stockQty ? 'Low' : 'Out'}</Badge></span>}
              </Td>
              <Td>{p.damagedQty || <span className="text-stone-300">0</span>}</Td>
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
  const toast = useToast();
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
    toast(`Imported ${data.imported} products`);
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
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-stone-300 px-4 py-8 text-center transition-colors hover:border-brand-600 hover:bg-brand-50/30">
            <FileSpreadsheet size={28} strokeWidth={1.5} className="text-brand-700" aria-hidden="true" />
            <span className="font-medium text-stone-800">{file ? file.name : 'Choose Excel file (.xlsx)'}</span>
            <span className="text-xs text-stone-500">{file ? `${Math.round(file.size / 1024)} KB` : 'Click to browse'}</span>
            <input type="file" className="sr-only" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files[0] || null)} />
          </label>
          <ErrorText>{error}</ErrorText>
          {details.length > 0 && <ul className="max-h-40 list-disc overflow-y-auto rounded-lg bg-red-50 py-2 pl-8 pr-3 text-red-700">{details.map((d) => <li key={d}>{d}</li>)}</ul>}
          <Button type="submit" disabled={!file || busy} icon={busy ? Loader2 : Upload} className="w-full" onClick={submit}>{busy ? 'Importing…' : 'Import products'}</Button>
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
  const toast = useToast();
  const [form, setForm] = useState(id ? null : EMPTY);
  const [loadError, setLoadError] = useState('');
  const { data: categories } = useApi('/products/categories');
  const { busy, error, run } = useAction();
  const load = () => { setLoadError(''); api(`/products/${id}`).then((p) => setForm({ ...EMPTY, ...p })).catch((e) => setLoadError(e.message)); };
  useEffect(() => { if (id) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return loadError ? <ErrorState message={loadError} onRetry={load} /> : <Loading />;
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const back = id ? `/products/${id}` : '/products';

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
      toast(id ? 'Product saved' : 'Product added');
      navigate(`/products/${saved._id}`);
    });
  };

  return (
    <form onSubmit={submit} className="pb-20">
      <PageHeader
        title={id ? 'Edit product' : 'Add product'}
        subtitle={id ? form.sku : 'Fields marked * are required'}
        back={id ? { to: back, label: form.name || 'Product' } : { to: '/products', label: 'Products' }}
      />
      <Card className="px-5 py-6 sm:px-8">
        <FormSection title="Basics" description="How the product is found and sold.">
          <Field label="Product name" required><Input value={form.name} onChange={set('name')} required /></Field>
          <Field label="SKU" required hint="One SKU per design and size"><Input value={form.sku} onChange={set('sku')} required className="uppercase" /></Field>
          <Field label="Category" required>
            <Input list="categories" value={form.category} onChange={set('category')} required />
            <datalist id="categories">{categories?.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Tracking type" hint="Unique = a one-off design, usually 1 piece">
            <Select value={form.trackingMode} onChange={set('trackingMode')}>
              <option value="QUANTITY">Quantity (repeated pieces)</option>
              <option value="UNIQUE">Unique design</option>
            </Select>
          </Field>
        </FormSection>
        <FormSection title="Fabric and size" description="Helps papa tell similar pieces apart.">
          <Field label="Fabric"><Input value={form.fabric} onChange={set('fabric')} placeholder="Silk, cotton…" /></Field>
          <Field label="Colour" hint="Also tints the swatch when there is no photo"><Input value={form.colour} onChange={set('colour')} /></Field>
          <Field label="Design or pattern"><Input value={form.design} onChange={set('design')} /></Field>
          <Field label="Size" hint="For blouses: S, M, L, XL, XXL"><Input value={form.size} onChange={set('size')} /></Field>
          <Field label="Group" hint="Same name for every size of one design" className="sm:col-span-2"><Input value={form.groupName} onChange={set('groupName')} /></Field>
        </FormSection>
        <FormSection title="Price and stock" description={id ? 'Stock changes go through Adjust stock so every change is recorded.' : 'Count the pieces in the shop before entering opening stock.'}>
          <Field label="Purchase cost" hint="Updated automatically when a parcel is received"><MoneyInput value={form.purchasePrice} onChange={set('purchasePrice')} /></Field>
          <Field label="Selling price" required><MoneyInput value={form.sellingPrice} onChange={set('sellingPrice')} required /></Field>
          <Field label="Low-stock alert at" hint="Shown as Low at or below this count"><Input type="number" min="0" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} /></Field>
          {!id && <Field label="Opening stock" hint="Pieces counted today"><Input type="number" min="0" value={form.openingQty} onChange={set('openingQty')} /></Field>}
        </FormSection>
        <FormSection title="Photos" description="A clear photo is the fastest way to find a piece at the counter.">
          <div className="sm:col-span-2">
            <div className="flex flex-wrap gap-3">
              {form.images.map((src) => (
                <div key={src} className="relative">
                  <Thumb src={src} alt={form.name} colour={form.colour} className="h-24 w-24" />
                  <button type="button" aria-label="Remove photo" onClick={() => setForm({ ...form, images: form.images.filter((x) => x !== src) })} className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-stone-900 text-white shadow"><X size={14} /></button>
                </div>
              ))}
            </div>
            <div className={form.images.length ? 'mt-3' : ''}><FileButton label="Add photo" capture="environment" onUploaded={(url) => setForm((f) => ({ ...f, images: [...f.images, url] }))} /></div>
          </div>
        </FormSection>
        <FormSection title="Notes">
          <Field label="Description" className="sm:col-span-2"><Textarea rows={3} value={form.description} onChange={set('description')} /></Field>
          {id && (
            <label className="flex items-center gap-2 text-sm text-stone-700 sm:col-span-2">
              <input type="checkbox" checked={form.isActive} onChange={set('isActive')} /> Active. Untick to archive; archived products are hidden from Quick Sale.
            </label>
          )}
        </FormSection>
      </Card>
      {/* Actions stay reachable while scrolling a long form. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-stone-200/80 bg-cream/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy} icon={busy ? Loader2 : undefined}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add product'}</Button>
          <Button variant="ghost" to={back}>Cancel</Button>
          {error && <div className="w-full sm:w-auto sm:flex-1"><ErrorText>{error}</ErrorText></div>}
        </div>
      </div>
    </form>
  );
}

export function ProductDetail() {
  const { id } = useParams();
  const product = useApi(`/products/${id}`);
  const moves = useListQuery(`/products/${id}/movements`, {}, { sort: 'createdAt', dir: 'desc' });
  const [adjusting, setAdjusting] = useState(false);
  if (product.loading && !product.data) return <Loading />;
  if (product.error) return <ErrorState message={product.error} onRetry={product.reload} />;
  const p = product.data;
  const reload = () => { product.reload(); moves.reload(); };
  const low = p.stockQty <= p.lowStockThreshold;
  return (
    <div className="space-y-6">
      <PageHeader title={p.name} subtitle={[p.sku, p.category].join(', ')} back={{ to: '/products', label: 'Products' }}>
        <Button variant="outline" icon={SlidersHorizontal} onClick={() => setAdjusting(true)}>Adjust stock</Button>
        <Button to={`/products/${id}/edit`} icon={Pencil}>Edit</Button>
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="flex flex-col gap-5 sm:flex-row md:col-span-2">
          <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} className="h-40 w-full sm:h-32 sm:w-32" />
          <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
            <dt className="text-stone-500">Tracking</dt><dd>{p.trackingMode === 'UNIQUE' ? 'Unique design' : 'Quantity'}</dd>
            {p.fabric && <><dt className="text-stone-500">Fabric</dt><dd>{p.fabric}</dd></>}
            {p.colour && <><dt className="text-stone-500">Colour</dt><dd>{p.colour}</dd></>}
            {p.size && <><dt className="text-stone-500">Size</dt><dd>{p.size} {p.groupName && <span className="text-stone-500">({p.groupName})</span>}</dd></>}
            <dt className="text-stone-500">Cost (landed)</dt><dd>{rupees(p.purchasePrice)}</dd>
            <dt className="text-stone-500">Selling price</dt><dd className="font-semibold">{rupees(p.sellingPrice)}</dd>
            {!p.isActive && <><dt className="text-stone-500">Status</dt><dd><Badge>Archived</Badge></dd></>}
          </dl>
        </Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
          <Card>
            <div className="flex items-center justify-between text-sm text-stone-600">Sellable {low && <Badge tone={p.stockQty ? 'gold' : 'red'}>{p.stockQty ? 'Low' : 'Out'}</Badge>}</div>
            <div className="mt-1 text-3xl font-semibold tracking-tight text-stone-900">{p.stockQty}</div>
            <div className="text-xs text-stone-500">Alert at {p.lowStockThreshold}</div>
          </Card>
          <Card>
            <div className="text-sm text-stone-600">Damaged</div>
            <div className={`mt-1 text-3xl font-semibold tracking-tight ${p.damagedQty ? 'text-sindoor' : 'text-stone-900'}`}>{p.damagedQty}</div>
            <div className="text-xs text-stone-500">Not available for sale</div>
          </Card>
        </div>
      </div>
      <div>
        <h2 className="text-base font-semibold text-stone-900">Stock history</h2>
        <p className="mb-3 text-sm text-stone-500">Every change to this product&rsquo;s stock. All rows together add up to the current stock.</p>
        {moves.error ? <ErrorState message={moves.error} onRetry={moves.reload} /> : moves.loading && !moves.rows ? <TableSkeleton rows={3} cols={6} /> : (
          <Table head={[{ label: 'When', key: 'createdAt', firstDir: 'desc' }, 'Type', 'Sellable', 'Damaged', 'Reason', 'By']} {...moves.sortProps} footer={<Pagination {...moves.pageProps} />}>
            {moves.rows?.map((m) => (
              <tr key={m._id}>
                <Td className="whitespace-nowrap text-xs text-stone-500">{fmtDateTime(m.createdAt)}</Td>
                <Td className="whitespace-nowrap">{MOVE_LABEL[m.type]}</Td>
                <Td className={`font-medium ${m.qtyChange < 0 ? 'text-sindoor' : 'text-brand-700'}`}>{m.qtyChange ? (m.qtyChange > 0 ? '+' : '') + m.qtyChange : ''}</Td>
                <Td>{m.damagedChange ? (m.damagedChange > 0 ? '+' : '') + m.damagedChange : ''}</Td>
                <Td className="min-w-40 text-xs text-stone-600">{m.reason}</Td>
                <Td className="text-xs">{m.createdBy?.name}</Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
      {p.priceHistory?.length > 0 && (
        <div>
          <h2 className="mb-3 text-base font-semibold text-stone-900">Price history</h2>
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
  CHANGE: { label: 'Add or remove pieces', help: 'A positive number adds sellable pieces; a negative number removes them.' },
  DAMAGE: { label: 'Mark pieces damaged', help: 'Moves sellable pieces to damaged.' },
  UNDAMAGE: { label: 'Damaged back to sellable', help: 'Approve repaired or returned pieces for sale.' },
  WRITE_OFF: { label: 'Write off damaged', help: 'Removes damaged pieces (thrown away or sent back to the supplier).' },
};

function AdjustModal({ product, onClose, onDone }) {
  const [form, setForm] = useState({ mode: 'COUNT', qty: product.stockQty, reason: '' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api(`/products/${product._id}/adjust`, { method: 'POST', body: { ...form, qty: Number(form.qty) } });
      toast('Stock updated');
      onDone();
      onClose();
    });
  };
  return (
    <Modal title={`Adjust stock: ${product.sku}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-stone-50 p-3 text-sm">
          <div><div className="text-stone-500">Sellable now</div><div className="text-lg font-semibold">{product.stockQty}</div></div>
          <div><div className="text-stone-500">Damaged now</div><div className="text-lg font-semibold">{product.damagedQty}</div></div>
        </div>
        <Field label="What happened" hint={MODES[form.mode].help}>
          <Select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value, qty: e.target.value === 'COUNT' ? product.stockQty : 1 })}>
            {Object.entries(MODES).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </Select>
        </Field>
        <Field label={form.mode === 'COUNT' ? 'Counted sellable pieces' : 'Pieces'} required>
          <Input type="number" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required />
        </Field>
        <Field label="Reason" required hint="Kept in the stock history"><Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. weekly count, stain found" required minLength={3} /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Record adjustment'}</Button>
      </form>
    </Modal>
  );
}
