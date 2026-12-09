import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Award,
  Bot,
  CheckCircle2,
  Circle,
  Cpu,
  Database,
  FileUp,
  GraduationCap,
  Inbox,
  Megaphone,
  School,
  Sparkles,
  Star,
  Users,
  BookOpen,
  NotebookPen,
  Paperclip,
  UserCog,
} from 'lucide-react';
import { Crest } from '../../components/Crest';
import { OnlineCard } from '../../components/OnlineNow';
import { Async, PageHeader, Skeleton } from '../../components/ui';
import { WelcomeHero } from '../../components/WelcomeHero';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, ROLE_LABEL } from '../../lib/format';

/** State of one role bot as reported by the separate bot process (bot/) through the database. */
function BotState({ b }) {
  if (!b.lastSeenAt) return <span className="badge">bot dasturi ishga tushmagan</span>;
  if (b.stale)
    return (
      <span className="badge badge-orange" title={`Oxirgi signal: ${fmtDateTime(b.lastSeenAt)}`}>
        bot dasturi javob bermayapti
      </span>
    );
  if (!b.configured) return <span className="badge">token kiritilmagan</span>;
  if (b.state === 'running') return <span className="badge badge-green">ishlayapti ({b.mode})</span>;
  if (b.state === 'error')
    return (
      <span className="stack" style={{ gap: 4 }}>
        <span className="badge badge-red">ishlamayapti</span>
        {b.error && <span className="tiny">{b.error}</span>}
      </span>
    );
  if (b.error === 'ulanmoqda…') return <span className="badge badge-orange">Telegram’ga ulanmoqda…</span>;
  return <span className="badge badge-orange">to‘xtagan</span>;
}

/** One AI provider in the status table: real state from answers and checks, never assumed. */
function AiState({ p }) {
  if (!p.configured) return <span className="badge">kalit yo‘q</span>;
  if (p.role === 'off') return <span className="badge">o‘chirilgan</span>;
  const okAt = p.lastOkAt ? new Date(p.lastOkAt).getTime() : 0;
  const errAt = p.lastErrorAt ? new Date(p.lastErrorAt).getTime() : 0;
  if (errAt > okAt)
    return (
      <span className="stack" style={{ gap: 4 }}>
        <span className="badge badge-red">xato</span>
        {p.lastErrorHint && <span className="tiny">{p.lastErrorHint}</span>}
      </span>
    );
  if (okAt) return <span className="badge badge-green">javob bermoqda · {fmtDateTime(p.lastOkAt)}</span>;
  return <span className="badge badge-orange">hali tekshirilmagan</span>;
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: () => api.get('/api/admin/stats') });
  const sys = useQuery({ queryKey: ['admin-system'], queryFn: () => api.get('/api/admin/system'), refetchInterval: 30_000 });

  return (
    <>
      <PageHeader eyebrow="Ma’muriyat" title="Bosh panel" subtitle="Maktab bo‘yicha haqiqiy ko‘rsatkichlar va tizim holati." />

      <WelcomeHero
        name={user?.fullName}
        text="Ma’lumotlarni Excel’dan import qiling, jadval, sertifikat va hisobotlarni shu yerdan boshqaring. Har bir muhim amal audit jurnaliga yoziladi."
        chips={
          stats.data
            ? [
                { icon: <GraduationCap size={15} />, text: `${stats.data.users.student} o‘quvchi` },
                { icon: <UserCog size={15} />, text: `${stats.data.users.teacher} o‘qituvchi` },
                { icon: <School size={15} />, text: `${stats.data.classes} sinf` },
              ]
            : []
        }
        actions={
          <>
            <Link to="/app/import" className="btn btn-gold btn-sm">
              <FileUp size={16} aria-hidden /> Excel’dan import
            </Link>
            <Link to="/app/announcements" className="btn btn-glass btn-sm">
              <Megaphone size={16} aria-hidden /> E’lon yozish
            </Link>
          </>
        }
        art={<Crest size={118} />}
      />

      <OnlineCard className="enter enter-1" />

      <Async
        q={stats}
        skeleton={
          <div className="stat-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} h={98} />
            ))}
          </div>
        }
      >
        {(s) => (
          <>
            <div className="stat-grid enter enter-2">
              <Stat icon={<GraduationCap size={16} />} label="O‘quvchilar" value={s.users.student} />
              <Stat icon={<Users size={16} />} label="Ota-onalar" value={s.users.parent} />
              <Stat icon={<UserCog size={16} />} label="O‘qituvchilar" value={s.users.teacher} />
              <Stat icon={<School size={16} />} label="Sinflar" value={s.classes} />
              <Stat icon={<BookOpen size={16} />} label="Fanlar" value={s.subjects} />
              <Stat icon={<Star size={16} />} label="Qo‘yilgan baholar" value={s.grades} />
              <Stat icon={<NotebookPen size={16} />} label="Uy vazifalari" value={s.homework} />
              <Stat icon={<Megaphone size={16} />} label="E’lonlar" value={s.announcements} />
              <Stat icon={<BookOpen size={16} />} label="Mavzular" value={s.topics} />
              <Stat icon={<Paperclip size={16} />} label="PDF materiallar" value={s.materials} />
              <Stat icon={<Inbox size={16} />} label="Tekshirilmagan javoblar" value={s.submissionsPending} />
              <Stat icon={<Award size={16} />} label="Tekshiruvdagi sertifikatlar" value={s.certificatesPending} to={s.certificatesPending ? '/app/certificates' : undefined} />
            </div>
            <Setup s={s} />
          </>
        )}
      </Async>

      <section className="card enter enter-3">
        <div className="card-head">
          <h2>Tizim holati</h2>
          <span className="tiny muted">har 30 soniyada yangilanadi</span>
        </div>
        <Async q={sys}>
          {(d) => (
            <div className="stack">
              <div className="row">
                <Database size={18} aria-hidden />
                <strong>Ma’lumotlar bazasi</strong>
                <span className={`badge ${d.database.ok ? 'badge-green' : 'badge-red'}`}>{d.database.ok ? `ishlayapti · ${d.database.latencyMs} ms` : 'ulanmagan'}</span>
              </div>
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Bot</th>
                      <th>Holat</th>
                      <th>Username</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.bots.map((b) => (
                      <tr key={b.role}>
                        <td data-label="Bot">
                          <span className="row" style={{ gap: 8 }}>
                            <Bot size={16} aria-hidden /> {ROLE_LABEL[b.role]} boti
                          </span>
                        </td>
                        <td data-label="Holat">
                          <BotState b={b} />
                        </td>
                        <td data-label="Username">{b.username ? `@${b.username}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="tiny muted">
                Telegram botlar saytdan alohida dastur bo‘lib ishlaydi va holatini shu yerga yuborib turadi. Bot tokenlari faqat bot dasturining sozlamalarida (<code>TELEGRAM_BOT_TOKEN</code> yoki{' '}
                <code>BOT_*_TOKEN</code>) saqlanadi — sayt va brauzer ularni hech qachon ko‘rmaydi.
              </p>
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>AI xizmati («Ziyo»)</th>
                      <th>Vazifasi</th>
                      <th>Holat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(d.ai.providers ?? []).map((p) => (
                      <tr key={p.name}>
                        <td data-label="AI xizmati">
                          <span className="row" style={{ gap: 8 }}>
                            <Sparkles size={16} aria-hidden /> {p.label} <span className="tiny muted">{p.model}</span>
                          </span>
                        </td>
                        <td data-label="Vazifasi">{p.role === 'primary' ? 'asosiy' : p.role === 'fallback' ? 'zaxira' : '—'}</td>
                        <td data-label="Holat">
                          <AiState p={p} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row">
                <Link to="/app/ai-settings" className="btn btn-sm">
                  <Cpu size={16} aria-hidden /> AI sozlamalari va tekshiruv
                </Link>
                <Link to="/app/monitoring" className="btn btn-sm">
                  <Activity size={16} aria-hidden /> Tizim monitoringi
                </Link>
              </div>
            </div>
          )}
        </Async>
      </section>
    </>
  );
}

function Stat({ icon, label, value, to }) {
  const body = (
    <>
      <span className="stat-label">
        <span className="stat-icon" aria-hidden>
          {icon}
        </span>
        {label}
      </span>
      <span className="stat-value">{value.toLocaleString('uz-UZ')}</span>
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

/** Onboarding checklist derived from real data — disappears once the school is set up. */
function Setup({ s }) {
  const steps = [
    { done: s.importsCommitted > 0, text: 'Excel/CSV fayldan o‘quvchi, o‘qituvchi va jadvalni import qiling (yoki qo‘lda kiriting)', to: '/app/import' },
    { done: s.classes > 0, text: 'Sinflarni qo‘shing', to: '/app/classes' },
    { done: s.subjects > 0, text: 'Fanlarni kiriting', to: '/app/curriculum' },
    { done: s.users.teacher > 0, text: 'O‘qituvchi hisoblarini yarating', to: '/app/users' },
    { done: s.users.student > 0, text: 'O‘quvchilarni sinflarga qo‘shing', to: '/app/users' },
    { done: s.users.parent > 0, text: 'Ota-onalarga hisob va bog‘lash kodi bering', to: '/app/users' },
  ];
  if (steps.every((x) => x.done)) return null;
  return (
    <section className="card enter enter-2">
      <div className="card-head">
        <h2>Maktabni sozlash</h2>
        <span className="badge badge-gold">
          {steps.filter((x) => x.done).length}/{steps.length}
        </span>
      </div>
      <ul className="lesson-list">
        {steps.map((st) => (
          <li key={st.text}>
            <Link to={st.to} className="lesson" style={{ textDecoration: 'none', color: 'inherit' }}>
              {st.done ? <CheckCircle2 size={20} color="var(--success)" aria-label="bajarilgan" /> : <Circle size={20} color="var(--ink-3)" aria-label="bajarilmagan" />}
              <span style={{ textDecoration: st.done ? 'line-through' : 'none', color: st.done ? 'var(--ink-3)' : undefined }}>{st.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
