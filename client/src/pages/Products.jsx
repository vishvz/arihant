import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight, BookmarkPlus, CheckCircle2, FileSpreadsheet, Loader2, Pencil, Plus, Search, Shirt, SlidersHorizontal, TriangleAlert, Upload, X,
} from 'lucide-react';
import { api, rupees, useApi, useListQuery, fmtDateTime, MOVE_LABEL, BUCKETS, bucket, isLow, moveSummary } from '../lib.js';
import {
  Badge, Button, Card, Empty, ErrorState, ExportButton, Pagination, ErrorText, Field, FileButton, FormSection, Input, Loading, Modal, MoneyInput,
  PageHeader, Select, Table, TableSkeleton, Td, Textarea, Thumb, Toolbar, useAction, useToast,
} from '../ui.jsx';
import { useAuth, useShop } from '../App.jsx';

const BUCKET_TONE = { available: 'font-semibold text-stone-900', reserved: 'text-amber-700', damaged: 'text-sindoor', inTransit: 'text-sky-700', sold: 'text-stone-500' };
const Num = ({ n, b }) => (n ? <span className={BUCKET_TONE[b]}>{n}</span> : <span className="text-stone-300">0</span>);

export function ProductList() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [importing, setImporting] = useState(false);
  const { shop, shops } = useShop();
  const category = params.get('category') || '';
  const lowStock = params.get('lowStock') === '1';
  const archived = params.get('archived') === '1';
  const list = useListQuery('/products', {
    q: params.get('q') || '', category, lowStock: lowStock && '1', archived: archived && '1', shop,
  }, { sort: 'name' });
  const { rows, error, loading, reload } = list;
  const { data: options } = useApi('/products/options');
  // Functional update: the delayed search write must not overwrite a filter ticked in the meantime.
  const set = (k, v) => setParams((prev) => {
    const p = new URLSearchParams(prev);
    if (v) p.set(k, v); else p.delete(k);
    return p;
  }, { replace: true });
  useEffect(() => {
    if (q.trim() === (params.get('q') || '')) return undefined; // nothing typed: don't touch the URL
    const t = setTimeout(() => set('q', q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = Boolean(params.get('q') || category || lowStock || archived);
  const clearFilters = () => { setQ(''); setParams(new URLSearchParams(), { replace: true }); };
  const bucketHead = BUCKETS.map(([k, label]) => ({ label, key: k, firstDir: 'desc' }));

  return (
    <div>
      <PageHeader title="Products" subtitle={list.data ? `${list.data.total} ${filtered ? 'matching' : 'in the catalogue'}` : 'Your catalogue and stock levels'}>
        <Button variant="outline" icon={Upload} onClick={() => setImporting(true)}>Import Excel</Button>
        <ExportButton href={`/api/v1/reports/stock?format=xlsx${shop ? `&shop=${shop}` : ''}`}>Export Excel</ExportButton>
        <Button to="/products/new" icon={Plus}>Add product</Button>
      </PageHeader>
      <Toolbar>
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <Input type="search" className="pl-9" aria-label="Search products" placeholder="Search name, SKU, brand, colour…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Category" className="w-full sm:w-48" value={category} onChange={(e) => set('category', e.target.value)}>
          <option value="">All categories</option>
          {options?.categories.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <label className="flex h-10 items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={lowStock} onChange={(e) => set('lowStock', e.target.checked ? '1' : '')} /> Low stock only</label>
        <label className="flex h-10 items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={archived} onChange={(e) => set('archived', e.target.checked ? '1' : '')} /> Include archived</label>
        {filtered && <Button variant="ghost" icon={X} className="ml-auto" onClick={clearFilters}>Clear filters</Button>}
      </Toolbar>
      <p className="mb-3 text-xs text-stone-500">Only <span className="font-semibold text-stone-700">Available</span> pieces can be sold. Reserved, damaged and in-transit pieces are never counted in Quick Sale.</p>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !rows ? <TableSkeleton cols={8} /> : rows?.length === 0 ? (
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
        <>
        {/* Phone: one card per product so stock is visible without sideways scrolling. */}
        <ul className="space-y-2 md:hidden">
          {rows?.map((p) => {
            const avail = bucket(p, 'available', shop);
            const others = BUCKETS.filter(([k]) => k !== 'available' && bucket(p, k, shop));
            return (
              <li key={p._id} className={p.isActive ? '' : 'opacity-50'}>
                <Link to={`/products/${p._id}`} className="flex gap-3 rounded-xl border border-stone-200/80 bg-white p-3 shadow-xs active:bg-stone-50">
                  <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} className="h-14 w-14" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-stone-900">{p.name}</div>
                        <div className="truncate text-xs text-stone-500">{[p.sku, p.size && `Size ${p.size}`, p.colour].filter(Boolean).join(', ')}</div>
                      </div>
                      <div className="shrink-0 text-right text-sm font-semibold">{rupees(p.sellingPrice)}</div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {shop
                        ? <span><span className="text-base font-semibold text-stone-900">{avail}</span> available</span>
                        : shops.map((x) => <span key={x.code}>{x.short}: <b className="text-sm text-stone-900">{p.stock?.[x.code]?.available || 0}</b></span>)}
                      {isLow(p, shop) && <Badge tone={avail ? 'gold' : 'red'}>{avail ? 'Low' : 'Out'}</Badge>}
                      {others.map(([k, label]) => <span key={k} className={BUCKET_TONE[k]}>{bucket(p, k, shop)} {label.toLowerCase()}</span>)}
                      {!p.isActive && <Badge>Archived</Badge>}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
          <li className="overflow-hidden rounded-xl border border-stone-200/80 bg-white"><Pagination {...list.pageProps} /></li>
        </ul>
        <div className="hidden md:block">
        <Table
          head={[{ label: 'Product', key: 'name' }, 'Category', { label: 'Price', key: 'sellingPrice', firstDir: 'desc' }, ...bucketHead, '']}
          {...list.sortProps} footer={<Pagination {...list.pageProps} />}
        >
          {rows?.map((p) => {
            const avail = bucket(p, 'available', shop);
            return (
              <tr key={p._id} className={`transition-colors hover:bg-stone-50/70 ${p.isActive ? '' : 'opacity-50'}`}>
                <Td>
                  <div className="flex min-w-56 items-center gap-3">
                    <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} />
                    <div className="min-w-0">
                      <Link to={`/products/${p._id}`} className="font-medium text-stone-900 hover:text-brand-700">{p.name}</Link>
                      <div className="truncate text-xs text-stone-500">{[p.sku, p.brand, p.size && `Size ${p.size}`, p.colour].filter(Boolean).join(', ')}</div>
                    </div>
                  </div>
                </Td>
                <Td className="text-xs">{(p.categories || []).join(', ')}{p.subcategory && <div className="text-stone-500">{p.subcategory}</div>}{p.trackingMode === 'UNIQUE' && <div><Badge>Unique design</Badge></div>}</Td>
                <Td className="whitespace-nowrap">{rupees(p.sellingPrice)}</Td>
                {BUCKETS.map(([k]) => (
                  <Td key={k} className="whitespace-nowrap">
                    <Num n={bucket(p, k, shop)} b={k} />
                    {k === 'available' && isLow(p, shop) && <span className="ml-2"><Badge tone={avail ? 'gold' : 'red'}>{avail ? 'Low' : 'Out'}</Badge></span>}
                    {k === 'available' && !shop && <div className="text-[11px] text-stone-500">{shops.map((x) => `${x.short} ${p.stock?.[x.code]?.available || 0}`).join(' · ')}</div>}
                  </Td>
                ))}
                <Td>{!p.isActive && <Badge>Archived</Badge>}</Td>
              </tr>
            );
          })}
        </Table>
        </div>
        </>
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
            <li>Download the template and fill one row per SKU. Prices are in rupees. Several categories: separate with commas.</li>
            <li>Shop column: <b>S1</b> = Arihant Saree &amp; Blouse, <b>S2</b> = Choli by Arihant. Opening stock goes to that shop.</li>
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

// Several categories per product: chips plus a type-or-pick input.
function CategoryPicker({ value, onChange, suggestions = [] }) {
  const [draft, setDraft] = useState('');
  const add = (c) => {
    const v = c.trim();
    if (v && !value.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...value, v]);
    setDraft('');
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {value.map((c) => (
          <span key={c} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1 text-sm text-brand-800 ring-1 ring-brand-200">
            {c}
            <button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(value.filter((x) => x !== c))} className="rounded-full p-0.5 hover:bg-brand-100"><X size={13} /></button>
          </span>
        ))}
        {value.length === 0 && <span className="text-sm text-stone-400">No category yet</span>}
      </div>
      <Input
        list="category-options" value={draft} placeholder="Type or pick, then Enter"
        onChange={(e) => { const v = e.target.value; if (suggestions.includes(v)) add(v); else setDraft(v); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(draft); } }}
        onBlur={() => draft && add(draft)} aria-label="Add category"
      />
      <datalist id="category-options">{suggestions.filter((s) => !value.includes(s)).map((c) => <option key={c} value={c} />)}</datalist>
    </div>
  );
}

const splitList = (s) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];

// New product with colour/size variants: each combination becomes its own SKU with its own stock.
function VariantGrid({ colours, sizes, qty, setQty }) {
  const cs = splitList(colours);
  const ss = splitList(sizes);
  const combos = (cs.length ? cs : ['']).flatMap((c) => (ss.length ? ss : ['']).map((s) => ({ colour: c, size: s, key: `${c}|${s}` })));
  if (combos.length < 2) return <p className="text-sm text-stone-500 sm:col-span-2">Enter at least two colours or sizes to see the variants.</p>;
  return (
    <div className="overflow-x-auto sm:col-span-2">
      <table className="w-full text-sm">
        <thead className="text-xs text-stone-500"><tr><th className="py-1 text-left font-medium">Colour</th><th className="py-1 text-left font-medium">Size</th><th className="py-1 text-left font-medium">Opening pieces</th></tr></thead>
        <tbody className="divide-y divide-stone-100">
          {combos.map((v) => (
            <tr key={v.key}>
              <td className="py-1.5">{v.colour || '—'}</td>
              <td className="py-1.5">{v.size || '—'}</td>
              <td className="py-1.5"><Input type="number" min="0" className="w-24" aria-label={`Opening pieces ${v.colour} ${v.size}`} value={qty[v.key] ?? 0} onChange={(e) => setQty({ ...qty, [v.key]: e.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EMPTY = {
  sku: '', name: '', categories: ['Saree'], subcategory: '', brand: '', workType: '', fabric: '', colour: '', design: '', groupName: '', size: '', description: '',
  trackingMode: 'QUANTITY', images: [], purchasePrice: '', sellingPrice: '', lowStockThreshold: 2, isActive: true, openingQty: 0, openingShop: 'S1',
};

export function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { shop: currentShop } = useShop();
  const [form, setForm] = useState(id ? null : { ...EMPTY, openingShop: currentShop || 'S1' });
  const [variants, setVariants] = useState({ on: false, colours: '', sizes: '', qty: {} });
  const [loadError, setLoadError] = useState('');
  const { data: options } = useApi('/products/options');
  const { busy, error, run } = useAction();
  const load = () => { setLoadError(''); api(`/products/${id}`).then((p) => setForm({ ...EMPTY, ...p })).catch((e) => setLoadError(e.message)); };
  useEffect(() => { if (id) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return loadError ? <ErrorState message={loadError} onRetry={load} /> : <Loading />;
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const back = id ? `/products/${id}` : '/products';

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!form.categories.length) throw new Error('Choose at least one category');
      const body = {
        name: form.name, categories: form.categories, subcategory: form.subcategory, brand: form.brand, workType: form.workType,
        fabric: form.fabric, colour: form.colour, design: form.design,
        groupName: form.groupName, size: form.size, description: form.description, trackingMode: form.trackingMode, images: form.images,
        purchasePrice: Number(form.purchasePrice) || 0, sellingPrice: Number(form.sellingPrice) || 0,
        lowStockThreshold: Number(form.lowStockThreshold) || 0, isActive: form.isActive,
      };
      if (id) {
        await api(`/products/${id}`, { method: 'PATCH', body: { ...body, sku: form.sku } });
        toast('Product saved');
        return navigate(`/products/${id}`);
      }
      if (variants.on) {
        const cs = splitList(variants.colours);
        const ss = splitList(variants.sizes);
        const list = (cs.length ? cs : ['']).flatMap((colour) => (ss.length ? ss : ['']).map((size) => ({ colour, size, openingQty: Number(variants.qty[`${colour}|${size}`]) || 0 })));
        const created = await api('/products/variants', { method: 'POST', body: { ...body, baseSku: form.sku, openingShop: form.openingShop, variants: list } });
        toast(`Added ${created.length} variants`);
        return navigate(`/products?q=${encodeURIComponent(body.groupName || body.name)}`);
      }
      const saved = await api('/products', { method: 'POST', body: { ...body, sku: form.sku, openingQty: Number(form.openingQty) || 0, openingShop: form.openingShop } });
      toast('Product added');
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
          <Field label="Product / design name" required><Input value={form.name} onChange={set('name')} required /></Field>
          <Field label={variants.on ? 'Base SKU' : 'SKU'} required hint={variants.on ? 'Each variant gets BASE-COLOUR-SIZE' : 'One SKU per design, colour and size'}><Input value={form.sku} onChange={set('sku')} required className="uppercase" /></Field>
          <Field label="Brand"><Input list="brand-options" value={form.brand} onChange={set('brand')} /><datalist id="brand-options">{options?.brands.map((c) => <option key={c} value={c} />)}</datalist></Field>
          <Field label="Tracking type" hint="Unique = a one-off design, usually 1 piece">
            <Select value={form.trackingMode} onChange={set('trackingMode')}>
              <option value="QUANTITY">Quantity (repeated pieces)</option>
              <option value="UNIQUE">Unique design</option>
            </Select>
          </Field>
          <Field label="Categories" required hint="Add as many as fit, e.g. Saree + Wedding"><CategoryPicker value={form.categories} onChange={set('categories')} suggestions={options?.categories} /></Field>
          <Field label="Subcategory" hint="e.g. Banarasi, Kanjivaram, Bandhani">
            <Input list="subcategory-options" value={form.subcategory} onChange={set('subcategory')} />
            <datalist id="subcategory-options">{options?.subcategories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
        </FormSection>
        <FormSection title="Fabric, work and size" description="Helps papa tell similar pieces apart.">
          <Field label="Fabric"><Input value={form.fabric} onChange={set('fabric')} placeholder="Silk, cotton…" /></Field>
          <Field label="Work type">
            <Input list="work-options" value={form.workType} onChange={set('workType')} placeholder="Plain, embroidered, mirror work…" />
            <datalist id="work-options">{options?.workTypes.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Design or pattern"><Input value={form.design} onChange={set('design')} /></Field>
          {!id && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-stone-700">
              <input type="checkbox" checked={variants.on} onChange={(e) => setVariants({ ...variants, on: e.target.checked })} /> This design comes in several colours / sizes
            </label>
          )}
          {variants.on ? (
            <>
              <Field label="Colours" hint="Comma separated, e.g. Red, Green, Navy"><Input value={variants.colours} onChange={(e) => setVariants({ ...variants, colours: e.target.value })} /></Field>
              <Field label="Sizes" hint="Comma separated, e.g. S, M, L, XL"><Input value={variants.sizes} onChange={(e) => setVariants({ ...variants, sizes: e.target.value })} /></Field>
            </>
          ) : (
            <>
              <Field label="Colour" hint="Also tints the swatch when there is no photo"><Input value={form.colour} onChange={set('colour')} /></Field>
              <Field label="Size" hint="For blouses: S, M, L, XL, XXL"><Input value={form.size} onChange={set('size')} /></Field>
              <Field label="Group" hint="Same name for every variant of one design" className="sm:col-span-2"><Input value={form.groupName} onChange={set('groupName')} /></Field>
            </>
          )}
        </FormSection>
        <FormSection title="Price and stock" description={id ? 'Stock changes go through the product page so every change is recorded.' : 'Count the pieces in the shop before entering opening stock.'}>
          <Field label="Purchase cost" hint="Updated automatically when a parcel is received"><MoneyInput value={form.purchasePrice} onChange={set('purchasePrice')} /></Field>
          <Field label="Selling price" required><MoneyInput value={form.sellingPrice} onChange={set('sellingPrice')} required /></Field>
          <Field label="Low-stock alert at" hint="Shown as Low at or below this count"><Input type="number" min="0" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} /></Field>
          {!id && (
            <Field label="Opening stock is in">
              <Select value={form.openingShop} onChange={set('openingShop')}>
                {user.shops.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </Select>
            </Field>
          )}
          {!id && !variants.on && <Field label="Opening stock" hint="Pieces counted today"><Input type="number" min="0" value={form.openingQty} onChange={set('openingQty')} /></Field>}
          {!id && variants.on && <VariantGrid colours={variants.colours} sizes={variants.sizes} qty={variants.qty} setQty={(qty) => setVariants({ ...variants, qty })} />}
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
      <div className="sticky bottom-[calc(3.9rem+env(safe-area-inset-bottom))] z-10 md:bottom-0 -mx-4 mt-4 border-t border-stone-200/80 bg-cream/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy} icon={busy ? Loader2 : undefined}>{busy ? 'Saving…' : id ? 'Save changes' : variants.on ? 'Add variants' : 'Add product'}</Button>
          <Button variant="ghost" to={back}>Cancel</Button>
          {error && <div className="w-full sm:w-auto sm:flex-1"><ErrorText>{error}</ErrorText></div>}
        </div>
      </div>
    </form>
  );
}

export function ProductDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const shops = user.shops;
  const product = useApi(`/products/${id}`);
  const moves = useListQuery(`/products/${id}/movements`, {}, { sort: 'createdAt', dir: 'desc' });
  const [action, setAction] = useState(null); // { kind: 'count'|'damage'|'reserve', shop }
  if (product.loading && !product.data) return <Loading />;
  if (product.error) return <ErrorState message={product.error} onRetry={product.reload} />;
  const p = product.data;
  const reload = () => { product.reload(); moves.reload(); };
  const shopName = (c) => shops.find((s) => s.code === c)?.name || c;
  return (
    <div className="space-y-6">
      <PageHeader title={p.name} subtitle={[p.sku, ...(p.categories || []), p.subcategory].filter(Boolean).join(', ')} back={{ to: '/products', label: 'Products' }}>
        <Button variant="outline" icon={ArrowLeftRight} to="/stock?tab=transfers">Transfer</Button>
        <Button to={`/products/${id}/edit`} icon={Pencil}>Edit</Button>
      </PageHeader>
      <Card className="flex gap-4">
        <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} className="h-20 w-20 sm:h-28 sm:w-28" />
        <dl className="grid flex-1 grid-cols-[auto_1fr] content-start gap-x-5 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
          <dt className="text-stone-500">Selling price</dt><dd className="font-semibold">{rupees(p.sellingPrice)}</dd>
          <dt className="text-stone-500">Cost (landed)</dt><dd>{rupees(p.purchasePrice)}</dd>
          {p.brand && <><dt className="text-stone-500">Brand</dt><dd>{p.brand}</dd></>}
          {p.fabric && <><dt className="text-stone-500">Fabric</dt><dd>{p.fabric}</dd></>}
          {p.workType && <><dt className="text-stone-500">Work</dt><dd>{p.workType}</dd></>}
          {p.colour && <><dt className="text-stone-500">Colour</dt><dd>{p.colour}</dd></>}
          {p.size && <><dt className="text-stone-500">Size</dt><dd>{p.size} {p.groupName && <span className="text-stone-500">({p.groupName})</span>}</dd></>}
          <dt className="text-stone-500">Tracking</dt><dd>{p.trackingMode === 'UNIQUE' ? 'Unique design' : 'Quantity'}</dd>
          <dt className="text-stone-500">Low alert at</dt><dd>{p.lowStockThreshold}</dd>
          {!p.isActive && <><dt className="text-stone-500">Status</dt><dd><Badge>Archived</Badge></dd></>}
        </dl>
      </Card>

      <section aria-labelledby="stock-heading">
        <h2 id="stock-heading" className="text-base font-semibold text-stone-900">Stock</h2>
        <p className="mb-3 text-sm text-stone-500">Only <b className="font-semibold text-stone-700">available</b> pieces can be sold. Booked, damaged and on-the-way pieces are kept apart.</p>
        <div className="grid gap-3 md:grid-cols-2">
          {shops.map((s) => {
            const b = p.stock?.[s.code] || {};
            const others = BUCKETS.filter(([k]) => k !== 'available' && b[k]);
            return (
              <div key={s.code} className="rounded-xl border border-stone-200/80 bg-white p-4 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-stone-600">{s.name}</div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className={`text-3xl font-semibold tracking-tight ${b.available ? 'text-stone-900' : 'text-stone-400'}`}>{b.available || 0}</span>
                      <span className="text-sm text-stone-500">available</span>
                      {isLow(p, s.code) && <Badge tone={b.available ? 'gold' : 'red'}>{b.available ? 'Low' : 'Out'}</Badge>}
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex min-h-5 flex-wrap gap-x-3 gap-y-1 text-sm">
                  {others.length
                    ? others.map(([k, label]) => <span key={k} className={BUCKET_TONE[k]}><b className="font-semibold">{b[k]}</b> {label.toLowerCase()}</span>)
                    : <span className="text-stone-400">Nothing booked, damaged or on the way</span>}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-stone-100 pt-3">
                  <Button variant="outline" icon={SlidersHorizontal} className="justify-center px-2" onClick={() => setAction({ kind: 'count', shop: s.code })}>Count</Button>
                  <Button variant="outline" icon={TriangleAlert} className="justify-center px-2" disabled={!b.available} onClick={() => setAction({ kind: 'damage', shop: s.code })}>Damaged</Button>
                  <Button variant="outline" icon={BookmarkPlus} className="justify-center px-2" disabled={!b.available} onClick={() => setAction({ kind: 'reserve', shop: s.code })}>Book</Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div>
        <h2 className="text-base font-semibold text-stone-900">Stock history</h2>
        <p className="mb-3 text-sm text-stone-500">Every change to this product&rsquo;s stock, in each shop. All rows together add up to the numbers above.</p>
        {moves.error ? <ErrorState message={moves.error} onRetry={moves.reload} /> : moves.loading && !moves.rows ? <TableSkeleton rows={3} cols={6} /> : (
          <Table head={['Type', { label: 'When', key: 'createdAt', firstDir: 'desc' }, 'Shop', 'Change', 'Reason', 'By']} {...moves.sortProps} footer={<Pagination {...moves.pageProps} />}>
            {moves.rows?.map((m) => (
              <tr key={m._id}>
                <Td className="whitespace-nowrap font-medium">{MOVE_LABEL[m.type] || m.type}</Td>
                <Td className="whitespace-nowrap text-xs text-stone-500">{fmtDateTime(m.createdAt)}</Td>
                <Td className="whitespace-nowrap text-xs">{shopName(m.shop)}</Td>
                <Td className={`whitespace-nowrap text-xs font-medium ${(m.change?.available || 0) < 0 ? 'text-sindoor' : 'text-brand-700'}`}>{moveSummary(m.change)}</Td>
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
      {action?.kind === 'count' && <CountModal product={p} shop={action.shop} shopName={shopName(action.shop)} onClose={() => setAction(null)} onDone={reload} />}
      {action?.kind === 'damage' && <DamageModal product={p} shop={action.shop} shopName={shopName(action.shop)} onClose={() => setAction(null)} onDone={reload} />}
      {action?.kind === 'reserve' && <ReserveModal product={p} shop={action.shop} shopName={shopName(action.shop)} onClose={() => setAction(null)} onDone={reload} />}
    </div>
  );
}

function useSubmit(onDone, onClose, message) {
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (fn) => (e) => {
    e.preventDefault();
    run(async () => { await fn(); toast(message); onDone(); onClose(); });
  };
  return { busy, error, submit };
}

function CountModal({ product, shop, shopName, onClose, onDone }) {
  const now = product.stock?.[shop]?.available || 0;
  const [form, setForm] = useState({ mode: 'COUNT', qty: now, reason: '' });
  const { busy, error, submit } = useSubmit(onDone, onClose, 'Stock updated');
  return (
    <Modal title={`Count: ${product.sku}`} onClose={onClose}>
      <form onSubmit={submit(() => api(`/products/${product._id}/adjust`, { method: 'POST', body: { ...form, shop, qty: Number(form.qty) } }))} className="space-y-4">
        <div className="rounded-lg bg-stone-50 p-3 text-sm"><div className="text-stone-500">{shopName}: available now</div><div className="text-lg font-semibold">{now}</div></div>
        <Field label="What happened">
          <Select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value, qty: e.target.value === 'COUNT' ? now : 1 })}>
            <option value="COUNT">Physical count (enter what you counted)</option>
            <option value="CHANGE">Add or remove pieces (+ / −)</option>
          </Select>
        </Field>
        <Field label={form.mode === 'COUNT' ? 'Counted available pieces' : 'Pieces (negative removes)'} required>
          <Input type="number" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required />
        </Field>
        <Field label="Reason" required hint="Kept in the stock history"><Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. weekly count" required minLength={3} /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Record count'}</Button>
      </form>
    </Modal>
  );
}

function DamageModal({ product, shop, shopName, onClose, onDone }) {
  const [form, setForm] = useState({ qty: 1, reason: '', responsible: '' });
  const { busy, error, submit } = useSubmit(onDone, onClose, 'Added to damage register');
  return (
    <Modal title={`Mark damaged: ${product.sku}`} onClose={onClose}>
      <form onSubmit={submit(() => api('/stock/damages', { method: 'POST', body: { ...form, productId: product._id, shop, qty: Number(form.qty) } }))} className="space-y-4">
        <p className="text-sm text-stone-600">Moves pieces in <b>{shopName}</b> from Available to Damaged and opens a damage register entry. They cannot be sold until marked repaired.</p>
        <Field label="Pieces damaged" required><Input type="number" min="1" max={product.stock?.[shop]?.available} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required /></Field>
        <Field label="Reason" required><Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. stain, torn border, mirror broken" required minLength={3} /></Field>
        <Field label="Responsible staff"><Input value={form.responsible} onChange={(e) => setForm({ ...form, responsible: e.target.value })} placeholder="Who handled it (optional)" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" variant="dangerSolid" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Mark damaged'}</Button>
      </form>
    </Modal>
  );
}

function ReserveModal({ product, shop, shopName, onClose, onDone }) {
  const [form, setForm] = useState({ qty: 1, customerId: '', customerName: '', note: '' });
  const { data: customers } = useApi('/customers');
  const { busy, error, submit } = useSubmit(onDone, onClose, 'Booked for customer');
  return (
    <Modal title={`Book for customer: ${product.sku}`} onClose={onClose}>
      <form onSubmit={submit(() => api('/stock/reservations', { method: 'POST', body: { ...form, productId: product._id, shop, qty: Number(form.qty), customerId: form.customerId || null } }))} className="space-y-4">
        <p className="text-sm text-stone-600">Booked pieces in <b>{shopName}</b> leave Available, so nobody else can buy them. Release the booking when the customer comes to pay, then sell normally.</p>
        <Field label="Pieces" required><Input type="number" min="1" max={product.stock?.[shop]?.available} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required /></Field>
        <Field label="Customer">
          <Select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
            <option value="">Not in the list (type a name below)</option>
            {customers?.map((c) => <option key={c._id} value={c._id}>{c.name}{c.phone ? `, ${c.phone}` : ''}</option>)}
          </Select>
        </Field>
        {!form.customerId && <Field label="Customer name" required><Input value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} required /></Field>}
        <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. advance taken, pickup Sunday" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Book pieces'}</Button>
      </form>
    </Modal>
  );
}
