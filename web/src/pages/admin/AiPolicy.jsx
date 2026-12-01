import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, CircleAlert, Save, ThumbsDown, ThumbsUp, Trash2, UserPlus, X } from 'lucide-react';
import { Async, Button, Field, Skeleton, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

const ROLES = [
  ['student', 'O‘quvchilar', 'tushuntirish va savollarga javob'],
  ['teacher', 'O‘qituvchilar', 'darsga tayyorlanish, test va material'],
  ['parent', 'Ota-onalar', 'farzandi haqida ruxsat etilgan ma’lumot'],
  ['admin', 'Ma’muriyat', 'ruxsat etilgan statistika'],
];
const ROLE_NAME = { student: 'o‘quvchi', teacher: 'o‘qituvchi', parent: 'ota-ona', admin: 'ma’muriyat', unknown: '—' };
const DAY = 86_400_000;
const fmtInt = (n) => (n ?? 0).toLocaleString('uz-UZ');
/** <input type="datetime-local"> works in the computer's local time; the server keeps exact moments. */
const toLocal = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v) => (v ? new Date(v).toISOString() : null);

/**
 * This school's AI rules (every school's own administration): on/off, roles and daily limits, the one-month
 * trial (optionally only chosen people), what it showed and — after it — the decision A or B, taken only here,
 * with an explicit «yes». Students' AI permissions for decision B. Nothing is charged automatically.
 */
export default function AiPolicy() {
  const q = useQuery({ queryKey: ['admin-ai-policy'], queryFn: () => api.get('/api/admin/ai/policy'), refetchInterval: 60_000 });
  return (
    <Async q={q} skeleton={<Skeleton h={320} />}>
      {(d) => (
        <div className="stack-lg">
          <PolicyForm data={d} />
          {(d.policy.phase === 'ended' || d.policy.phase === 'decided') && <Decision data={d} />}
          <Report report={d.report} />
          {d.policy.decision === 'premium_students' && <Grants grants={d.grants} />}
        </div>
      )}
    </Async>
  );
}

function phaseText(p) {
  if (p.phase === 'scheduled') return { tone: 'info', text: `Sinov ${fmtDateTime(p.trialStartsAt)} da boshlanadi.` };
  if (p.phase === 'active') {
    const left = Math.max(0, Math.ceil((new Date(p.trialEndsAt).getTime() - Date.now()) / DAY));
    return { tone: 'info', text: `Sinov davom etmoqda: ${fmtDateTime(p.trialEndsAt)} gacha (${left} kun qoldi).` };
  }
  if (p.phase === 'ended') return { tone: 'gold', text: 'Sinov tugadi — hisobotni ko‘rib, qaror qabul qiling. Qaror qabul qilinmaguncha qoidalar o‘zgarmaydi.' };
  if (p.phase === 'decided') return { tone: 'ok', text: p.decision === 'all' ? 'Qaror: A — AI barcha rollar uchun.' : 'Qaror: B — o‘quvchilar uchun Premium yoki AI ruxsati bilan.' };
  return { tone: 'muted', text: p.configured ? 'Sinov belgilanmagan.' : 'Qoidalar hali saqlanmagan: AI hamma uchun, server limiti bilan ishlaydi.' };
}

function formOf(d) {
  const p = d.policy;
  return {
    enabled: p.enabled,
    roles: p.roles,
    start: toLocal(p.trialStartsAt),
    end: toLocal(p.trialEndsAt),
    people: d.people ?? [],
    price: p.studentPriceTiyin === null ? '' : String(Math.round(p.studentPriceTiyin / 100)),
  };
}

function PolicyForm({ data }) {
  const qc = useQueryClient();
  const toast = useToast();
  const server = JSON.stringify(formOf(data));
  const [f, setF] = useState(() => JSON.parse(server));
  const [newTrial, setNewTrial] = useState(false);
  useEffect(() => setF(JSON.parse(server)), [server]);
  const dirty = JSON.stringify(f) !== server || newTrial;
  const p = data.policy;
  const ph = phaseText(p);

  const save = useMutation({
    mutationFn: () =>
      api.put('/api/admin/ai/policy', {
        enabled: f.enabled,
        roles: f.roles,
        trialStartsAt: fromLocal(f.start),
        trialEndsAt: fromLocal(f.end),
        trialUserIds: f.people.map((x) => x.id),
        studentPriceTiyin: f.price === '' ? null : Math.round(Number(f.price) * 100),
        newTrial,
      }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-ai-policy'], d);
      setNewTrial(false);
      toast('AI qoidalari saqlandi');
    },
  });
  const setRole = (r, values) => setF((x) => ({ ...x, roles: { ...x.roles, [r]: { ...x.roles[r], ...values } } }));
  const month = () => {
    const now = new Date();
    setF((x) => ({ ...x, start: toLocal(now.toISOString()), end: toLocal(new Date(now.getTime() + 30 * DAY).toISOString()) }));
    if (p.phase === 'decided') setNewTrial(true);
  };

  return (
    <section className="card stack" aria-labelledby="ai-policy-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="ai-policy-title">Maktab uchun AI qoidalari va 1 oylik sinov</h2>
      </div>
      <div className={`alert alert-${ph.tone === 'gold' ? 'gold' : ph.tone === 'ok' ? 'success' : 'info'}`} role="status" data-testid="ai-phase">
        {ph.tone === 'ok' ? <CheckCircle2 size={18} aria-hidden /> : <CalendarClock size={18} aria-hidden />} {ph.text}
      </div>
      <label className="check">
        <input type="checkbox" checked={f.enabled} onChange={(e) => setF((x) => ({ ...x, enabled: e.target.checked }))} /> AI yordamchi («Ziyo») maktabda yoqilgan
      </label>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Rol</th>
              <th>Ruxsat</th>
              <th>Kunlik javoblar</th>
            </tr>
          </thead>
          <tbody>
            {ROLES.map(([r, label, what]) => (
              <tr key={r}>
                <td>
                  <strong>{label}</strong>
                  <div className="tiny muted">{what}</div>
                </td>
                <td>
                  <label className="check">
                    <input type="checkbox" checked={f.roles[r].allowed} onChange={(e) => setRole(r, { allowed: e.target.checked })} aria-label={`${label}: ruxsat`} /> ruxsat
                  </label>
                </td>
                <td>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={1000}
                    style={{ maxWidth: 110 }}
                    value={f.roles[r].dailyLimit}
                    onChange={(e) => setRole(r, { dailyLimit: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) })}
                    aria-label={`${label}: kunlik limit`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ margin: '8px 0 0' }}>Sinov muddati</h3>
      <div className="grid-2">
        <Field label="Boshlanishi" htmlFor="ai-trial-start">
          <input id="ai-trial-start" className="input" type="datetime-local" value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} />
        </Field>
        <Field label="Tugashi" htmlFor="ai-trial-end" hint="Bo‘sh qolsa — boshlanishidan 30 kun">
          <input id="ai-trial-end" className="input" type="datetime-local" value={f.end} onChange={(e) => setF((x) => ({ ...x, end: e.target.value }))} />
        </Field>
      </div>
      <div className="row">
        <Button icon={<CalendarClock size={16} aria-hidden />} onClick={month} data-testid="ai-trial-month">
          Bugundan 30 kunlik sinov
        </Button>
        {(f.start || f.end) && (
          <Button variant="ghost" onClick={() => setF((x) => ({ ...x, start: '', end: '' }))}>
            Sinovni olib tashlash
          </Button>
        )}
      </div>
      {p.phase === 'decided' && (f.start !== formOf(data).start || newTrial) && (
        <label className="check">
          <input type="checkbox" checked={newTrial} onChange={(e) => setNewTrial(e.target.checked)} /> Yangi sinov: oldingi qaror sinov tugaguncha to‘xtatiladi
        </label>
      )}
      <People people={f.people} onChange={(people) => setF((x) => ({ ...x, people }))} />
      <Field label="O‘quvchilar uchun AI ruxsati narxi (so‘m / oy)" htmlFor="ai-price" hint="B qarorida o‘quvchilarga ko‘rsatiladi. To‘lov avtomatik yechilmaydi — ma’muriyat tasdiqlab ruxsat beradi.">
        <input
          id="ai-price"
          className="input"
          type="number"
          min={0}
          max={1_000_000}
          step={1000}
          value={f.price}
          onChange={(e) => setF((x) => ({ ...x, price: e.target.value }))}
          style={{ maxWidth: 200 }}
        />
      </Field>
      {save.error && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error)}
        </div>
      )}
      <div className="row">
        <Button variant="primary" icon={<Save size={16} aria-hidden />} loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
          Qoidalarni saqlash
        </Button>
        <span className="tiny muted">Server har javobdan oldin shu qoidalarni tekshiradi (sayt, ilova, Telegram).</span>
      </div>
    </section>
  );
}

/** The trial's people: empty — everyone in the allowed roles; otherwise only these (the administration always). */
function People({ people, onChange }) {
  const [term, setTerm] = useState('');
  const found = useQuery({
    queryKey: ['ai-people', term],
    queryFn: () => api.get(`/api/admin/users?q=${encodeURIComponent(term)}&limit=8&offset=0`),
    enabled: term.trim().length >= 2,
  });
  const chosen = new Set(people.map((x) => x.id));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <Field label="Sinov qatnashchilari (ixtiyoriy)" htmlFor="ai-people" hint="Bo‘sh — ruxsat berilgan rollardagi hamma. Tanlansa — sinov davomida faqat shular (ma’muriyat har doim).">
        <input id="ai-people" className="input" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Ism yoki login (kamida 2 harf)" autoComplete="off" />
      </Field>
      {term.trim().length >= 2 && (
        <ul className="plain-list small">
          {(found.data?.items ?? [])
            .filter((u) => !chosen.has(u.id))
            .map((u) => (
              <li key={u.id}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...people, { id: u.id, fullName: u.fullName, login: u.login, role: u.role }])}>
                  <UserPlus size={14} aria-hidden /> {u.fullName}{' '}
                  <span className="muted">
                    ({u.login}, {ROLE_NAME[u.role] ?? u.role})
                  </span>
                </button>
              </li>
            ))}
          {found.data && found.data.items.length === 0 && <li className="muted">Topilmadi</li>}
        </ul>
      )}
      {people.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {people.map((x) => (
            <span key={x.id} className="badge">
              {x.fullName} ({ROLE_NAME[x.role] ?? x.role})
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onChange(people.filter((y) => y.id !== x.id))} aria-label={`${x.fullName} — olib tashlash`}>
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Decision({ data }) {
  const qc = useQueryClient();
  const toast = useToast();
  const decide = useMutation({
    mutationFn: (decision) => api.post('/api/admin/ai/policy/decision', { decision, confirm: true }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-ai-policy'], d);
      toast('Qaror saqlandi');
    },
  });
  const choose = (decision, text) => {
    if (confirm(`${text}\n\nTasdiqlaysizmi? Hech qanday to‘lov avtomatik yechilmaydi.`)) decide.mutate(decision);
  };
  const current = data.policy.decision;
  return (
    <section className="card stack" aria-labelledby="ai-decision-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="ai-decision-title">Sinovdan keyingi qaror</h2>
      </div>
      <p className="small" style={{ margin: 0 }}>
        Qarorni faqat siz qabul qilasiz — u o‘zi o‘zgarmaydi. Pastdagi hisobotga qarab tanlang.
      </p>
      <div className="grid-2">
        <article className="card" style={{ padding: 16, boxShadow: 'none' }} data-selected={current === 'all' || undefined}>
          <h3 style={{ marginTop: 0 }}>A — barcha rollar uchun davom etsin</h3>
          <p className="small muted">O‘quvchi, o‘qituvchi, ota-ona va ma’muriyat — har biri o‘z kunlik limiti bilan.</p>
          <Button
            variant={current === 'all' ? 'default' : 'primary'}
            disabled={current === 'all'}
            loading={decide.isPending && decide.variables === 'all'}
            onClick={() => choose('all', 'A: AI barcha rollar uchun davom etadi.')}
          >
            {current === 'all' ? 'Tanlangan' : 'A ni tanlash'}
          </Button>
        </article>
        <article className="card" style={{ padding: 16, boxShadow: 'none' }} data-selected={current === 'premium_students' || undefined}>
          <h3 style={{ marginTop: 0 }}>B — o‘quvchilarga Premium yoki AI ruxsati bilan</h3>
          <p className="small muted">
            O‘qituvchi, ota-ona va ma’muriyatda qoladi. O‘quvchilar — Premium obunasi bilan yoki ma’muriyat bergan AI ruxsati bilan
            {data.policy.studentPriceTiyin ? ` (narx: ${fmtInt(Math.round(data.policy.studentPriceTiyin / 100))} so‘m/oy)` : ''}.
          </p>
          <Button
            variant={current === 'premium_students' ? 'default' : 'primary'}
            disabled={current === 'premium_students'}
            loading={decide.isPending && decide.variables === 'premium_students'}
            onClick={() => choose('premium_students', 'B: o‘quvchilar uchun AI faqat Premium yoki AI ruxsati bilan ishlaydi.')}
          >
            {current === 'premium_students' ? 'Tanlangan' : 'B ni tanlash'}
          </Button>
        </article>
      </div>
      {decide.error && (
        <div className="alert alert-error" role="alert">
          {errorText(decide.error)}
        </div>
      )}
    </section>
  );
}

function Report({ report: r }) {
  const t = r.totals;
  const rate = t.attempts ? Math.round((t.ok / t.attempts) * 100) : null;
  const maxDay = Math.max(1, ...r.byDay.map((d) => d.attempts));
  const tiles = [
    ['Provayderga so‘rovlar', fmtInt(t.attempts), t.fallbacks ? `${fmtInt(t.fallbacks)} tasi zaxira provayderda` : 'hammasi asosiy provayderda'],
    ['Muvaffaqiyatli', fmtInt(t.ok), rate === null ? '—' : `${rate} %`],
    ['Xatolar', fmtInt(t.errors), t.quotaErrors ? `${fmtInt(t.quotaErrors)} tasi limit tugagani` : 'limit xatosi yo‘q'],
    ['O‘rtacha javob vaqti', t.avgLatencyMs === null ? '—' : `${(t.avgLatencyMs / 1000).toFixed(1)} s`, 'faqat muvaffaqiyatli javoblar'],
    ['Tokenlar', fmtInt(t.inputTokens + t.outputTokens), `kiruvchi ${fmtInt(t.inputTokens)} / chiquvchi ${fmtInt(t.outputTokens)}`],
    ['Foydalanuvchilar', fmtInt(t.users), 'kamida bitta savol bergan'],
    ['Baholar', `👍 ${fmtInt(r.feedback.up)} · 👎 ${fmtInt(r.feedback.down)}`, 'javoblar ostidagi tugmalar'],
    [
      'Taxminiy xarajat',
      r.cost.usd === null ? 'noma’lum' : `$${r.cost.usd.toFixed(2)}`,
      r.cost.usd === null ? 'narx kiritilmagan (bepul tarifda — 0)' : r.cost.complete ? 'siz kiritgan narxlar bo‘yicha' : 'ba’zi provayder narxi kiritilmagan',
    ],
  ];
  return (
    <section className="card stack" aria-labelledby="ai-report-title" data-testid="ai-report">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="ai-report-title">Hisobot</h2>
        <span className="tiny muted">
          {fmtDateTime(r.from)} — {fmtDateTime(r.to)}
          {r.trial.startsAt ? ' (sinov davri)' : ' (so‘nggi 30 kun)'}
        </span>
      </div>
      <div className="ai-report-tiles">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="ai-report-tile">
            <span className="tiny muted">{label}</span>
            <strong>{value}</strong>
            <span className="tiny muted">{note}</span>
          </div>
        ))}
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Raqamlar AI jurnalidan (har provayderga urinish — bitta qator; savol va javob matnlari saqlanmaydi). Ulanish tekshiruvlari hisobga kirmaydi.
      </p>
      {r.byProvider.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Provayder</th>
                <th>So‘rov</th>
                <th>Xato</th>
                <th>Limit xatosi</th>
                <th>O‘rtacha vaqt</th>
                <th>Tokenlar</th>
                <th>Xarajat</th>
              </tr>
            </thead>
            <tbody>
              {r.byProvider.map((x) => (
                <tr key={x.provider}>
                  <td>{x.provider}</td>
                  <td>{fmtInt(x.attempts)}</td>
                  <td>{fmtInt(x.errors)}</td>
                  <td>{fmtInt(x.quotaErrors)}</td>
                  <td>{x.avgLatencyMs === null ? '—' : `${(x.avgLatencyMs / 1000).toFixed(1)} s`}</td>
                  <td>{fmtInt(x.inputTokens + x.outputTokens)}</td>
                  <td>{x.costUsd === null ? '—' : `$${x.costUsd.toFixed(2)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.byRole.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          Rollar bo‘yicha: {r.byRole.map((x) => `${ROLE_NAME[x.role] ?? x.role} — ${fmtInt(x.attempts)} so‘rov, ${fmtInt(x.users)} kishi`).join(' · ')}
        </p>
      )}
      {r.byDay.length > 0 && (
        <div className="ai-report-days" role="img" aria-label={`Kunlar bo‘yicha so‘rovlar: ${r.byDay.map((d) => `${d.day} — ${d.attempts}`).join(', ')}`}>
          {r.byDay.map((d) => (
            <div
              key={d.day}
              title={`${d.day}: ${d.attempts} so‘rov, ${d.errors} xato`}
              style={{ height: `${Math.max(4, Math.round((d.attempts / maxDay) * 100))}%` }}
              data-err={d.errors > 0 || undefined}
            />
          ))}
        </div>
      )}
      {r.feedback.comments.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <strong className="small">Foydalanuvchilar fikri</strong>
          <ul className="plain-list small">
            {r.feedback.comments.map((c) => (
              <li key={`${c.at}-${c.comment}`}>
                {c.rating > 0 ? <ThumbsUp size={13} aria-label="yaxshi" /> : <ThumbsDown size={13} aria-label="yomon" />} {c.comment}{' '}
                <span className="tiny muted">
                  — {ROLE_NAME[c.role] ?? '—'}, {fmtDateTime(c.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {t.attempts === 0 && (
        <p className="small muted" style={{ margin: 0 }}>
          <CircleAlert size={14} aria-hidden /> Bu davrda AI’ga hali savol berilmagan.
        </p>
      )}
    </section>
  );
}

/** Decision B: students the administration gave AI (e.g. after it approved their payment) — until a date. */
function Grants({ grants }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [term, setTerm] = useState('');
  const [months, setMonths] = useState(1);
  const found = useQuery({
    queryKey: ['ai-grant-students', term],
    queryFn: () => api.get(`/api/admin/users?role=student&q=${encodeURIComponent(term)}&limit=8&offset=0`),
    enabled: term.trim().length >= 2,
  });
  const done = (d, text) => {
    qc.setQueryData(['admin-ai-policy'], (old) => (old ? { ...old, grants: d.grants } : old));
    toast(text);
  };
  const give = useMutation({ mutationFn: (userId) => api.post('/api/admin/ai/grants', { userId, months }), onSuccess: (d) => done(d, 'AI ruxsati berildi') });
  const take = useMutation({ mutationFn: (userId) => api.del(`/api/admin/ai/grants/${userId}`), onSuccess: (d) => done(d, 'AI ruxsati olib tashlandi') });
  return (
    <section className="card stack" aria-labelledby="ai-grants-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="ai-grants-title">O‘quvchilarning AI ruxsati</h2>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Premiumi bor o‘quvchiga AI o‘zi ochiq. Boshqalarga — to‘lovni tasdiqlaganingizdan keyin shu yerda muddat bilan beriladi. Avtomatik to‘lov yo‘q.
      </p>
      <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Field label="O‘quvchi" htmlFor="ai-grant-q">
          <input id="ai-grant-q" className="input" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Ism yoki login" autoComplete="off" />
        </Field>
        <Field label="Muddat (oy)" htmlFor="ai-grant-m">
          <input
            id="ai-grant-m"
            className="input"
            type="number"
            min={1}
            max={12}
            value={months}
            onChange={(e) => setMonths(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
            style={{ maxWidth: 90 }}
          />
        </Field>
      </div>
      {term.trim().length >= 2 && (
        <ul className="plain-list small">
          {(found.data?.items ?? []).map((u) => (
            <li key={u.id}>
              <button type="button" className="btn btn-ghost btn-sm" disabled={give.isPending} onClick={() => give.mutate(u.id)}>
                <UserPlus size={14} aria-hidden /> {u.fullName} ({u.login}) — {months} oyga ruxsat
              </button>
            </li>
          ))}
        </ul>
      )}
      {(give.error || take.error) && (
        <div className="alert alert-error" role="alert">
          {errorText(give.error || take.error)}
        </div>
      )}
      {grants.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Hozircha hech kimga berilmagan.
        </p>
      ) : (
        <ul className="plain-list small">
          {grants.map((g) => (
            <li key={g.userId} className="row-between">
              <span>
                {g.fullName} <span className="muted">({g.login})</span> — {g.active ? `${fmtDateTime(g.until)} gacha` : `muddati tugagan (${fmtDateTime(g.until)})`}
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 size={14} aria-hidden />}
                loading={take.isPending && take.variables === g.userId}
                onClick={() => take.mutate(g.userId)}
                aria-label={`${g.fullName} — ruxsatni olib tashlash`}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
