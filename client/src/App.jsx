import { createContext, useContext, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { api, useOnline, stored } from './lib.js';
import { Button, ErrorText, FeedbackProvider, Field, Input, Loading, useAction } from './ui.jsx';
import {
  ArrowLeftRight, ChartColumn, KeyRound, LayoutDashboard, Loader2, LogIn, LogOut, Menu, ReceiptText, Shirt, ShoppingBag, Store, Truck, Users as UsersIcon, WalletCards, WifiOff, X,
} from 'lucide-react';
import Dashboard from './pages/Dashboard.jsx';
import { ProductList, ProductForm, ProductDetail } from './pages/Products.jsx';
import { PartyList, PartyDetail } from './pages/Parties.jsx';
import { PurchaseList, PurchaseForm, PurchaseDetail } from './pages/Purchases.jsx';
import Sales from './pages/Sales.jsx';
import Reports from './pages/Reports.jsx';
import Users from './pages/Users.jsx';
import QuickSale from './pages/QuickSale.jsx';
import Stock from './pages/Stock.jsx';
import Expenses from './pages/Expenses.jsx';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => {
    api('/auth/me').then(setUser).catch(() => setUser(null));
    const expired = () => setUser(null);
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, []);
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  };

  if (user === undefined) return <Loading />;
  if (!user) return <Login onLogin={setUser} />;
  return (
    <AuthContext.Provider value={{ user, logout }}>
      <ShopProvider>
      <FeedbackProvider>
      {user.role === 'SALES' ? (
        <Routes><Route path="*" element={<QuickSale />} /></Routes>
      ) : (
        <Routes>
          <Route path="/sell" element={<QuickSale />} />
          <Route element={<AdminLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="products" element={<ProductList />} />
            <Route path="products/new" element={<ProductForm />} />
            <Route path="products/:id" element={<ProductDetail />} />
            <Route path="products/:id/edit" element={<ProductForm />} />
            <Route path="purchases" element={<PurchaseList />} />
            <Route path="purchases/new" element={<PurchaseForm />} />
            <Route path="purchases/:id" element={<PurchaseDetail />} />
            <Route path="purchases/:id/edit" element={<PurchaseForm />} />
            <Route path="sales" element={<Sales />} />
            <Route path="customers" element={<PartyList type="customers" />} />
            <Route path="customers/:id" element={<PartyDetail type="customers" />} />
            <Route path="suppliers" element={<PartyList type="suppliers" />} />
            <Route path="suppliers/:id" element={<PartyDetail type="suppliers" />} />
            <Route path="stock" element={<Stock />} />
            <Route path="expenses" element={<Expenses />} />
            <Route path="reports" element={<Reports />} />
            <Route path="users" element={<Users />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}
      </FeedbackProvider>
      </ShopProvider>
    </AuthContext.Provider>
  );
}

const ShopContext = createContext(null);

/**
 * One current shop for the whole app, picked in the header and remembered on this phone.
 * '' = Both shops (admin only, for looking at combined numbers). Selling and receiving need one real shop.
 */
function ShopProvider({ children }) {
  const { user } = useAuth();
  const shops = user.shops;
  const admin = user.role === 'ADMIN';
  const [picked, setPicked] = useState(() => stored.get('shop') ?? user.defaultShop ?? (admin ? '' : shops[0].code));
  const valid = (admin && picked === '') || shops.some((s) => s.code === picked);
  const shop = valid ? picked : (user.defaultShop || shops[0].code);
  const setShop = (v) => { stored.set('shop', v); setPicked(v); };
  const find = (code) => shops.find((s) => s.code === code);
  const name = (code) => find(code)?.name || (code === 'COMMON' ? 'Both shops' : code || 'Both shops');
  const short = (code) => find(code)?.short || (code === 'COMMON' ? 'Common' : 'Both');
  return <ShopContext.Provider value={{ shop, setShop, shops, name, short, canPickBoth: admin }}>{children}</ShopContext.Provider>;
}
export const useShop = () => useContext(ShopContext);

// Compact picker for the phone header (no label row).
function MobileShopPicker() {
  const { shop, setShop, shops, canPickBoth } = useShop();
  return (
    <select value={shop} onChange={(e) => setShop(e.target.value)} aria-label="Current shop"
      className="h-9 w-full cursor-pointer truncate rounded-lg border border-brand-200 bg-brand-50 px-2 text-sm font-semibold text-brand-900">
      {shops.map((s) => <option key={s.code} value={s.code}>{s.short}</option>)}
      {canPickBoth && <option value="">Both shops</option>}
    </select>
  );
}

// Header shop picker: every page follows it.
export function ShopPicker({ className = '', dark }) {
  const { shop, setShop, shops, canPickBoth } = useShop();
  return (
    <label className={`block ${className}`}>
      <span className={`mb-1 block text-[11px] font-medium uppercase tracking-wide ${dark ? 'text-white/60' : 'text-stone-400'}`}>Shop</span>
      <select
        value={shop} onChange={(e) => setShop(e.target.value)} aria-label="Current shop"
        className="h-10 w-full cursor-pointer rounded-lg border border-brand-200 bg-brand-50 px-2.5 text-sm font-semibold text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-100"
      >
        {shops.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        {canPickBoth && <option value="">Both shops (view only)</option>}
      </select>
    </label>
  );
}

export function Brand({ small, light }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className={`grid shrink-0 place-items-center rounded-lg bg-brand-900 font-display text-gold-300 ${small ? 'h-9 w-9 text-xl' : 'h-12 w-12 text-3xl'}`} aria-hidden="true">A</span>
      <div className="leading-tight">
        <div className={`font-display ${light ? 'text-white' : 'text-brand-900'} ${small ? 'text-xl' : 'text-3xl'}`}>Arihant</div>
        <div className={`${light ? 'text-white/70' : 'text-stone-500'} ${small ? 'text-xs' : 'text-sm'}`}>Saree · Blouse · Choli</div>
      </div>
    </div>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-sindoor px-4 py-2 text-center text-sm font-medium text-white">
      <WifiOff size={16} aria-hidden="true" />
      No internet. Write the sale on a numbered paper slip; admin will enter it later.
    </div>
  );
}

function Login({ onLogin }) {
  const [form, setForm] = useState({ username: '', password: '' });
  const { busy, error, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    run(async () => onLogin(await api('/auth/login', { method: 'POST', body: form })));
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_#eef6f2,_#fafaf7_60%)] p-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Brand /></div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-stone-200/80 bg-white p-6 shadow-lg shadow-stone-200/50">
          <div>
            <h1 className="text-lg font-semibold text-stone-900">Sign in</h1>
            <p className="text-sm text-stone-500">Use your mobile number and password.</p>
          </div>
          <Field label="Mobile number">
            <Input autoFocus inputMode="tel" autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required className="h-11 text-base" />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required className="h-11 text-base" />
          </Field>
          <ErrorText>{error}</ErrorText>
          <Button type="submit" disabled={busy} icon={busy ? Loader2 : LogIn} className="h-11 w-full text-base">{busy ? 'Signing in…' : 'Sign in'}</Button>
        </form>
      </div>
    </div>
  );
}

// Grouped by the job the admin is doing, so related screens sit together.
const NAV = [
  { items: [['/', 'Dashboard', LayoutDashboard]] },
  { title: 'Selling', items: [['/sell', 'Quick Sale', ShoppingBag], ['/sales', 'Sales', ReceiptText], ['/customers', 'Customers', UsersIcon]] },
  { title: 'Stock', items: [['/products', 'Products', Shirt], ['/stock', 'Transfers & damage', ArrowLeftRight], ['/purchases', 'Purchases', Truck], ['/suppliers', 'Suppliers', Store]] },
  { title: 'Money', items: [['/expenses', 'Expenses', WalletCards], ['/reports', 'Reports', ChartColumn]] },
  { title: 'Settings', items: [['/users', 'Staff & logins', KeyRound]] },
];

function NavLinks() {
  return (
    <nav className="flex flex-col gap-5" aria-label="Main">
      {NAV.map((group, gi) => (
        <div key={gi}>
          {group.title && <div className="mb-1.5 px-3 text-xs font-medium text-stone-400">{group.title}</div>}
          <div className="flex flex-col gap-0.5">
            {group.items.map(([to, label, Icon]) => (
              <NavLink
                key={to} to={to} end={to === '/'}
                className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-brand-50 text-brand-800' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'}`}
              >
                {({ isActive }) => <><Icon size={18} strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" />{label}</>}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

// Phone: the four screens used most sit one tap away; everything else is under More.
const TABS = [['/', 'Home', LayoutDashboard], ['/sell', 'Sell', ShoppingBag], ['/products', 'Products', Shirt], ['/sales', 'Sales', ReceiptText]];

function BottomNav({ onMore, moreOpen }) {
  const location = useLocation();
  const inTabs = TABS.some(([to]) => (to === '/' ? location.pathname === '/' : location.pathname.startsWith(to)));
  const item = 'flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium';
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {TABS.map(([to, label, Icon]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `${item} ${isActive ? 'text-brand-800' : 'text-stone-500'}`}>
          {({ isActive }) => (
            <>
              <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${isActive ? 'bg-brand-100' : ''}`}><Icon size={20} strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" /></span>
              {label}
            </>
          )}
        </NavLink>
      ))}
      <button type="button" onClick={onMore} aria-expanded={moreOpen} aria-controls="mobile-nav" className={`${item} ${!inTabs || moreOpen ? 'text-brand-800' : 'text-stone-500'}`}>
        <span className={`grid h-7 w-12 place-items-center rounded-full ${!inTabs ? 'bg-brand-100' : ''}`}><Menu size={20} aria-hidden="true" /></span>
        More
      </button>
    </nav>
  );
}

function AdminLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [open]);
  const account = (
    <div className="flex items-center gap-2.5 rounded-lg border border-stone-200 p-2">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800" aria-hidden="true">{user.name[0]}</span>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-sm font-medium">{user.name}</div>
        <div className="text-xs text-stone-500">{user.username}</div>
      </div>
      <button type="button" onClick={logout} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900" aria-label="Log out" title="Log out"><LogOut size={16} /></button>
    </div>
  );
  const sidebar = (
    <>
      <div className="px-2"><Brand small /></div>
      <ShopPicker className="px-2" />
      <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks /></div>
      {account}
    </>
  );
  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-stone-200/80 bg-white px-3 py-5 md:sticky md:top-0 md:flex md:h-screen">
        {sidebar}
      </aside>
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-stone-200/80 bg-white/95 px-4 py-2.5 backdrop-blur md:hidden">
        <Link to="/" aria-label="Arihant home" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-900 font-display text-xl text-gold-300">A</Link>
        <div className="min-w-0 flex-1"><MobileShopPicker /></div>
      </header>
      {/* Phone navigation: drawer over the page instead of pushing it down. */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-stone-900/40 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
          <div id="mobile-nav" className="drawer-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col gap-6 bg-white px-3 py-5 shadow-2xl">
            <button type="button" onClick={() => setOpen(false)} className="absolute right-3 top-4 rounded-lg p-2 text-stone-500 hover:bg-stone-100" aria-label="Close menu"><X size={20} /></button>
            {sidebar}
          </div>
        </div>
      )}
      <main className="min-w-0 flex-1">
        <OfflineBanner />
        <div className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:px-8 md:py-8"><Outlet /></div>
      </main>
      <BottomNav onMore={() => setOpen(true)} moreOpen={open} />
    </div>
  );
}
