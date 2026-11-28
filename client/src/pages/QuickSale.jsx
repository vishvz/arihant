import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Banknote, CheckCircle2, FilePen, History, KeyRound, LayoutDashboard, Loader2, LogOut, Minus, NotebookPen, Plus,
  Search, Send, ShoppingBag, Smartphone, Trash2, UserPlus, X,
} from 'lucide-react';
import { api, rupees, useApi, newKey, fmtDateTime, toInputDate, METHOD_LABEL } from '../lib.js';
import { Button, ErrorText, Field, Input, Modal, MoneyInput, Select, Thumb, useAction, useToast } from '../ui.jsx';
import { Brand, OfflineBanner, useAuth, useShop } from '../App.jsx';
import { ChangePasswordModal } from './Users.jsx';

const PAY = [
  ['CASH', 'Cash', Banknote],
  ['UPI', 'UPI', Smartphone],
  ['UDHAAR', 'Udhaar', NotebookPen],
];

// Infinite-scroll product feed: 40 at a time from the server, next page when the grid end comes into view.
function useProductFeed(search, shop) {
  const [state, setState] = useState({ items: [], page: 0, total: null, loading: true, error: '' });
  const reqId = useRef(0);
  const load = useCallback(async (page) => {
    const id = ++reqId.current; // ignore late answers from an older search
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const qs = new URLSearchParams({ page, pageSize: 40, sort: 'recent', shop });
      if (search) qs.set('q', search);
      const r = await api(`/products?${qs}`);
      if (id !== reqId.current) return;
      setState((s) => ({ items: page === 1 ? r.items : [...s.items, ...r.items], page, total: r.total, loading: false, error: '' }));
    } catch (e) {
      if (id === reqId.current) setState((s) => ({ ...s, loading: false, error: e.message }));
    }
  }, [search, shop]);
  useEffect(() => { load(1); }, [load]);
  const hasMore = state.total == null || state.items.length < state.total;
  const loadMore = () => { if (!state.loading && hasMore) load(state.page + 1); };
  return { ...state, hasMore, loadMore, reload: () => load(1) };
}

// Calls onVisible when the element scrolls near the viewport.
function ScrollSentinel({ onVisible }) {
  const ref = useRef(null);
  const cb = useRef(onVisible);
  cb.current = onVisible;
  useEffect(() => {
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && cb.current(), { rootMargin: '600px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} aria-hidden="true" className="h-px" />;
}

const iconBtn = 'grid h-10 w-10 place-items-center rounded-lg text-stone-600 hover:bg-stone-100 hover:text-stone-900';

export default function QuickSale() {
  const { user, logout } = useAuth();
  const isAdmin = user.role === 'ADMIN';
  const [params] = useSearchParams();
  const paperMode = isAdmin && params.get('paper') === '1';

  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { shop, setShop, shops, name: shopName } = useShop();
  const products = useProductFeed(debounced, shop);
  // Only this shop's available bucket can be sold; reserved, damaged and in-transit pieces never count here.
  const avail = (p) => p.stock?.[shop]?.available || 0;
  // "4 in Choli" when this shop has none, so papa knows to ask for a transfer.
  const elsewhere = (p) => shops.filter((x) => x.code !== shop && p.stock?.[x.code]?.available).map((x) => `${p.stock[x.code].available} in ${x.short}`).join(', ');

  const [cart, setCart] = useState([]); // [{ product, qty, finalPrice }]
  const keyRef = useRef(newKey()); // one idempotency key per cart; a changed cart gets a new key
  const [view, setView] = useState('shop'); // shop | checkout | done | recent
  const [done, setDone] = useState(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !menuRef.current?.contains(e.target)) setMenu(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [menu]);
  const [pwOpen, setPwOpen] = useState(false);

  const updateCart = (fn) => { keyRef.current = newKey(); setCart(fn); };
  // A cart belongs to one shop's stock; switching shop starts a fresh cart.
  useEffect(() => { setCart([]); keyRef.current = newKey(); }, [shop]);
  const switchShop = (v) => {
    if (count && !window.confirm(`Switch shop? The ${count} piece${count > 1 ? 's' : ''} in the cart will be removed.`)) return;
    setShop(v);
  };
  const add = (p) => updateCart((c) => {
    const line = c.find((l) => l.product._id === p._id);
    if (line) return c.map((l) => (l === line ? { ...l, qty: Math.min(l.qty + 1, avail(p)) } : l));
    return [...c, { product: p, qty: 1, finalPrice: p.sellingPrice }];
  });
  const changeQty = (p, delta) => updateCart((c) => c
    .map((l) => (l.product._id === p._id ? { ...l, qty: Math.min(l.qty + delta, avail(p)) } : l))
    .filter((l) => l.qty > 0)); // reaching 0 removes the line
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const total = cart.reduce((s, l) => s + l.qty * l.finalPrice, 0);
  const inCart = useMemo(() => Object.fromEntries(cart.map((l) => [l.product._id, l.qty])), [cart]);

  const finish = (sale) => {
    setDone(sale);
    setCart([]);
    keyRef.current = newKey();
    setView('done');
    products.reload();
  };

  return (
    <div className="flex min-h-screen flex-col bg-cream">
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setView('shop')} aria-label="Quick Sale home"><Brand small /></button>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setView(view === 'recent' ? 'shop' : 'recent')} className={iconBtn} aria-label={view === 'recent' ? 'Back to selling' : 'My sales'} title="My sales">
                {view === 'recent' ? <ShoppingBag size={20} /> : <History size={20} />}
              </button>
              {isAdmin ? (
                <Link to="/" className={iconBtn} aria-label="Admin dashboard" title="Admin"><LayoutDashboard size={20} /></Link>
              ) : (
                <div className="relative" ref={menuRef}>
                  <button type="button" onClick={() => setMenu(!menu)} className="ml-1 grid h-9 w-9 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800" aria-expanded={menu} aria-label="Account menu">{user.name[0]}</button>
                  {menu && (
                    <div role="menu" className="absolute right-0 top-11 z-50 w-52 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg">
                      <div className="px-3 py-2 text-sm font-medium">{user.name}</div>
                      <button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-700 hover:bg-stone-100" onClick={() => { setPwOpen(true); setMenu(false); }}><KeyRound size={16} />Change password</button>
                      <button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-700 hover:bg-stone-100" onClick={logout}><LogOut size={16} />Log out</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          {view === 'shop' && shop && (
            <div className="mt-2.5 flex items-center gap-2 text-sm text-stone-600">
              <span className="shrink-0">Selling in</span>
              <div className="min-w-0 flex-1 sm:max-w-xs">
                <Select value={shop} onChange={(e) => switchShop(e.target.value)} aria-label="Shop you are selling in" className="font-semibold text-brand-900">
                  {shops.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                </Select>
              </div>
            </div>
          )}
          {view === 'shop' && shop && (
            <div className="relative mt-2.5">
              <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
              <Input
                type="search" placeholder="Search saree, blouse, SKU…" value={q} onChange={(e) => setQ(e.target.value)}
                className="h-12 rounded-xl bg-stone-50 pl-11 text-base" aria-label="Search products"
              />
            </div>
          )}
          {paperMode && <div className="mt-2 flex items-center justify-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-800 ring-1 ring-amber-200"><FilePen size={16} />Entering a paper slip</div>}
        </div>
      </header>
      <OfflineBanner />

      {view === 'shop' && !shop && (
        <main className="mx-auto w-full max-w-lg flex-1 space-y-3 p-4 pt-10 text-center">
          <h2 className="text-xl font-semibold tracking-tight">Which shop are you selling in?</h2>
          {shops.map((x) => (
            <button key={x.code} type="button" onClick={() => setShop(x.code)} className="block w-full rounded-2xl bg-white px-4 py-5 text-lg font-semibold text-brand-900 shadow-xs ring-1 ring-stone-200 active:bg-brand-50">{x.name}</button>
          ))}
        </main>
      )}
      {view === 'shop' && shop && (
        <main className="mx-auto w-full max-w-6xl flex-1 p-3 pb-28">
          <ErrorText>{products.error}</ErrorText>
          {products.total === 0 && !products.loading && <p className="py-10 text-center text-stone-500">{debounced ? `No products match “${debounced}”.` : 'No products yet.'}</p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {products.items.map((p) => {
              const stock = avail(p);
              const left = stock - (inCart[p._id] || 0);
              const qty = inCart[p._id] || 0;
              return (
                <div key={p._id} className={`relative flex flex-col overflow-hidden rounded-2xl border bg-white shadow-xs transition-colors ${qty ? 'border-brand-600 ring-1 ring-brand-600' : 'border-stone-200/80'} ${stock ? '' : 'opacity-50'}`}>
                  <Thumb src={p.images?.[0]} alt={p.name} colour={p.colour} className="aspect-[4/3] w-full rounded-none" />
                  <div className="flex flex-1 flex-col p-3">
                    <div className="line-clamp-2 text-[15px] font-medium leading-snug">{p.name}</div>
                    <div className="text-xs text-stone-500">{p.sku}</div>
                    <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-2">
                      <div>
                        <div className="text-lg font-semibold tracking-tight">{rupees(p.sellingPrice)}</div>
                        <div className={`text-xs ${stock <= p.lowStockThreshold ? 'font-medium text-sindoor' : 'text-stone-500'}`}>{stock ? `${stock} left` : 'Out of stock here'}</div>
                        {!stock && elsewhere(p) && <div className="text-xs text-stone-500">{elsewhere(p)}</div>}
                      </div>
                      {qty > 0 ? (
                        <div className="flex w-full items-center justify-between rounded-xl bg-brand-700 text-white shadow-sm" role="group" aria-label={`${p.name} quantity`}>
                          <button type="button" onClick={() => changeQty(p, -1)} aria-label={qty === 1 ? `Remove ${p.name}` : `One less ${p.name}`} className="grid h-11 w-12 place-items-center rounded-l-xl active:bg-brand-900">
                            {qty === 1 ? <Trash2 size={18} /> : <Minus size={20} strokeWidth={2.25} />}
                          </button>
                          <span className="min-w-6 text-center text-base font-semibold tabular-nums" aria-live="polite">{qty}</span>
                          <button type="button" disabled={left <= 0} onClick={() => add(p)} aria-label={`One more ${p.name}`} className="grid h-11 w-12 place-items-center rounded-r-xl active:bg-brand-900 disabled:opacity-40">
                            <Plus size={20} strokeWidth={2.25} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button" disabled={left <= 0} onClick={() => add(p)} aria-label={`Add ${p.name}`}
                          className="grid h-11 w-11 place-items-center rounded-xl bg-brand-700 text-white shadow-sm active:scale-95 active:bg-brand-900 disabled:bg-stone-200 disabled:text-stone-400 disabled:shadow-none"
                        >
                          <Plus size={22} strokeWidth={2.25} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {products.loading && <div className="flex justify-center py-8 text-stone-400"><Loader2 className="animate-spin" aria-label="Loading products" /></div>}
          {!products.loading && products.hasMore && products.items.length > 0 && <ScrollSentinel onVisible={products.loadMore} />}
          {!products.hasMore && products.total > 40 && <p className="py-6 text-center text-xs text-stone-400">All {products.total} products shown</p>}
        </main>
      )}

      {view === 'shop' && count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3">
          <button type="button" onClick={() => setView('checkout')} className="mx-auto flex w-full max-w-lg items-center gap-3 rounded-2xl bg-brand-900 px-4 py-3 text-white shadow-xl shadow-brand-900/25">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10"><ShoppingBag size={20} /></span>
            <span className="flex-1 text-left leading-tight">
              <span className="block text-xs text-white/70">{count} piece{count > 1 ? 's' : ''}</span>
              <span className="text-xl font-semibold tracking-tight">{rupees(total)}</span>
            </span>
            <span className="rounded-xl bg-gold-500 px-4 py-2 text-[15px] font-semibold text-brand-900">Review sale</span>
          </button>
        </div>
      )}

      {view === 'checkout' && (
        <Checkout
          cart={cart} total={total} paperMode={paperMode} idempotencyKey={keyRef.current} shop={shop} shopName={shopName(shop)} avail={avail}
          setLine={(id, patch) => updateCart((c) => c.map((l) => (l.product._id === id ? { ...l, ...patch } : l)).filter((l) => l.qty > 0))}
          onBack={() => setView('shop')} onDone={finish}
        />
      )}
      {view === 'done' && done && <Done sale={done} shopName={shopName(done.shop)} onNext={() => { setQ(''); setView('shop'); }} />}
      {view === 'recent' && <Recent />}
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </div>
  );
}

function Checkout({ cart, total, setLine, onBack, onDone, idempotencyKey, paperMode, shop, shopName, avail }) {
  const [method, setMethod] = useState('CASH');
  const [customer, setCustomer] = useState(null);
  const [paidNow, setPaidNow] = useState({ amount: '', method: 'CASH' }); // amount in paise
  const [paper, setPaper] = useState({ slip: '', date: toInputDate(new Date()) });
  const { busy, error, setError, run } = useAction();
  useEffect(() => setError(''), [method, customer]); // eslint-disable-line react-hooks/exhaustive-deps

  const complete = () => run(async () => {
    if (method === 'UDHAAR' && !customer) throw new Error('Choose the customer for Udhaar');
    const body = {
      // Same cart + same payment = same bill on a retry; any change to payment makes it a different bill.
      idempotencyKey: `${idempotencyKey}:${method}:${customer?._id || '-'}:${paidNow.amount || 0}${paidNow.method[0]}`, shop, paymentMethod: method, customerId: customer?._id || null,
      items: cart.map((l) => ({ productId: l.product._id, qty: l.qty, finalPrice: l.finalPrice })),
    };
    if (method === 'UDHAAR' && paidNow.amount > 0) {
      if (paidNow.amount > total) throw new Error('Paid now cannot be more than the bill');
      body.paidNow = paidNow.amount;
      body.paidNowMethod = paidNow.method;
    }
    if (paperMode) {
      if (!paper.slip.trim()) throw new Error('Enter the paper slip number');
      body.paperSlipNo = paper.slip.trim();
      body.saleDate = new Date(paper.date + 'T12:00:00').toISOString();
    }
    onDone(await api('/sales', { method: 'POST', body }));
  });

  if (!cart.length) {
    return <main className="p-6 text-center"><p className="mb-4 text-stone-500">Cart is empty.</p><Button icon={Plus} onClick={onBack}>Add products</Button></main>;
  }
  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-4 p-4 pb-10">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"><ArrowLeft size={16} />Add more products</button>
        <span className="truncate rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800">{shopName}</span>
      </div>
      <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200/80 bg-white shadow-xs">
        {cart.map((l) => (
          <li key={l.product._id} className="flex items-center gap-3 p-3">
            <Thumb src={l.product.images?.[0]} alt={l.product.name} colour={l.product.colour} className="h-14 w-14" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{l.product.name}</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-xs text-stone-500">₹</span>
                <input
                  type="number" inputMode="numeric" min="0" aria-label={`Price for ${l.product.name}`}
                  className="h-8 w-24 rounded-lg border border-stone-300 px-2 text-sm focus:border-brand-600 focus:outline-none"
                  value={l.finalPrice / 100}
                  onChange={(e) => setLine(l.product._id, { finalPrice: Math.max(0, Math.round(Number(e.target.value) * 100)) })}
                />
                {l.finalPrice !== l.product.sellingPrice && <span className="text-xs text-stone-400 line-through">{rupees(l.product.sellingPrice)}</span>}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" aria-label="One less" onClick={() => setLine(l.product._id, { qty: l.qty - 1 })} className="grid h-10 w-10 place-items-center rounded-lg ring-1 ring-inset ring-stone-300 hover:bg-stone-50"><Minus size={18} /></button>
              <span className="w-8 text-center text-lg font-semibold">{l.qty}</span>
              <button type="button" aria-label="One more" disabled={l.qty >= avail(l.product)} onClick={() => setLine(l.product._id, { qty: l.qty + 1 })} className="grid h-10 w-10 place-items-center rounded-lg ring-1 ring-inset ring-stone-300 hover:bg-stone-50 disabled:opacity-30"><Plus size={18} /></button>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between px-1">
        <span className="text-stone-600">Total</span>
        <span className="text-3xl font-semibold tracking-tight">{rupees(total)}</span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {PAY.map(([k, label, Icon]) => (
          <button
            key={k} type="button" onClick={() => setMethod(k)} aria-pressed={method === k}
            className={`flex flex-col items-center gap-1 rounded-xl py-3.5 text-[15px] font-medium transition-colors ${method === k ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-600' : 'bg-white text-stone-700 ring-1 ring-stone-300'}`}
          >
            <Icon size={22} strokeWidth={method === k ? 2.25 : 1.75} aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      <CustomerPicker value={customer} onChange={setCustomer} required={method === 'UDHAAR'} />
      {method === 'UDHAAR' && customer && (
        <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-stone-200">
          <div className="text-sm font-semibold">Paid something now? <span className="font-normal text-stone-500">(optional)</span></div>
          <div className="flex gap-2">
            <div className="flex-1"><MoneyInput aria-label="Amount paid now" value={paidNow.amount} onChange={(v) => setPaidNow({ ...paidNow, amount: v })} placeholder="0" /></div>
            {['CASH', 'UPI'].map((m) => (
              <button key={m} type="button" aria-pressed={paidNow.method === m} onClick={() => setPaidNow({ ...paidNow, method: m })}
                className={`rounded-lg px-3 text-sm font-medium ${paidNow.method === m ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-600' : 'ring-1 ring-stone-300'}`}>{METHOD_LABEL[m]}</button>
            ))}
          </div>
          {paidNow.amount > 0 && <div className="text-sm text-stone-600">Udhaar on this bill: <span className="font-semibold">{rupees(Math.max(0, total - paidNow.amount))}</span></div>}
        </div>
      )}

      {paperMode && (
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
          <Field label="Paper slip no."><Input value={paper.slip} onChange={(e) => setPaper({ ...paper, slip: e.target.value })} placeholder="P-0001" /></Field>
          <Field label="Sale date"><Input type="date" value={paper.date} onChange={(e) => setPaper({ ...paper, date: e.target.value })} /></Field>
        </div>
      )}

      <ErrorText>{error}</ErrorText>
      <button
        type="button" disabled={busy} onClick={complete}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-700 py-4 text-lg font-semibold text-white shadow-lg shadow-brand-700/25 active:bg-brand-900 disabled:opacity-60"
      >
        {busy ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle2 size={20} />}{busy ? 'Saving sale…' : `Complete sale · ${rupees(total)}`}
      </button>
    </main>
  );
}

// Optional for Cash/UPI (walk-ins stay fast), required for Udhaar.
function CustomerPicker({ value, onChange, required }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const showList = required || q.trim().length > 0;
  const { data } = useApi(showList ? `/customers${q ? `?q=${encodeURIComponent(q)}` : ''}` : null);
  if (value) return <ChosenCustomer customer={value} onClear={() => onChange(null)} />;
  return (
    <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-stone-200">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold">{required ? 'Udhaar for which customer?' : 'Customer'}</span>
        {!required && <span className="text-xs text-stone-500">Optional. Leave empty for walk-in</span>}
      </div>
      <Input type="search" aria-label="Search customer" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} className="h-12 text-base" />
      {showList && <ul className="max-h-56 divide-y divide-stone-100 overflow-y-auto">
        {data?.length === 0 && <li className="px-3 py-3 text-sm text-stone-500">No match. Add them as a new customer.</li>}
        {data?.slice(0, 20).map((c) => (
          <li key={c._id}>
            <button type="button" className="w-full rounded-lg px-3 py-3 text-left hover:bg-stone-50" onClick={() => onChange(c)}>
              <span className="font-medium">{c.name}</span> <span className="text-sm text-stone-500">{c.phone}</span>
            </button>
          </li>
        ))}
      </ul>}
      <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 py-3 font-medium text-stone-700 hover:border-brand-600 hover:text-brand-700"><UserPlus size={18} />New customer</button>
      {adding && <NewCustomer initial={q} onClose={() => setAdding(false)} onCreated={(c) => { onChange(c); setAdding(false); }} />}
    </div>
  );
}

export function BalanceChip({ balance }) {
  if (!balance) return <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">No dues</span>;
  return balance > 0
    ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-sindoor ring-1 ring-red-200">Udhaar {rupees(balance)}</span>
    : <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800 ring-1 ring-brand-200">Advance {rupees(-balance)}</span>;
}

// Picked customer with their current udhaar / advance, and a quick way to take money from them.
function ChosenCustomer({ customer, onClear }) {
  const { data, reload } = useApi(`/customers/${customer._id}`);
  const [paying, setPaying] = useState(false);
  return (
    <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-stone-200">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-semibold">{customer.name}</div>
          <div className="text-sm text-stone-600">{customer.phone}</div>
        </div>
        <Button variant="ghost" icon={X} onClick={onClear}>Change</Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        {data ? <BalanceChip balance={data.balance} /> : <span className="text-xs text-stone-400">Checking balance…</span>}
        <button type="button" onClick={() => setPaying(true)} className="text-sm font-medium text-brand-700 hover:text-brand-900">Receive payment</button>
      </div>
      {paying && <ReceivePayment customer={customer} balance={data?.balance} onClose={() => setPaying(false)} onDone={() => { setPaying(false); reload(); }} />}
    </div>
  );
}

export function ReceivePayment({ customer, balance, onClose, onDone }) {
  const [form, setForm] = useState({ amount: balance > 0 ? balance : '', method: 'CASH' });
  const { busy, error, run } = useAction();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!(form.amount > 0)) throw new Error('Enter the amount received');
      await api(`/customers/${customer._id}/payments`, { method: 'POST', body: { amount: form.amount, method: form.method } });
      toast(`${rupees(form.amount)} received from ${customer.name}`);
      onDone();
    });
  };
  return (
    <Modal title={`Payment from ${customer.name}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        {balance != null && <div className="text-sm text-stone-600">Now: <BalanceChip balance={balance} /></div>}
        <Field label="Amount received" hint="More than the udhaar is kept as advance."><MoneyInput autoFocus value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} required /></Field>
        <div className="grid grid-cols-2 gap-2">
          {['CASH', 'UPI'].map((m) => (
            <button key={m} type="button" aria-pressed={form.method === m} onClick={() => setForm({ ...form, method: m })}
              className={`rounded-xl py-3 font-medium ${form.method === m ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-600' : 'ring-1 ring-stone-300'}`}>{METHOD_LABEL[m]}</button>
          ))}
        </div>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full py-3 text-base">{busy ? 'Saving…' : 'Save payment'}</Button>
      </form>
    </Modal>
  );
}

function NewCustomer({ initial, onClose, onCreated }) {
  const [form, setForm] = useState({ name: /\d/.test(initial) ? '' : initial, phone: /\d/.test(initial) ? initial : '' });
  const { busy, error, run } = useAction();
  return (
    <Modal title="New customer" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => onCreated(await api('/customers', { method: 'POST', body: form }))); }}>
        <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus className="py-3 text-base" /></Field>
        <Field label="Phone"><Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="py-3 text-base" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy} className="w-full py-3 text-base">{busy ? 'Saving…' : 'Save customer'}</Button>
      </form>
    </Modal>
  );
}

function whatsappLink(sale, shopName) {
  const lines = [
    `*${shopName}*`,
    `Bill ${sale.invoiceNumber}, ${new Date(sale.saleDate).toLocaleDateString('en-IN')}`,
    '',
    ...sale.items.map((i) => `${i.name} × ${i.qty} = ${rupees(i.finalPrice * i.qty)}`),
    '',
    `*Total: ${rupees(sale.totalAmount)}* (${METHOD_LABEL[sale.paymentMethod]})`,
    ...(sale.paidNow ? [`Paid now: ${rupees(sale.paidNow)}, udhaar: ${rupees(sale.totalAmount - sale.paidNow)}`] : []),
    'Thank you! Visit again.',
  ];
  const digits = (sale.customerId?.phone || '').replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function Done({ sale, shopName, onNext }) {
  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-4 p-4 text-center">
      <div className="pop mx-auto mt-8 grid h-16 w-16 place-items-center rounded-full bg-brand-50 text-brand-700 ring-8 ring-brand-50/60" aria-hidden="true"><CheckCircle2 size={36} strokeWidth={2} /></div>
      <h2 className="text-2xl font-semibold tracking-tight">Sale complete</h2>
      <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white text-left shadow-xs">
        <div className="p-5">
        <div className="text-xs font-medium text-brand-800">{shopName}</div>
        <div className="flex justify-between text-sm text-stone-600"><span>Bill {sale.invoiceNumber}</span><span>Paid by {METHOD_LABEL[sale.paymentMethod]}</span></div>
        {sale.customerId && <div className="text-sm text-stone-600">Customer: {sale.customerId.name}</div>}
        <ul className="my-2 space-y-1">
          {sale.items.map((i) => <li key={i._id} className="flex justify-between"><span>{i.name} × {i.qty}</span><span>{rupees(i.finalPrice * i.qty)}</span></li>)}
        </ul>
        <div className="flex items-baseline justify-between border-t border-stone-200 pt-2"><span className="text-stone-600">Total</span><span className="text-2xl font-semibold tracking-tight">{rupees(sale.totalAmount)}</span></div>
        {sale.paidNow > 0 && <div className="mt-1 flex justify-between text-sm text-stone-600"><span>Paid now {rupees(sale.paidNow)}</span><span>Udhaar {rupees(sale.totalAmount - sale.paidNow)}</span></div>}
        </div>
      </div>
      <a href={whatsappLink(sale, shopName)} target="_blank" rel="noreferrer" className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1f8f4e] py-3.5 text-[17px] font-semibold text-white"><Send size={18} />Send bill on WhatsApp</a>
      <button type="button" onClick={onNext} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-[17px] font-semibold text-stone-800 ring-1 ring-stone-300"><Plus size={18} />Start next sale</button>
    </main>
  );
}

function Recent() {
  const { data, error } = useApi('/sales');
  return (
    <main className="mx-auto w-full max-w-lg flex-1 p-4">
      <h2 className="mb-3 text-xl font-semibold tracking-tight">My recent sales</h2>
      <ErrorText>{error}</ErrorText>
      <ul className="space-y-2">
        {data?.map((s) => (
          <li key={s._id} className={`rounded-2xl border border-stone-200/80 bg-white p-4 shadow-xs ${s.status === 'CANCELLED' ? 'opacity-50' : ''}`}>
            <div className="flex justify-between text-sm text-stone-500"><span>{s.invoiceNumber}</span><span>{fmtDateTime(s.saleDate)}</span></div>
            <div className="text-sm">{s.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</div>
            <div className="flex justify-between font-bold">
              <span>{s.status === 'CANCELLED' ? 'Cancelled' : METHOD_LABEL[s.paymentMethod]}{s.customerId ? `, ${s.customerId.name}` : ''}</span>
              <span>{rupees(s.totalAmount)}</span>
            </div>
          </li>
        ))}
        {data?.length === 0 && <li className="py-10 text-center text-stone-500">No sales yet. Completed sales show here.</li>}
      </ul>
    </main>
  );
}
