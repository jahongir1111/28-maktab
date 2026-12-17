import { useState } from 'react';
import { SiteCreditForm } from '../../components/SiteCredit';
import { Link, useNavigate, useSearchParams } from 'react-router';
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
  Link2,
  MessageCircleQuestion,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import { Async, Button, ConfirmButton, Empty, Field, Modal, PageHeader, Skeleton, errorText } from '../../components/ui';
import { PlatformBrand } from '../../components/SiteBrand';
import { api, qs } from '../../lib/api';
import { flagEmoji, fmtDateTime, fmtPhone, fmtSom } from '../../lib/format';
import { COUNTRY_BY_CODE, CountryPicker } from '../../components/CountryPicker';
import { useToast } from '../../lib/toast';
import { OnlineCard } from '../../components/OnlineNow';
import { ChatSecurityCenter, PupilFolders } from './SecurityCenter';

/** The database keeps schools apart: role m28_app ('rls') or FORCEd policies on shared hosting ('forced'). */
export const isolated = (isolation) => isolation === 'rls' || isolation === 'forced';

export const APP_STATUS = {
  pending: ['Yangi', 'badge-blue'],
  under_review: ['Ko‘rib chiqilmoqda', 'badge-gold'],
  needs_info: ['Qo‘shimcha ma’lumot kutilmoqda', 'badge-orange'],
  approved: ['Tasdiqlangan', 'badge-green'],
  rejected: ['Rad etilgan', 'badge-red'],
};
export const SCHOOL_STATUS = {
  pending: ['Yangi', 'badge-blue'],
  under_review: ['Ko‘rib chiqilmoqda', 'badge-gold'],
  approved: ['Faollashtirilmagan', 'badge-gold'],
  active: ['Faol', 'badge-green'],
  suspended: ['To‘xtatilgan', 'badge-red'],
  rejected: ['Rad etilgan', 'badge'],
  archived: ['Arxivlangan', 'badge'],
};
const STATE_UZ = {
  ok: ['Ishlayapti', 'badge-green'],
  degraded: ['Muammo bor', 'badge-orange'],
  down: ['Ishlamayapti', 'badge-red'],
  off: ['O‘chirilgan', 'badge'],
  not_configured: ['Sozlanmagan', 'badge'],
  unknown: ['Hali tekshirilmagan', 'badge'],
};
export const Badge = ({ map, s }) => <span className={`badge ${map[s]?.[1] ?? 'badge'}`}>{map[s]?.[0] ?? s}</span>;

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
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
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
                          {a.contactName} <span className="tiny muted">{fmtPhone(a.contactPhone)}</span>
                        </td>
                        <td data-label="Holat">
                          <Badge map={APP_STATUS} s={a.status} />
                          {a.status === 'under_review' && a.infoReply && <div className="tiny muted">Javob keldi</div>}
                        </td>
                        <td>
                          <Button size="sm" variant={['pending', 'under_review', 'needs_info'].includes(a.status) ? 'gold' : 'ghost'} onClick={() => setOpen(a)}>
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
  const [note, setNote] = useState(a.status === 'needs_info' ? '' : (a.reviewNote ?? ''));
  const [created, setCreated] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const review = useMutation({
    mutationFn: (status) => api.post(`/api/platform/applications/${a.id}/review`, { status, note: note.trim() || undefined }),
    onSuccess: (d, status) => {
      void qc.invalidateQueries({ queryKey: ['platform-apps'] });
      void qc.invalidateQueries({ queryKey: ['platform-overview'] });
      void qc.invalidateQueries({ queryKey: ['platform-schools'] });
      void qc.invalidateQueries({ queryKey: ['control-center'] });
      toast(
        status === 'approved'
          ? 'Ariza tasdiqlandi — maktab yaratildi. Endi sozlamalarni nusxalab, direktorga taklif yuboring.'
          : status === 'rejected'
            ? 'Ariza rad etildi'
            : status === 'needs_info'
              ? 'Savol ariza beruvchining kuzatish sahifasida ko‘rinadi'
              : 'Ko‘rib chiqilmoqda deb belgilandi',
      );
      // Approved: straight on to «copy the setup and activate» for the school just created.
      if (status === 'approved' && d?.item?.schoolId) setCreated(d.item.schoolId);
      else onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (created) return <PrepareSchool schoolId={created} onClose={onClose} />;
  const open = ['pending', 'under_review', 'needs_info'].includes(a.status);
  const row = (label, value) =>
    value || value === 0 ? (
      <>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </>
    ) : null;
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
            {a.status !== 'needs_info' && (
              <Button
                icon={<MessageCircleQuestion size={16} />}
                disabled={note.trim().length < 5}
                loading={review.isPending && review.variables === 'needs_info'}
                onClick={() => review.mutate('needs_info')}
                data-testid="app-ask-info"
              >
                Ma’lumot so‘rash
              </Button>
            )}
            <Button variant="danger" disabled={note.trim().length < 3} loading={review.isPending && review.variables === 'rejected'} onClick={() => review.mutate('rejected')}>
              Rad etish
            </Button>
            <ConfirmButton
              variant="primary"
              icon={<CheckCircle2 size={16} />}
              loading={review.isPending && review.variables === 'approved'}
              confirmLabel="Ha, tasdiqlash"
              onConfirm={() => review.mutate('approved')}
              testId="app-approve"
            >
              Tasdiqlash
            </ConfirmButton>
          </>
        ) : (
          <Button onClick={onClose}>Yopish</Button>
        )
      }
    >
      <dl className="dl-grid">
        {row('Maktab raqami', a.schoolNumber)}
        <dt>Hudud</dt>
        <dd>
          {a.countryCode && (
            <span className="flag-emoji" aria-hidden>
              {flagEmoji(a.countryCode)}{' '}
            </span>
          )}
          {[a.country, a.region, a.district].filter(Boolean).join(', ')}
          {a.countryCode && <span className="tiny muted"> ({a.countryCode})</span>}
        </dd>
        {row('Manzil', a.address)}
        <dt>Arizachi</dt>
        <dd>{a.contactName}</dd>
        <dt>Telefon</dt>
        <dd>
          <a href={`tel:+${a.contactPhone.replace(/\D/g, '')}`}>{fmtPhone(a.contactPhone)}</a>
        </dd>
        {row('Email', a.contactEmail)}
        {row('Direktor', a.directorName)}
        {a.directorPhone && (
          <>
            <dt>Direktor telefoni</dt>
            <dd>
              <a href={`tel:+${a.directorPhone.replace(/\D/g, '')}`}>{fmtPhone(a.directorPhone)}</a>
            </dd>
          </>
        )}
        {row('O‘quvchilar soni', a.studentsCount)}
        {row('O‘qituvchilar soni', a.teachersCount)}
        {row('Maktab haqida', a.message)}
        <dt>Holat</dt>
        <dd>
          <Badge map={APP_STATUS} s={a.status} />
        </dd>
      </dl>
      {a.infoRequest && (
        <div className="alert alert-gold small stack" style={{ gap: 4 }} data-testid="app-info-thread">
          <span>
            <strong>Siz so‘ragansiz:</strong> {a.infoRequest}
          </span>
          {a.infoReply ? (
            <span>
              <strong>Ariza beruvchi javobi:</strong> {a.infoReply}
            </span>
          ) : (
            <span className="tiny muted">Javob hali kelmagan — ariza beruvchi kuzatish sahifasida javob yozadi.</span>
          )}
        </div>
      )}
      <div className="alert alert-info small">
        Tasdiqlash maktabni yaratadi (alohida ID va kod bilan), lekin hali hech kim kira olmaydi. Keyin direktorga bir martalik taklif havolasini yuborasiz — u o‘z login va parolini o‘rnatgach, maktab
        faollashadi. Har maktab ma’lumoti boshqalaridan baza darajasida ajratilgan.
      </div>
      {open && (
        <Field label="Izoh: rad etish sababi yoki so‘raladigan ma’lumot" hint="Rad etishda va ma’lumot so‘rashda majburiy. Ariza beruvchi uni kuzatish sahifasida ko‘radi." htmlFor="ap-note">
          <textarea id="ap-note" className="input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
      <ReplyDraft application={a} note={note} />
    </Modal>
  );
}

const INTENTS = [
  ['received', 'Qabul qilindi'],
  ['more_info', 'Ma’lumot so‘rash'],
  ['approved', 'Tasdiqlandi'],
  ['rejected', 'Rad etildi'],
];

/**
 * «Mening nomimdan javob»: the free AI (or a template, without one) drafts a reply to the applicant; the owner
 * reads it and sends it himself — by Telegram, SMS or email from his own phone. Nothing is sent from here.
 */
function ReplyDraft({ application: a, note }) {
  const toast = useToast();
  const [intent, setIntent] = useState(a.status === 'approved' ? 'approved' : a.status === 'rejected' ? 'rejected' : 'received');
  const [text, setText] = useState('');
  const draft = useMutation({
    mutationFn: () => api.post('/api/platform/assistant/draft', { applicationId: a.id, intent, note: note.trim() || null }),
    onSuccess: (d) => {
      setText(d.text);
      if (d.via === 'template') toast(d.aiError ? `AI ishlamadi — shablon bilan yozildi: ${d.aiError}` : 'Shablon bilan yozildi', 'info');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const phone = (a.contactPhone ?? '').replace(/[^\d+]/g, '');
  return (
    <section className="card stack reply-draft" style={{ gap: 8 }} data-testid="reply-draft">
      <h3 className="row small" style={{ gap: 8, margin: 0 }}>
        <Sparkles size={16} aria-hidden /> Javob qoralamasi (sizning nomingizdan)
      </h3>
      <div className="seg" role="group" aria-label="Javob mazmuni">
        {INTENTS.map(([k, label]) => (
          <button type="button" key={k} aria-pressed={intent === k} onClick={() => setIntent(k)}>
            {label}
          </button>
        ))}
      </div>
      <Button size="sm" icon={<Sparkles size={15} />} loading={draft.isPending} onClick={() => draft.mutate()} data-testid="reply-draft-make">
        {text ? 'Qayta yozdirish' : 'AI bilan yozdirish'}
      </Button>
      {text && (
        <>
          <textarea className="input" rows={7} value={text} onChange={(e) => setText(e.target.value)} aria-label="Javob matni (tahrirlash mumkin)" data-testid="reply-draft-text" />
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <Button
              size="sm"
              icon={<Copy size={15} />}
              onClick={() =>
                navigator.clipboard?.writeText(text).then(
                  () => toast('Nusxa olindi'),
                  () => toast('Nusxa olib bo‘lmadi', 'error'),
                )
              }
            >
              Nusxa olish
            </Button>
            <a className="btn btn-sm btn-ghost" href={`https://t.me/share/url?url=${encodeURIComponent(' ')}&text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
              Telegram’da yuborish
            </a>
            {phone && (
              <a className="btn btn-sm btn-ghost" href={`sms:${phone}?body=${encodeURIComponent(text)}`}>
                SMS
              </a>
            )}
            {a.contactEmail && (
              <a className="btn btn-sm btn-ghost" href={`mailto:${a.contactEmail}?subject=${encodeURIComponent(`Ariza №${a.number}: ${a.schoolName}`)}&body=${encodeURIComponent(text)}`}>
                Email
              </a>
            )}
          </div>
          <p className="tiny muted">Platforma o‘zi hech narsa yubormaydi — matnni o‘qib, o‘zingiz yuborasiz.</p>
        </>
      )}
    </section>
  );
}

/** «Platforma brendi»: the main site's name and logo — only the platform owner; schools keep their own. */
export function PlatformBrandPage() {
  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Platforma brendi"
        subtitle="Asosiy sayt (28-globalmaktab.uz) nomi va logotipi: bosh sahifa, ochiq sahifalar, kirish sahifasi va ilovaning kirish ekrani. Har maktab o‘z nomi va logotipini o‘z sozlamalarida boshqaradi — ular bu yerga ta’sir qilmaydi."
      />
      <PlatformBrand />
      <SiteCreditForm />
    </>
  );
}

export function PlatformSchools() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const status = params.get('status') ?? '';
  const expiring = params.get('expiring') === '1';
  const q = useQuery({ queryKey: ['platform-schools'], queryFn: () => api.get('/api/platform/schools').then((r) => r.items) });
  const ov = useQuery({ queryKey: ['platform-overview'], queryFn: () => api.get('/api/platform/overview') });
  const [action, setAction] = useState(params.get('new') === '1' ? { kind: 'new' } : null);
  const navigate = useNavigate();
  const isolation = ov.data?.schools?.isolation;
  const needle = search.trim().toLowerCase();
  const filter = (items) =>
    items.filter(
      (s) =>
        (!status || s.status === status) &&
        (!expiring || ['expiring', 'expired'].includes(s.subscription?.state)) &&
        (!needle || [s.name, s.code, s.region, s.district, s.director?.fullName].filter(Boolean).some((v) => v.toLowerCase().includes(needle))),
    );
  const setStatus = (v) => {
    const next = new URLSearchParams(params);
    if (v) next.set('status', v);
    else next.delete('status');
    next.delete('expiring');
    setParams(next, { replace: true });
  };
  return (
    <>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Maktablar"
        subtitle="Har maktab — alohida tenant: o‘quvchi, o‘qituvchi, baho, to‘lov va sozlamalar boshqa maktabga ko‘rinmaydi. Maktab faqat siz faollashtirganingizda (yoki direktor taklifni qabul qilganda) ishga tushadi."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAction({ kind: 'new' })} data-testid="school-new">
            Maktab qo‘shish
          </Button>
        }
      />
      {isolation && (
        <div className={`alert ${isolated(isolation) ? 'alert-info' : 'alert-gold'} small enter enter-1`} data-testid="tenant-isolation" data-isolation={isolation}>
          <ShieldCheck size={16} aria-hidden />{' '}
          {isolated(isolation)
            ? 'Ajratish baza darajasida yoqilgan (Row Level Security): maktab so‘rovlari faqat o‘z maktabi qatorlarini ko‘radi va yozadi.'
            : 'Baza maktablarni ajratmayapti — faqat bitta maktab ishlaydi, boshqasini faollashtirib bo‘lmaydi. Saytni qayta ishga tushiring (migratsiya 0044), docs/MULTI_SCHOOL.md.'}
        </div>
      )}
      <section className="card enter enter-1 stack">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className="search-field" style={{ flex: '1 1 240px' }}>
            <Search size={16} aria-hidden />
            <input
              className="input"
              type="search"
              placeholder="Nomi, kodi, hududi yoki direktori…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Maktab qidirish"
              data-testid="schools-search"
            />
          </label>
          <div className="seg" role="group" aria-label="Holat bo‘yicha">
            <button type="button" aria-pressed={!status && !expiring} onClick={() => setStatus('')}>
              Hammasi
            </button>
            {['active', 'approved', 'suspended', 'archived'].map((k) => (
              <button type="button" key={k} aria-pressed={status === k} onClick={() => setStatus(k)}>
                {SCHOOL_STATUS[k][0]}
              </button>
            ))}
          </div>
        </div>
        {expiring && (
          <p className="small">
            Obunasi tugayotgan yoki tugagan maktablar.{' '}
            <button type="button" className="link-button" onClick={() => setStatus('')}>
              Filtrni olib tashlash
            </button>
          </p>
        )}
        <Async q={q}>
          {(all) => {
            const items = filter(all);
            return items.length === 0 ? (
              <Empty icon={<Building2 size={26} />} title={all.length ? 'Mos maktab topilmadi' : 'Maktab yo‘q'} />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive" data-testid="schools-table">
                  <thead>
                    <tr>
                      <th>Maktab</th>
                      <th>Holat</th>
                      <th>Direktor</th>
                      <th>Faol hisoblar</th>
                      <th>Obuna</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => (
                      <tr key={s.id} data-school={s.code}>
                        <td data-label="Maktab">
                          {/* One block: on a phone the cell's lines stack instead of squeezing side by side. */}
                          <div className="school-cell">
                            <div>
                              <Link to={`/app/schools/${s.id}`} className="strong-link">
                                {s.name}
                              </Link>{' '}
                              <code className="tiny">{s.code}</code> {s.isDefault && <span className="badge badge-blue">Asosiy maktab</span>}
                            </div>
                            {(s.region || s.district) && <div className="tiny muted">{[s.region, s.district].filter(Boolean).join(', ')}</div>}
                            <div className="tiny muted">Oxirgi faollik: {s.lastActivityAt ? fmtDateTime(s.lastActivityAt) : '—'}</div>
                          </div>
                        </td>
                        <td data-label="Holat">
                          <Badge map={SCHOOL_STATUS} s={s.status} />
                          {s.statusReason && <div className="tiny muted">Sabab: {s.statusReason}</div>}
                        </td>
                        <td data-label="Direktor" className="small">
                          {s.director ? (
                            <>
                              {s.director.fullName}
                              <div className="tiny muted">{s.director.login}</div>
                            </>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td data-label="Faol hisoblar" className="small">
                          O‘quvchi {num(s.people.student)} · O‘qituvchi {num(s.people.teacher)} · Ota-ona {num(s.people.parent)} · ADMIN {num(s.people.admin)}
                        </td>
                        <td data-label="Obuna" className="small">
                          {s.subscription ? (
                            <span
                              className={`badge ${s.subscription.state === 'active' ? 'badge-green' : s.subscription.state === 'expiring' ? 'badge-gold' : s.subscription.state === 'future' ? 'badge-blue' : 'badge-red'}`}
                            >
                              {s.subscription.planLabel} · {s.subscription.daysLeft > 0 ? `${s.subscription.daysLeft} kun` : 'tugagan'}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                            {s.status === 'approved' && (
                              <>
                                <Button size="sm" variant="gold" icon={<PlayCircle size={15} />} disabled={!isolated(isolation)} onClick={() => setAction({ kind: 'activate', school: s })}>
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
                            <Button size="sm" variant="ghost" onClick={() => navigate(`/app/schools/${s.id}`)} aria-label={`${s.name} — batafsil`}>
                              Batafsil
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </Async>
      </section>
      {action?.kind === 'new' && <NewSchool schools={q.data ?? []} isolation={isolation} onClose={() => setAction(null)} />}
      {action?.kind === 'activate' && <ActivateSchool school={action.school} schools={q.data ?? []} onClose={() => setAction(null)} />}
      {action && action.kind !== 'activate' && action.kind !== 'new' && <SchoolDecision kind={action.kind} school={action.school} onClose={() => setAction(null)} />}
    </>
  );
}

/** What a new school can take from an existing one (services/school-template.ts) — setup only, never people. */
const COPY_PARTS = [
  ['subjects', 'Fanlar ro‘yxati'],
  ['bells', 'Qo‘ng‘iroq jadvali (ikkala smena)'],
  ['settings', 'Sozlamalar: test vaqti, yozuvlar muddati, login ko‘rinishi, tillar, hudud soatlari'],
  ['ai', 'Ziyo AI qoidalari: kim so‘ray oladi, kunlik limit'],
  ['classes', 'Sinflar ro‘yxati (nomi, sinf, smena — o‘quvchilarsiz)'],
];
const DEFAULT_PARTS = ['subjects', 'bells', 'settings', 'ai'];
const DEFAULT_SCHOOL_ID = '00000000-0000-4000-8000-000000000028';

export function CopyChoice({ value, onChange, schools, exclude }) {
  const sources = schools.filter((s) => s.status === 'active' && s.id !== exclude);
  const toggle = (part) => onChange({ ...value, parts: value.parts.includes(part) ? value.parts.filter((p) => p !== part) : [...value.parts, part] });
  return (
    <fieldset className="card card-muted stack" style={{ gap: 6, margin: 0 }} data-testid="copy-choice">
      <legend className="small" style={{ fontWeight: 700 }}>
        <Copy size={14} aria-hidden /> Shu maktab sozlamalaridan nusxa
      </legend>
      {sources.length > 1 && (
        <Field label="Qaysi maktabdan" htmlFor="cp-from">
          <select id="cp-from" className="input" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })}>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {sources.length === 1 && <p className="small muted">Manba: «{sources[0].name}»</p>}
      {COPY_PARTS.map(([part, label]) => (
        <label key={part} className="check small">
          <input type="checkbox" checked={value.parts.includes(part)} onChange={() => toggle(part)} data-part={part} /> {label}
        </label>
      ))}
      <p className="tiny muted">
        Faqat sozlamalar ko‘chiriladi. O‘quvchi, o‘qituvchi, ota-ona, baho va boshqa shaxsiy ma’lumotlar, to‘lov kartasi, logotip va maktabning o‘z matnlari ko‘chirilmaydi. Mavjud narsa ustidan
        yozilmaydi — faqat qo‘shiladi.
      </p>
    </fieldset>
  );
}

const copySummary = (c) =>
  c
    ? [
        c.subjects ? `${c.subjects} ta fan` : null,
        c.bells ? `${c.bells} ta dars vaqti` : null,
        c.classes ? `${c.classes} ta sinf` : null,
        c.settings ? 'sozlamalar' : null,
        c.ai ? 'Ziyo AI qoidalari' : null,
      ].filter(Boolean)
    : [];

/** After creating/preparing: what was copied, and the first administrator's login — the password shown once. */
export function PrepareResult({ result, onClose }) {
  const toast = useToast();
  const got = copySummary(result.copied);
  const admin = result.admin;
  return (
    <Modal
      title={`«${result.school.name}» tayyor`}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          {admin ? 'Saqladim, yopish' : 'Yopish'}
        </Button>
      }
    >
      <div data-testid="prepare-result" className="stack" style={{ gap: 10 }}>
        <p className="small">
          Holati: <Badge map={SCHOOL_STATUS} s={result.school.status} />
        </p>
        {result.copied && (
          <p className="small">
            «{result.copied.from.name}» dan nusxalandi: {got.length ? got.join(', ') : 'yangi narsa yo‘q (hammasi allaqachon bor edi)'}.
          </p>
        )}
        {result.copied?.skipped?.length > 0 && (
          <ul className="plain-list tiny muted">
            {result.copied.skipped.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        )}
        {admin ? (
          <>
            <p className="small">Birinchi ma’muriyat (ADMIN) hisobi yaratildi:</p>
            <dl className="dl-grid">
              <dt>Login</dt>
              <dd>
                <code>{admin.login}</code>
              </dd>
              <dt>Vaqtinchalik parol</dt>
              <dd>
                <div className="code-box" data-testid="temp-password">
                  {admin.temporaryPassword}
                </div>
              </dd>
            </dl>
            <Button
              icon={<Copy size={16} />}
              onClick={() =>
                navigator.clipboard?.writeText(`Login: ${admin.login}\nVaqtinchalik parol: ${admin.temporaryPassword}`).then(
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
          </>
        ) : (
          result.school.status === 'approved' && <p className="small muted">Maktab hali faollashtirilmagan — «Maktablar» ro‘yxatida «Faollashtirish» bilan birinchi ma’muriyat hisobini yarating.</p>
        )}
      </div>
    </Modal>
  );
}

/** «Maktab qo‘shish»: a school added directly (a call, a meeting), set up like an existing one, activated at once if asked. */
function NewSchool({ schools, isolation, onClose }) {
  const [f, setF] = useState({ name: '', schoolNumber: '', countryCode: 'UZ', region: '', district: '', address: '', contactName: '', contactPhone: '', contactEmail: '' });
  const [copy, setCopy] = useState({ from: DEFAULT_SCHOOL_ID, parts: DEFAULT_PARTS });
  const [now, setNow] = useState(isolated(isolation));
  const [admin, setAdmin] = useState({ adminFullName: '', adminLogin: '' });
  const [done, setDone] = useState(null);
  const refresh = useSchoolsRefresh();
  const toast = useToast();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const create = useMutation({
    mutationFn: () =>
      api.post('/api/platform/schools', {
        name: f.name.trim(),
        schoolNumber: f.schoolNumber.trim() || null,
        country: COUNTRY_BY_CODE.get(f.countryCode)?.uz ?? null,
        region: f.region.trim(),
        district: f.district.trim() || null,
        address: f.address.trim() || null,
        contactName: f.contactName.trim() || null,
        contactPhone: f.contactPhone.trim() || null,
        contactEmail: f.contactEmail.trim() || null,
        copyFrom: copy.from,
        parts: isolated(isolation) ? copy.parts : [],
        activate: now ? { adminFullName: (admin.adminFullName || f.contactName).trim(), adminLogin: admin.adminLogin.trim() || null } : null,
      }),
    onSuccess: (d) => {
      refresh();
      setDone(d);
    },
    onError: (e) => {
      refresh();
      toast(errorText(e), 'error');
    },
  });
  if (done) return <PrepareResult result={done} onClose={onClose} />;
  const adminName = (admin.adminFullName || f.contactName).trim();
  const valid = f.name.trim().length >= 3 && f.region.trim().length >= 2 && (!now || adminName.length >= 3);
  return (
    <Modal
      wide
      title="Maktab qo‘shish"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" icon={<Plus size={16} />} disabled={!valid} loading={create.isPending} onClick={() => create.mutate()} data-testid="school-create">
            {now ? 'Qo‘shish va faollashtirish' : 'Qo‘shish'}
          </Button>
        </>
      }
    >
      <div className="form-grid cols-2">
        <Field label="Maktab nomi" htmlFor="ns-name">
          <input id="ns-name" className="input" maxLength={200} value={f.name} onChange={set('name')} placeholder="Masalan: 15-umumiy o‘rta ta’lim maktabi" />
        </Field>
        <Field label="Maktab raqami (ixtiyoriy)" htmlFor="ns-number">
          <input id="ns-number" className="input" maxLength={20} value={f.schoolNumber} onChange={set('schoolNumber')} placeholder="28" />
        </Field>
        <Field label="Davlat" htmlFor="ns-country">
          <CountryPicker id="ns-country" value={f.countryCode} onChange={(code) => setF({ ...f, countryCode: code })} />
        </Field>
        <Field label="Viloyat yoki shahar" htmlFor="ns-region">
          <input id="ns-region" className="input" maxLength={100} value={f.region} onChange={set('region')} />
        </Field>
        <Field label="Tuman (ixtiyoriy)" htmlFor="ns-district">
          <input id="ns-district" className="input" maxLength={100} value={f.district} onChange={set('district')} />
        </Field>
        <Field label="Manzil (ixtiyoriy)" htmlFor="ns-address">
          <input id="ns-address" className="input" maxLength={300} value={f.address} onChange={set('address')} />
        </Field>
        <Field label="Mas’ul shaxs (ixtiyoriy)" htmlFor="ns-contact">
          <input id="ns-contact" className="input" maxLength={120} value={f.contactName} onChange={set('contactName')} />
        </Field>
        <Field label="Telefon (ixtiyoriy)" htmlFor="ns-phone">
          <input id="ns-phone" className="input" maxLength={30} inputMode="tel" value={f.contactPhone} onChange={set('contactPhone')} placeholder="+998 90 123 45 67" />
        </Field>
      </div>
      {isolated(isolation) ? (
        <CopyChoice value={copy} onChange={setCopy} schools={schools} />
      ) : (
        <div className="alert alert-gold small">Baza maktablarni ajrata olmaydi (bitta maktab rejimi) — sozlamalarni nusxalash va faollashtirish yopiq. docs/MULTI_SCHOOL.md</div>
      )}
      {isolated(isolation) && (
        <label className="check small">
          <input type="checkbox" checked={now} onChange={(e) => setNow(e.target.checked)} data-testid="activate-now" /> Darhol faollashtirish — birinchi ma’muriyat (ADMIN) hisobini yaratish
        </label>
      )}
      {now && (
        <div className="form-grid cols-2">
          <Field label="Ma’muriyat vakilining familiyasi va ismi" htmlFor="ns-admin">
            <input
              id="ns-admin"
              className="input"
              maxLength={120}
              value={admin.adminFullName}
              placeholder={f.contactName || 'Familiya Ism'}
              onChange={(e) => setAdmin({ ...admin, adminFullName: e.target.value })}
            />
          </Field>
          <Field label="Login (ixtiyoriy)" hint="Bo‘sh qolsa, ismdan avtomatik. Login butun platformada yagona." htmlFor="ns-login">
            <input id="ns-login" className="input" maxLength={40} autoComplete="off" value={admin.adminLogin} onChange={(e) => setAdmin({ ...admin, adminLogin: e.target.value })} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

/** A school created from an approved application: copy the setup and (optionally) activate it right away. */
export function PrepareSchool({ schoolId, onClose }) {
  const schools = useQuery({ queryKey: ['platform-schools'], queryFn: () => api.get('/api/platform/schools').then((r) => r.items) });
  const school = schools.data?.find((s) => s.id === schoolId);
  if (!school) return null;
  return <ActivateSchool school={school} schools={schools.data} onClose={onClose} />;
}

export function useSchoolsRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['platform-schools'] });
    void qc.invalidateQueries({ queryKey: ['platform-overview'] });
  };
}

/**
 * Activation: the school's setup copied from an existing school (the owner's choice), then either a one-time
 * invite for its director (recommended — they choose their own password; the school activates when they
 * accept) or the first administrator with a temporary password shown once and never again.
 */
export function ActivateSchool({ school, schools = [], onClose }) {
  const [mode, setMode] = useState('invite');
  const [f, setF] = useState({ adminFullName: school.contactName ?? '', adminLogin: '' });
  const [inv, setInv] = useState({ fullName: school.contactName ?? '', phone: school.contactPhone ?? '', days: 7, showToApplicant: Boolean(school.applicationId) });
  const [copy, setCopy] = useState({ from: DEFAULT_SCHOOL_ID, parts: DEFAULT_PARTS });
  const [done, setDone] = useState(null);
  const [invite, setInvite] = useState(null);
  const refresh = useSchoolsRefresh();
  const toast = useToast();
  const activate = useMutation({
    mutationFn: () =>
      api.post(`/api/platform/schools/${school.id}/prepare`, {
        copyFrom: copy.from,
        parts: copy.parts,
        activate: { adminFullName: f.adminFullName.trim(), adminLogin: f.adminLogin.trim() || null },
      }),
    onSuccess: (d) => {
      refresh();
      setDone(d);
    },
    onError: (e) => {
      refresh();
      toast(errorText(e), 'error');
    },
  });
  const makeInvite = useMutation({
    mutationFn: async () => {
      if (copy.parts.length && school.status === 'approved') await api.post(`/api/platform/schools/${school.id}/prepare`, { copyFrom: copy.from, parts: copy.parts });
      return api.post(`/api/platform/schools/${school.id}/invites`, {
        fullName: inv.fullName.trim(),
        phone: inv.phone.trim() || null,
        days: Number(inv.days) || 7,
        showToApplicant: inv.showToApplicant,
      });
    },
    onSuccess: (d) => {
      refresh();
      setInvite(d);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (done) return <PrepareResult result={done} onClose={onClose} />;
  if (invite) return <InviteResult invite={invite} schoolName={school.name} onClose={onClose} />;
  const valid = mode === 'invite' ? inv.fullName.trim().length >= 3 : f.adminFullName.trim().length >= 3;
  return (
    <Modal
      title={`Faollashtirish: ${school.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          {mode === 'invite' ? (
            <Button variant="primary" icon={<Link2 size={16} />} disabled={!valid} loading={makeInvite.isPending} onClick={() => makeInvite.mutate()} data-testid="school-invite-create">
              Taklif havolasini yaratish
            </Button>
          ) : (
            <Button variant="primary" icon={<PlayCircle size={16} />} disabled={!valid} loading={activate.isPending} onClick={() => activate.mutate()} data-testid="school-activate">
              Faollashtirish
            </Button>
          )}
        </>
      }
    >
      <div className="seg" role="group" aria-label="Faollashtirish usuli">
        <button type="button" aria-pressed={mode === 'invite'} onClick={() => setMode('invite')} data-testid="mode-invite">
          Direktorga taklif havolasi (tavsiya)
        </button>
        <button type="button" aria-pressed={mode === 'password'} onClick={() => setMode('password')} data-testid="mode-password">
          Vaqtinchalik parol bilan hozir
        </button>
      </div>
      {schools.length > 0 && <CopyChoice value={copy} onChange={setCopy} schools={schools} exclude={school.id} />}
      {mode === 'invite' ? (
        <>
          <p className="small muted">
            Direktor bir martalik havola orqali o‘z login va parolini o‘rnatadi — parolni hech kim ko‘rmaydi va uzatmaydi. U taklifni qabul qilganda maktab faollashadi va u maktab direktori bo‘ladi.
          </p>
          <div className="form-grid cols-2">
            <Field label="Direktorning familiyasi va ismi" htmlFor="iv-name">
              <input id="iv-name" className="input" maxLength={120} value={inv.fullName} onChange={(e) => setInv({ ...inv, fullName: e.target.value })} />
            </Field>
            <Field label="Telefon (ixtiyoriy)" htmlFor="iv-phone">
              <input id="iv-phone" className="input" maxLength={30} inputMode="tel" value={inv.phone} onChange={(e) => setInv({ ...inv, phone: e.target.value })} placeholder="+998 90 123 45 67" />
            </Field>
            <Field label="Amal qilish muddati (kun)" htmlFor="iv-days">
              <input id="iv-days" className="input" type="number" min={1} max={30} value={inv.days} onChange={(e) => setInv({ ...inv, days: e.target.value })} />
            </Field>
          </div>
          {school.applicationId && (
            <label className="check small">
              <input type="checkbox" checked={inv.showToApplicant} onChange={(e) => setInv({ ...inv, showToApplicant: e.target.checked })} /> Havolani ariza beruvchining kuzatish sahifasida ham
              ko‘rsatish
            </label>
          )}
        </>
      ) : (
        <>
          <p className="small muted">Maktab hozir ishga tushadi va uning birinchi ma’muriyat (ADMIN) hisobi vaqtinchalik parol bilan yaratiladi. Parolni vakilga shaxsan berasiz.</p>
          <Field label="Ma’muriyat vakilining familiyasi va ismi" htmlFor="sa-name">
            <input id="sa-name" className="input" maxLength={120} value={f.adminFullName} onChange={(e) => setF({ ...f, adminFullName: e.target.value })} />
          </Field>
          <Field label="Login (ixtiyoriy)" hint="Bo‘sh qolsa, ismdan avtomatik («familiya.ism»). Login butun platformada yagona." htmlFor="sa-login">
            <input id="sa-login" className="input" maxLength={40} autoComplete="off" value={f.adminLogin} onChange={(e) => setF({ ...f, adminLogin: e.target.value })} />
          </Field>
        </>
      )}
    </Modal>
  );
}

/** The invite link, shown once: copy it or share it (Telegram, SMS) — the platform sends nothing itself. */
export function InviteResult({ invite, schoolName, onClose }) {
  const toast = useToast();
  const url = `${window.location.origin}${invite.path}`;
  const text = `Assalomu alaykum, ${invite.fullName}! «${schoolName}» maktabining 28-Global Maktab platformasidagi direktor hisobini ochish uchun havola (bir martalik, ${new Date(invite.expiresAt).toLocaleDateString('uz-UZ')} gacha): ${url}`;
  return (
    <Modal
      title="Taklif havolasi tayyor"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          Yopish
        </Button>
      }
    >
      <div className="stack" style={{ gap: 10 }} data-testid="invite-result">
        <p className="small">
          <strong>{invite.fullName}</strong> uchun bir martalik havola. U havolani ochib, o‘z login va parolini o‘rnatadi; maktab shundan keyin faollashadi.
        </p>
        <div className="sd-link" data-testid="invite-link">
          {url}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <Button
            icon={<Copy size={16} />}
            onClick={() =>
              navigator.clipboard?.writeText(url).then(
                () => toast('Havoladan nusxa olindi'),
                () => toast('Nusxa olib bo‘lmadi — qo‘lda belgilang', 'error'),
              )
            }
          >
            Nusxa olish
          </Button>
          <a className="btn btn-ghost" href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
            <Send size={16} aria-hidden /> Telegram orqali
          </a>
          {invite.phone && (
            <a className="btn btn-ghost" href={`sms:+${invite.phone.replace(/\D/g, '')}?body=${encodeURIComponent(text)}`}>
              SMS orqali
            </a>
          )}
        </div>
        {invite.shownToApplicant && <p className="tiny muted">Havola ariza beruvchining kuzatish sahifasida ham ko‘rinadi.</p>}
        <div className="alert alert-gold small">Havola faqat hozir to‘liq ko‘rsatiladi (bazada uning xeshi saqlanadi). Yo‘qolsa — maktab sahifasida yangisini yarating va eskisini bekor qiling.</div>
      </div>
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
  archive: {
    title: 'Arxivlash',
    button: 'Arxivlash',
    variant: 'danger',
    needsReason: true,
    needsCode: true,
    text: 'Xavfli amal. Maktab platformada yopiladi: foydalanuvchilari chiqariladi va kira olmaydi, ochiq takliflar bekor qilinadi. Hech qanday ma’lumot o‘chirilmaydi (saqlash siyosati) — keyin arxivdan qaytarish mumkin.',
    done: 'Maktab arxivlandi — ma’lumotlar saqlandi',
  },
  unarchive: {
    title: 'Arxivdan qaytarish',
    button: 'Qaytarish',
    variant: 'primary',
    needsReason: false,
    text: 'Maktab arxivdan chiqadi: avval ishlagan bo‘lsa «To‘xtatilgan», aks holda «Faollashtirilmagan» holatiga.',
    done: 'Maktab arxivdan qaytarildi',
  },
};

export function SchoolDecision({ kind, school, onClose }) {
  const d = DECISION[kind];
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const refresh = useSchoolsRefresh();
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/api/platform/schools/${school.id}/${kind}`, { ...(d.needsReason ? { reason: reason.trim() } : {}), ...(d.needsCode ? { confirmCode: code.trim() } : {}) }),
    onSuccess: () => {
      refresh();
      void qc.invalidateQueries({ queryKey: ['school-detail', school.id] });
      void qc.invalidateQueries({ queryKey: ['control-center'] });
      toast(d.done);
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const ready = (!d.needsReason || reason.trim().length >= 3) && (!d.needsCode || code.trim().toUpperCase() === school.code);
  return (
    <Modal
      title={`${d.title}: ${school.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant={d.variant} disabled={!ready} loading={m.isPending} onClick={() => m.mutate()} data-testid={`decision-${kind}`}>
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
      {d.needsCode && (
        <Field label={`Tasdiqlash uchun maktab kodini yozing: ${school.code}`} htmlFor="sd-code">
          <input id="sd-code" className="input" autoComplete="off" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} data-testid="decision-code" />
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
      <ChatSecurityCenter />
      <PupilFolders />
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
