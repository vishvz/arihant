import { useCallback, useEffect, useState } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api/v1' + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('auth:expired'));
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.details = data?.errors;
    throw err;
  }
  return data;
}

export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    api(path)
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((e) => setState({ data: null, error: e.message, loading: false }));
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

/**
 * Server-paged, server-sorted list. `params` are the filters; changing them resets to page 1.
 * Returns the useApi state plus props for <Table> (sort) and <Pagination>.
 */
export function useListQuery(path, params = {}, { sort: initialSort, dir: initialDir = 'asc', pageSize: initialSize = 25 } = {}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialSize);
  const [sort, setSort] = useState({ key: initialSort, dir: initialDir });
  const filters = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== false));
  const filterKey = filters.toString();
  useEffect(() => setPage(1), [filterKey, pageSize]);
  const qs = new URLSearchParams(filters);
  qs.set('page', page);
  qs.set('pageSize', pageSize);
  if (sort.key) { qs.set('sort', sort.key); qs.set('dir', sort.dir); }
  const state = useApi(path ? `${path}?${qs}` : null); // no path = nothing to load
  const onSort = (key, firstDir = 'asc') => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir }));
    setPage(1);
  };
  return {
    ...state,
    rows: state.data?.items,
    sortProps: { sort, onSort },
    pageProps: { page, pageSize, total: state.data?.total ?? 0, onPage: setPage, onPageSize: setPageSize },
  };
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

// Money: server stores integer paise.
export const rupees = (p) => (p < 0 ? '−₹' : '₹') + (Math.abs(p ?? 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
// Date input value -> ISO timestamp; today's date uses the current time so ledger order matches reality.
export const dateInputToIso = (v) => (v === toInputDate(new Date()) ? new Date() : new Date(v + 'T12:00:00')).toISOString();
export const toPaise = (r) => Math.round(Number(r || 0) * 100);
export const fromPaise = (p) => (p ?? 0) / 100;

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const toInputDate = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

// crypto.randomUUID needs HTTPS; fall back on plain-HTTP LAN testing.
export const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

// Shrinks phone photos (often 3-5 MB) to ~1280px JPEG before upload.
async function shrink(file) {
  if (!file.type.startsWith('image/')) return file;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
  return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
}

export async function uploadFile(file) {
  const fd = new FormData();
  fd.append('file', await shrink(file));
  const res = await fetch('/api/v1/uploads', { method: 'POST', body: fd, credentials: 'same-origin' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data.url;
}

export const METHOD_LABEL = { CASH: 'Cash', UPI: 'UPI', UDHAAR: 'Udhaar', BANK: 'Bank', CREDIT_NOTE: 'Credit note' };
export const MOVE_LABEL = {
  OPENING: 'Opening stock', PURCHASE_RECEIVE: 'Purchase received', SALE: 'Sale', SALE_CANCEL: 'Sale cancelled',
  RETURN_RESTOCK: 'Return (restocked)', RETURN_DAMAGED: 'Return (damaged)', DAMAGE: 'Marked damaged', ADJUSTMENT: 'Count adjustment',
  TRANSFER_OUT: 'Transfer sent', TRANSFER_INCOMING: 'Transfer on the way', TRANSFER_IN: 'Transfer received', TRANSFER_CANCEL: 'Transfer cancelled',
  RESERVE: 'Booked for customer', RELEASE: 'Booking released',
  DAMAGE_REPAIRED: 'Damage repaired', DAMAGE_RETURNED: 'Damaged, returned to supplier', DAMAGE_WRITTEN_OFF: 'Damage written off',
};

// Stock buckets. Only `available` can be sold.
export const BUCKETS = [
  ['available', 'Available', 'Ready to sell'],
  ['reserved', 'Reserved', 'Booked for a customer'],
  ['damaged', 'Damaged', 'Cannot be sold'],
  ['inTransit', 'In transit', 'Sent from the other shop, not received yet'],
  ['sold', 'Sold', 'Already billed'],
];
// One bucket for one shop, or added up across shops when shop is ''.
export const bucket = (product, b, shop) => (shop
  ? product.stock?.[shop]?.[b] || 0
  : Object.values(product.stock || {}).reduce((s, x) => s + (x?.[b] || 0), 0));

// Low only where the product is stocked (any piece in any bucket there): a saree never kept at Choli is not "out" at Choli.
export const isLow = (p, shop) => bucket(p, 'available', shop) <= p.lowStockThreshold && BUCKETS.some(([k]) => bucket(p, k, shop));

// Movement change { available: -1, sold: 1 } -> "−1 available, +1 sold".
export const moveSummary = (change = {}) => BUCKETS
  .filter(([k]) => change[k])
  .map(([k, label]) => `${change[k] > 0 ? '+' : '−'}${Math.abs(change[k])} ${label.toLowerCase()}`)
  .join(', ');

export const EXPENSE_LABEL = {
  RENT: 'Shop rent', ELECTRICITY: 'Electricity', SALARY: 'Staff salary', PACKAGING: 'Packaging',
  TRANSPORT: 'Transport', REPAIRS: 'Repairs', MARKETING: 'Marketing', OTHER: 'Other',
};
export const DAMAGE_STATUS = { PENDING: 'Pending', REPAIRED: 'Repaired', RETURNED: 'Returned to supplier', WRITTEN_OFF: 'Written off' };

// Remembered per phone/browser; storage can be blocked, so every access is guarded.
export const stored = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
