import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock3,
  CreditCard,
  Crown,
  Database,
  FileWarning,
  GraduationCap,
  HardDriveDownload,
  Inbox,
  Plus,
  Radio,
  Server,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  UserCog,
  Users,
  UserRoundCheck,
  XCircle,
} from 'lucide-react';
import { AreaChart, BarChart, Donut, Ring, Sparkline } from '../../components/charts';
import { SystemCore } from '../../components/SystemCore';
import { Async, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { OnlineCard } from '../../components/OnlineNow';
import '../../styles/control.css';

const num = (n) => Number(n ?? 0).toLocaleString('uz-UZ');

/** Counts up to the value once (no animation under reduced motion). */
function CountUp({ value }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = Number(value) || 0;
    if (reduce || target === from.current) {
      setShown(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now) => {
      const k = Math.min(1, (now - start) / 650);
      const eased = 1 - (1 - k) ** 3;
      setShown(Math.round(a + (target - a) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{num(shown)}</>;
}

export function ago(iso) {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'hozirgina';
  if (s < 3600) return `${Math.floor(s / 60)} daqiqa oldin`;
  if (s < 86400) return `${Math.floor(s / 3600)} soat oldin`;
  return `${Math.floor(s / 86400)} kun oldin`;
}

const TONE = { ok: 'ok', info: 'info', warning: 'warn', danger: 'bad' };

function Tile({ icon, label, value, sub, to, tone, spark, sparkColor, testId, index = 0 }) {
  const body = (
    <>
      <span className="cc-tile-icon" aria-hidden>
        {icon}
      </span>
      <span className="cc-tile-label">{label}</span>
      <span className="cc-tile-value">{typeof value === 'number' ? <CountUp value={value} /> : value}</span>
      {sub && <span className="cc-tile-sub">{sub}</span>}
      {spark && <Sparkline values={spark} color={sparkColor} />}
    </>
  );
  const cls = `cc-tile glass-card${tone ? ` tone-${tone}` : ''}`;
  return to ? (
    <Link to={to} className={cls} data-testid={testId} style={{ '--i': index }}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-testid={testId} style={{ '--i': index }}>
      {body}
    </div>
  );
}

const STATUS_PARTS = [
  ['active', 'Faol', 'var(--cc-cyan)'],
  ['approved', 'Faollashtirilmagan', 'var(--cc-violet)'],
  ['suspended', 'To‘xtatilgan', 'var(--cc-amber)'],
  ['archived', 'Arxivlangan', 'var(--cc-gray)'],
  ['rejected', 'Rad etilgan', 'var(--cc-red)'],
];

const ACTOR_UZ = { super_admin: 'Platforma egasi', admin: 'Ma’muriyat', applicant: 'Ariza beruvchi', system: 'Tizim' };

function Activity_({ items }) {
  if (!items.length) return <p className="muted small">Hali voqea yo‘q.</p>;
  return (
    <ol className="cc-feed" data-testid="cc-activity">
      {items.map((a) => (
        <li key={a.id} data-action={a.action}>
          <span className={`cc-feed-dot a-${a.action.split('.')[0].replace('_', '-')}`} aria-hidden />
          <div>
            <p>
              <strong>{a.label}</strong>
              {a.school ? ` — ${a.school}` : ''}
              {a.number ? ` (№${a.number})` : ''}
            </p>
            <span className="tiny muted">
              {ACTOR_UZ[a.actor] ?? a.actor} · <time dateTime={a.at}>{ago(a.at)}</time>
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function SystemLog({ log }) {
  const failing = log.jobs.filter((j) => j.failing);
  return (
    <div className="cc-log" data-testid="cc-log">
      {failing.map((j) => (
        <div key={j.name} className="cc-log-row bad">
          <span className="cc-log-src">fon ishi</span>
          <span className="cc-log-msg">
            {j.name}: {j.lastError}
          </span>
          <time dateTime={j.lastErrorAt}>{ago(j.lastErrorAt)}</time>
        </div>
      ))}
      {log.errors.length === 0 && failing.length === 0 && (
        <p className="muted small row" style={{ gap: 6 }}>
          <CheckCircle2 size={16} aria-hidden /> Jurnal toza: xato yozilmagan.
        </p>
      )}
      {log.errors.map((e) => (
        <div key={e.id} className={`cc-log-row ${e.resolved ? 'done' : 'bad'}`}>
          <span className="cc-log-src">{e.source === 'web' ? 'sayt' : e.source === 'mobile' ? 'ilova' : e.source === 'bot' ? 'bot' : 'server'}</span>
          <span className="cc-log-msg">
            {e.path ? <code>{e.path}</code> : null} {e.message}
            {e.count > 1 ? <b> ×{e.count}</b> : null}
          </span>
          <time dateTime={e.lastAt}>{e.resolved ? 'hal qilingan' : ago(e.lastAt)}</time>
        </div>
      ))}
    </div>
  );
}

function HeroSkeleton() {
  return (
    <section className="cc-hero glass-card">
      <div className="stack" style={{ flex: 1 }}>
        <Skeleton h={14} w={180} />
        <Skeleton h={40} w="70%" />
        <Skeleton h={16} w="85%" />
        <div className="row" style={{ gap: 8 }}>
          <Skeleton h={38} w={140} />
          <Skeleton h={38} w={120} />
          <Skeleton h={38} w={150} />
        </div>
      </div>
      <Skeleton h={220} w={220} style={{ borderRadius: '50%' }} />
    </section>
  );
}

export function ControlCenter() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['control-center'], queryFn: () => api.get('/api/platform/control-center'), refetchInterval: 30_000 });
  const doctor = useQuery({ queryKey: ['doctor'], queryFn: () => api.get('/api/platform/doctor'), refetchInterval: 60_000 });
  // The same cache entry as «Maktablar» (Platform.jsx): the list itself, not `{ items }` — a different shape under one key
  // broke that page («e.filter is not a function») when it was opened after the Control Center.
  const schools = useQuery({ queryKey: ['platform-schools'], queryFn: () => api.get('/api/platform/schools').then((r) => r.items), staleTime: 60_000 });
  const nodes = useMemo(() => (Array.isArray(schools.data) ? schools.data : []).map((s) => ({ status: s.status })), [schools.data]);
  const first = (user?.fullName ?? '').split(' ')[1] ?? user?.fullName ?? '';
  const d = q.data;
  const dg = doctor.data;
  const area = (a) => dg?.areas?.find((x) => x.area === a)?.status ?? 'ok';

  return (
    <div className="cc" data-testid="control-center">
      {!d ? (
        <HeroSkeleton />
      ) : (
        <section className="cc-hero glass-card enter enter-1">
          <div className="cc-hero-text">
            <span className="cc-eyebrow">
              <Sparkles size={14} aria-hidden /> 28-Global Maktab · SUPER_ADMIN
            </span>
            <h1>Global boshqaruv markazi</h1>
            <p>{first ? `Salom, ${first}. ` : ''}Barcha maktablar, arizalar va tizim holati — bazadagi haqiqiy ma’lumotlar bo‘yicha, har 30 soniyada yangilanadi.</p>
            <div className="cc-actions">
              <Link className="btn btn-primary" to="/app/schools?new=1" data-testid="qa-new-school">
                <Plus size={16} aria-hidden /> Maktab qo‘shish
              </Link>
              <Link className="btn" to="/app/applications" data-testid="qa-applications">
                <Inbox size={16} aria-hidden /> Arizalar
                {d.kpis.applications.pending + d.kpis.applications.under_review + d.kpis.applications.needs_info > 0 && (
                  <span className="cc-badge">{d.kpis.applications.pending + d.kpis.applications.under_review + d.kpis.applications.needs_info}</span>
                )}
              </Link>
              <Link className="btn" to="/app/platform-ai" data-testid="qa-doctor">
                <Stethoscope size={16} aria-hidden /> AI System Doctor
              </Link>
              <Link className="btn btn-ghost" to="/app/health">
                <HardDriveDownload size={16} aria-hidden /> Zaxira va xizmatlar
              </Link>
            </div>
            <ul className="cc-chips" aria-label="Tizim holati">
              <li data-tone={TONE[area('server')]}>
                <Server size={14} aria-hidden /> Server: {Math.round(d.live.server.uptimeSec / 3600)} soat · {d.live.server.memoryMb.rss} MB
              </li>
              <li data-tone={d.live.database.ok ? TONE[area('database')] : 'bad'}>
                <Database size={14} aria-hidden /> Baza: {d.live.database.ok ? `${d.live.database.latencyMs} ms` : 'javob yo‘q'}
              </li>
              <li data-tone={TONE[area('api')]}>
                <Activity size={14} aria-hidden /> API p95: {Math.round(d.live.requests.p95)} ms · {d.live.requests.perMinute}/daq
              </li>
              <li data-tone="info">
                <Radio size={14} aria-hidden /> Onlayn: {num(d.live.online)}
              </li>
            </ul>
          </div>
          <div className="cc-hero-core">
            <SystemCore score={dg?.score ?? 100} schools={nodes} perMinute={d.live.requests.perMinute} />
            <Link to="/app/platform-ai" className="cc-hero-ring" aria-label="AI System Health — batafsil">
              <Ring value={dg?.score ?? 0} label="Salomatlik" tone={dg ? (dg.score >= 85 ? 'ok' : dg.score >= 60 ? 'warn' : 'bad') : 'info'} testId="health-ring" />
              <span className="tiny">{dg ? dg.grade : 'Tekshirilmoqda…'}</span>
            </Link>
          </div>
        </section>
      )}

      <Async
        q={q}
        skeleton={
          <div className="cc-kpis">
            {Array.from({ length: 14 }, (_, i) => (
              <Skeleton key={i} h={118} />
            ))}
          </div>
        }
      >
        {(x) => {
          const k = x.kpis;
          const waiting = k.applications.pending + k.applications.under_review + k.applications.needs_info;
          const s = x.series;
          return (
            <>
              <section className="cc-kpis" aria-label="Asosiy ko‘rsatkichlar" data-testid="cc-kpis">
                <Tile
                  index={0}
                  icon={<Building2 size={18} />}
                  label="Jami maktablar"
                  value={k.schools.total}
                  sub={`${num(k.schools.approved)} ta faollashtirilmagan`}
                  to="/app/schools"
                  testId="kpi-schools"
                />
                <Tile
                  index={1}
                  icon={<CheckCircle2 size={18} />}
                  label="Faol maktablar"
                  value={k.schools.active}
                  sub={`${num(k.schools.suspended)} ta to‘xtatilgan`}
                  to="/app/schools?status=active"
                  tone="ok"
                  testId="kpi-active"
                />
                <Tile
                  index={2}
                  icon={<Inbox size={18} />}
                  label="Kutilayotgan arizalar"
                  value={waiting}
                  sub={`${num(k.applications.needs_info)} tasi javob kutmoqda`}
                  to="/app/applications"
                  tone={waiting ? 'warn' : undefined}
                  spark={s.applications}
                  sparkColor="var(--cc-violet)"
                  testId="kpi-waiting"
                />
                <Tile index={3} icon={<XCircle size={18} />} label="Rad etilgan arizalar" value={k.applications.rejected} to="/app/applications?status=rejected" testId="kpi-rejected" />
                <Tile index={4} icon={<UserRoundCheck size={18} />} label="Jami direktorlar" value={k.people.directors} sub={`${num(k.people.admins)} ta ADMIN hisobi`} testId="kpi-directors" />
                <Tile index={5} icon={<UserCog size={18} />} label="Jami o‘qituvchilar" value={k.people.teachers} testId="kpi-teachers" />
                <Tile index={6} icon={<GraduationCap size={18} />} label="Jami o‘quvchilar" value={k.people.students} spark={s.newUsers} sparkColor="var(--cc-cyan)" testId="kpi-students" />
                <Tile index={7} icon={<Users size={18} />} label="Jami ota-onalar" value={k.people.parents} testId="kpi-parents" />
                <Tile
                  index={8}
                  icon={<Crown size={18} />}
                  label="Faol Premium obunalar"
                  value={k.premium.active}
                  sub={`Maktab obunalari: ${num(k.schoolSubscriptions.active)}`}
                  to="/app/premium-manage"
                  testId="kpi-premium"
                />
                <Tile
                  index={9}
                  icon={<Clock3 size={18} />}
                  label="Muddati tugayotgan obunalar"
                  value={k.premium.expiring7d + k.schoolSubscriptions.expiring}
                  sub={`Premium (7 kun): ${num(k.premium.expiring7d)} · Maktab (14 kun): ${num(k.schoolSubscriptions.expiring)}`}
                  tone={k.premium.expiring7d + k.schoolSubscriptions.expiring ? 'warn' : undefined}
                  to="/app/schools?expiring=1"
                  testId="kpi-expiring"
                />
                <Tile
                  index={10}
                  icon={<Server size={18} />}
                  label="Server holati"
                  value={dg ? (dg.areas.find((a) => a.area === 'server')?.status === 'ok' ? 'Ishlayapti' : 'E’tibor kerak') : '…'}
                  sub={`Ishga tushganiga ${Math.round(x.live.server.uptimeSec / 60)} daqiqa · Node ${x.live.server.node}`}
                  tone={TONE[area('server')]}
                  to="/app/platform-ai"
                  testId="kpi-server"
                />
                <Tile
                  index={11}
                  icon={<Database size={18} />}
                  label="Database holati"
                  value={x.live.database.ok ? `${x.live.database.latencyMs} ms` : 'Javob yo‘q'}
                  sub={`Ulanishlar: ${x.live.database.pool.total} · kutayotgan: ${x.live.database.pool.waiting}`}
                  tone={x.live.database.ok ? TONE[area('database')] : 'bad'}
                  testId="kpi-database"
                />
                <Tile
                  index={12}
                  icon={<FileWarning size={18} />}
                  label="Oxirgi xatolar"
                  value={dg ? dg.counters.openErrors : x.log.errors.filter((e) => !e.resolved).length}
                  sub={dg ? `24 soatda yangi: ${num(dg.counters.newErrors24h)} · tuzatilgan: ${num(dg.counters.fixed)}` : 'ochiq xatolar'}
                  tone={(dg?.counters.openErrors ?? 0) > 0 ? 'warn' : 'ok'}
                  spark={s.newErrors}
                  sparkColor="var(--cc-red)"
                  to="/app/platform-ai"
                  testId="kpi-errors"
                />
                <Tile
                  index={13}
                  icon={<Activity size={18} />}
                  label="Platforma faolligi"
                  value={k.today.signIns}
                  sub={`Bugun kirishlar · ${num(k.today.people)} kishi · noto‘g‘ri: ${num(k.today.failed)}`}
                  spark={s.signIns}
                  sparkColor="var(--cc-blue)"
                  to="/app/sign-ins"
                  testId="kpi-activity"
                />
              </section>

              <section className="cc-row-2">
                <article className="cc-card glass-card">
                  <header>
                    <h2>Kirishlar — 14 kun</h2>
                    <Link to="/app/sign-ins" className="cc-more">
                      Batafsil <ArrowRight size={14} aria-hidden />
                    </Link>
                  </header>
                  <AreaChart
                    testId="chart-signins"
                    caption="Kunlik kirishlar"
                    labels={s.days}
                    series={[
                      { name: 'Muvaffaqiyatli', values: s.signIns, color: 'var(--cc-blue)' },
                      { name: 'Noto‘g‘ri urinish', values: s.failedSignIns, color: 'var(--cc-red)', dashed: true },
                    ]}
                  />
                </article>
                <article className="cc-card glass-card">
                  <header>
                    <h2>Maktablar holati</h2>
                    <Link to="/app/schools" className="cc-more">
                      Hammasi <ArrowRight size={14} aria-hidden />
                    </Link>
                  </header>
                  <Donut testId="chart-schools" label="Maktablar holati bo‘yicha" sub="maktab" parts={STATUS_PARTS.map(([key, label, color]) => ({ label, value: k.schools[key] ?? 0, color }))} />
                  <p className="tiny muted cc-note">
                    {k.isolation === 'single-school' ? 'Bitta maktab rejimi: baza maktablarni ajratmayapti.' : 'Har maktab ma’lumoti baza darajasida ajratilgan (Row Level Security).'}
                  </p>
                </article>
              </section>

              <section className="cc-row-3">
                <article className="cc-card glass-card">
                  <header>
                    <h2>Yangi hisoblar</h2>
                  </header>
                  <BarChart testId="chart-users" caption="Kunlik yangi hisoblar" labels={s.days} values={s.newUsers} color="var(--cc-cyan)" />
                </article>
                <article className="cc-card glass-card">
                  <header>
                    <h2>Maktab arizalari</h2>
                  </header>
                  <BarChart testId="chart-applications" caption="Kunlik arizalar" labels={s.days} values={s.applications} color="var(--cc-violet)" />
                </article>
                <article className="cc-card glass-card">
                  <header>
                    <h2>Premium tushum (so‘m)</h2>
                  </header>
                  <BarChart testId="chart-payments" caption="Kunlik tasdiqlangan to‘lovlar, so‘m" labels={s.days} values={s.paymentsSom} color="var(--cc-green)" />
                </article>
              </section>

              {dg?.schools?.length > 0 && (
                <section className="cc-card glass-card" data-testid="cc-school-issues">
                  <header>
                    <h2 className="row" style={{ gap: 8 }}>
                      <ShieldAlert size={18} aria-hidden /> E’tibor kerak bo‘lgan maktablar
                    </h2>
                    <Link to="/app/platform-ai" className="cc-more">
                      AI tahlili <ArrowRight size={14} aria-hidden />
                    </Link>
                  </header>
                  <ul className="cc-issues">
                    {dg.schools.slice(0, 6).map((sc) => (
                      <li key={sc.id}>
                        <Link to={`/app/schools/${sc.id}`}>
                          <strong>{sc.name}</strong> <code>{sc.code}</code>
                        </Link>
                        <span data-tone={TONE[sc.problems[0].level]}>{sc.problems[0].text}</span>
                        {sc.problems.length > 1 && <span className="tiny muted">+{sc.problems.length - 1}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="cc-row-2 cc-bottom">
                <article className="cc-card glass-card">
                  <header>
                    <h2>Platforma faolligi</h2>
                  </header>
                  <Activity_ items={x.activity} />
                </article>
                <article className="cc-card glass-card">
                  <header>
                    <h2 className="row" style={{ gap: 8 }}>
                      <AlertTriangle size={18} aria-hidden /> Tizim jurnali
                    </h2>
                    <Link to="/app/platform-ai" className="cc-more">
                      Xatolar tarixi <ArrowRight size={14} aria-hidden />
                    </Link>
                  </header>
                  <SystemLog log={x.log} />
                </article>
              </section>
              <OnlineCard className="enter enter-2" />
              <p className="tiny muted cc-foot">
                <CreditCard size={12} aria-hidden /> Barcha raqamlar bazadan hozir o‘qildi ({new Date(x.at).toLocaleTimeString('uz-UZ', { timeZone: 'Asia/Tashkent' })}). Maktablarning ichki yozuvlari
                (baholar, xabarlar, joylashuv) bu yerda ko‘rinmaydi.
              </p>
            </>
          );
        }}
      </Async>
    </div>
  );
}
