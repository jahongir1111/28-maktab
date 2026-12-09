import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, Archive, ArrowLeft, Building2, Copy, CreditCard, History, Link2, PauseCircle, Pencil, PlayCircle, UserRoundCheck, Users, XCircle } from 'lucide-react';
import { BarChart } from '../../components/charts';
import { AppIcon } from '../../components/Crest';
import { Async, Button, ConfirmButton, Field, Modal, PageHeader, Skeleton, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime, fmtPhone } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActivateSchool, Badge, InviteResult, SCHOOL_STATUS, SchoolDecision, useSchoolsRefresh } from './Platform';
import { ago } from './ControlCenter';
import '../../styles/control.css';

const num = (n) => Number(n ?? 0).toLocaleString('uz-UZ');
const PLANS = [
  ['trial', 'Sinov'],
  ['basic', 'Asosiy'],
  ['standard', 'Standart'],
  ['premium', 'Premium'],
];
const SUB_STATE = { active: ['Faol', 'badge-green'], expiring: ['Tugayapti', 'badge-gold'], expired: ['Tugagan', 'badge-red'], future: ['Kelgusi', 'badge-blue'] };

/** The owner's page of one school: its card, director, people, subscription, invites, activity and history. */
export function SchoolDetail() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['school-detail', id], queryFn: () => api.get(`/api/platform/schools/${id}/detail`).then((r) => r.item) });
  const all = useQuery({ queryKey: ['platform-schools'], queryFn: () => api.get('/api/platform/schools').then((r) => r.items), staleTime: 60_000 });
  const [action, setAction] = useState(null);
  return (
    <div className="cc" data-testid="school-detail">
      <Link to="/app/schools" className="cc-more">
        <ArrowLeft size={14} aria-hidden /> Barcha maktablar
      </Link>
      <Async q={q} skeleton={<Skeleton h={320} />}>
        {(s) => (
          <>
            <section className="sd-head glass-card enter enter-1">
              {s.logoUrl ? (
                <img className="sd-logo" src={s.logoUrl} alt="" />
              ) : (
                <span className="sd-logo" style={{ display: 'grid', placeItems: 'center' }}>
                  <AppIcon size={44} />
                </span>
              )}
              <div style={{ flex: 1, minWidth: 220 }}>
                <PageHeader eyebrow={`Maktab · ${s.code}`} title={s.name} subtitle={[s.country, s.region, s.district].filter(Boolean).join(', ')} />
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <Badge map={SCHOOL_STATUS} s={s.status} />
                  {s.isDefault && <span className="badge badge-blue">Asosiy maktab</span>}
                  {s.statusReason && <span className="tiny muted">Sabab: {s.statusReason}</span>}
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <Button icon={<Pencil size={15} />} onClick={() => setAction({ kind: 'edit' })} data-testid="sd-edit">
                  Tahrirlash
                </Button>
                {s.status === 'approved' && (
                  <Button variant="gold" icon={<PlayCircle size={15} />} onClick={() => setAction({ kind: 'activate' })} data-testid="sd-activate">
                    Faollashtirish
                  </Button>
                )}
                {s.status === 'active' && !s.isDefault && (
                  <Button variant="ghost" icon={<PauseCircle size={15} />} onClick={() => setAction({ kind: 'suspend' })} data-testid="sd-suspend">
                    To‘xtatish
                  </Button>
                )}
                {s.status === 'suspended' && (
                  <Button variant="primary" icon={<PlayCircle size={15} />} onClick={() => setAction({ kind: 'resume' })} data-testid="sd-resume">
                    Qayta yoqish
                  </Button>
                )}
                {s.status === 'approved' && (
                  <Button variant="ghost" icon={<XCircle size={15} />} onClick={() => setAction({ kind: 'reject' })}>
                    Rad etish
                  </Button>
                )}
                {['suspended', 'approved', 'rejected'].includes(s.status) && !s.isDefault && (
                  <Button variant="danger" icon={<Archive size={15} />} onClick={() => setAction({ kind: 'archive' })} data-testid="sd-archive">
                    Arxivlash
                  </Button>
                )}
                {s.status === 'archived' && (
                  <Button icon={<ArchiveRestore size={15} />} onClick={() => setAction({ kind: 'unarchive' })} data-testid="sd-unarchive">
                    Arxivdan qaytarish
                  </Button>
                )}
              </div>
            </section>

            <div className="sd-grid">
              <section className="cc-card glass-card" aria-labelledby="sd-facts">
                <header>
                  <h2 id="sd-facts">Ma’lumotlar</h2>
                </header>
                <dl className="sd-facts">
                  <dt>Unikal ID</dt>
                  <dd>
                    <code className="tiny">{s.id}</code>
                  </dd>
                  <dt>Maktab kodi</dt>
                  <dd>
                    <code>{s.code}</code>
                  </dd>
                  {s.schoolNumber && (
                    <>
                      <dt>Maktab raqami</dt>
                      <dd>{s.schoolNumber}</dd>
                    </>
                  )}
                  <dt>Manzil</dt>
                  <dd>{[s.country, s.region, s.district, s.address].filter(Boolean).join(', ') || '—'}</dd>
                  <dt>Kontakt</dt>
                  <dd>{[s.contactName, fmtPhone(s.contactPhone), s.contactEmail].filter(Boolean).join(' · ') || '—'}</dd>
                  <dt>Ro‘yxatdan o‘tgan</dt>
                  <dd>{fmtDateTime(s.createdAt)}</dd>
                  <dt>Faollashtirilgan</dt>
                  <dd>{s.activatedAt ? fmtDateTime(s.activatedAt) : '—'}</dd>
                  <dt>Oxirgi faollik</dt>
                  <dd>{s.lastActivityAt ? `${fmtDateTime(s.lastActivityAt)} (${ago(s.lastActivityAt)})` : '—'}</dd>
                  <dt>Tizim holati</dt>
                  <dd>
                    <Badge map={SCHOOL_STATUS} s={s.status} /> · ma’lumotlari baza darajasida (RLS) boshqa maktablardan ajratilgan
                  </dd>
                </dl>
              </section>

              <section className="cc-card glass-card" aria-labelledby="sd-people">
                <header>
                  <h2 id="sd-people" className="row" style={{ gap: 8 }}>
                    <Users size={18} aria-hidden /> Odamlar va faollik
                  </h2>
                </header>
                <div className="cc-kpis" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                  {[
                    ['O‘quvchilar', s.people.student],
                    ['O‘qituvchilar', s.people.teacher],
                    ['Ota-onalar', s.people.parent],
                    ['ADMIN hisoblari', s.people.admin],
                  ].map(([label, n]) => (
                    <div key={label} className="cc-tile glass-card" style={{ minHeight: 0 }}>
                      <span className="cc-tile-label" style={{ gridArea: 'label / icon / label / label' }}>
                        {label}
                      </span>
                      <span className="cc-tile-value">{num(n)}</span>
                    </div>
                  ))}
                </div>
                <h3 className="small" style={{ margin: '14px 0 4px' }}>
                  Kirishlar — 7 kun
                </h3>
                {s.signIns7d.length ? (
                  <BarChart caption="Kunlik kirishlar" labels={s.signIns7d.map((d) => d.day)} values={s.signIns7d.map((d) => d.ok)} color="var(--cc-blue)" height={110} />
                ) : (
                  <p className="tiny muted">7 kunda kirish yo‘q.</p>
                )}
              </section>

              <DirectorCard s={s} onInvite={() => setAction({ kind: 'invite' })} />
              <SubscriptionCard s={s} />
              <InvitesCard s={s} onInvite={() => setAction({ kind: 'invite' })} />
              <section className="cc-card glass-card" aria-labelledby="sd-history">
                <header>
                  <h2 id="sd-history" className="row" style={{ gap: 8 }}>
                    <History size={18} aria-hidden /> Maktab tarixi
                  </h2>
                </header>
                {s.history.length === 0 ? (
                  <p className="tiny muted">Hali yozuv yo‘q.</p>
                ) : (
                  <ol className="cc-feed" data-testid="sd-history-list">
                    {s.history.map((h, i) => (
                      <li key={`${h.at}-${i}`} data-action={h.action}>
                        <span className="cc-feed-dot" aria-hidden />
                        <div>
                          <p>
                            <strong>{h.label}</strong>
                            {h.meta?.reason ? ` — ${h.meta.reason}` : ''}
                            {h.meta?.plan ? ` — ${h.meta.plan}` : ''}
                            {h.meta?.fullName && !h.meta?.reason ? ` — ${h.meta.fullName}` : ''}
                          </p>
                          <span className="tiny muted">{fmtDateTime(h.at)}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
            {action?.kind === 'edit' && <EditSchool s={s} onClose={() => setAction(null)} />}
            {action?.kind === 'invite' && <InviteForm s={s} onClose={() => setAction(null)} />}
            {action?.kind === 'activate' && <ActivateSchool school={s} schools={all.data ?? []} onClose={() => setAction(null)} />}
            {action && ['suspend', 'resume', 'reject', 'archive', 'unarchive'].includes(action.kind) && <SchoolDecision kind={action.kind} school={s} onClose={() => setAction(null)} />}
          </>
        )}
      </Async>
    </div>
  );
}

function useDetailRefresh(id) {
  const qc = useQueryClient();
  const schools = useSchoolsRefresh();
  return () => {
    schools();
    void qc.invalidateQueries({ queryKey: ['school-detail', id] });
    void qc.invalidateQueries({ queryKey: ['control-center'] });
  };
}

function DirectorCard({ s, onInvite }) {
  const toast = useToast();
  const refresh = useDetailRefresh(s.id);
  const [pick, setPick] = useState('');
  const set = useMutation({
    mutationFn: () => api.post(`/api/platform/schools/${s.id}/director`, { userId: pick }),
    onSuccess: () => {
      refresh();
      toast('Direktor belgilandi');
      setPick('');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const candidates = s.admins.filter((a) => a.isActive && !a.isDirector);
  return (
    <section className="cc-card glass-card" aria-labelledby="sd-director" data-testid="sd-director">
      <header>
        <h2 id="sd-director" className="row" style={{ gap: 8 }}>
          <UserRoundCheck size={18} aria-hidden /> Direktor
        </h2>
      </header>
      {s.director ? (
        <dl className="sd-facts">
          <dt>F.I.Sh.</dt>
          <dd>{s.director.fullName}</dd>
          <dt>Login</dt>
          <dd>
            <code>{s.director.login}</code>
          </dd>
          {s.director.phone && (
            <>
              <dt>Telefon</dt>
              <dd>{fmtPhone(s.director.phone)}</dd>
            </>
          )}
        </dl>
      ) : (
        <p className="small muted">Direktor belgilanmagan.</p>
      )}
      {candidates.length > 0 && (
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          <select className="input" style={{ flex: '1 1 200px' }} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Yangi direktor" data-testid="sd-director-pick">
            <option value="">— ADMIN hisobini tanlang —</option>
            {candidates.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName} ({a.login})
              </option>
            ))}
          </select>
          <Button disabled={!pick} loading={set.isPending} onClick={() => set.mutate()} data-testid="sd-director-set">
            Direktor qilish
          </Button>
        </div>
      )}
      {['approved', 'active'].includes(s.status) && (
        <Button variant="ghost" size="sm" icon={<Link2 size={15} />} onClick={onInvite} style={{ marginTop: 10 }} data-testid="sd-invite">
          Yangi direktorga taklif havolasi
        </Button>
      )}
    </section>
  );
}

function SubscriptionCard({ s }) {
  const toast = useToast();
  const refresh = useDetailRefresh(s.id);
  const [f, setF] = useState({
    plan: s.subscription?.plan ?? 'standard',
    months: 12,
    start: s.subscription && s.subscription.daysLeft > 0 ? 'after_current' : 'now',
    studentsLimit: '',
    priceSom: '',
    paid: false,
    note: '',
  });
  const save = useMutation({
    mutationFn: () =>
      api.post(`/api/platform/schools/${s.id}/subscriptions`, {
        plan: f.plan,
        months: Number(f.months),
        start: f.start,
        studentsLimit: f.studentsLimit ? Number(f.studentsLimit) : null,
        priceSom: f.priceSom ? Number(f.priceSom) : null,
        paid: f.paid,
        note: f.note.trim() || null,
      }),
    onSuccess: () => {
      refresh();
      toast('Obuna saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const cancel = useMutation({
    mutationFn: (id) => api.post(`/api/platform/subscriptions/${id}/cancel`),
    onSuccess: () => {
      refresh();
      toast('Obuna bekor qilindi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const cur = s.subscription;
  const closed = ['rejected', 'archived'].includes(s.status);
  return (
    <section className="cc-card glass-card" aria-labelledby="sd-sub" data-testid="sd-subscription">
      <header>
        <h2 id="sd-sub" className="row" style={{ gap: 8 }}>
          <CreditCard size={18} aria-hidden /> Obuna (tarif)
        </h2>
      </header>
      {cur ? (
        <p className="small" data-testid="sd-sub-current">
          <span className={`badge ${SUB_STATE[cur.state]?.[1]}`}>{SUB_STATE[cur.state]?.[0]}</span> <strong>{cur.planLabel}</strong> · {fmtDateTime(cur.startsAt)} —{' '}
          {fmtDateTime(cur.coveredUntil ?? cur.endsAt)}
          {cur.daysLeft > 0 ? ` · ${cur.daysLeft} kun qoldi` : ''}
          {cur.studentsLimit ? ` · ${num(cur.studentsLimit)} o‘quvchigacha` : ''} · {cur.paid ? 'to‘langan' : 'to‘lanmagan'}
        </p>
      ) : (
        <p className="small muted">Obuna belgilanmagan.</p>
      )}
      {!closed && (
        <form
          className="form-grid cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Tarif" htmlFor="sb-plan">
            <select id="sb-plan" className="input" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>
              {PLANS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Muddat (oy)" htmlFor="sb-months">
            <input id="sb-months" className="input" type="number" min={1} max={36} value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} />
          </Field>
          <Field label="Boshlanishi" htmlFor="sb-start">
            <select id="sb-start" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })}>
              <option value="now">Bugundan</option>
              <option value="after_current">Joriy obuna tugagach (uzaytirish)</option>
            </select>
          </Field>
          <Field label="O‘quvchilar chegarasi (ixtiyoriy)" htmlFor="sb-limit">
            <input id="sb-limit" className="input" type="number" min={1} value={f.studentsLimit} onChange={(e) => setF({ ...f, studentsLimit: e.target.value })} />
          </Field>
          <Field label="Narx, so‘m (ixtiyoriy)" htmlFor="sb-price">
            <input id="sb-price" className="input" type="number" min={0} value={f.priceSom} onChange={(e) => setF({ ...f, priceSom: e.target.value })} />
          </Field>
          <Field label="Izoh (ixtiyoriy)" htmlFor="sb-note">
            <input id="sb-note" className="input" maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Shartnoma, bank o‘tkazmasi…" />
          </Field>
          <label className="check small">
            <input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> To‘lov qabul qilingan (qo‘lda qayd)
          </label>
          <div>
            <Button type="submit" variant="primary" loading={save.isPending} data-testid="sd-sub-save">
              Obunani saqlash
            </Button>
          </div>
        </form>
      )}
      <p className="tiny muted">Maktablar uchun onlayn to‘lov yo‘q: tarif va to‘lov holatini siz qayd etasiz. Maktab ma’muriyati o‘z obunasini ko‘radi.</p>
      {s.subscriptions.length > 0 && (
        <details>
          <summary className="small">Obunalar tarixi ({s.subscriptions.length})</summary>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {s.subscriptions.map((r) => (
                  <tr key={r.id}>
                    <td>{r.planLabel}</td>
                    <td className="small">
                      {fmtDateTime(r.startsAt)} — {fmtDateTime(r.endsAt)}
                    </td>
                    <td className="small">{r.priceSom != null ? `${num(r.priceSom)} so‘m` : '—'}</td>
                    <td className="small">{r.cancelledAt ? 'bekor qilingan' : r.paid ? 'to‘langan' : 'to‘lanmagan'}</td>
                    <td>
                      {!r.cancelledAt && (
                        <ConfirmButton size="sm" variant="ghost" loading={cancel.isPending && cancel.variables === r.id} confirmLabel="Ha, bekor qilish" onConfirm={() => cancel.mutate(r.id)}>
                          Bekor qilish
                        </ConfirmButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

const INV_STATE = { open: ['Amal qilmoqda', 'badge-green'], used: ['Ishlatilgan', 'badge-blue'], revoked: ['Bekor qilingan', 'badge'], expired: ['Muddati o‘tgan', 'badge'] };

function InvitesCard({ s, onInvite }) {
  const toast = useToast();
  const refresh = useDetailRefresh(s.id);
  const revoke = useMutation({
    mutationFn: (id) => api.post(`/api/platform/invites/${id}/revoke`),
    onSuccess: () => {
      refresh();
      toast('Taklif bekor qilindi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <section className="cc-card glass-card" aria-labelledby="sd-invites" data-testid="sd-invites">
      <header>
        <h2 id="sd-invites" className="row" style={{ gap: 8 }}>
          <Link2 size={18} aria-hidden /> Taklif havolalari
        </h2>
        {['approved', 'active'].includes(s.status) && (
          <Button size="sm" icon={<Link2 size={15} />} onClick={onInvite}>
            Yangi taklif
          </Button>
        )}
      </header>
      {s.invites.length === 0 ? (
        <p className="tiny muted">Taklif yaratilmagan.</p>
      ) : (
        <ul className="cc-issues">
          {s.invites.map((i) => (
            <li key={i.id}>
              <strong>{i.fullName}</strong>
              <span className={`badge ${INV_STATE[i.state][1]}`}>{INV_STATE[i.state][0]}</span>
              <span className="tiny muted">
                {fmtDateTime(i.createdAt)} · {i.state === 'open' ? `${fmtDateTime(i.expiresAt)} gacha` : i.usedAt ? `qabul qilingan ${fmtDateTime(i.usedAt)}` : ''}
                {i.shownToApplicant ? ' · ariza sahifasida' : ''}
              </span>
              {i.state === 'open' && (
                <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === i.id} onClick={() => revoke.mutate(i.id)}>
                  Bekor qilish
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InviteForm({ s, onClose }) {
  const toast = useToast();
  const refresh = useDetailRefresh(s.id);
  const [f, setF] = useState({
    fullName: s.director ? '' : (s.contactName ?? ''),
    phone: s.director ? '' : (s.contactPhone ?? ''),
    days: 7,
    makeDirector: true,
    showToApplicant: Boolean(s.applicationId) && s.status === 'approved',
  });
  const [made, setMade] = useState(null);
  const create = useMutation({
    mutationFn: () =>
      api.post(`/api/platform/schools/${s.id}/invites`, {
        fullName: f.fullName.trim(),
        phone: f.phone.trim() || null,
        days: Number(f.days) || 7,
        makeDirector: f.makeDirector,
        showToApplicant: f.showToApplicant,
      }),
    onSuccess: (d) => {
      refresh();
      setMade(d);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (made) return <InviteResult invite={made} schoolName={s.name} onClose={onClose} />;
  return (
    <Modal
      title={`Taklif havolasi: ${s.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" icon={<Copy size={16} />} disabled={f.fullName.trim().length < 3} loading={create.isPending} onClick={() => create.mutate()} data-testid="sd-invite-create">
            Havolani yaratish
          </Button>
        </>
      }
    >
      <Field label="Kim uchun (familiya va ism)" htmlFor="if-name">
        <input id="if-name" className="input" maxLength={120} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
      </Field>
      <div className="form-grid cols-2">
        <Field label="Telefon (ixtiyoriy)" htmlFor="if-phone">
          <input id="if-phone" className="input" inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="Muddat (kun)" htmlFor="if-days">
          <input id="if-days" className="input" type="number" min={1} max={30} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} />
        </Field>
      </div>
      <label className="check small">
        <input type="checkbox" checked={f.makeDirector} onChange={(e) => setF({ ...f, makeDirector: e.target.checked })} /> Bu hisob maktab direktori bo‘ladi
      </label>
      {s.applicationId && (
        <label className="check small">
          <input type="checkbox" checked={f.showToApplicant} onChange={(e) => setF({ ...f, showToApplicant: e.target.checked })} /> Ariza beruvchining kuzatish sahifasida ko‘rsatish
        </label>
      )}
    </Modal>
  );
}

function EditSchool({ s, onClose }) {
  const toast = useToast();
  const refresh = useDetailRefresh(s.id);
  const [f, setF] = useState({
    name: s.name,
    code: s.code,
    schoolNumber: s.schoolNumber ?? '',
    country: s.country ?? '',
    region: s.region ?? '',
    district: s.district ?? '',
    address: s.address ?? '',
    contactName: s.contactName ?? '',
    contactPhone: s.contactPhone ?? '',
    contactEmail: s.contactEmail ?? '',
  });
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/api/platform/schools/${s.id}`, {
        name: f.name,
        code: f.code,
        region: f.region,
        schoolNumber: f.schoolNumber || null,
        country: f.country || null,
        district: f.district || null,
        address: f.address || null,
        contactName: f.contactName || null,
        contactPhone: f.contactPhone || null,
        contactEmail: f.contactEmail || null,
      }),
    onSuccess: () => {
      refresh();
      toast('Saqlandi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const input = (k, label, extra = {}) => (
    <Field label={label} htmlFor={`es-${k}`}>
      <input id={`es-${k}`} className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
    </Field>
  );
  return (
    <Modal
      wide
      title="Maktab ma’lumotlarini tahrirlash"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()} data-testid="sd-edit-save">
            Saqlash
          </Button>
        </>
      }
    >
      <div className="form-grid cols-2">
        {input('name', 'Maktab nomi', { maxLength: 200 })}
        {input('code', 'Maktab kodi', { maxLength: 20 })}
        {input('schoolNumber', 'Maktab raqami', { maxLength: 20 })}
        {input('country', 'Mamlakat', { maxLength: 60 })}
        {input('region', 'Viloyat yoki shahar', { maxLength: 100 })}
        {input('district', 'Tuman', { maxLength: 100 })}
        {input('address', 'Manzil', { maxLength: 300 })}
        {input('contactName', 'Kontakt shaxs', { maxLength: 120 })}
        {input('contactPhone', 'Telefon', { maxLength: 30, inputMode: 'tel' })}
        {input('contactEmail', 'Email', { maxLength: 160, type: 'email' })}
      </div>
      <p className="tiny muted">
        <Building2 size={12} aria-hidden /> Nom o‘zgarsa, maktabning barcha foydalanuvchilari uni darhol ko‘radi. Maktab nomi va logotipini maktab direktori ham o‘z sozlamalarida o‘zgartiradi.
      </p>
    </Modal>
  );
}
