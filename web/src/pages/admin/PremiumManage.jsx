import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CalendarPlus, Copy, Crown, Gift, History, Search, UserRound, XCircle } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

/**
 * Premium for the school's students and parents, managed on the website (ADMIN and the platform owner):
 * find a person (name, login, internal ID or Telegram ID), check their card, then give Premium free,
 * extend it, change its end or cancel it — each with a reason and a final confirmation. The server
 * checks the role and makes each confirmation count once; history and audit keep every change.
 */
const ACTIONS = {
  grant: { title: 'Premium berish (bepul)', button: 'Premium berish', icon: Gift, needs: 'duration' },
  extend: { title: 'Premiumni uzaytirish', button: 'Uzaytirish', icon: CalendarPlus, needs: 'duration' },
  change: { title: 'Tugash sanasini o‘zgartirish', button: 'O‘zgartirish', icon: CalendarClock, needs: 'date' },
  cancel: { title: 'Premiumni bekor qilish', button: 'Bekor qilish', icon: XCircle, needs: 'none' },
};
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

export default function PremiumManage() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState(null);
  const search = useQuery({
    queryKey: ['premium-search', term],
    queryFn: () => api.get(`/api/platform/premium/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Premium boshqaruvi"
        subtitle="O‘quvchi yoki ota-onani toping, ma’lumotini tekshiring, keyin Premium bering, uzaytiring, muddatini o‘zgartiring yoki bekor qiling. Har amal sababi bilan tarixga yoziladi."
      />
      <section className="card enter enter-1" aria-labelledby="pm-search-title">
        <h2 id="pm-search-title" className="icon-text">
          <Search size={18} aria-hidden /> Foydalanuvchini topish
        </h2>
        <form
          className="row"
          style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}
          onSubmit={(e) => {
            e.preventDefault();
            setPicked(null);
            setTerm(q.trim());
          }}
        >
          <Field label="Ism, login, ichki ID yoki Telegram ID" htmlFor="pm-q" hint="Telegram username identifikator emas — o‘zgarishi mumkin">
            <input id="pm-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} autoComplete="off" spellCheck={false} style={{ minWidth: 280 }} />
          </Field>
          <Button type="submit" variant="primary" icon={<Search size={18} />} disabled={q.trim().length < 2}>
            Qidirish
          </Button>
        </form>
        {term.length >= 2 && (
          <Async q={search}>
            {(d) =>
              d.users.length === 0 ? (
                <Empty title="Hech kim topilmadi" text="Premium faqat o‘quvchi va ota-onalar uchun. Ism yoki loginni tekshirib, qaytadan qidiring." />
              ) : (
                <ul className="pm-results" aria-label="Topilganlar">
                  {d.users.map((u) => (
                    <li key={u.id}>
                      <button type="button" className={`pm-result${picked === u.id ? ' active' : ''}`} onClick={() => setPicked(u.id)} aria-pressed={picked === u.id}>
                        <UserRound size={18} aria-hidden />
                        <span className="pm-result-name">{u.fullName}</span>
                        <span className="muted small">
                          {u.roleLabel} · <span translate="no">{u.login}</span>
                          {u.school ? ` · ${u.school}` : ''}
                        </span>
                        <span className={`badge ${u.premium.active ? 'badge-green' : ''}`}>{u.premium.active ? (u.premium.byRole ? 'Rol bo‘yicha' : 'Premium') : 'Premium yo‘q'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Async>
        )}
      </section>
      {picked && <PersonPanel key={picked} id={picked} foundBy={search.data?.foundBy ?? 'name'} />}
    </>
  );
}

function PersonPanel({ id, foundBy }) {
  const q = useQuery({ queryKey: ['premium-person', id], queryFn: () => api.get(`/api/platform/premium/users/${id}`) });
  const [action, setAction] = useState(null);
  return (
    <Async q={q}>
      {(d) => (
        <>
          <PersonCard user={d.user} onAction={setAction} />
          <HistoryCard history={d.history} />
          {action && <ActionDialog action={action} user={d.user} foundBy={foundBy} onClose={() => setAction(null)} />}
        </>
      )}
    </Async>
  );
}

function PersonCard({ user: u, onAction }) {
  const toast = useToast();
  const p = u.premium;
  const facts = [
    ['Ism', u.fullName],
    ['Rol', u.roleLabel],
    ['Login', u.login],
    ['Maktab', u.school ?? '—'],
    ['Akkaunt', u.statusLabel],
    ['Telegram ID', u.telegram?.id ? String(u.telegram.id) : 'bog‘lanmagan'],
    ['Telegram username', u.telegram?.username ? `@${u.telegram.username}` : '—'],
    ['Premium', p.active ? `faol — ${p.title ?? 'Premium'}${p.source === 'paid' ? ' (to‘lovli)' : p.source === 'free' && !/bepul/i.test(p.title ?? '') ? ' (bepul)' : ''}` : 'yo‘q'],
    ['Boshlangan', p.startsAt ? fmtDateTime(p.startsAt) : '—'],
    ['Tugaydi', p.until ? `${fmtDateTime(p.until)}${p.daysLeft != null ? ` (${p.daysLeft} kun)` : ''}` : '—'],
  ];
  const blocked = !u.eligible;
  return (
    <section className="card enter enter-2" aria-labelledby="pm-card-title" style={{ marginTop: 16 }}>
      <h2 id="pm-card-title" className="icon-text">
        <Crown size={18} aria-hidden /> {u.fullName}
      </h2>
      <div className="pm-id">
        <span className="muted small">Ichki ID</span>
        <code data-testid="pm-user-id">{u.id}</code>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() =>
            void navigator.clipboard?.writeText(u.id).then(
              () => toast('ID nusxalandi'),
              () => toast('Nusxa olib bo‘lmadi', 'error'),
            )
          }
        >
          <Copy size={14} aria-hidden /> Nusxalash
        </button>
      </div>
      <dl className="dl-grid">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {blocked ? (
        <div className="alert" role="status">
          {u.notEligible ?? 'Bu foydalanuvchining Premiumini o‘zgartirib bo‘lmaydi.'}
        </div>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <Button variant="primary" icon={<Gift size={18} />} onClick={() => onAction('grant')}>
            Premium berish
          </Button>
          <Button icon={<CalendarPlus size={18} />} onClick={() => onAction('extend')}>
            Uzaytirish
          </Button>
          <Button icon={<CalendarClock size={18} />} onClick={() => onAction('change')} disabled={!p.active || p.byRole}>
            Muddatni o‘zgartirish
          </Button>
          <Button icon={<XCircle size={18} />} onClick={() => onAction('cancel')} disabled={!p.active || p.byRole}>
            Bekor qilish
          </Button>
        </div>
      )}
    </section>
  );
}

function HistoryCard({ history }) {
  const events = history?.events ?? [];
  return (
    <section className="card enter enter-3" aria-labelledby="pm-history-title" style={{ marginTop: 16 }}>
      <h2 id="pm-history-title" className="icon-text">
        <History size={18} aria-hidden /> Obuna tarixi
      </h2>
      {events.length === 0 ? (
        <p className="muted">Hali o‘zgarish yo‘q.</p>
      ) : (
        <ol className="pm-history">
          {events.map((e) => (
            <li key={e.id}>
              <strong>{e.label}</strong>
              <span className="muted small">
                {fmtDateTime(e.createdAt)}
                {e.actorName ? ` · ${e.actorName}` : ''}
                {e.requestNumber ? ` · ariza №${e.requestNumber}` : ''}
              </span>
              <span className="small">
                {e.prevUntil ? fmtDateTime(e.prevUntil) : '—'} → {e.newUntil ? fmtDateTime(e.newUntil) : '—'}
                {e.reason ? ` · sabab: ${e.reason}` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ActionDialog({ action, user, foundBy, onClose }) {
  const a = ACTIONS[action];
  const qc = useQueryClient();
  const toast = useToast();
  const presets = useQuery({ queryKey: ['premium-presets'], queryFn: () => api.get('/api/platform/premium/presets').then((r) => r.presets), staleTime: Infinity });
  const [preset, setPreset] = useState('1m');
  const [customN, setCustomN] = useState('');
  const [customUnit, setCustomUnit] = useState('days');
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  // One key per dialog: a second click on «Tasdiqlash» (or a retry after a lost answer) changes nothing.
  const [opKey] = useState(newKey);
  const formId = useId();

  const duration = (() => {
    if (a.needs !== 'duration') return null;
    if (preset !== 'custom') return presets.data?.find((p) => p.key === preset)?.duration ?? null;
    const n = Number(customN);
    if (!Number.isInteger(n) || n < 1) return null;
    if (customUnit === 'months' ? n > 36 : n > 1100) return null;
    return customUnit === 'months' ? { months: n } : { days: n };
  })();
  const durationText = duration ? (duration.months ? `${duration.months} oy` : `${duration.days} kun`) : '';
  const ready = reason.trim().length >= 3 && (a.needs === 'duration' ? Boolean(duration) : a.needs === 'date' ? /^\d{4}-\d{2}-\d{2}$/.test(date) : true);

  const m = useMutation({
    mutationFn: () =>
      api.post(`/api/platform/premium/users/${user.id}/${action}`, {
        reason: reason.trim(),
        opKey,
        foundBy,
        ...(a.needs === 'duration' ? { duration } : {}),
        ...(a.needs === 'date' ? { until: date } : {}),
      }),
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: ['premium-person', user.id] });
      void qc.invalidateQueries({ queryKey: ['premium-search'] });
      const until = d.result?.newUntil ? fmtDateTime(d.result.newUntil) : null;
      toast(
        d.result?.already
          ? 'Bu amal allaqachon bajarilgan'
          : action === 'cancel'
            ? 'Premium bekor qilindi'
            : `${action === 'grant' ? 'Premium berildi' : action === 'extend' ? 'Premium uzaytirildi' : 'Muddat o‘zgartirildi'}${until ? ` — ${until} gacha` : ''}`,
      );
      onClose();
    },
  });

  // Any change to the form asks for the confirmation again.
  const changed = (set) => (e) => {
    setConfirm(false);
    set(e.target.value);
  };
  const Icon = a.icon;
  return (
    <Modal
      title={a.title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Yopish</Button>
          {confirm ? (
            <Button variant={action === 'cancel' ? 'danger' : 'primary'} loading={m.isPending} icon={<Icon size={18} />} onClick={() => m.mutate()}>
              Ha, tasdiqlayman
            </Button>
          ) : (
            <Button type="submit" form={formId} variant="primary" disabled={!ready}>
              Davom etish
            </Button>
          )}
        </>
      }
    >
      <form
        id={formId}
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) setConfirm(true);
        }}
        noValidate
      >
        <p className="muted small" style={{ margin: 0 }}>
          {user.fullName} · {user.roleLabel} · ID <code>{user.id}</code>
        </p>
        {a.needs === 'duration' && (
          <Field label="Muddat" htmlFor={`${formId}-preset`} hint={action === 'extend' ? 'Hozirgi tugash sanasiga qo‘shiladi; Premium yo‘q bo‘lsa — bugundan' : undefined}>
            <select id={`${formId}-preset`} className="select" value={preset} onChange={changed(setPreset)}>
              {(presets.data ?? []).map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Maxsus muddat…</option>
            </select>
          </Field>
        )}
        {a.needs === 'duration' && preset === 'custom' && (
          <div className="row" style={{ gap: 8 }}>
            <Field label="Necha" htmlFor={`${formId}-n`} hint={customUnit === 'months' ? '1–36 oy' : '1–1100 kun'}>
              <input id={`${formId}-n`} className="input" type="number" inputMode="numeric" min={1} value={customN} onChange={changed(setCustomN)} style={{ maxWidth: 120 }} />
            </Field>
            <Field label="Birlik" htmlFor={`${formId}-unit`}>
              <select id={`${formId}-unit`} className="select" value={customUnit} onChange={changed(setCustomUnit)}>
                <option value="days">kun</option>
                <option value="months">oy</option>
              </select>
            </Field>
          </div>
        )}
        {a.needs === 'date' && (
          <Field label="Yangi tugash sanasi" htmlFor={`${formId}-date`} hint="Kun oxirigacha (Toshkent vaqti). Avvalgisidan oldin bo‘lsa — muddat qisqaradi.">
            <input id={`${formId}-date`} className="input" type="date" value={date} onChange={changed(setDate)} />
          </Field>
        )}
        <Field label="Sabab (majburiy)" htmlFor={`${formId}-reason`} hint="Tarix va audit jurnaliga yoziladi">
          <textarea id={`${formId}-reason`} className="textarea" value={reason} onChange={changed(setReason)} maxLength={300} rows={2} />
        </Field>
        {confirm && (
          <div className={`alert ${action === 'cancel' ? 'alert-error' : ''}`} role="status">
            <strong>Tasdiqlang:</strong> {user.fullName} —{' '}
            {action === 'cancel'
              ? 'Premium hozirdan bekor qilinadi (to‘lovlar va tarix saqlanadi).'
              : action === 'change'
                ? `Premium ${date.split('-').reverse().join('.')} kun oxirigacha bo‘ladi.`
                : `${durationText} ${action === 'grant' ? 'bepul Premium beriladi' : 'qo‘shiladi'}.`}{' '}
            Sabab: «{reason.trim()}».
          </div>
        )}
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
      </form>
    </Modal>
  );
}
