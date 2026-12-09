import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Inbox, Moon, Sun, X } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { ApiError } from '../lib/api';

export function Button({ loading, variant = 'default', size, icon, children, className = '', ...rest }) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size === 'sm' && 'btn-sm', className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} disabled={loading || rest.disabled} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spinner" aria-hidden /> : icon}
      {children}
    </button>
  );
}

/**
 * A two-step button for a consequential action: the first press asks («Ha, …» / «Bekor»), the second does it — an
 * in-page question instead of the browser's confirm() window. The question goes away by itself after 8 s.
 */
export function ConfirmButton({ children, confirmLabel, onConfirm, variant = 'default', size, icon, loading, disabled, testId }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return undefined;
    const t = setTimeout(() => setAsking(false), 8000);
    return () => clearTimeout(t);
  }, [asking]);
  if (!asking || loading)
    return (
      <Button variant={variant} size={size} icon={icon} loading={loading} disabled={disabled} onClick={() => setAsking(true)} data-testid={testId}>
        {children}
      </Button>
    );
  return (
    <span className="confirm-inline" role="group" aria-label={confirmLabel}>
      <Button
        variant={variant}
        size={size}
        // The second step of a button the person has just pressed: focus follows their action.
        autoFocus
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
        data-testid={testId ? `${testId}-yes` : undefined}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" size={size} onClick={() => setAsking(false)}>
        Bekor
      </Button>
    </span>
  );
}

export function Field({ label, hint, error, children, htmlFor }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="hint">{hint}</span>
      ) : null}
    </div>
  );
}

export function Empty({ title, text, icon, action }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden>
        {icon ?? <Inbox size={26} />}
      </div>
      <h3>{title}</h3>
      {text && (
        <p className="small" style={{ maxWidth: 420 }}>
          {text}
        </p>
      )}
      {action}
    </div>
  );
}

export function errorText(e) {
  if (e instanceof ApiError) return e.message;
  return 'Kutilmagan xatolik yuz berdi';
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="alert alert-error" role="alert">
      <AlertCircle size={20} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
      <div className="stack" style={{ gap: 8 }}>
        <span>{errorText(error)}</span>
        {onRetry && (
          <div>
            <Button size="sm" onClick={onRetry}>
              Qayta urinish
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function Skeleton({ h = 18, w = '100%', style }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} aria-hidden />;
}

export function ListSkeleton({ rows = 4 }) {
  return (
    <div className="stack" aria-label="Yuklanmoqda" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} h={44} />
      ))}
    </div>
  );
}

/** Render loading / error / content for a react-query result. */
export function Async({ q, children, skeleton }) {
  if (q.isPending) return <>{skeleton ?? <ListSkeleton />}</>;
  if (q.error || q.data === undefined) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <>{children(q.data)}</>;
}

// Open dialogs, innermost last: only the top one reacts to Escape/Tab, and page scrolling is
// restored when the last one closes (nested dialogs, e.g. a file preview inside a homework dialog).
const openModals = [];
let modalSeq = 0;
let pageOverflow = '';

/**
 * Dialog rendered into <body> through a portal, so it is never trapped inside an animated or
 * transformed card (which would turn its `position: fixed` into "relative to that card").
 */
export function Modal({ title, onClose, children, footer, wide }) {
  const ref = useRef(null);
  const titleId = useId();
  // Parents often pass a new arrow function on every render; keep the latest without re-running
  // the focus setup (which would move the cursor out of the field being typed in).
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const id = ++modalSeq;
    if (openModals.length === 0) pageOverflow = document.body.style.overflow;
    openModals.push(id);
    document.body.style.overflow = 'hidden';
    const prev = document.activeElement;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []).filter((n) => !n.hasAttribute('disabled'));
    (el?.querySelector('input, select, textarea') ?? focusables()[0])?.focus();
    const onKey = (e) => {
      if (openModals.at(-1) !== id) return;
      if (e.key === 'Escape') close.current();
      if (e.key === 'Tab') {
        const f = focusables();
        if (f.length === 0) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openModals.splice(openModals.indexOf(id), 1);
      if (openModals.length === 0) document.body.style.overflow = pageOverflow;
      prev?.focus();
    };
  }, []);
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only closes on outside clicks; keyboard users press Escape (handled above)
    <div className="modal-root" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div className={wide ? 'modal modal-wide' : 'modal'} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => close.current()} aria-label="Yopish">
            <X size={18} />
          </button>
        </div>
        <div className="stack">{children}</div>
        {footer && (
          <div className="form-actions" style={{ marginTop: 20 }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function ThemeToggle({ compact }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      className={`btn btn-ghost ${compact ? 'btn-icon' : ''}`}
      onClick={toggle}
      aria-label={dark ? 'Kunduzgi rejimga o‘tish' : 'Tungi rejimga o‘tish'}
      title={dark ? 'Kunduzgi rejim' : 'Tungi rejim'}
    >
      <span className="theme-icon" data-dark={dark}>
        {dark ? <Sun size={19} /> : <Moon size={19} />}
      </span>
      {!compact && <span>{dark ? 'Kunduzgi' : 'Tungi'}</span>}
    </button>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <header className="page-header enter">
      <div className="stack" style={{ gap: 6 }}>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

export function Tabs({ value, onChange, items, label }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((i) => (
        <button type="button" key={i.value} role="tab" aria-selected={value === i.value} className="tab" onClick={() => onChange(i.value)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}
