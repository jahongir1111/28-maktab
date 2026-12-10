import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  FileWarning,
  Info,
  MessageSquareReply,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Wrench,
} from 'lucide-react';
import { Ring } from '../../components/charts';
import { SpeakButton } from '../../components/SpeakButton';
import { Async, Button, Field, Modal, PageHeader, Skeleton, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { fmtCount } from '../../lib/presence';
import { useToast } from '../../lib/toast';
import '../../styles/control.css';

/**
 * «AI Control Center» — the platform owner's technical health centre (services/system-doctor.ts and
 * services/platform-assistant.ts). Every number and finding is measured now; a free AI (Groq / Gemini) only
 * explains and answers — without one the rules answer and say so. A fix comes only from the fixed catalog:
 * proposed → tested in a rolled-back transaction → applied on the owner's press (a security fix only after a
 * fresh verified backup) → checked again. Nothing is sent from here.
 */

const LEVEL = {
  danger: { icon: <AlertOctagon size={18} aria-hidden />, label: 'Xavfli', cls: 'finding-danger' },
  warning: { icon: <AlertTriangle size={18} aria-hidden />, label: 'Diqqat', cls: 'finding-warning' },
  info: { icon: <Info size={18} aria-hidden />, label: 'Ma’lumot', cls: 'finding-info' },
  ok: { icon: <CheckCircle2 size={18} aria-hidden />, label: 'Yaxshi', cls: 'finding-ok' },
};
const STATUS_UZ = { ok: 'Yaxshi', info: 'Ma’lumot', warning: 'Diqqat', danger: 'Xavfli' };
const FIX_STATUS = {
  proposed: 'Taklif qilindi',
  tested: 'Sinovdan o‘tdi — tasdiq kutilmoqda',
  test_failed: 'Sinovdan o‘tmadi',
  applied: 'Qo‘llandi — tekshirilmoqda',
  verified: 'Tuzatildi va tekshirildi',
  failed: 'Yordam bermadi',
  rejected: 'Rad etildi',
};
const RISK_UZ = { low: 'Past xavf', medium: 'O‘rta xavf', high: 'Yuqori xavf' };

/** A tiny, safe renderer for the AI's markdown: headings, bullet and numbered lists, **bold** — text only. */
export function Words({ text }) {
  const bold = (s) => s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
  const blocks = [];
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      list ??= [];
      list.push(item[1]);
      continue;
    }
    if (list) {
      blocks.push({ list });
      list = null;
    }
    if (!line) continue;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    blocks.push(h ? { h: h[1] } : { p: line });
  }
  if (list) blocks.push({ list });
  return (
    <div className="ai-words">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i}>
            {b.list.map((x, j) => (
              <li key={j}>{bold(x)}</li>
            ))}
          </ul>
        ) : b.h ? (
          <h3 key={i}>{bold(b.h)}</h3>
        ) : (
          <p key={i}>{bold(b.p)}</p>
        ),
      )}
    </div>
  );
}

export function PlatformAi() {
  const doctor = useQuery({ queryKey: ['doctor'], queryFn: () => api.get('/api/platform/doctor'), refetchInterval: 60_000 });
  const report = useQuery({ queryKey: ['platform-ai-report'], queryFn: () => api.post('/api/platform/assistant/report'), staleTime: 5 * 60_000, refetchOnWindowFocus: false });
  const refresh = () => {
    void doctor.refetch();
    void report.refetch();
  };
  return (
    <div className="cc" data-testid="ai-control-center">
      <PageHeader
        eyebrow="SUPER_ADMIN · AI System Doctor"
        title="AI Control Center"
        subtitle="Platformaning texnik holati — server, API, baza, botlar, xavfsizlik, maktablar ajratilishi. Xatoning sababi va tuzatish rejasi; tayyor tuzatish avval sinovdan o‘tadi, faqat siz tasdiqlaganingizdan keyin qo‘llanadi va qayta tekshiriladi."
        actions={
          <Button icon={<RefreshCw size={16} />} loading={doctor.isFetching || report.isFetching} onClick={refresh} data-testid="ai-refresh">
            Qayta tekshirish
          </Button>
        }
      />
      <Async q={doctor} skeleton={<Skeleton h={240} />}>
        {(d) => <HealthPanel d={d} />}
      </Async>

      <Async q={report} skeleton={<Skeleton h={200} />}>
        {(r) => (
          <>
            <section className="card glass-card enter enter-2 stack" aria-labelledby="ai-summary-title" data-testid="ai-summary">
              <div className="card-head" style={{ marginBottom: 0 }}>
                <h2 id="ai-summary-title" className="row" style={{ gap: 8 }}>
                  <Sparkles size={18} aria-hidden /> AI tavsiyalari
                </h2>
                <span className="tiny muted">{fmtDateTime(r.at)} holatiga</span>
              </div>
              {r.summary ? (
                <div className="ai-voiced" data-speech-id="doctor-summary">
                  <Words text={r.summary} />
                  <SpeakButton id="doctor-summary" text={r.summary} ready={!report.isFetching} />
                </div>
              ) : (
                <div className="alert alert-gold small" data-testid="ai-rules-note">
                  {r.aiError ?? 'AI javob bermadi.'} Quyidagi topilmalar va diagnostika qat’iy qoidalar asosida — ular AI’siz ham to‘g‘ri. Bepul kalit: 28-Global maktab ma’muriyati → «AI sozlamalari»
                  → «Ziyo’ni bepul ulash».
                </div>
              )}
            </section>
            <Findings items={r.findings} />
          </>
        )}
      </Async>

      <Async q={doctor} skeleton={<Skeleton h={300} />}>
        {(d) => (
          <>
            <Checks checks={d.checks} />
            {d.schools.length > 0 && <SchoolIssues items={d.schools} />}
          </>
        )}
      </Async>
      <Fixes />
      <div className="ai-columns">
        <AskCard />
        <ReplyCard disabled={report.data?.via === 'rules'} />
      </div>
      <ErrorHistory />
    </div>
  );
}

function HealthPanel({ d }) {
  const tone = d.score >= 85 ? 'ok' : d.score >= 60 ? 'warn' : 'bad';
  const security = d.checks.filter((c) => ['auth', 'tenant'].includes(c.area) && (c.status === 'danger' || c.status === 'warning')).length;
  const counter = (icon, label, value, testId, warn) => (
    <div className={`cc-tile glass-card${warn ? ' tone-warn' : ''}`} data-testid={testId}>
      <span className="cc-tile-icon" aria-hidden>
        {icon}
      </span>
      <span className="cc-tile-label">{label}</span>
      <span className="cc-tile-value">{fmtCount(value)}</span>
    </div>
  );
  return (
    <section className="cc-hero glass-card enter enter-1" data-testid="doctor-health">
      <div className="stack" style={{ gap: 14 }}>
        <div className="row" style={{ gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Ring value={d.score} label="AI System Health" tone={tone} testId="doctor-score" />
          <div>
            <h2 style={{ margin: 0 }}>{d.grade}</h2>
            <p className="small muted" style={{ margin: '4px 0 0' }}>
              {d.counters.dangers} ta xavfli · {d.counters.warnings} ta diqqat talab qiladigan holat · {fmtDateTime(d.at)} holatiga
            </p>
          </div>
        </div>
        <div className="dr-counters">
          {counter(<FileWarning size={18} />, 'Xatolar soni', d.counters.openErrors, 'dc-open', d.counters.openErrors > 0)}
          {counter(<AlertTriangle size={18} />, 'Yangi aniqlangan (24 soat)', d.counters.newErrors24h, 'dc-new', d.counters.newErrors24h > 0)}
          {counter(<CheckCircle2 size={18} />, 'Tuzatilgan (7 kun)', d.counters.fixed, 'dc-fixed')}
          {counter(<Wrench size={18} />, 'Kutilayotgan tasdiqlar', d.counters.pendingApprovals, 'dc-pending', d.counters.pendingApprovals > 0)}
          {counter(<ShieldAlert size={18} />, 'Xavfsizlik ogohlantirishlari', security, 'dc-security', security > 0)}
        </div>
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: '0.95rem' }}>Tizim sohalari</h3>
        <div className="dr-areas" data-testid="doctor-areas">
          {d.areas.map((a) => (
            <div key={a.area} className="dr-area glass-card" data-status={a.status} data-area={a.area}>
              <i aria-hidden />
              <span>{a.label}</span>
              <span className="sr-only">: {STATUS_UZ[a.status]}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** The quick findings (rules): the attacked accounts, stale errors… — their action now goes through a tested fix. */
function Findings({ items }) {
  const [open, setOpen] = useState(null);
  return (
    <section className="card glass-card enter enter-2 stack" aria-labelledby="findings-title">
      <h2 id="findings-title" className="card-head" style={{ marginBottom: 0 }}>
        Tezkor topilmalar
      </h2>
      <ul className="findings" data-testid="findings">
        {items.map((f) => {
          const l = LEVEL[f.level] ?? LEVEL.info;
          return (
            <li key={f.id} className={`finding ${l.cls}`} data-level={f.level}>
              <span className="finding-icon">{l.icon}</span>
              <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                <strong className="finding-title">
                  <span className="sr-only">{l.label}: </span>
                  {f.title}
                </strong>
                {f.detail && <span className="small muted">{f.detail}</span>}
                {(f.link || f.action) && (
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {f.action && (
                      <Button
                        size="sm"
                        variant={f.level === 'danger' ? 'danger' : 'default'}
                        onClick={() => setOpen({ kind: f.action.kind, target: f.action.kind === 'close_sessions' ? { userId: f.action.userId } : {}, findingId: f.id, label: f.action.label })}
                        data-testid={`action-${f.action.kind}`}
                      >
                        {f.action.label}
                      </Button>
                    )}
                    {f.link && (
                      <Link className="btn btn-sm btn-ghost" to={f.link}>
                        Batafsil
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {open && <FixDialog request={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function Checks({ checks }) {
  const [filter, setFilter] = useState('problems');
  const [fix, setFix] = useState(null);
  const shown = filter === 'all' ? checks : checks.filter((c) => c.status === 'danger' || c.status === 'warning' || c.status === 'info');
  return (
    <section className="card glass-card stack" aria-labelledby="checks-title" data-testid="doctor-checks">
      <div className="card-head" style={{ marginBottom: 0, flexWrap: 'wrap', gap: 8 }}>
        <h2 id="checks-title" className="row" style={{ gap: 8 }}>
          <Stethoscope size={18} aria-hidden /> Diagnostika
        </h2>
        <div className="row" style={{ gap: 6 }} role="group" aria-label="Ko‘rsatish">
          <Button size="sm" variant={filter === 'problems' ? 'primary' : 'default'} aria-pressed={filter === 'problems'} onClick={() => setFilter('problems')}>
            Muammolar
          </Button>
          <Button size="sm" variant={filter === 'all' ? 'primary' : 'default'} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Hammasi ({checks.length})
          </Button>
        </div>
      </div>
      {shown.length === 0 && (
        <p className="row small" style={{ gap: 6 }}>
          <ShieldCheck size={16} aria-hidden /> Hozir muammo topilmadi.
        </p>
      )}
      <ul className="dr-checks">
        {shown.map((c) => (
          <CheckItem key={c.id} c={c} onFix={() => setFix({ kind: c.fix.kind, target: c.fix.target, findingId: c.id, label: c.fix.label })} />
        ))}
      </ul>
      {fix && <FixDialog request={fix} onClose={() => setFix(null)} />}
    </section>
  );
}

function CheckItem({ c, onFix }) {
  const [open, setOpen] = useState(false);
  const [ai, setAi] = useState(null);
  const toast = useToast();
  const explain = useMutation({
    mutationFn: () => api.post('/api/platform/doctor/explain', { checkId: c.id }),
    onSuccess: (r) => setAi(r),
    onError: (e) => toast(errorText(e), 'error'),
  });
  const has = Boolean(c.cause || c.steps?.length);
  return (
    <li className="dr-check glass-card" data-status={c.status} data-check={c.id}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <span className="tiny muted">
            {STATUS_UZ[c.status]} · {areaUz(c.area)}
          </span>
          <h3>{c.title}</h3>
          <p>{c.detail}</p>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {c.fix && (
            <Button size="sm" variant={c.status === 'danger' ? 'danger' : 'primary'} icon={<Wrench size={15} />} onClick={onFix} data-testid={`fix-${c.fix.kind}`}>
              {c.fix.label}
            </Button>
          )}
          {has && (
            <Button size="sm" variant="ghost" icon={<ChevronDown size={15} />} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              Sabab va reja
            </Button>
          )}
        </div>
      </div>
      {open && (
        <div className="stack" style={{ gap: 6, marginTop: 8 }}>
          {c.cause && (
            <p>
              <strong>Sabab:</strong> {c.cause}
            </p>
          )}
          {c.steps?.length > 0 && (
            <ol>
              {c.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <Button size="sm" icon={<Sparkles size={15} />} loading={explain.isPending} onClick={() => explain.mutate()} data-testid={`explain-${c.id}`}>
              AI tushuntirsin
            </Button>
            {c.link && (
              <Link className="btn btn-sm btn-ghost" to={c.link}>
                Batafsil
              </Link>
            )}
          </div>
          {(ai || explain.isPending) && (
            <div className="ai-explain ai-voiced" data-speech-id={`doctor-explain-${c.id}`}>
              {ai?.via === 'rules' && (
                <span className="tiny muted" data-speech-skip>
                  AI ulanmagan — qoidalar asosida
                </span>
              )}
              {ai && !explain.isPending && <Words text={ai.text} />}
              <SpeakButton id={`doctor-explain-${c.id}`} text={ai?.text ?? ''} ready={Boolean(ai) && !explain.isPending} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

const AREA_UZ = {
  server: 'Server',
  api: 'API',
  database: 'Baza',
  frontend: 'Sayt va ilova',
  performance: 'Tezlik',
  auth: 'Kirish va xavfsizlik',
  bots: 'Telegram botlar',
  tenant: 'Maktablar ajratilishi',
  config: 'Sozlamalar',
  backups: 'Zaxira',
};
const areaUz = (a) => AREA_UZ[a] ?? a;

/** One fix: proposed and tested at once; the owner sees the plan and the dry run, then approves (or not). */
function FixDialog({ request, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [fix, setFix] = useState(null);
  const [error, setError] = useState(null);
  const propose = useQuery({
    queryKey: ['fix-propose', request.kind, JSON.stringify(request.target)],
    queryFn: () => api.post('/api/platform/doctor/fixes', { kind: request.kind, target: request.target ?? {}, findingId: request.findingId ?? null }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const current = fix ?? propose.data?.item;
  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['doctor'] });
    void qc.invalidateQueries({ queryKey: ['doctor-fixes'] });
    void qc.invalidateQueries({ queryKey: ['platform-ai-report'] });
    void qc.invalidateQueries({ queryKey: ['platform-errors'] });
  };
  const apply = useMutation({
    mutationFn: () => api.post(`/api/platform/doctor/fixes/${current.id}/apply`),
    onSuccess: (r) => {
      setFix(r.item);
      refreshAll();
      const msg = [r.item.applyResult?.summary, r.item.verifyResult?.summary].filter(Boolean).join(' ');
      toast(msg || FIX_STATUS[r.item.status], r.item.status === 'failed' ? 'error' : undefined);
      if (r.item.status === 'verified') onClose();
    },
    onError: (e) => setError(e),
  });
  const reject = useMutation({
    mutationFn: () => api.post(`/api/platform/doctor/fixes/${current.id}/reject`),
    onSuccess: () => {
      refreshAll();
      toast('Tuzatish rad etildi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const backupNeeded = error?.code === 'backup_required';
  const st = current?.status;
  const step = (i, label, state, extra) => (
    <li key={i} data-state={state}>
      <span>{state === 'done' ? '✓' : state === 'fail' ? '!' : i}</span>
      <div>
        {label}
        {extra && <div className="tiny muted">{extra}</div>}
      </div>
    </li>
  );
  return (
    <Modal
      title={current?.title ?? request.label}
      onClose={onClose}
      wide
      footer={
        current && (
          <>
            <Button onClick={onClose}>Yopish</Button>
            {['tested', 'test_failed', 'proposed'].includes(st) && (
              <Button variant="ghost" loading={reject.isPending} onClick={() => reject.mutate()} data-testid="fix-reject">
                Rad etish
              </Button>
            )}
            {st === 'tested' && (
              <Button variant={current.risk === 'low' ? 'primary' : 'danger'} loading={apply.isPending} onClick={() => apply.mutate()} data-testid="action-confirm">
                Tasdiqlash va qo‘llash
              </Button>
            )}
          </>
        )
      }
    >
      {propose.isPending && <Skeleton h={160} />}
      {propose.error && <div className="alert alert-red small">{errorText(propose.error)}</div>}
      {current && (
        <div className="stack" style={{ gap: 10 }} data-testid="fix-dialog" data-status={st}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className={`badge ${current.risk === 'high' ? 'badge-red' : current.risk === 'medium' ? 'badge-gold' : 'badge-green'}`}>{RISK_UZ[current.risk]}</span>
            {current.needsBackup && <span className="badge badge-blue">Zaxira nusxa talab qilinadi</span>}
            <span className="badge">№{current.number}</span>
            <span className="tiny muted">{FIX_STATUS[st]}</span>
          </div>
          <ol className="dr-steps" aria-label="Tuzatish bosqichlari">
            {step(1, 'Muammo aniqlandi va tahlil qilindi', 'done')}
            {step(2, 'Tuzatish rejasi tayyorlandi', 'done', null)}
            {step(3, 'Sinov (tranzaksiya ichida, so‘ng bekor qilinadi)', st === 'test_failed' ? 'fail' : 'done', current.testResult?.summary)}
            {step(4, 'Sizning tasdig‘ingiz', ['applied', 'verified', 'failed'].includes(st) ? 'done' : st === 'tested' ? 'now' : 'wait')}
            {step(
              5,
              'Qo‘llash',
              st === 'verified' || (st === 'applied' && current.applyResult?.ok) ? 'done' : st === 'failed' && !current.applyResult?.ok ? 'fail' : 'wait',
              current.applyResult?.summary,
            )}
            {step(6, 'Qayta tekshirish', st === 'verified' ? 'done' : st === 'failed' && current.applyResult?.ok ? 'fail' : 'wait', current.verifyResult?.summary)}
          </ol>
          <details>
            <summary className="small">Reja bosqichlari ({current.plan.length})</summary>
            <ol className="small">
              {current.plan.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
          </details>
          {request.kind === 'close_sessions' && st === 'tested' && (
            <p className="small">Bu hisob barcha qurilmalarda (sayt va ilova) darhol tizimdan chiqariladi; qayta kirish uchun parol kerak bo‘ladi. Ma’lumotlari o‘zgarmaydi.</p>
          )}
          {backupNeeded && (
            <div className="alert alert-gold small stack" style={{ gap: 8 }}>
              <span>{errorText(error)}</span>
              <BackupNow />
            </div>
          )}
          {error && !backupNeeded && <div className="alert alert-red small">{errorText(error)}</div>}
        </div>
      )}
    </Modal>
  );
}

function BackupNow() {
  const toast = useToast();
  const qc = useQueryClient();
  const go = useMutation({
    mutationFn: async () => {
      const p = await api.post('/api/platform/doctor/fixes', { kind: 'run_backup', target: {} });
      if (p.item.status !== 'tested') throw new Error(p.item.testResult?.summary ?? 'Zaxira olib bo‘lmaydi');
      return api.post(`/api/platform/doctor/fixes/${p.item.id}/apply`);
    },
    onSuccess: (r) => {
      toast(r.item.applyResult?.summary ?? 'Zaxira olish boshlandi');
      void qc.invalidateQueries({ queryKey: ['doctor-fixes'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Button size="sm" icon={<Database size={15} />} loading={go.isPending} onClick={() => go.mutate()} data-testid="backup-now">
      Zaxira nusxa olish
    </Button>
  );
}

function Fixes() {
  const q = useQuery({ queryKey: ['doctor-fixes'], queryFn: () => api.get('/api/platform/doctor/fixes'), refetchInterval: 30_000 });
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(null);
  const verify = useMutation({
    mutationFn: (id) => api.post(`/api/platform/doctor/fixes/${id}/verify`),
    onSuccess: (r) => {
      toast(r.item.verifyResult?.summary ?? FIX_STATUS[r.item.status]);
      void qc.invalidateQueries({ queryKey: ['doctor-fixes'] });
      void qc.invalidateQueries({ queryKey: ['doctor'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <section className="card glass-card stack" aria-labelledby="fixes-title" data-testid="doctor-fixes">
      <h2 id="fixes-title" className="row" style={{ gap: 8 }}>
        <Wrench size={18} aria-hidden /> Tuzatishlar va tasdiqlar
      </h2>
      <Async q={q} skeleton={<Skeleton h={80} />}>
        {(d) =>
          d.items.length === 0 ? (
            <p className="small muted">Hali tuzatish bo‘lmagan. Diagnostikadagi «tayyor tuzatish» tugmasi shu yerda bosqichma-bosqich ko‘rinadi.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Tuzatish</th>
                    <th>Holat</th>
                    <th>Natija</th>
                    <th>Sana</th>
                    <th aria-label="Amal" />
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((f) => (
                    <tr key={f.id} data-fix-status={f.status}>
                      <td>{f.number}</td>
                      <td>
                        {f.title}
                        <div className="tiny muted">{RISK_UZ[f.risk]}</div>
                      </td>
                      <td>
                        <span
                          className={`badge ${f.status === 'verified' ? 'badge-green' : ['failed', 'test_failed'].includes(f.status) ? 'badge-red' : f.status === 'tested' ? 'badge-gold' : 'badge'}`}
                        >
                          {FIX_STATUS[f.status]}
                        </span>
                      </td>
                      <td className="small">{f.verifyResult?.summary ?? f.applyResult?.summary ?? f.testResult?.summary ?? '—'}</td>
                      <td className="tiny">{fmtDateTime(f.createdAt)}</td>
                      <td>
                        {f.status === 'tested' && (
                          <Button size="sm" variant="primary" onClick={() => setOpen({ kind: f.kind, target: f.target, findingId: f.findingId, label: f.title })}>
                            Ko‘rish
                          </Button>
                        )}
                        {['applied', 'failed'].includes(f.status) && f.appliedAt && (
                          <Button size="sm" loading={verify.isPending && verify.variables === f.id} onClick={() => verify.mutate(f.id)}>
                            Qayta tekshirish
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Async>
      {open && <FixDialog request={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function SchoolIssues({ items }) {
  return (
    <section className="card glass-card stack" aria-labelledby="sch-issues-title" data-testid="doctor-schools">
      <h2 id="sch-issues-title" className="row" style={{ gap: 8 }}>
        <ShieldAlert size={18} aria-hidden /> Muammosi bor maktablar
      </h2>
      <ul className="cc-issues">
        {items.map((s) => (
          <li key={s.id}>
            <Link to={`/app/schools/${s.id}`}>
              <strong>{s.name}</strong> <code>{s.code}</code>
            </Link>
            {s.problems.map((p) => (
              <span key={p.text} data-tone={p.level === 'danger' ? 'bad' : p.level === 'warning' ? 'warn' : 'info'}>
                {p.text}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ErrorHistory() {
  const q = useQuery({ queryKey: ['doctor-errors'], queryFn: () => api.get('/api/platform/doctor/errors'), staleTime: 30_000 });
  return (
    <section className="card glass-card stack" aria-labelledby="err-title" data-testid="doctor-errors">
      <h2 id="err-title" className="row" style={{ gap: 8 }}>
        <FileWarning size={18} aria-hidden /> Xatolar tarixi (30 kun)
      </h2>
      <Async q={q} skeleton={<Skeleton h={80} />}>
        {(d) =>
          d.items.length === 0 ? (
            <p className="small muted">30 kunda xato yozilmagan.</p>
          ) : (
            <div className="cc-log">
              {d.items.map((e) => (
                <div key={e.id} className={`cc-log-row ${e.resolvedAt ? 'done' : 'bad'}`}>
                  <span className="cc-log-src">{e.source === 'web' ? 'sayt' : e.source === 'mobile' ? 'ilova' : e.source}</span>
                  <span className="cc-log-msg">
                    {e.path ? <code>{e.path}</code> : null} {e.message}
                    {e.count > 1 ? <b> ×{e.count}</b> : null}
                  </span>
                  <time dateTime={e.lastAt}>{e.resolvedAt ? `hal qilingan · ${fmtDateTime(e.resolvedAt)}` : fmtDateTime(e.lastAt)}</time>
                </div>
              ))}
            </div>
          )
        }
      </Async>
    </section>
  );
}

const QUESTIONS = [
  'Platformada qanday xatolar mavjud?',
  'Qaysi maktabda muammo bor?',
  'Nima sababdan sayt sekin ishlayapti?',
  'Qaysi API ishlamayapti?',
  'Aniqlangan xatolarni tuzatish rejasini tayyorla',
  'Oxirgi 24 soatdagi texnik muammolarni tahlil qil',
];

/** Questions about the platform — answered from the diagnostics (a free AI, or the rules when there is none). */
function AskCard() {
  const [text, setText] = useState('');
  const [turns, setTurns] = useState([]);
  const toast = useToast();
  const ask = useMutation({
    mutationFn: (question) =>
      api.post('/api/platform/doctor/ask', {
        question,
        history: turns.flatMap((t) => [
          { role: 'user', content: t.q },
          { role: 'assistant', content: t.a },
        ]),
      }),
    onSuccess: (d, question) => {
      setTurns((l) => [...l.slice(-5), { id: `${Date.now()}-${l.length}`, q: question, a: d.answer, via: d.via }]);
      setText('');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const send = (q) => {
    const v = (q ?? text).trim();
    if (v.length >= 2 && !ask.isPending) ask.mutate(v);
  };
  return (
    <section className="card glass-card stack" aria-labelledby="ask-title" data-testid="ai-ask">
      <h2 id="ask-title" className="row" style={{ gap: 8 }}>
        <Bot size={18} aria-hidden /> AI bilan suhbat
      </h2>
      <p className="tiny muted">Javoblar faqat hozirgi diagnostika va jurnallardan. Bepul AI ulanmagan bo‘lsa, qoidalar javob beradi (shunday deb yoziladi).</p>
      {(turns.length > 0 || ask.isPending) && (
        <ol className="ai-turns" aria-live="polite">
          {turns.map((t) => (
            <li key={t.id} className="ai-voiced" data-speech-id={`doctor-ask-${t.id}`}>
              <p className="ai-q" data-speech-skip>
                {t.q}
              </p>
              {t.via === 'rules' && (
                <span className="tiny muted" data-speech-skip>
                  Qoidalar asosida
                </span>
              )}
              <Words text={t.a} />
              <SpeakButton id={`doctor-ask-${t.id}`} text={t.a} />
            </li>
          ))}
          {ask.isPending && (
            <li className="ai-voiced" aria-busy="true">
              <p className="ai-q">{ask.variables}</p>
              <span className="tiny muted">Javob tayyorlanmoqda…</span>
              <SpeakButton id="doctor-ask-pending" text="" ready={false} />
            </li>
          )}
        </ol>
      )}
      <div className="dr-chips">
        {QUESTIONS.map((s) => (
          <button key={s} type="button" disabled={ask.isPending} onClick={() => send(s)}>
            {s}
          </button>
        ))}
      </div>
      <form
        className="row"
        style={{ gap: 6 }}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          className="input"
          maxLength={1000}
          placeholder="Masalan: kecha nechta odam kirdi?"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Savol"
          data-testid="ai-ask-input"
        />
        <Button type="submit" variant="primary" icon={<Send size={16} />} loading={ask.isPending} disabled={text.trim().length < 2}>
          So‘rash
        </Button>
      </form>
    </section>
  );
}

/** «Mening nomimdan javob»: paste a message, get a reply to send yourself. */
function ReplyCard({ disabled }) {
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const toast = useToast();
  const draft = useMutation({
    mutationFn: () => api.post('/api/platform/assistant/draft', { message: message.trim(), note: note.trim() || null }),
    onSuccess: (d) => setReply(d.text),
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <section className="card glass-card stack" aria-labelledby="reply-title" data-testid="ai-reply">
      <h2 id="reply-title" className="row" style={{ gap: 8 }}>
        <MessageSquareReply size={18} aria-hidden /> Mening nomimdan javob
      </h2>
      <p className="tiny muted">Maktab yoki foydalanuvchidan kelgan xabarni qo‘ying — AI javob qoralamasini yozadi. Platforma hech narsa yubormaydi: o‘qib, o‘zingiz yuborasiz.</p>
      <Field label="Kelgan xabar" htmlFor="rp-msg">
        <textarea id="rp-msg" className="input" rows={4} maxLength={3000} value={message} onChange={(e) => setMessage(e.target.value)} disabled={disabled} data-testid="ai-reply-message" />
      </Field>
      <Field label="Ko‘rsatma (ixtiyoriy)" hint="Masalan: «ertaga qo‘ng‘iroq qilaman deb yoz»" htmlFor="rp-note">
        <input id="rp-note" className="input" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} disabled={disabled} />
      </Field>
      <Button icon={<Sparkles size={16} />} loading={draft.isPending} disabled={disabled || message.trim().length < 2} onClick={() => draft.mutate()} data-testid="ai-reply-make">
        Javob yozdirish
      </Button>
      {reply && (
        <>
          <textarea className="input" rows={6} value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Javob (tahrirlash mumkin)" data-testid="ai-reply-text" />
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <SpeakButton id="doctor-reply" text={reply} ready={!draft.isPending} />
            <Button
              size="sm"
              icon={<Copy size={15} />}
              onClick={() =>
                navigator.clipboard?.writeText(reply).then(
                  () => toast('Nusxa olindi'),
                  () => toast('Nusxa olib bo‘lmadi', 'error'),
                )
              }
            >
              Nusxa olish
            </Button>
            <a className="btn btn-sm btn-ghost" href={`https://t.me/share/url?url=${encodeURIComponent(' ')}&text=${encodeURIComponent(reply)}`} target="_blank" rel="noopener noreferrer">
              Telegram’da yuborish
            </a>
          </div>
        </>
      )}
    </section>
  );
}
