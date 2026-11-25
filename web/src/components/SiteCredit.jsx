import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, Bug, Globe, Phone, Save, Send, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { reportLink } from '../lib/report';
import { useToast } from '../lib/toast';
import { Button, Field, errorText } from './ui';

/** «+998901234567» → «+998 90 123 45 67». */
const prettyPhone = (p) => (/^\+998\d{9}$/.test(p) ? p.replace(/^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/, '+998 $1 $2 $3 $4') : p);

/**
 * «Sayt yaratuvchisi» at the bottom of the public pages (set by the platform owner in «Platforma holati»):
 * the name and only the contacts the owner chose to show. Names and handles are never translated.
 */
export function SiteCredit({ className = '' }) {
  const q = useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000 });
  const c = q.data?.credit;
  if (!c) return null;
  const ext = { target: '_blank', rel: 'noopener noreferrer' };
  return (
    <p className={`site-credit small ${className}`} data-testid="site-credit">
      <span>
        Sayt yaratuvchisi: <strong translate="no">{c.name}</strong>
      </span>
      {c.telegram && (
        <a href={`https://t.me/${c.telegram}`} {...ext} translate="no" aria-label={`Telegram: @${c.telegram}`}>
          <Send size={14} aria-hidden /> @{c.telegram}
        </a>
      )}
      {c.instagram && (
        <a href={`https://www.instagram.com/${c.instagram}/`} {...ext} translate="no" aria-label={`Instagram: @${c.instagram}`}>
          <AtSign size={14} aria-hidden /> {c.instagram}
        </a>
      )}
      {c.phone && (
        <a href={`tel:${c.phone}`} translate="no">
          <Phone size={14} aria-hidden /> {prettyPhone(c.phone)}
        </a>
      )}
      {c.website && (
        <a href={c.website} {...ext} translate="no">
          <Globe size={14} aria-hidden /> {c.website.replace(/^https:\/\//, '')}
        </a>
      )}
      {reportLink(c) && (
        <a href={reportLink(c)} {...ext} data-testid="report-problem">
          <Bug size={14} aria-hidden /> Xato yoki kamchilik topsangiz — yozing
        </a>
      )}
    </p>
  );
}

/** «Xato yoki kamchilik?» link for the signed-in pages and the error page (null when there is no contact). */
export function useReportLink() {
  const q = useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000 });
  return reportLink(q.data?.credit);
}

/** The platform owner's form: who made the site, and which contacts the public pages show (all optional). */
export function SiteCreditForm() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['platform-credit'], queryFn: () => api.get('/api/platform/credit') });
  const [f, setF] = useState(null);
  useEffect(() => {
    if (q.data && !f)
      setF({ enabled: q.data.enabled, name: q.data.name, telegram: q.data.telegram ?? '', instagram: q.data.instagram ?? '', phone: q.data.phone ?? '', website: q.data.website ?? '' });
  }, [q.data, f]);
  const save = useMutation({
    mutationFn: () => api.put('/api/platform/credit', f),
    onSuccess: (d) => {
      qc.setQueryData(['platform-credit'], d);
      setF({ enabled: d.enabled, name: d.name, telegram: d.telegram ?? '', instagram: d.instagram ?? '', phone: d.phone ?? '', website: d.website ?? '' });
      void qc.invalidateQueries({ queryKey: ['public-info'] });
      toast('Saqlandi — saytning pastki qismida ko‘rinadi');
    },
  });
  if (!f) return null;
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <section className="card enter enter-3 stack" aria-labelledby="credit-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="credit-title">
          <UserRound size={18} aria-hidden /> Sayt yaratuvchisi
        </h2>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Saytning har bir ochiq sahifasi pastida «Sayt yaratuvchisi: …» bo‘lib ko‘rinadi (barcha maktablar saytida; maktab ma’muriyati o‘zgartira olmaydi). Aloqa ma’lumotlari ixtiyoriy — faqat
        to‘ldirilganlari ko‘rsatiladi. Shaxsiy telefon raqamini ochiq sahifaga qo‘ysangiz, unga begona qo‘ng‘iroq va spam kelishi mumkin — Telegram yetarli.
      </p>
      <label className="check">
        <input type="checkbox" checked={f.enabled} onChange={(e) => setF((x) => ({ ...x, enabled: e.target.checked }))} /> Saytda ko‘rsatilsin
      </label>
      <div className="grid-2">
        <Field label="Ism yoki studiya nomi" htmlFor="cr-name">
          <input id="cr-name" className="input" maxLength={80} value={f.name} onChange={set('name')} placeholder="Masalan: Ism Familiya" />
        </Field>
        <Field label="Telegram (ixtiyoriy)" htmlFor="cr-tg">
          <input id="cr-tg" className="input" value={f.telegram} onChange={set('telegram')} placeholder="@foydalanuvchi_nomi" autoComplete="off" />
        </Field>
        <Field label="Instagram (ixtiyoriy)" htmlFor="cr-ig">
          <input id="cr-ig" className="input" value={f.instagram} onChange={set('instagram')} placeholder="@profil_nomi" autoComplete="off" />
        </Field>
        <Field label="Telefon (ixtiyoriy)" htmlFor="cr-ph">
          <input id="cr-ph" className="input" type="tel" value={f.phone} onChange={set('phone')} placeholder="+998 90 123 45 67" />
        </Field>
        <Field label="Sayt (ixtiyoriy)" htmlFor="cr-web">
          <input id="cr-web" className="input" value={f.website} onChange={set('website')} placeholder="https://…" />
        </Field>
      </div>
      {save.error && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error)}
        </div>
      )}
      <div className="row">
        <Button variant="primary" icon={<Save size={16} aria-hidden />} loading={save.isPending} onClick={() => save.mutate()}>
          Saqlash
        </Button>
      </div>
    </section>
  );
}
