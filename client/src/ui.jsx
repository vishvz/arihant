import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, FileSpreadsheet, ImagePlus, Inbox, Loader2, RotateCw, X, XCircle,
} from 'lucide-react';
import * as RSelect from '@radix-ui/react-select';
import { uploadFile } from './lib.js';

const btn = {
  primary: 'bg-brand-700 text-white shadow-sm hover:bg-brand-800',
  dark: 'bg-brand-900 text-white shadow-sm hover:bg-brand-800',
  outline: 'bg-white text-stone-700 ring-1 ring-inset ring-stone-300 hover:bg-stone-50',
  danger: 'bg-white text-sindoor ring-1 ring-inset ring-red-200 hover:bg-red-50',
  dangerSolid: 'bg-sindoor text-white shadow-sm hover:bg-red-800',
  ghost: 'text-stone-700 hover:bg-stone-100',
  dangerGhost: 'text-sindoor hover:bg-red-50',
};
// `icon` takes a lucide component, e.g. icon={Plus}
export function Button({ variant = 'primary', className = '', to, icon: Icon, children, ...props }) {
  const cls = `inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 sm:h-9 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${btn[variant]} ${className}`;
  const inner = <>{Icon && <Icon size={16} strokeWidth={2} aria-hidden="true" />}{children}</>;
  if (to) return <Link to={to} className={cls} {...props}>{inner}</Link>;
  return <button type="button" className={cls} {...props}>{inner}</button>;
}

// Download link styled as a button; the session cookie authorises the file request.
export const ExportButton = ({ href, children = 'Export Excel' }) => (
  <a href={href} className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium ${btn.outline}`}>
    <FileSpreadsheet size={16} className="text-brand-700" aria-hidden="true" />{children}
  </a>
);

const field = 'w-full rounded-lg border border-stone-300 bg-white px-3 text-[15px] shadow-xs transition-colors placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-100';
export const Input = ({ className = '', ...p }) => <input className={`${field} h-10 ${className}`} {...p} />;
// Styled dropdown (Radix) with the same API as a native <select>: <option> children and onChange(e) with e.target.value.
const EMPTY = '__empty__'; // Radix reserves '' for "no value"
const textOf = (node) => (typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(textOf).join('') : node?.props ? textOf(node.props.children) : '');
export function Select({ className = '', value, onChange, children, required, disabled, 'aria-label': ariaLabel, ...rest }) {
  let options = Children.toArray(children)
    .filter((c) => c?.type === 'option')
    .map((c) => ({ value: String(c.props.value ?? textOf(c.props.children)), label: textOf(c.props.children) }));
  // In a required field an empty option ("Choose…") is only a placeholder, so form validation still blocks submit.
  const placeholder = required ? options.find((o) => o.value === '')?.label : undefined;
  if (required) options = options.filter((o) => o.value !== '');
  const toRadix = (v) => (v === '' || v == null ? (required ? '' : EMPTY) : String(v));
  return (
    <RSelect.Root
      value={toRadix(value)} required={required} disabled={disabled}
      onValueChange={(v) => onChange?.({ target: { value: v === EMPTY ? '' : v } })}
    >
      <RSelect.Trigger
        aria-label={ariaLabel} {...rest}
        className={`${field} flex ${/h-\d/.test(className) ? '' : 'h-10'} items-center justify-between gap-2 text-left data-[placeholder]:text-stone-400 data-[state=open]:border-brand-600 data-[state=open]:ring-3 data-[state=open]:ring-brand-100 ${className}`}
      >
        <span className="truncate"><RSelect.Value placeholder={placeholder} /></span>
        <RSelect.Icon><ChevronDown size={16} className="shrink-0 text-stone-500" aria-hidden="true" /></RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content
          position="popper" sideOffset={6}
          className="z-[70] max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-stone-200 bg-white p-1 shadow-xl shadow-stone-900/10"
        >
          <RSelect.Viewport>
            {options.map((o) => (
              <RSelect.Item
                key={o.value} value={toRadix(o.value)}
                className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-3 text-[15px] text-stone-700 outline-none data-[highlighted]:bg-brand-50 data-[highlighted]:text-brand-800 data-[state=checked]:font-medium"
              >
                <RSelect.ItemIndicator className="absolute left-2.5"><Check size={15} className="text-brand-700" /></RSelect.ItemIndicator>
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}
export const Textarea = ({ className = '', ...p }) => <textarea className={`${field} py-2 ${className}`} rows={2} {...p} />;

export function Field({ label, hint, required, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-stone-700">
        {label}{required && <span className="ml-0.5 text-sindoor" aria-hidden="true">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

// Default padding unless the caller sets its own (two padding utilities would fight over CSS order).
export const Card = ({ className = '', ...p }) => <div className={`rounded-xl border border-stone-200/80 bg-white shadow-xs ${/(^|\s)p[xy]?-/.test(className) ? '' : 'p-5'} ${className}`} {...p} />;

export function Stat({ label, value, tone = 'brand', sub, icon: Icon }) {
  const tones = { brand: 'text-stone-900', red: 'text-sindoor', gold: 'text-gold-600' };
  return (
    <div className="bg-white px-5 py-4">
      <div className="flex items-center gap-1.5 text-sm text-stone-500">
        {Icon && <Icon size={15} aria-hidden="true" />}{label}
      </div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight ${tones[tone]}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-stone-500">{sub}</div>}
    </div>
  );
}
export const StatStrip = ({ className = '', children }) => (
  <div className={`grid gap-px overflow-hidden rounded-xl border border-stone-200/80 bg-stone-200/80 shadow-xs ${className}`}>{children}</div>
);

const badgeTones = {
  green: 'bg-brand-50 text-brand-700 ring-brand-200', red: 'bg-red-50 text-sindoor ring-red-200', gold: 'bg-amber-50 text-amber-700 ring-amber-200',
  gray: 'bg-stone-50 text-stone-600 ring-stone-200', blue: 'bg-sky-50 text-sky-700 ring-sky-200',
};
export const Badge = ({ tone = 'gray', children }) => (
  <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${badgeTones[tone]}`}>{children}</span>
);

export const STATUS_TONE = {
  ORDERED: 'gray', IN_TRANSIT: 'blue', PARTIAL: 'gold', RECEIVED: 'green', CANCELLED: 'red', COMPLETED: 'green',
};
export const STATUS_LABEL = {
  ORDERED: 'Ordered', IN_TRANSIT: 'In transit', PARTIAL: 'Partly received', RECEIVED: 'Received', CANCELLED: 'Cancelled', COMPLETED: 'Completed',
};
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status] || status}</Badge>;

// `back` = { to, label }: square back button left of the title on sub-pages (label = tooltip + accessible name).
export function PageHeader({ title, subtitle, back, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-4">
        {back && (
          <Link
            to={back.to} title={`Back to ${back.label}`} aria-label={`Back to ${back.label}`}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-stone-600 shadow-xs ring-1 ring-inset ring-stone-300 transition-colors hover:bg-stone-50 hover:text-brand-700"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold leading-tight tracking-tight text-stone-900">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export const SectionTitle = ({ children, className = '' }) => <h2 className={`text-base font-semibold text-stone-900 ${className}`}>{children}</h2>;

export const ErrorText = ({ children }) => (children ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{children}</div> : null);
export const Loading = () => (
  <div className="flex items-center justify-center gap-2 py-12 text-sm text-stone-500"><Loader2 size={16} className="animate-spin" aria-hidden="true" />Loading…</div>
);
// Empty state: what is missing, and the action that fills it.
export function Empty({ title, children, action, icon: Icon = Inbox, className = '' }) {
  return (
    <div className={`flex flex-col items-center px-4 py-12 text-center ${className}`}>
      <span className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-stone-100 text-stone-400" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
      {title && <p className="font-medium text-stone-900">{title}</p>}
      {children && <p className="mt-1 max-w-sm text-sm text-stone-500">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// Failed load: say what failed and offer a retry instead of a dead end.
export function ErrorState({ message, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-xl border border-red-200 bg-red-50/60 px-4 py-10 text-center">
      <AlertTriangle size={22} className="mb-2 text-sindoor" aria-hidden="true" />
      <p className="font-medium text-stone-900">This page didn&rsquo;t load</p>
      <p className="mt-1 max-w-sm text-sm text-stone-600">{message}</p>
      {onRetry && <Button variant="outline" icon={RotateCw} className="mt-4" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

// Placeholder rows shaped like the table, so the page does not jump when data arrives.
export function TableSkeleton({ rows = 6, cols = 5 }) {
  return (
    <div className="overflow-hidden rounded-xl border border-stone-200/80 bg-white shadow-xs" aria-busy="true" aria-label="Loading">
      <div className="h-10 border-b border-stone-200 bg-stone-50/80" />
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-6 border-b border-stone-100 px-4 py-4 last:border-0">
          {Array.from({ length: cols }, (_, c) => (
            <div key={c} className="h-3 animate-pulse rounded bg-stone-200/70" style={{ width: c === 0 ? '28%' : `${10 + ((r + c) % 3) * 4}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

// One consistent home for search + filters above a list.
export const Toolbar = ({ children, className = '' }) => (
  <div className={`mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-stone-200/80 bg-white p-3 shadow-xs ${className}`}>{children}</div>
);

// Groups related form fields under a short heading (stacked on mobile, side by side on desktop).
export function FormSection({ title, description, children }) {
  return (
    <section className="grid gap-x-8 gap-y-4 border-b border-stone-200/80 py-6 first:pt-0 last:border-0 lg:grid-cols-[14rem_1fr]">
      <div>
        <h2 className="text-sm font-semibold text-stone-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-stone-500">{description}</p>}
      </div>
      <div className="grid content-start gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    // Escape closes the modal, unless it is closing an open dropdown inside it.
    const esc = (e) => e.key === 'Escape' && !e.defaultPrevented && onClose(); // Radix marks the Escape that closed a dropdown
    window.addEventListener('keydown', esc);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden'; // page behind does not scroll
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = overflow; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/40 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      {/* Header stays fixed; only the body scrolls, inside the rounded frame. */}
      <div
        role="dialog" aria-modal="true" aria-label={title}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-md'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-stone-100 px-6 py-4">
          <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
          <button type="button" onClick={onClose} className="-mr-1.5 rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

/**
 * head: strings, or { label, key, firstDir, align } for sortable columns.
 * sort/onSort come from useListQuery (spread `sortProps`). `footer` sits under the rows (pagination).
 */
// On phones each row becomes a small card: the first cell is the title, the rest show "label  value".
// Labels come from `head`, so pages don't repeat them. stack={false} keeps a real table (small inline tables).
const labelOf = (h) => (typeof h === 'string' ? h : h?.label || '');
function labelRow(row, labels, titleCol) {
  if (!isValidElement(row)) return Array.isArray(row) ? row.map((r) => labelRow(r, labels, titleCol)) : row;
  if (row.type !== 'tr') return row;
  let i = 0;
  const cells = Children.map(row.props.children, (cell) => {
    if (!isValidElement(cell)) return cell;
    const col = i;
    const label = cell.props.colSpan ? '' : labels[i];
    i += cell.props.colSpan || 1;
    if (col === titleCol && !cell.props.colSpan) return cloneElement(cell, { 'data-title': '' });
    return label ? cloneElement(cell, { 'data-label': label }) : cell;
  });
  return cloneElement(row, {}, cells);
}

export function Table({ head, children, sort, onSort, footer, stack = true, titleCol = 0 }) {
  const labels = head.map(labelOf);
  return (
    <div className="overflow-hidden rounded-xl border border-stone-200/80 bg-white shadow-xs">
      <div className={stack ? 'md:overflow-x-auto' : 'overflow-x-auto'}>
        <table className={`w-full text-left text-sm ${stack ? 'stack-table' : ''}`}>
          <thead className="border-b border-stone-200 bg-stone-50/80 text-xs text-stone-500">
            <tr>
              {head.map((h, i) => {
                const col = typeof h === 'string' ? { label: h } : h;
                const active = col.key && sort?.key === col.key;
                const right = col.align === 'right';
                return (
                  <th
                    key={i} scope="col" className={`whitespace-nowrap px-4 py-2.5 font-medium ${right ? 'text-right' : ''}`}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {col.key && onSort ? (
                      <button
                        type="button" onClick={() => onSort(col.key, col.firstDir)}
                        className={`group -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-stone-900 ${active ? 'text-stone-900' : ''} ${right ? 'flex-row-reverse' : ''}`}
                      >
                        {col.label}
                        {active
                          ? (sort.dir === 'asc' ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />)
                          : <ChevronsUpDown size={13} className="opacity-40 group-hover:opacity-80" aria-hidden="true" />}
                      </button>
                    ) : col.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">{stack ? Children.map(children, (row) => labelRow(row, labels, titleCol)) : children}</tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}

// "1–25 of 132", rows-per-page, and previous/next. Hidden while there is nothing to page.
export function Pagination({ page, pageSize, total, onPage, onPageSize }) {
  if (!total) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const nav = 'grid h-8 w-8 place-items-center rounded-lg text-stone-600 ring-1 ring-inset ring-stone-300 hover:bg-stone-50 disabled:opacity-40';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 px-4 py-2.5 text-sm text-stone-600">
      <span><b className="font-medium text-stone-900">{from}–{to}</b> of {total}</span>
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="hidden sm:inline">Rows</span>
          <Select aria-label="Rows per page" className="h-8 w-20" value={String(pageSize)} onChange={(e) => onPageSize(Number(e.target.value))}>
            {[25, 50, 100].map((n) => <option key={n} value={String(n)}>{n}</option>)}
          </Select>
        </label>
        <span className="tabular-nums">Page {page} of {pages}</span>
        <div className="flex gap-1">
          <button type="button" className={nav} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
          <button type="button" className={nav} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
        </div>
      </div>
    </div>
  );
}
export const Td = ({ className = '', ...p }) => <td className={`px-4 py-3 align-middle ${className}`} {...p} />;

// Approximate fabric colours for the swatch shown when a product has no photo.
const SWATCH = {
  red: '#a3242e', maroon: '#6b1d2a', wine: '#5a1a2b', pink: '#c2477a', rani: '#b0215f', magenta: '#a1286a',
  orange: '#d06a2a', peach: '#e0a184', yellow: '#d4a52a', mustard: '#b8892a', gold: '#b8923a', golden: '#b8923a',
  green: '#2f6b3f', teal: '#1f6f6f', blue: '#2b4f8a', navy: '#1d2b55', purple: '#5b2c6f', brown: '#6e4a2e',
  beige: '#cbb894', cream: '#e9e2d0', white: '#ece7da', 'off-white': '#e9e2d0', black: '#2a2a2a', grey: '#8a8d8f', gray: '#8a8d8f', silver: '#a7a9ac',
};
export const swatchFor = (colour) => {
  const words = String(colour || '').toLowerCase().split(/[\s,/]+/);
  return SWATCH[words.find((w) => SWATCH[w])] || '#d6e9df';
};

export function Thumb({ src, alt, colour, className = 'h-10 w-10' }) {
  return src
    ? <img src={src} alt={alt} loading="lazy" className={`${className} shrink-0 rounded-lg object-cover`} />
    : <div role="img" aria-label={colour ? `${colour} fabric, no photo` : 'No photo'} className={`${className} weave shrink-0 rounded-lg`} style={{ backgroundColor: swatchFor(colour) }} />;
}

// --- Feedback: toasts and confirmation dialogs (one provider, mounted in App) ---
const FeedbackContext = createContext(null);
export const useToast = () => useContext(FeedbackContext).toast;
export const useConfirm = () => useContext(FeedbackContext).confirm;

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const seq = useRef(0);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  // toast('Payment saved') or toast('Upload failed', 'error')
  const toast = useCallback((message, tone = 'success') => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    setTimeout(() => dismiss(id), tone === 'error' ? 6000 : 3500);
  }, [dismiss]);
  // await confirm({ title, body, confirmLabel, cancelLabel, danger }) resolves true / false
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ ...opts, resolve })), []);
  const close = (answer) => { dialog?.resolve(answer); setDialog(null); };
  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 top-3 z-[80] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-5 sm:top-5 sm:items-end">
        {toasts.map((t) => (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className="toast-in pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm shadow-lg shadow-stone-900/10">
            {t.tone === 'error' ? <XCircle size={18} className="mt-px shrink-0 text-sindoor" aria-hidden="true" /> : <CheckCircle2 size={18} className="mt-px shrink-0 text-brand-600" aria-hidden="true" />}
            <span className="flex-1 text-stone-800">{t.message}</span>
            <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 rounded p-0.5 text-stone-400 hover:text-stone-700" aria-label="Dismiss"><X size={15} /></button>
          </div>
        ))}
      </div>
      {dialog && (
        <Modal title={dialog.title} onClose={() => close(false)}>
          {dialog.body && <p className="text-sm text-stone-600">{dialog.body}</p>}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => close(false)}>{dialog.cancelLabel || 'Go back'}</Button>
            <Button variant={dialog.danger ? 'dangerSolid' : 'primary'} onClick={() => close(true)} autoFocus>{dialog.confirmLabel || 'Confirm'}</Button>
          </div>
        </Modal>
      )}
    </FeedbackContext.Provider>
  );
}

// Wraps a submit handler with busy + error state.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { return await fn(); } catch (e) { setError(e.message); return undefined; } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

export function FileButton({ label = 'Upload', accept = 'image/*', onUploaded, capture }) {
  const { busy, error, run } = useAction();
  return (
    <div>
      <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-stone-300 px-3 text-sm font-medium text-stone-700 hover:border-brand-600 hover:text-brand-700 ${busy ? 'opacity-50' : ''}`}>
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={16} aria-hidden="true" />}
        {busy ? 'Uploading…' : label}
        <input
          type="file" accept={accept} capture={capture} className="hidden" disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) run(async () => onUploaded(await uploadFile(f)));
          }}
        />
      </label>
      {error && <div className="mt-1 text-xs text-red-700">{error}</div>}
    </div>
  );
}

// Rupee input that reports paise.
export function MoneyInput({ value, onChange, ...p }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-stone-400">₹</span>
      <Input
        type="number" inputMode="decimal" min="0" step="0.01" className="pl-7"
        value={value === '' || value == null ? '' : value / 100}
        onChange={(e) => onChange(e.target.value === '' ? '' : Math.round(Number(e.target.value) * 100))}
        {...p}
      />
    </div>
  );
}
