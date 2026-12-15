import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Building2, CheckCheck, Inbox, LayoutGrid, LogIn, Palette, Plus, Search, Stethoscope, User, Zap } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDateTime, ROLE_LABEL } from '../lib/format';
// The owner's top bar (search, notifications) is on every owner page, not only the centre that also loads these styles:
// without this a page opened directly (e.g. /app/support-center) showed a bare grey search box.
import '../styles/control.css';

const ACTIONS = [
  { label: 'Boshqaruv markazi', to: '/app', icon: <LayoutGrid size={16} /> },
  { label: 'Maktab qo‘shish', to: '/app/schools?new=1', icon: <Plus size={16} /> },
  { label: 'Maktab arizalari', to: '/app/applications', icon: <Inbox size={16} /> },
  { label: 'AI Control Center — tizim tekshiruvi', to: '/app/platform-ai', icon: <Stethoscope size={16} /> },
  { label: 'Kirishlar va onlayn', to: '/app/sign-ins', icon: <LogIn size={16} /> },
  { label: 'Platforma brendi', to: '/app/platform-brand', icon: <Palette size={16} /> },
  { label: 'Bildirishnomalar', to: '/app/notifications', icon: <Bell size={16} /> },
];

function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * The owner's global search (Ctrl/⌘ K): schools by name or code, applications by school or number, accounts
 * by name or login — from the server (platform-insights.ts) — plus quick actions. Keyboard: ↑ ↓ Enter Esc.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const input = useRef(null);
  const term = useDebounced(text.trim(), 180);
  const q = useQuery({ queryKey: ['platform-search', term], queryFn: () => api.get(`/api/platform/search?q=${encodeURIComponent(term)}`), enabled: open && term.length >= 2, staleTime: 10_000 });

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) {
      setText('');
      setActive(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo(() => {
    const out = [];
    const t = text.trim().toLowerCase();
    for (const a of ACTIONS) if (!t || a.label.toLowerCase().includes(t)) out.push({ group: 'Tezkor amallar', key: a.to, label: a.label, icon: a.icon, to: a.to });
    const d = term.length >= 2 ? q.data : null;
    for (const s of d?.schools ?? [])
      out.push({ group: 'Maktablar', key: `s-${s.id}`, label: s.name, hint: `${s.code} · ${s.statusLabel}`, icon: <Building2 size={16} />, to: `/app/schools/${s.id}` });
    for (const a of d?.applications ?? [])
      out.push({ group: 'Arizalar', key: `a-${a.id}`, label: `№${a.number} · ${a.schoolName}`, hint: a.region, icon: <Inbox size={16} />, to: `/app/applications?status=${a.status}` });
    for (const u of d?.users ?? [])
      out.push({
        group: 'Foydalanuvchilar',
        key: `u-${u.id}`,
        label: u.fullName,
        hint: `${u.login} · ${ROLE_LABEL[u.role] ?? u.role}${u.schoolName ? ` · ${u.schoolName}` : ''}`,
        icon: <User size={16} />,
        to: u.schoolId ? `/app/schools/${u.schoolId}` : '/app/sign-ins',
      });
    return out;
  }, [text, term, q.data]);

  const go = (item) => {
    setOpen(false);
    navigate(item.to);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[active]) {
      e.preventDefault();
      go(items[active]);
    }
  };
  let lastGroup = null;
  return (
    <>
      <button type="button" className="cmdk-trigger" onClick={() => setOpen(true)} aria-label="Global qidiruv (Ctrl+K)" data-testid="global-search">
        <Search size={16} aria-hidden />
        <span>Maktab, ariza yoki foydalanuvchi…</span>
        <kbd>Ctrl K</kbd>
      </button>
      {open &&
        createPortal(
          // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only closes on outside clicks; Escape closes from the keyboard
          <div className="cmdk-root" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div className="cmdk" role="dialog" aria-modal="true" aria-label="Global qidiruv">
              <div className="cmdk-input">
                <Search size={18} aria-hidden />
                <input
                  ref={input}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKeyDown}
                  placeholder="Qidirish: maktab nomi, kodi (MK…), ariza №, login…"
                  aria-label="Qidiruv so‘zi"
                  aria-controls="cmdk-list"
                  aria-activedescendant={items[active] ? `cmdk-${active}` : undefined}
                  data-testid="global-search-input"
                />
                {q.isFetching && <span className="spinner" role="status" style={{ width: 16, height: 16 }} aria-label="Qidirilmoqda" />}
              </div>
              <div className="cmdk-list" id="cmdk-list" role="listbox" data-testid="global-search-results">
                {items.length === 0 && <p className="cmdk-empty">{term.length >= 2 ? 'Hech narsa topilmadi' : 'Kamida 2 ta harf yozing'}</p>}
                {items.map((item, i) => {
                  const head = item.group !== lastGroup ? <div className="cmdk-group">{item.group}</div> : null;
                  lastGroup = item.group;
                  return (
                    <div key={item.key}>
                      {head}
                      <button type="button" id={`cmdk-${i}`} role="option" aria-selected={i === active} className="cmdk-item" onMouseEnter={() => setActive(i)} onClick={() => go(item)}>
                        <span aria-hidden>{item.icon}</span>
                        <span>{item.label}</span>
                        {item.hint && <small>{item.hint}</small>}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** «Bildirishnomalar markazi»: the latest notifications in a panel under the bell (mark all read, open the page). */
export function NotificationsPopover({ unread }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => api.get('/api/notifications?limit=12'), enabled: open });
  const readAll = useMutation({
    mutationFn: () => api.post('/api/notifications/read', { ids: 'all' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="np-wrap" ref={ref}>
      <button
        type="button"
        className="btn btn-ghost btn-icon bell"
        aria-label={`Bildirishnomalar markazi${unread ? `: ${unread} ta o‘qilmagan` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="notif-center"
      >
        <Bell size={20} />
        {unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="np-panel glass-card" role="dialog" aria-label="Bildirishnomalar" data-testid="notif-panel">
          <header>
            <strong>Bildirishnomalar</strong>
            {unread > 0 && (
              <button type="button" className="link-button small" onClick={() => readAll.mutate()}>
                <CheckCheck size={14} aria-hidden /> Hammasi o‘qildi
              </button>
            )}
          </header>
          {list.isPending && (
            <p className="small muted" style={{ padding: 10 }}>
              Yuklanmoqda…
            </p>
          )}
          {list.data?.items?.length === 0 && (
            <p className="small muted" style={{ padding: 10 }}>
              <Zap size={14} aria-hidden /> Yangi bildirishnoma yo‘q.
            </p>
          )}
          {list.data?.items?.map((n) => (
            <Link key={n.id} to={n.link || '/app/notifications'} className="np-item" data-unread={!n.readAt} onClick={() => setOpen(false)}>
              <strong>{n.title}</strong>
              <span>{n.body?.slice(0, 140)}</span>
              <span className="tiny muted">{fmtDateTime(n.createdAt)}</span>
            </Link>
          ))}
          <Link to="/app/notifications" className="btn btn-sm btn-ghost" style={{ width: '100%', marginTop: 6 }} onClick={() => setOpen(false)}>
            Barchasini ko‘rish
          </Link>
        </div>
      )}
    </div>
  );
}
