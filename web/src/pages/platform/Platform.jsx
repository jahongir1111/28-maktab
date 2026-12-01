import { useState } from 'react';
import { SiteCreditForm } from '../../components/SiteCredit';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  Building2,
  CheckCircle2,
  Copy,
  Cpu,
  CreditCard,
  Database,
  FileQuestion,
  GraduationCap,
  Inbox,
  KeyRound,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, Skeleton, errorText } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { fmtDateTime, fmtSom } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { OnlineCard } from '../../components/OnlineNow';

const APP_STATUS = { pending: ['Yangi', 'badge-blue'], under_review: ['Ko‘rib chiqilmoqda', 'badge-gold'], approved: ['Tasdiqlangan', 'badge-green'], rejected: ['Rad etilgan', 'badge-red'] };
const SCHOOL_STATUS = {
  pending: ['Yangi', 'badge-blue'],
  under_review: ['Ko‘rib chiqilmoqda', 'badge-gold'],
  approved: ['Faollashtirilmagan', 'badge-gold'],
  active: ['Faol', 'badge-green'],
  suspended: ['To‘xtatilgan', 'badge-red'],
  rejected: ['Rad etilgan', 'badge'],
};
const STATE_UZ = {
  ok: ['Ishlayapti', 'badge-green'],
  degraded: ['Muammo bor', 'badge-orange'],
  down: ['Ishlamayapti', 'badge-red'],
  off: ['O‘chirilgan', 'badge'],
  not_configured: ['Sozlanmagan', 'badge'],
  unknown: ['Hali tekshirilmagan', 'badge'],
};
const Badge = ({ map, s }) => <span className={`badge ${map[s]?.[1] ?? 'badge'}`}>{map[s]?.[0] ?? s}</span>;

function Stat({ icon, label, value, to, tone }) {
  const body = (
    <>
      <span className="stat-label">
        <span className="stat-icon" aria-hidden>
          {icon}
        </span>
        {label}
      </span>
      <span className="stat-value" data-tone={tone}>
        {value}
      </span>
    </>
  );
  return to ? (
    <Link to={to} className="stat card-lift" style={{ textDecoration: 'none', color: 'inherit' }}>
      {body}
    </Link>
  ) : (
    <div className="stat">{body}</div>
  );
}

const num = (n) => Number(n ?? 0).toLocaleString('uz-UZ');

export function PlatformOverview() {
  const q = useQuery({ queryKey: ['platform-overview'], queryFn: () => api.get('/api/platform/overview'), refetchInterval: 60_000 });
  const h = useQuery({ queryKey: ['platform-health-mini'], queryFn: () => api.get('/api/health'), refetchInterval: 60_000 });
  return (
    <>
      <PageHeader eyebrow="Platforma egasi" title="Platforma holati" subtitle="Faqat bazadagi haqiqiy ma’lumotlar. Maktabning ichki yozuvlari (baholar, xabarlar, joylashuv) bu yerda ko‘rinmaydi." />
      <Async
        q={q}
        skeleton={
          <div className="stat-grid">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} h={98} />
            ))}
          </div>
        }
      >
        {(d) => (
          <>
            <div className="stat-grid enter enter-1">
              <Stat icon={<Building2 size={16} />} label="Faol maktablar" value={num(d.schools.active)} to="/app/schools" tone={d.schools.approved ? 'gold' : undefined} />
              <Stat icon={<Inbox size={16} />} label="Yangi maktab arizalari" value={num(d.applications.pending)} to="/app/applications" tone={d.applications.pending ? 'gold' : undefined} />
              <Stat icon={<GraduationCap size={16} />} label="O‘quvchilar" value={num(d.users.student?.active)} />
              <Stat icon={<UserCog size={16} />} label="O‘qituvchilar" value={num(d.users.teacher?.active)} />
              <Stat icon={<Users size={16} />} label="Ota-onalar" value={num(d.users.parent?.active)} />
              <Stat icon={<KeyRound size={16} />} label="Faol sessiyalar" value={num(d.activeSessions)} />
              <Stat icon={<CreditCard size={16} />} label="Faol Premium obunalar" value={num(d.premium.activeSubscriptions)} />
              <Stat icon={<CreditCard size={16} />} label="30 kunlik tushum" value={fmtSom(d.premium.paid30Days.som)} />
              <Stat icon={<Inbox size={16} />} label="Kutilayotgan karta to‘lovlari" value={num(d.premium.openPaymentRequests)} />
              <Stat icon={<FileQuestion size={16} />} label="Testlar" value={num(d.exams)} />
              <Stat icon={<BookOpen size={16} />} label="Kutubxona materiallari" value={num(d.libraryItems)} />
              <Stat icon={<ShieldAlert size={16} />} label="Noto‘g‘ri kirishlar (24 soat)" value={num(d.failedSignIns24h)} to="/app/security" tone={d.failedSignIns24h > 20 ? 'red' : undefined} />
            </div>
            <p className="small muted enter enter-2">{d.schools.note}</p>
          </>
        )}
      </Async>
      <OnlineCard className="enter enter-2" />
      <SiteCreditForm />
      <section className="card enter enter-2 stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 className="row" style={{ gap: 8 }}>
            <Activity size={18} aria-hidden /> Xizmatlar
          </h2>
          <Link className="btn btn-sm btn-ghost" to="/app/health">
            Batafsil
          </Link>
        </div>
        <Async q={h}>
          {(x) => (
            <div className="row" style={{ gap: 10 }}>
              <span>
                Baza: <Badge map={STATE_UZ} s={x.checks.database} />
              </span>
              <span>
                AI: <Badge map={STATE_UZ} s={x.checks.ai} />
              </span>
              <span>
                Telegram: <Badge map={STATE_UZ} s={x.checks.telegram} />
              </span>
              <span>
                Sozlamalar: <Badge map={STATE_UZ} s={x.checks.config === 'ok' ? 'ok' : 'degraded'} />
              </span>
            </div>
          )}
        </Async>
      </section>
    </>
  );
}

export function PlatformApplications() {
  const [status, setStatus] = useState('');
  const q = useQuery({ queryKey: ['platform-apps', status], queryFn: () => api.get(`/api/platform/applications${qs({ status: status || undefined, limit: 50 })}`) });
  const [open, setOpen] = useState(null);
  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Maktab arizalari"
        subtitle="Saytdagi «Maktabni ulash» formasidan kelgan arizalar. Hech biri o‘zicha faollashmaydi — siz tekshirasiz, kerak bo‘lsa maktab bilan bog‘lanasiz va qaror qilasiz."
      />
      <section className="card enter enter-1 stack">
        <div className="seg" role="group" aria-label="Holat bo‘yicha">
          <button type="button" aria-pressed={status === ''} onClick={() => setStatus('')}>
            Hammasi
          </button>
          {Object.entries(APP_STATUS).map(([k, [label]]) => (
            <button type="button" key={k} aria-pressed={status === k} onClick={() => setStatus(k)}>
              {label}
            </button>
          ))}
        </div>
        <Async q={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<Building2 size={26} />} title="Ariza yo‘q" text="Maktablar saytdagi «Maktabni ulash» sahifasidan ariza yuboradi." />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>№</th>
                      <th>Sana</th>
                      <th>Maktab</th>
                      <th>Hudud</th>
                      <th>Mas’ul</th>
                      <th>Holat</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((a) => (
                      <tr key={a.id}>
                        <td data-label="№" className="num">
                          {a.number}
                        </td>
                        <td data-label="Sana" className="small">
                          {fmtDateTime(a.createdAt)}
                        </td>
                        <td data-label="Maktab">{a.schoolName}</td>
                        <td data-label="Hudud">
                          {a.region}
                          {a.district ? `, ${a.district}` : ''}
                        </td>
                        <td data-label="Mas’ul">
                          {a.contactName} <span className="tiny muted">{a.contactPhone}</span>
                        </td>
                        <td data-label="Holat">
                          <Badge map={APP_STATUS} s={a.status} />
                        </td>
                        <td>
                          <Button size="sm" variant={a.status === 'pending' || a.status === 'under_review' ? 'gold' : 'ghost'} onClick={() => setOpen(a)}>
                            Ko‘rish
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Async>
      </section>
      {open && <ApplicationReview a={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ApplicationReview({ a, onClose }) {
  const [note, setNote] = useState(a.reviewNote ?? '');
  const qc = useQueryClient();
  const toast = useToast();
  const review = useMutation({
    mutationFn: (status) => api.post(`/api/platform/applications/${a.id}/review`, { status, note: note.trim() || undefined }),
    onSuccess: (_d, status) => {
      void qc.invalidateQueries({ queryKey: ['platform-apps'] });
      void qc.invalidateQueries({ queryKey: ['platform-overview'] });
      void qc.invalidateQueries({ queryKey: ['platform-schools'] });
      toast(status === 'approved' ? 'Ariza tasdiqlandi — maktab «Maktablar» bo‘limida faollashtiriladi' : status === 'rejected' ? 'Ariza rad etildi' : 'Ko‘rib chiqilmoqda deb belgilandi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const open = a.status === 'pending' || a.status === 'under_review';
  return (
    <Modal
      wide
      title={`Ariza №${a.number}: ${a.schoolName}`}
      onClose={onClose}
      footer={
        open ? (
          <>
            {a.status === 'pending' && (
              <Button loading={review.isPending && review.variables === 'under_review'} onClick={() => review.mutate('under_review')}>
                Ko‘rib chiqishga olish
              </Button>
            )}
            <Button variant="danger" disabled={note.trim().length < 3} loading={review.isPending && review.variables === 'rejected'} onClick={() => review.mutate('rejected')}>
              Rad etish
            </Button>
            <Button
              variant="primary"
              icon={<CheckCircle2 size={16} />}
              loading={review.isPending && review.variables === 'approved'}
              onClick={() => confirm('Arizani tasdiqlaysizmi?') && review.mutate('approved')}
            >
              Tasdiqlash
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Yopish</Button>
        )
      }
    >
      <dl className="dl-grid">
        <dt>Hudud</dt>
        <dd>
          {a.region}
          {a.district ? `, ${a.district}` : ''}
        </dd>
        {a.address && (
          <>
            <dt>Manzil</dt>
            <dd>{a.address}</dd>
          </>
        )}
        <dt>Mas’ul shaxs</dt>
        <dd>{a.contactName}</dd>
        <dt>Telefon</dt>
        <dd>
          <a href={`tel:${a.contactPhone}`}>{a.contactPhone}</a>
        </dd>
        {a.contactEmail && (
          <>
            <dt>Email</dt>
            <dd>{a.contactEmail}</dd>
          </>
        )}
        {a.studentsCount && (
          <>
            <dt>O‘quvchilar soni</dt>
            <dd>{a.studentsCount}</dd>
          </>
        )}
        {a.message && (
          <>
            <dt>Xabar</dt>
            <dd>{a.message}</dd>
          </>
        )}
        <dt>Holat</dt>
        <dd>
          <Badge map={APP_STATUS} s={a.status} />
        </dd>
      </dl>
      <div className="alert alert-info small">
        Tasdiqlash maktabni yaratadi, lekin hali hech kim kira olmaydi. Maktab bilan bog‘lanib, «Maktablar» bo‘limida uni birinchi ma’muriyat (ADMIN) hisobi bilan faollashtirasiz. Har maktab ma’lumoti
        boshqalaridan baza darajasida ajratilgan.
      </div>
      {open && (
        <Field label="Izoh (rad etishda majburiy)" htmlFor="ap-note">
          <textarea id="ap-note" className="input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

export function PlatformSchools() {
  const q = useQuery({ queryKey: ['platform-schools'], queryFn: () => api.get('/api/platform/schools').then((r) => r.items) });
  const ov = useQuery({ queryKey: ['platform-overview'], queryFn: () => api.get('/api/platform/overview') });
  const [action, setAction] = useState(null);
  const isolation = ov.data?.schools?.isolation;
  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Maktablar"
        subtitle="Har maktab — alohida bo‘lim: o‘quvchi, o‘qituvchi, baho, to‘lov va sozlamalar boshqa maktabga ko‘rinmaydi. Maktab faqat siz faollashtirganingizda ishga tushadi."
      />
      {isolation && (
        <div className={`alert ${isolation === 'rls' ? 'alert-info' : 'alert-gold'} small enter enter-1`} data-testid="tenant-isolation">
          <ShieldCheck size={16} aria-hidden />{' '}
          {isolation === 'rls'
            ? 'Ajratish baza darajasida yoqilgan (Row Level Security): maktab so‘rovlari faqat o‘z maktabi qatorlarini ko‘radi va yozadi.'
            : 'Baza maktablarni ajrata olmaydi (m28_app roli yo‘q) — faqat bitta maktab ishlaydi, boshqasini faollashtirib bo‘lmaydi. docs/MULTI_SCHOOL.md ga qarang.'}
        </div>
      )}
      <section className="card enter enter-1">
        <Async q={q}>
          {(items) =>
            items.length === 0 ? (
              <Empty icon={<Building2 size={26} />} title="Maktab yo‘q" />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Maktab</th>
                      <th>Holat</th>
                      <th>Faol hisoblar</th>
                      <th>Faollashtirilgan</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => (
                      <tr key={s.id}>
                        <td data-label="Maktab">
                          <strong>{s.name}</strong> {s.isDefault && <span className="badge badge-blue">Asosiy maktab</span>}
                          {(s.region || s.district) && <div className="tiny muted">{[s.region, s.district].filter(Boolean).join(', ')}</div>}
                          {s.contactName && (
                            <div className="tiny muted">
                              {s.contactName}
                              {s.contactPhone ? ` · ${s.contactPhone}` : ''}
                            </div>
                          )}
                        </td>
                        <td data-label="Holat">
                          <Badge map={SCHOOL_STATUS} s={s.status} />
                          {s.statusReason && <div className="tiny muted">Sabab: {s.statusReason}</div>}
                        </td>
                        <td data-label="Faol hisoblar" className="small">
                          O‘quvchi {num(s.people.student)} · O‘qituvchi {num(s.people.teacher)} · Ota-ona {num(s.people.parent)} · ADMIN {num(s.people.admin)}
                        </td>
                        <td data-label="Faollashtirilgan" className="small">
                          {s.activatedAt ? fmtDateTime(s.activatedAt) : '—'}
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                            {s.status === 'approved' && (
                              <>
                                <Button size="sm" variant="gold" icon={<PlayCircle size={15} />} disabled={isolation !== 'rls'} onClick={() => setAction({ kind: 'activate', school: s })}>
                                  Faollashtirish
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'reject', school: s })}>
                                  Rad etish
                                </Button>
                              </>
                            )}
                            {s.status === 'active' && !s.isDefault && (
                              <Button size="sm" variant="ghost" icon={<PauseCircle size={15} />} onClick={() => setAction({ kind: 'suspend', school: s })}>
                                To‘xtatish
                              </Button>
                            )}
                            {s.status === 'suspended' && (
                              <Button size="sm" variant="primary" icon={<PlayCircle size={15} />} onClick={() => setAction({ kind: 'resume', school: s })}>
                                Qayta yoqish
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Async>
      </section>
      {action?.kind === 'activate' && <ActivateSchool school={action.school} onClose={() => setAction(null)} />}
      {action && action.kind !== 'activate' && <SchoolDecision kind={action.kind} school={action.school} onClose={() => setAction(null)} />}
    </>
  );
}

function useSchoolsRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['platform-schools'] });
    void qc.invalidateQueries({ queryKey: ['platform-overview'] });
  };
}

/** Activation: the first administrator; the temporary password is shown here once and never again. */
function ActivateSchool({ school, onClose }) {
  const [f, setF] = useState({ adminFullName: school.contactName ?? '', adminLogin: '' });
  const [done, setDone] = useState(null);
  const refresh = useSchoolsRefresh();
  const toast = useToast();
  const activate = useMutation({
    mutationFn: () => api.post(`/api/platform/schools/${school.id}/activate`, { adminFullName: f.adminFullName.trim(), adminLogin: f.adminLogin.trim() || null }),
    onSuccess: (d) => {
      refresh();
      setDone(d.admin);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (done)
    return (
      <Modal
        title={`«${school.name}» faollashtirildi`}
        onClose={onClose}
        footer={
          <Button variant="primary" onClick={onClose}>
            Saqladim, yopish
          </Button>
        }
      >
        <p className="small">Birinchi ma’muriyat (ADMIN) hisobi yaratildi. Kirish ma’lumotlari:</p>
        <dl className="dl-grid">
          <dt>Login</dt>
          <dd>
            <code>{done.login}</code>
          </dd>
          <dt>Vaqtinchalik parol</dt>
          <dd>
            <div className="code-box" data-testid="temp-password">
              {done.temporaryPassword}
            </div>
          </dd>
        </dl>
        <Button
          icon={<Copy size={16} />}
          onClick={() =>
            navigator.clipboard?.writeText(`Login: ${done.login}\nVaqtinchalik parol: ${done.temporaryPassword}`).then(
              () => toast('Nusxa olindi'),
              () => toast('Nusxa olib bo‘lmadi — qo‘lda belgilang', 'error'),
            )
          }
        >
          Nusxa olish
        </Button>
        <div className="alert alert-gold small">
          Bu parol faqat hozir ko‘rsatiladi va hech qayerda saqlanmaydi. Uni maktab vakiliga shaxsan bering — Telegram yoki SMS orqali yubormang. Birinchi kirishda u o‘z parolini o‘rnatadi.
        </div>
      </Modal>
    );
  const valid = f.adminFullName.trim().length >= 3;
  return (
    <Modal
      title={`Faollashtirish: ${school.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" icon={<PlayCircle size={16} />} disabled={!valid} loading={activate.isPending} onClick={() => activate.mutate()}>
            Faollashtirish
          </Button>
        </>
      }
    >
      <p className="small muted">Maktab ishga tushadi va uning birinchi ma’muriyat (ADMIN) hisobi yaratiladi. Qolgan foydalanuvchilarni maktab ma’muriyati o‘zi qo‘shadi yoki import qiladi.</p>
      <Field label="Ma’muriyat vakilining familiyasi va ismi" htmlFor="sa-name">
        <input id="sa-name" className="input" maxLength={120} value={f.adminFullName} onChange={(e) => setF({ ...f, adminFullName: e.target.value })} />
      </Field>
      <Field label="Login (ixtiyoriy)" hint="Bo‘sh qolsa, ismdan avtomatik («familiya.ism»). Login butun platformada yagona." htmlFor="sa-login">
        <input id="sa-login" className="input" maxLength={40} autoComplete="off" value={f.adminLogin} onChange={(e) => setF({ ...f, adminLogin: e.target.value })} />
      </Field>
    </Modal>
  );
}

const DECISION = {
  suspend: {
    title: 'To‘xtatish',
    button: 'To‘xtatish',
    variant: 'danger',
    needsReason: true,
    text: 'Maktab foydalanuvchilari darhol tizimdan chiqariladi va qayta yoqilguncha kira olmaydi. Ma’lumotlar saqlanib qoladi.',
    done: 'Maktab to‘xtatildi',
  },
  resume: { title: 'Qayta yoqish', button: 'Qayta yoqish', variant: 'primary', needsReason: false, text: 'Maktab foydalanuvchilari yana kira oladi.', done: 'Maktab qayta yoqildi' },
  reject: { title: 'Rad etish', button: 'Rad etish', variant: 'danger', needsReason: true, text: 'Faollashtirilmagan maktab rad etiladi; unga hech kim kira olmaydi.', done: 'Maktab rad etildi' },
};

function SchoolDecision({ kind, school, onClose }) {
  const d = DECISION[kind];
  const [reason, setReason] = useState('');
  const refresh = useSchoolsRefresh();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/api/platform/schools/${school.id}/${kind}`, d.needsReason ? { reason: reason.trim() } : {}),
    onSuccess: () => {
      refresh();
      toast(d.done);
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal
      title={`${d.title}: ${school.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant={d.variant} disabled={d.needsReason && reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>
            {d.button}
          </Button>
        </>
      }
    >
      <p className="small">{d.text}</p>
      {d.needsReason && (
        <Field label="Sabab (majburiy)" htmlFor="sd-reason">
          <textarea id="sd-reason" className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

export function PlatformSecurity() {
  const q = useQuery({ queryKey: ['platform-security'], queryFn: () => api.get('/api/platform/security'), refetchInterval: 60_000 });
  return (
    <>
      <PageHeader eyebrow="Platforma egasi" title="Xavfsizlik" subtitle="Oxirgi 24 soatdagi noto‘g‘ri kirishlar (faqat mavjud hisoblarga), parol tiklashlar va hisob o‘zgarishlari." />
      <Async q={q}>
        {(d) => (
          <>
            <div className="stat-grid enter enter-1">
              <Stat
                icon={<ShieldAlert size={16} />}
                label="Hujumga uchragan hisoblar"
                value={num(d.failedSignIns.filter((f) => f.alert).length)}
                tone={d.failedSignIns.some((f) => f.alert) ? 'red' : undefined}
              />
              <Stat icon={<KeyRound size={16} />} label="Parol tiklashlar (24 soat)" value={num(d.passwordResets24h)} />
              <Stat icon={<UserCog size={16} />} label="O‘chirilgan hisoblar (24 soat)" value={num(d.deactivations24h)} />
              <Stat icon={<AlertTriangle size={16} />} label="Imtiyozli hisob o‘zgarishlari (30 kun)" value={num(d.privilegedChanges30d)} />
            </div>
            <section className="card enter enter-2">
              <h2 className="card-head">Noto‘g‘ri kirishlar</h2>
              {d.failedSignIns.length === 0 ? (
                <Empty icon={<CheckCircle2 size={26} />} title="Oxirgi 24 soatda noto‘g‘ri kirish yo‘q" />
              ) : (
                <div className="table-wrap">
                  <table className="table table-responsive">
                    <thead>
                      <tr>
                        <th>Login</th>
                        <th>Urinishlar</th>
                        <th>Turli manzillar</th>
                        <th>Oxirgisi</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {d.failedSignIns.map((f) => (
                        <tr key={`${f.login}-${f.lastAt}`}>
                          <td data-label="Login" translate="no">
                            {f.login ?? '—'}
                          </td>
                          <td data-label="Urinishlar" className="num">
                            {f.attempts}
                          </td>
                          <td data-label="Turli manzillar" className="num">
                            {f.addresses}
                          </td>
                          <td data-label="Oxirgisi" className="small">
                            {fmtDateTime(f.lastAt)}
                          </td>
                          <td>{f.alert && <span className="badge badge-red">Ogohlantirish</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </Async>
    </>
  );
}

export function PlatformHealth() {
  const q = useQuery({ queryKey: ['platform-health'], queryFn: () => api.get('/api/platform/health'), refetchInterval: 30_000 });
  const errors = useQuery({ queryKey: ['platform-errors'], queryFn: () => api.get('/api/platform/errors').then((r) => r.items) });
  const qc = useQueryClient();
  const toast = useToast();
  const resolve = useMutation({
    mutationFn: (id) => api.post(`/api/platform/errors/${id}/resolve`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['platform-errors'] }),
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Monitoring"
        subtitle="Holatlar faqat haqiqiy tekshiruvlardan: kalit yoki token yozilgani «ishlayapti» degani emas. Kalitlar va tokenlar bu yerda ko‘rsatilmaydi."
      />
      <Async q={q}>
        {(d) => (
          <>
            <div className="stat-grid enter enter-1">
              <Stat icon={<Database size={16} />} label="Baza" value={<Badge map={STATE_UZ} s={d.health.checks.database} />} />
              <Stat icon={<Cpu size={16} />} label="Ziyo AI" value={<Badge map={STATE_UZ} s={d.health.checks.ai} />} />
              <Stat icon={<Bot size={16} />} label="Telegram botlar" value={<Badge map={STATE_UZ} s={d.health.checks.telegram} />} />
              <Stat icon={<Activity size={16} />} label="Baza kechikishi" value={`${d.server.database.latencyMs} ms`} />
              <Stat icon={<Activity size={16} />} label="Xotira (RSS)" value={`${d.server.memoryMb.rss} MB`} />
              <Stat icon={<AlertTriangle size={16} />} label="Ochiq xatolar" value={num(d.server.errors.open)} />
            </div>
            {d.health.missingConfig.length > 0 && <div className="alert alert-gold">Yetishmayotgan sozlamalar: {d.health.missingConfig.join(', ')}</div>}
            <section className="card enter enter-2">
              <h2 className="card-head">AI provayderlar</h2>
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Provayder</th>
                      <th>Model</th>
                      <th>Kalit</th>
                      <th>Oxirgi muvaffaqiyat</th>
                      <th>Oxirgi xato</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.ai.providers.map((p) => (
                      <tr key={p.name}>
                        <td data-label="Provayder">
                          {p.label} {!p.enabled && <span className="badge">o‘chiq</span>}
                        </td>
                        <td data-label="Model" className="small">
                          {p.model}
                        </td>
                        <td data-label="Kalit">{p.configured ? <span className="badge badge-blue">serverda bor</span> : <span className="badge">yo‘q</span>}</td>
                        <td data-label="Oxirgi muvaffaqiyat" className="small">
                          {p.status?.lastOkAt ? fmtDateTime(p.status.lastOkAt) : '—'}
                        </td>
                        <td data-label="Oxirgi xato" className="small">
                          {p.status?.lastErrorAt ? `${fmtDateTime(p.status.lastErrorAt)} — ${p.status.lastErrorHint ?? p.status.lastErrorKind ?? ''}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="card enter enter-2">
              <h2 className="card-head">Botlar, fon ishlari, zaxira</h2>
              <ul className="plain-list small">
                {d.bots.map((b) => (
                  <li key={b.role}>
                    {b.role}: {b.configured ? `${b.state}${b.username ? ` · @${b.username}` : ''}` : 'token yo‘q'} {b.lastSeenAt ? `· oxirgi signal ${fmtDateTime(b.lastSeenAt)}` : ''}
                  </li>
                ))}
                {d.jobs.map((j) => (
                  <li key={j.name}>
                    Fon ishi «{j.name}»:{' '}
                    {j.lastErrorAt && (!j.lastOkAt || j.lastErrorAt > j.lastOkAt) ? `xato — ${j.lastError}` : j.lastOkAt ? `oxirgi muvaffaqiyat ${fmtDateTime(j.lastOkAt)}` : 'hali ishlamagan'}
                  </li>
                ))}
                <li>
                  Zaxira: {d.backups.lastBackup ? `${d.backups.lastBackup.status} · ${fmtDateTime(d.backups.lastBackup.finishedAt)}` : 'hali olinmagan'}; tiklash sinovi:{' '}
                  {d.backups.lastRestoreTest ? `${d.backups.lastRestoreTest.status} · ${fmtDateTime(d.backups.lastRestoreTest.finishedAt)}` : 'hali yo‘q'}
                </li>
              </ul>
            </section>
          </>
        )}
      </Async>
      <section className="card enter enter-3">
        <h2 className="card-head">Ochiq xatolar</h2>
        <Async q={errors}>
          {(items) =>
            items.length === 0 ? (
              <Empty icon={<CheckCircle2 size={26} />} title="Ochiq xato yo‘q" />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Manba</th>
                      <th>Xabar</th>
                      <th>Soni</th>
                      <th>Oxirgisi</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((e) => (
                      <tr key={e.id}>
                        <td data-label="Manba">{e.source}</td>
                        <td data-label="Xabar" className="small cell-long">
                          {e.message}
                          {e.path ? <span className="tiny muted"> · {e.path}</span> : null}
                        </td>
                        <td data-label="Soni" className="num">
                          {e.count}
                        </td>
                        <td data-label="Oxirgisi" className="small">
                          {fmtDateTime(e.lastAt)}
                        </td>
                        <td>
                          <Button size="sm" variant="ghost" loading={resolve.isPending && resolve.variables === e.id} onClick={() => resolve.mutate(e.id)}>
                            Hal qilindi
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Async>
      </section>
    </>
  );
}
