import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CalendarClock, CheckCircle2, ClipboardCheck, Clock, Eye, FileQuestion, FileUp, Lock, Pencil, Play, Plus, Send, Trash2, UserRound, Users, WifiOff } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../components/ui';
import { blankQuestion, fromServer, QuestionEditor, QuestionImage, toServer, TYPE_LABEL } from '../components/ExamQuestion';
import { api, qs } from '../lib/api';
import { dropLocal, useAnswerSync } from '../lib/exam-offline';
import { classLabel, fmtDateTime } from '../lib/format';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { ExamImport } from './ExamImport';

export const EXAM_STATUS = { draft: ['Qoralama', 'badge'], published: ['Faol', 'badge-green'], closed: ['Yopilgan', 'badge-orange'] };
/** The test's state from the server's clock (Asia/Tashkent). */
export const EXAM_PHASE = { draft: ['Qoralama', 'badge'], scheduled: ['Rejalashtirilgan', 'badge-blue'], open: ['Ochiq', 'badge-green'], ended: ['Yakunlangan', 'badge-orange'] };
const STUDENT_STATE = {
  scheduled: ['Rejalashtirilgan', 'badge-blue'],
  available: ['Ochiq', 'badge-green'],
  in_progress: ['Davom etmoqda', 'badge-gold'],
  done: ['Topshirilgan', 'badge'],
  missed: ['Topshirilmagan', 'badge-orange'],
};
const ATTEMPT_STATUS = { in_progress: ['Topshirilmoqda', 'badge-blue'], submitted: ['Qo‘lda baholanmoqda', 'badge-gold'], graded: ['Baholangan', 'badge-green'] };
const ROSTER_STATUS = { submitted: ['Topshirdi', 'badge-green'], in_progress: ['Topshirmoqda', 'badge-blue'], not_started: ['Topshirmagan', 'badge-orange'] };
const pct = (score, max) => (score === null || score === undefined || !max ? null : Math.round((score / max) * 100));
const scoreText = (score, max) => (score === null || score === undefined ? '—' : `${Math.round(score * 10) / 10} / ${max} (${pct(score, max)}%)`);
const TZ = 'Asia/Tashkent';
/** ISO (server) → «YYYY-MM-DDTHH:mm» on the school's clock, for <input type="datetime-local">. */
const toLocal = (iso) => {
  if (!iso) return '';
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
/** The school's wall clock (Tashkent: UTC+5 all year, no summer time) → ISO. */
const fromLocal = (v) => (v ? new Date(`${v}:00+05:00`).toISOString() : null);
const classOf = (e) => (e.groupName ? `${e.className}, ${e.groupName}` : e.className);

function StatusBadge({ map, status }) {
  const [label, cls] = map[status] ?? [status, 'badge'];
  return <span className={`badge ${cls}`}>{label}</span>;
}

// ============================================================ teacher / administrator

export function TeacherExams() {
  const { user } = useAuth();
  // The teacher's own classes and subjects; an administrator sees every assignment.
  const assignmentsQ = useQuery({
    queryKey: ['exam-assignments', user.role],
    queryFn: () => api.get(user.role === 'admin' ? '/api/admin/assignments' : '/api/teacher/assignments').then((r) => r.items),
  });
  const assignments = assignmentsQ.data ?? [];
  const [assignmentId, setAssignmentId] = useState('');
  const list = useQuery({ queryKey: ['exams', assignmentId], queryFn: () => api.get(`/api/exams${qs({ assignmentId: assignmentId || undefined })}`).then((r) => r.items) });
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const act = useMutation({
    mutationFn: ({ id, action }) => (action === 'delete' ? api.del(`/api/exams/${id}`) : api.post(`/api/exams/${id}/${action}`)),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['exams'] });
      toast(v.action === 'publish' ? 'Test e’lon qilindi — o‘quvchilarga xabar yuborildi' : v.action === 'close' ? 'Test yopildi' : 'Test o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <>
      <PageHeader
        eyebrow={user.role === 'admin' ? 'Ma’muriyat' : 'O‘qituvchi'}
        title="Imtihon va testlar"
        subtitle="Test faylini yuklang (Word, PDF, Excel, CSV yoki TXT) — savollar o‘zi ajratiladi, siz faqat kun va vaqtni tanlaysiz. Test o‘sha vaqtda o‘zi ochiladi va yopiladi; javoblarni server tekshiradi."
        actions={
          <>
            <Button icon={<Plus size={18} />} onClick={() => setEdit('new')} disabled={assignments.length === 0}>
              Yangi test
            </Button>
            <Button variant="primary" icon={<FileUp size={18} />} onClick={() => setImporting(true)} disabled={assignments.length === 0}>
              Fayldan test
            </Button>
          </>
        }
      />
      <section className="card enter enter-1 stack">
        <div className="row-between">
          <Field label="Sinf va fan" htmlFor="exam-filter">
            <select id="exam-filter" className="select" value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
              <option value="">Hammasi</option>
              {assignments.map((a) => (
                <option key={a.id} value={a.id}>
                  {classLabel(a)} · {a.subjectName}
                  {user.role === 'admin' && a.teacherName ? ` · ${a.teacherName}` : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Async q={list}>
          {(items) =>
            items.length === 0 ? (
              <Empty
                icon={<FileQuestion size={26} />}
                title="Hali test yo‘q"
                text={assignments.length === 0 ? 'Sizga hali sinf va fan biriktirilmagan.' : '«Fayldan test» — tayyor test faylingizni yuklang yoki «Yangi test» bilan savollarni o‘zingiz yozing.'}
              />
            ) : (
              <div className="exam-list">
                {items.map((e) => (
                  <article key={e.id} className="exam-card">
                    <div className="row-between">
                      <div className="row" style={{ gap: 8 }}>
                        <StatusBadge map={EXAM_PHASE} status={e.phase} />
                        <span className="badge badge-blue">{e.subjectName}</span>
                        <span className="badge">{classOf(e)}</span>
                        {e.timeLimitMin && (
                          <span className="badge">
                            <Clock size={12} aria-hidden /> {e.timeLimitMin} daqiqa
                          </span>
                        )}
                        {e.maxAttempts > 1 && <span className="badge">{e.maxAttempts} ta urinish</span>}
                      </div>
                      <div className="cell-actions">
                        <Link className="btn btn-sm btn-ghost" to={`/app/exams/${e.id}`}>
                          <Eye size={15} aria-hidden /> Natijalar{e.waiting ? ` (${e.waiting})` : ''}
                        </Link>
                        {e.status === 'draft' && (
                          <>
                            <Button size="sm" variant="ghost" icon={<Pencil size={15} />} onClick={() => setEdit(e.id)}>
                              Tahrirlash
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              icon={<Send size={15} />}
                              loading={act.isPending && act.variables?.id === e.id && act.variables?.action === 'publish'}
                              onClick={() => act.mutate({ id: e.id, action: 'publish' })}
                            >
                              E’lon qilish
                            </Button>
                          </>
                        )}
                        {e.status === 'published' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Lock size={15} />}
                            onClick={() => confirm('Testni yopasizmi? Boshlangan urinishlar shu holicha baholanadi.') && act.mutate({ id: e.id, action: 'close' })}
                          >
                            Yopish
                          </Button>
                        )}
                        {e.submitted === 0 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="btn-icon"
                            aria-label="Testni o‘chirish"
                            onClick={() => confirm(`«${e.title}» testini o‘chirasizmi?`) && act.mutate({ id: e.id, action: 'delete' })}
                          >
                            <Trash2 size={15} />
                          </Button>
                        )}
                      </div>
                    </div>
                    <strong>{e.title}</strong>
                    <div className="row small muted" style={{ gap: 14 }}>
                      {e.opensAt && (
                        <span className="row" style={{ gap: 4 }}>
                          <CalendarClock size={14} aria-hidden /> {e.day}, {e.time}
                        </span>
                      )}
                      {e.topic && <span>Mavzu: {e.topic}</span>}
                      <span>{e.questions} ta savol</span>
                      <span>Topshirgan: {e.students}</span>
                      {e.average !== null && <span>O‘rtacha natija: {e.average}%</span>}
                      {e.sourceName && <span title="Savollar shu fayldan olingan">Fayl: {e.sourceName}</span>}
                    </div>
                  </article>
                ))}
              </div>
            )
          }
        </Async>
      </section>
      {edit && <ExamEditor examId={edit === 'new' ? null : edit} assignments={assignments} defaultAssignment={assignmentId} onClose={() => setEdit(null)} />}
      {importing && <ExamImport assignments={assignments} defaultAssignment={assignmentId} onClose={() => setImporting(false)} />}
    </>
  );
}

function ExamEditor({ examId, assignments, defaultAssignment, onClose }) {
  const existing = useQuery({ queryKey: ['exam', examId], queryFn: () => api.get(`/api/exams/${examId}`), enabled: Boolean(examId) });
  const [form, setForm] = useState(null);
  useEffect(() => {
    if (form) return;
    if (!examId)
      setForm({
        assignmentId: defaultAssignment || assignments[0]?.id || '',
        title: '',
        topic: '',
        description: '',
        timeLimitMin: '30',
        maxAttempts: '1',
        opensAt: '',
        closesAt: '',
        showAnswers: true,
        questions: [blankQuestion()],
      });
    else if (existing.data) {
      const e = existing.data.exam;
      setForm({
        assignmentId: e.assignmentId,
        title: e.title,
        topic: e.topic ?? '',
        description: e.description ?? '',
        timeLimitMin: e.timeLimitMin ? String(e.timeLimitMin) : '',
        maxAttempts: String(e.maxAttempts),
        opensAt: toLocal(e.opensAt),
        closesAt: toLocal(e.closesAt),
        showAnswers: e.showAnswers,
        questions: existing.data.questions.map(fromServer),
      });
    }
  }, [examId, existing.data, form, assignments, defaultAssignment]);
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: form.title.trim(),
        topic: form.topic.trim() || null,
        description: form.description.trim() || null,
        timeLimitMin: form.timeLimitMin ? Number(form.timeLimitMin) : null,
        maxAttempts: Number(form.maxAttempts) || 1,
        opensAt: fromLocal(form.opensAt),
        closesAt: fromLocal(form.closesAt),
        showAnswers: form.showAnswers,
        questions: form.questions.map(toServer),
      };
      return examId ? api.put(`/api/exams/${examId}`, body) : api.post('/api/exams', { ...body, assignmentId: form.assignmentId });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exams'] });
      void qc.invalidateQueries({ queryKey: ['exam', examId] });
      toast(examId ? 'Test saqlandi' : 'Test qoralama sifatida saqlandi — tayyor bo‘lsa «E’lon qilish»ni bosing');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setQ = (i, patch) => setForm((f) => ({ ...f, questions: f.questions.map((q, k) => (k === i ? { ...q, ...patch } : q)) }));
  const move = (i, d) =>
    setForm((f) => {
      const qs2 = [...f.questions];
      const [q] = qs2.splice(i, 1);
      qs2.splice(i + d, 0, q);
      return { ...f, questions: qs2 };
    });

  return (
    <Modal
      wide
      title={examId ? 'Testni tahrirlash' : 'Yangi test'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} disabled={!form || !form.title.trim() || !form.assignmentId} onClick={() => save.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      {!form ? (
        <Async q={existing}>{() => null}</Async>
      ) : (
        <div className="stack">
          <div className="form-grid cols-2">
            {!examId && (
              <Field label="Sinf va fan" htmlFor="ex-assign">
                <select id="ex-assign" className="select" value={form.assignmentId} onChange={(e) => set({ assignmentId: e.target.value })}>
                  {assignments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {classLabel(a)} · {a.subjectName}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Test nomi" htmlFor="ex-title">
              <input id="ex-title" className="input" maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Masalan: Kasrlar — nazorat testi" />
            </Field>
            <Field label="Mavzu (ixtiyoriy)" htmlFor="ex-topic">
              <input id="ex-topic" className="input" maxLength={200} value={form.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="Masalan: 1-bob" />
            </Field>
            <Field label="Vaqt (daqiqa)" hint="Bo‘sh — cheklovsiz" htmlFor="ex-time">
              <input id="ex-time" className="input" type="number" min={1} max={300} value={form.timeLimitMin} onChange={(e) => set({ timeLimitMin: e.target.value })} />
            </Field>
            <Field label="Urinishlar soni" htmlFor="ex-att">
              <input id="ex-att" className="input" type="number" min={1} max={10} value={form.maxAttempts} onChange={(e) => set({ maxAttempts: e.target.value })} />
            </Field>
            <Field label="Ochiladi (Toshkent vaqti)" hint="Bo‘sh — e’lon qilingandan" htmlFor="ex-open">
              <input id="ex-open" className="input" type="datetime-local" value={form.opensAt} onChange={(e) => set({ opensAt: e.target.value })} />
            </Field>
            <Field label="Yopiladi (Toshkent vaqti)" hint="Bo‘sh — o‘zingiz yopguningizcha" htmlFor="ex-close">
              <input id="ex-close" className="input" type="datetime-local" value={form.closesAt} onChange={(e) => set({ closesAt: e.target.value })} />
            </Field>
          </div>
          <Field label="Ko‘rsatma (ixtiyoriy)" htmlFor="ex-desc">
            <textarea id="ex-desc" className="input" rows={2} maxLength={2000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={form.showAnswers} onChange={(e) => set({ showAnswers: e.target.checked })} />
            Topshirgandan keyin o‘quvchiga to‘g‘ri javoblar ko‘rsatilsin
          </label>
          <div className="divider" />
          {form.questions.map((q, i) => (
            <QuestionEditor
              key={q.key}
              q={q}
              index={i}
              total={form.questions.length}
              onChange={(patch) => setQ(i, patch)}
              onMove={(d) => move(i, d)}
              onRemove={() => setForm((f) => ({ ...f, questions: f.questions.filter((_, k) => k !== i) }))}
            />
          ))}
          <div className="row">
            {Object.entries(TYPE_LABEL).map(([type, label]) => (
              <Button
                key={type}
                size="sm"
                icon={<Plus size={14} />}
                onClick={() => setForm((f) => ({ ...f, questions: [...f.questions, blankQuestion(type)] }))}
                disabled={form.questions.length >= 100}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="tiny muted">
            Jami ball: {form.questions.reduce((a, q) => a + (Number(q.points) || 0), 0)} · Savollar: {form.questions.length}
          </p>
        </div>
      )}
    </Modal>
  );
}

/** One test for the teacher: the questions with answers and every attempt; hand grading. */
export function ExamResults() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['exam', id], queryFn: () => api.get(`/api/exams/${id}`) });
  const [grading, setGrading] = useState(null);
  return (
    <Async q={q}>
      {(d) => (
        <>
          <PageHeader
            eyebrow={`${d.exam.className ?? ''}${d.exam.groupName ? ` · ${d.exam.groupName}` : ''} · ${d.exam.subjectName ?? ''}`}
            title={d.exam.title}
            subtitle={`${d.exam.topic ? `${d.exam.topic} · ` : ''}${d.questions.length} ta savol · ${d.questions.reduce((a, x) => a + x.points, 0)} ball${d.exam.timeLimitMin ? ` · ${d.exam.timeLimitMin} daqiqa` : ''}`}
            actions={
              <Link className="btn" to="/app/exams">
                Testlar ro‘yxati
              </Link>
            }
          />
          <section className="card enter enter-1 exam-summary" aria-label="Test holati">
            <div className="exam-summary-item">
              <span className="tiny muted">Holati</span>
              <StatusBadge map={EXAM_PHASE} status={d.exam.phase} />
            </div>
            <div className="exam-summary-item">
              <span className="tiny muted">Sana va vaqt</span>
              <strong>{d.exam.opensAt ? `${d.exam.day}, ${d.exam.time}` : 'E’lon qilingandan'}</strong>
            </div>
            <div className="exam-summary-item">
              <span className="tiny muted">Topshirdi</span>
              <strong className="num">
                {d.summary.submitted} / {d.summary.students}
              </strong>
            </div>
            <div className="exam-summary-item">
              <span className="tiny muted">Topshirmagan</span>
              <strong className="num">{d.summary.notSubmitted}</strong>
            </div>
          </section>
          <section className="card enter enter-1">
            <h2 className="card-head">Natijalar</h2>
            {d.attempts.length === 0 ? (
              <Empty
                icon={<ClipboardCheck size={26} />}
                title="Hali hech kim topshirmagan"
                text={d.exam.status === 'draft' ? 'Test qoralama: o‘quvchilar ko‘rishi uchun e’lon qiling.' : 'O‘quvchilar topshirgach natijalar shu yerda chiqadi.'}
              />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>O‘quvchi</th>
                      <th>Holat</th>
                      <th>To‘g‘ri</th>
                      <th>Noto‘g‘ri</th>
                      <th>Ball</th>
                      <th>Topshirdi</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {d.attempts.map((a) => (
                      <tr key={a.id}>
                        <td data-label="O‘quvchi">
                          {a.studentName}
                          {d.exam.maxAttempts > 1 && <span className="tiny muted"> · {a.attemptNo}-urinish</span>}
                        </td>
                        <td data-label="Holat">
                          <StatusBadge map={ATTEMPT_STATUS} status={a.status} />
                        </td>
                        <td data-label="To‘g‘ri" className="num">
                          {a.counts ? a.counts.correct : '—'}
                        </td>
                        <td data-label="Noto‘g‘ri" className="num">
                          {a.counts ? `${a.counts.wrong}${a.counts.empty ? ` (+${a.counts.empty} javobsiz)` : ''}` : '—'}
                        </td>
                        <td data-label="Ball" className="num">
                          {scoreText(a.score, a.maxScore)}
                        </td>
                        <td data-label="Topshirdi" className="small">
                          {a.submittedAt ? fmtDateTime(a.submittedAt) : '—'}
                        </td>
                        <td>
                          {a.status !== 'in_progress' && (
                            <Button size="sm" variant={a.status === 'submitted' ? 'gold' : 'ghost'} onClick={() => setGrading(a.id)}>
                              {a.status === 'submitted' ? 'Baholash' : 'Ko‘rish'}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {d.roster.length > 0 && (
            <section className="card enter enter-2">
              <h2 className="card-head">
                Sinf ro‘yxati{' '}
                <span className="tiny muted">
                  — topshirmaganlar: {d.summary.notSubmitted} ta{d.exam.phase === 'scheduled' ? ' (test hali ochilmagan)' : ''}
                </span>
              </h2>
              <ul className="roster-list">
                {d.roster.map((r) => (
                  <li key={r.id}>
                    <span>{r.fullName}</span>
                    <StatusBadge map={ROSTER_STATUS} status={r.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="card enter enter-2 stack">
            <h2 className="card-head">Savollar va to‘g‘ri javoblar</h2>
            {d.questions.map((x) => (
              <div key={x.id} className="question-view">
                <div className="row" style={{ gap: 8 }}>
                  <strong>{x.position}.</strong> <span className="badge">{TYPE_LABEL[x.type]}</span> <span className="tiny muted">{x.points} ball</span>
                </div>
                <p className="question-text">{x.text}</p>
                <QuestionImage url={x.imageUrl} alt={`${x.position}-savol rasmi`} />
                {x.type === 'short' ? (
                  <p className="small">{x.correct.length ? `Qabul qilinadi: ${x.correct.join(' · ')}` : 'Qo‘lda baholanadi'}</p>
                ) : (
                  <ul className="option-list">
                    {x.options.map((o, k) => (
                      <li key={k} data-correct={x.correct.includes(k) || undefined}>
                        {x.correct.includes(k) ? (
                          <>
                            <CheckCircle2 size={14} aria-hidden /> <span className="sr-only">To‘g‘ri javob:</span>
                          </>
                        ) : (
                          <span className="option-dot" aria-hidden />
                        )}{' '}
                        {o}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </section>
          {grading && <GradeAttempt attemptId={grading} examId={id} onClose={() => setGrading(null)} />}
        </>
      )}
    </Async>
  );
}

function GradeAttempt({ attemptId, examId, onClose }) {
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.get(`/api/exam-attempts/${attemptId}`) });
  const [points, setPoints] = useState({});
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () => api.post(`/api/exam-attempts/${attemptId}/grade`, { points: Object.fromEntries(Object.entries(points).map(([k, v]) => [k, Number(v)])) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exam', examId] });
      void qc.invalidateQueries({ queryKey: ['attempt', attemptId] });
      void qc.invalidateQueries({ queryKey: ['exams'] });
      toast('Baholandi — o‘quvchi va ota-onasiga natija yuborildi');
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal
      wide
      title="Javoblar"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Yopish</Button>
          {Object.keys(points).length > 0 && (
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
              Ballarni saqlash
            </Button>
          )}
        </>
      }
    >
      <Async q={q}>
        {(d) => (
          <div className="stack">
            <p>
              <strong>{d.attempt.studentName}</strong> · {d.attempt.attemptNo}-urinish · natija: {scoreText(d.attempt.score, d.attempt.maxScore)}
            </p>
            {d.questions.map((x) => (
              <AnswerView key={x.id} x={x}>
                {x.type === 'short' && (
                  <label className="row small" style={{ gap: 8 }}>
                    Ball (0–{x.points}):
                    <input
                      className="input"
                      style={{ width: 90 }}
                      type="number"
                      min={0}
                      max={x.points}
                      step="0.5"
                      value={points[x.id] ?? x.earned ?? ''}
                      onChange={(e) => setPoints((p) => ({ ...p, [x.id]: e.target.value }))}
                      aria-label={`${x.position}-savol balli`}
                    />
                  </label>
                )}
              </AnswerView>
            ))}
          </div>
        )}
      </Async>
    </Modal>
  );
}

function answerText(x, a) {
  if (a === null || a === undefined || (Array.isArray(a) && a.length === 0)) return 'Javob berilmagan';
  if (typeof a === 'string') return a;
  return a.map((k) => x.options[k] ?? '?').join(', ');
}

function AnswerView({ x, children }) {
  const full = x.earned !== null && x.earned >= x.points;
  const zero = x.earned === 0;
  return (
    <div className="question-view" data-result={x.earned === null ? 'pending' : full ? 'right' : zero ? 'wrong' : 'part'}>
      <div className="row-between">
        <span className="row" style={{ gap: 8 }}>
          <strong>{x.position}.</strong> <span className="badge">{TYPE_LABEL[x.type]}</span>
        </span>
        <span className="small num">{x.earned === null ? 'baholanmoqda' : `${x.earned} / ${x.points}`}</span>
      </div>
      <p className="question-text">{x.text}</p>
      <QuestionImage url={x.imageUrl} alt={`${x.position}-savol rasmi`} />
      <p className="small">
        <span className="muted">Javob: </span>
        {answerText(x, x.answer)}
      </p>
      {x.correct && (
        <p className="small">
          <span className="muted">To‘g‘ri javob: </span>
          {x.type === 'short' ? (x.correct.length ? x.correct.join(' · ') : 'o‘qituvchi baholaydi') : x.correct.map((k) => x.options[k]).join(', ')}
        </p>
      )}
      {children}
    </div>
  );
}

// ============================================================ student

/**
 * Refetches when a scheduled test opens (and when an open one closes), by the server's clock — so
 * «Testni boshlash» appears on time without reloading the page.
 */
function useOpeningRefresh(data, refetch) {
  useEffect(() => {
    if (!data?.now) return;
    const offset = new Date(data.now).getTime() - Date.now();
    const items = data.items ?? (data.item ? [data.item] : []);
    const moments = items.flatMap((e) => [e.phase === 'scheduled' ? e.opensAt : null, e.phase === 'open' ? e.closesAt : null]).filter(Boolean);
    if (!moments.length) return;
    const next = Math.min(...moments.map((m) => new Date(m).getTime()));
    const wait = Math.max(1000, next - (Date.now() + offset) + 1500);
    const t = setTimeout(() => void refetch(), Math.min(wait, 2_147_000_000));
    return () => clearTimeout(t);
  }, [data, refetch]);
}

export function StudentExams() {
  const q = useQuery({ queryKey: ['my-exams'], queryFn: () => api.get('/api/me/exams') });
  useOpeningRefresh(q.data, q.refetch);
  return (
    <>
      <PageHeader
        eyebrow="O‘quvchi"
        title="Imtihon va testlar"
        subtitle="Test belgilangan kun va vaqtda o‘zi ochiladi — shunda «Testni boshlash» tugmasi chiqadi. Javoblaringiz har o‘zgarishda saqlanadi, internet uzilsa ham yo‘qolmaydi."
      />
      <section className="card enter enter-1">
        <Async q={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<FileQuestion size={26} />} title="Hozircha test yo‘q" text="O‘qituvchi test rejalashtirsa, shu yerda, bildirishnomalarda va Telegram’da chiqadi." />
            ) : (
              <div className="exam-list">
                {d.items.map((e) => (
                  <ExamRow key={e.id} e={e} />
                ))}
              </div>
            )
          }
        </Async>
      </section>
    </>
  );
}

/** One test's card for the student — the page a notification or Telegram opens. */
export function StudentExamPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['my-exam', id], queryFn: () => api.get(`/api/me/exams/${id}`) });
  useOpeningRefresh(q.data, q.refetch);
  return (
    <Async q={q}>
      {({ item: e }) => (
        <>
          <PageHeader
            eyebrow={`${e.subjectName} · ${classOf(e)}`}
            title={e.title}
            subtitle={e.description ?? `${e.questions} ta savol${e.timeLimitMin ? ` · ${e.timeLimitMin} daqiqa` : ''}`}
            actions={
              <Link className="btn" to="/app/exams">
                Barcha testlar
              </Link>
            }
          />
          <section className="card enter enter-1">
            <ExamRow e={e} page />
          </section>
        </>
      )}
    </Async>
  );
}

function ExamRow({ e, readOnly, page }) {
  const scheduled = e.phase === 'scheduled';
  return (
    <article className="exam-card">
      <div className="row-between">
        <div className="row" style={{ gap: 8 }}>
          <span className="badge badge-blue">{e.subjectName}</span>
          <StatusBadge map={STUDENT_STATE} status={e.state} />
          {e.timeLimitMin && (
            <span className="badge">
              <Clock size={12} aria-hidden /> {e.timeLimitMin} daqiqa
            </span>
          )}
        </div>
        {!readOnly && e.canStart && (
          <Link className="btn btn-sm btn-primary" to={`/app/exams/${e.id}/take`}>
            <Play size={15} aria-hidden /> {e.inProgressId ? 'Davom ettirish' : 'Testni boshlash'}
          </Link>
        )}
      </div>
      {readOnly || page ? (
        <strong>{e.title}</strong>
      ) : (
        <Link className="exam-title-link" to={`/app/exams/${e.id}`}>
          <strong>{e.title}</strong>
        </Link>
      )}
      <dl className="exam-facts">
        {e.topic && (
          <div>
            <dt>
              <BookOpen size={13} aria-hidden /> Mavzu
            </dt>
            <dd>{e.topic}</dd>
          </div>
        )}
        <div>
          <dt>
            <UserRound size={13} aria-hidden /> O‘qituvchi
          </dt>
          <dd>{e.teacherName}</dd>
        </div>
        <div>
          <dt>
            <Users size={13} aria-hidden /> Sinf
          </dt>
          <dd>{classOf(e)}</dd>
        </div>
        <div>
          <dt>
            <CalendarClock size={13} aria-hidden /> Sana va vaqt
          </dt>
          <dd>
            {e.day}, {e.time}
          </dd>
        </div>
      </dl>
      {scheduled && (
        <p className="small exam-wait" role="status">
          Test {e.day} kuni soat {e.time} da o‘zi ochiladi — savollar shunda ko‘rinadi.
        </p>
      )}
      {e.description && !page && <p className="small">{e.description}</p>}
      <div className="row small muted" style={{ gap: 14 }}>
        <span>{e.questions} ta savol</span>
        {e.maxAttempts > 1 && (
          <span>
            Urinishlar: {e.attemptsUsed} / {e.maxAttempts}
          </span>
        )}
        {e.phase === 'open' && e.closesAt && <span>Yopiladi: {fmtDateTime(e.closesAt)}</span>}
        {e.bestScore !== null && <span>Natija: {scoreText(e.bestScore, e.maxScore)}</span>}
        {e.waitingManual && <span className="badge badge-gold">O‘qituvchi baholamoqda</span>}
      </div>
      {e.attempts.some((a) => a.status !== 'in_progress') && (
        <div className="row" style={{ gap: 8 }}>
          {e.attempts
            .filter((a) => a.status !== 'in_progress')
            .map((a) => (
              <Link key={a.id} className="btn btn-sm btn-ghost" to={`/app/exam-attempts/${a.id}`}>
                {e.maxAttempts > 1 ? `${a.attemptNo}-urinish: ` : 'Natija: '}
                {a.status === 'graded' ? `${pct(a.score, a.maxScore)}%` : 'baholanmoqda'}
              </Link>
            ))}
        </div>
      )}
    </article>
  );
}

/**
 * Taking a test: every change is kept on this device and sent to the server; with no connection the
 * answers wait here and go when it is back («Topshirish» too). The timer is the server's deadline.
 */
export function ExamTake() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const start = useQuery({ queryKey: ['exam-start', id], queryFn: () => api.post(`/api/exams/${id}/start`), staleTime: Number.POSITIVE_INFINITY, retry: false });
  const attemptId = start.data?.attempt.id;
  const sync = useAnswerSync(attemptId, start.data?.attempt.answers);
  const { answers, change } = sync;
  const [pendingSubmit, setPendingSubmit] = useState(false);
  const submit = useMutation({
    mutationFn: () => api.post(`/api/exam-attempts/${attemptId}/submit`, { answers: sync.latest.current }),
    onSuccess: (r) => {
      dropLocal(attemptId);
      setPendingSubmit(false);
      void qc.invalidateQueries({ queryKey: ['my-exams'] });
      void qc.invalidateQueries({ queryKey: ['my-exam', id] });
      toast(r.already ? 'Test allaqachon topshirilgan' : 'Test topshirildi');
      nav(`/app/exam-attempts/${attemptId}`, { replace: true });
    },
    onError: (e) => {
      // No connection: «Topshirish» waits and goes by itself when the internet is back.
      if (e?.status === 0 || e?.code === 'unavailable') {
        setPendingSubmit(true);
        return;
      }
      // Refused for another reason: no automatic retries; the answers keep being saved and «Topshirish» can be pressed again.
      setPendingSubmit(false);
      sync.release();
      toast(errorText(e), 'error');
    },
  });
  const send = () => {
    // From here the submit carries the answers: no separate save races it.
    sync.hold();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) setPendingSubmit(true);
    else submit.mutate();
  };
  useEffect(() => {
    if (!pendingSubmit) return;
    const online = () => submit.mutate();
    window.addEventListener('online', online);
    const t = setInterval(() => navigator.onLine !== false && !submit.isPending && submit.mutate(), 15_000);
    return () => {
      window.removeEventListener('online', online);
      clearInterval(t);
    };
  }, [pendingSubmit, submit]);
  const deadline = start.data?.attempt.deadlineAt ? new Date(start.data.attempt.deadlineAt).getTime() : null;
  const left = useCountdown(deadline);
  const autoSent = useRef(false);
  useEffect(() => {
    if (deadline && left !== null && left <= 0 && !autoSent.current && attemptId) {
      autoSent.current = true;
      send();
    }
  });
  const choose = (q, k) => {
    const cur = answers[q.id];
    change({ ...answers, [q.id]: q.type === 'multiple' ? (Array.isArray(cur) && cur.includes(k) ? cur.filter((x) => x !== k) : [...(Array.isArray(cur) ? cur : []), k].sort()) : [k] });
  };
  const answered = useMemo(() => (start.data ? start.data.questions.filter((q) => (Array.isArray(answers[q.id]) ? answers[q.id].length : answers[q.id])).length : 0), [answers, start.data]);
  const saveText =
    sync.state === 'saving'
      ? 'Saqlanmoqda…'
      : sync.state === 'offline'
        ? 'Internet yo‘q — javoblar shu qurilmada saqlandi, ulanganda o‘zi yuboriladi'
        : sync.state === 'closed'
          ? sync.message || 'Urinish yakunlangan'
          : sync.state === 'error'
            ? sync.message || 'Saqlanmadi'
            : 'Saqlangan';

  return (
    <Async q={start}>
      {(d) => (
        <>
          <PageHeader eyebrow="Test" title={d.exam.title} subtitle={d.exam.description ?? `${d.questions.length} ta savol`} />
          <div className="exam-take-bar card enter" role="status" aria-live="polite">
            <span className="small">
              Javob berildi: <strong>{answered}</strong> / {d.questions.length}
            </span>
            <span className={`small ${sync.state === 'offline' || sync.state === 'error' || sync.state === 'closed' ? 'text-warn' : 'muted'}`}>
              {sync.state === 'offline' && <WifiOff size={13} aria-hidden />} {saveText}
            </span>
            {left !== null && (
              <span className={`badge ${left < 60_000 ? 'badge-red' : 'badge-blue'}`}>
                <Clock size={12} aria-hidden /> {fmtLeft(left)}
              </span>
            )}
          </div>
          {pendingSubmit && (
            <div className="card exam-offline-note enter" role="alert">
              <WifiOff size={18} aria-hidden />
              <span>Internet yo‘q. Test topshirilishi kutilmoqda — aloqa tiklanishi bilan o‘zi yuboriladi. Sahifani yopmang. Vaqt tugaguncha serverga yetib borgan javoblar hisoblanadi.</span>
            </div>
          )}
          <div className="stack enter enter-1">
            {d.questions.map((q) => (
              <section key={q.id} className="card question-take">
                <div className="row-between">
                  <strong>{q.position}-savol</strong>
                  <span className="tiny muted">
                    {q.points} ball{q.type === 'multiple' ? ' · bir nechta javob' : ''}
                  </span>
                </div>
                <p className="question-text">{q.text}</p>
                <QuestionImage url={q.imageUrl} alt={`${q.position}-savol rasmi`} />
                {q.type === 'short' ? (
                  <input
                    className="input"
                    maxLength={1000}
                    aria-label={`${q.position}-savol javobi`}
                    value={typeof answers[q.id] === 'string' ? answers[q.id] : ''}
                    onChange={(e) => change({ ...answers, [q.id]: e.target.value })}
                  />
                ) : (
                  <div className="stack" style={{ gap: 6 }} role="group" aria-label={`${q.position}-savol variantlari`}>
                    {q.options.map((o, k) => {
                      const on = Array.isArray(answers[q.id]) && answers[q.id].includes(k);
                      return (
                        <label key={k} className="option-pick" data-on={on || undefined}>
                          <input type={q.type === 'multiple' ? 'checkbox' : 'radio'} name={`q-${q.id}`} checked={on} onChange={() => choose(q, k)} />
                          <span>{o}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
            <div className="row">
              <Button
                variant="primary"
                icon={<Send size={16} />}
                loading={submit.isPending || pendingSubmit}
                onClick={() => confirm(answered < d.questions.length ? `${d.questions.length - answered} ta savolga javob berilmagan. Topshirasizmi?` : 'Testni topshirasizmi?') && send()}
              >
                Topshirish
              </Button>
            </div>
          </div>
        </>
      )}
    </Async>
  );
}

function useCountdown(deadline) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? deadline - now : null;
}
const fmtLeft = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A finished attempt: the score and, if the teacher allowed, the right answers. */
export function AttemptResult() {
  const { id } = useParams();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['attempt', id], queryFn: () => api.get(`/api/exam-attempts/${id}`) });
  return (
    <Async q={q}>
      {(d) => (
        <>
          <PageHeader
            eyebrow={user.role === 'parent' ? d.attempt.studentName : 'Natija'}
            title={d.exam.title}
            subtitle={d.attempt.status === 'graded' ? `Natija: ${scoreText(d.attempt.score, d.attempt.maxScore)}` : 'Qisqa javoblarni o‘qituvchi baholamoqda — natija tayyor bo‘lganda xabar keladi.'}
            actions={
              <Link className="btn" to={user.role === 'parent' ? `/app/child/${d.attempt.studentId}` : '/app/exams'}>
                Orqaga
              </Link>
            }
          />
          {d.attempt.status === 'graded' && (
            <section className="card enter enter-1 result-hero">
              <span className="result-pct">{pct(d.attempt.score, d.attempt.maxScore)}%</span>
              <span className="muted">
                {Math.round(d.attempt.score * 10) / 10} ball {d.attempt.maxScore} dan
              </span>
              {d.counts && (
                <span className="small">
                  To‘g‘ri: <strong>{d.counts.correct}</strong> · Noto‘g‘ri: <strong>{d.counts.wrong}</strong>
                  {d.counts.empty ? ` · Javobsiz: ${d.counts.empty}` : ''}
                </span>
              )}
            </section>
          )}
          <section className="card enter enter-2 stack">
            {!d.exam.showAnswers && <p className="small muted">O‘qituvchi to‘g‘ri javoblarni ko‘rsatmaslikni tanlagan.</p>}
            {d.questions.map((x) => (
              <AnswerView key={x.id} x={x} />
            ))}
          </section>
        </>
      )}
    </Async>
  );
}

/** A parent's view of a child's tests (inside the child's page). */
export function ChildExams({ studentId }) {
  const q = useQuery({ queryKey: ['child-exams', studentId], queryFn: () => api.get(`/api/students/${studentId}/exams`).then((r) => r.items) });
  return (
    <Async q={q}>
      {(items) =>
        items.length === 0 ? (
          <Empty icon={<FileQuestion size={26} />} title="Testlar yo‘q" text="O‘qituvchilar test e’lon qilsa, natijalar shu yerda ko‘rinadi." />
        ) : (
          <div className="exam-list">
            {items.map((e) => (
              <ExamRow key={e.id} e={e} readOnly />
            ))}
          </div>
        )
      }
    </Async>
  );
}
