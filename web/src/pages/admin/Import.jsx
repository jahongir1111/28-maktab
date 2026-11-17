import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bot, CheckCircle2, Download, FileSpreadsheet, History, KeyRound, Pencil, RotateCcw, Undo2, Upload, X } from 'lucide-react';
import { FilePicker } from '../../components/Files';
import { Async, Button, Empty, ErrorState, Modal, PageHeader, errorText } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { fmtDateTime, fmtSize } from '../../lib/format';
import { useToast } from '../../lib/toast';

const KINDS = [
  { value: 'auto', label: 'Avtomatik', hint: 'Ustunlar bo‘yicha aniqlanadi' },
  { value: 'students', label: 'O‘quvchilar', hint: 'F.I.Sh., sinf, ota-ona' },
  { value: 'teachers', label: 'O‘qituvchilar', hint: 'F.I.Sh., fan, sinflar' },
  { value: 'parents', label: 'Ota-onalar', hint: 'Ota-ona va farzandi' },
  { value: 'timetable', label: 'Dars jadvali', hint: 'Sinf, kun, dars, fan, o‘qituvchi' },
  { value: 'topics', label: 'Mavzular', hint: 'Fan, sinf, №, mavzu' },
];
const KIND_LABEL = { students: 'O‘quvchilar', teachers: 'O‘qituvchilar', parents: 'Ota-onalar', timetable: 'Dars jadvali', topics: 'Mavzular' };

const STATUS = {
  processing: { label: 'AI o‘qimoqda', badge: 'badge-cyan' },
  ready: { label: 'Tasdiqlash kutilmoqda', badge: 'badge-gold' },
  committing: { label: 'Saqlanmoqda', badge: 'badge-blue' },
  committed: { label: 'Saqlangan', badge: 'badge-green' },
  failed: { label: 'Xato', badge: 'badge-red' },
  cancelled: { label: 'Bekor qilingan', badge: '' },
  expired: { label: 'Muddati o‘tgan', badge: '' },
  rolled_back: { label: 'Orqaga qaytarilgan', badge: 'badge-orange' },
};
const RESTORED = { users: 'foydalanuvchi', memberships: 'guruh a’zoligi', topics: 'mavzu', lessonTimes: 'qo‘ng‘iroq vaqti', classShifts: 'sinf smenasi', lessons: 'dars' };

const CREATED = {
  students: 'o‘quvchi',
  teachers: 'o‘qituvchi',
  parents: 'ota-ona',
  classes: 'sinf',
  subjects: 'fan',
  assignments: 'biriktiruv',
  groups: 'guruh',
  links: 'ota-ona ⇄ farzand',
  topics: 'mavzu',
  lessons: 'dars',
};
const UPDATED = { users: 'foydalanuvchi', groupMembers: 'guruh a’zoligi', topics: 'mavzu', lessonTimes: 'qo‘ng‘iroq vaqti', classesReplaced: 'sinf jadvali' };

/** Progress of the open import: file → check → save. */
function stepStates(status) {
  if (status === 'processing' || status === 'ready') return ['done', 'current', undefined];
  if (status === 'committing') return ['done', 'done', 'current'];
  if (status === 'committed') return ['done', 'done', 'done'];
  return ['current', undefined, undefined]; // no import open, or it failed / was cancelled / expired
}

export default function AdminImport() {
  const [jobId, setJobId] = useState(null);
  const sys = useQuery({ queryKey: ['admin-system'], queryFn: () => api.get('/api/admin/system') });
  const aiReading = sys.data?.ai?.importReading ?? false;
  // Same cache entry as the job view below (which polls it), so the steps follow the job's status.
  const job = useQuery({ queryKey: ['import', jobId], queryFn: () => api.get(`/api/admin/imports/${jobId}`), enabled: Boolean(jobId) });
  const steps = stepStates(jobId ? job.data?.job.status : undefined);
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Import"
        subtitle="O‘quvchilar, o‘qituvchilar, ota-onalar, dars jadvali va mavzularni Excel yoki CSV dan bir martada kiriting. Siz tasdiqlamaguningizcha hech narsa saqlanmaydi."
      />
      <ol className="steps enter" aria-label="Import bosqichlari">
        {['Fayl', 'Tekshirish', 'Saqlash'].map((label, i) => (
          <li key={label} data-state={steps[i]} aria-current={steps[i] === 'current' ? 'step' : undefined}>
            {label}
          </li>
        ))}
      </ol>
      <NewImport aiReading={aiReading} onStarted={setJobId} />
      {jobId && <JobView id={jobId} onClose={() => setJobId(null)} />}
      <Templates />
      <ImportHistory onOpen={setJobId} />
    </>
  );
}

function NewImport({ aiReading, onStarted }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState('auto');
  const [files, setFiles] = useState([]);
  const [candidates, setCandidates] = useState(null);
  const m = useMutation({
    mutationFn: (k) => {
      const form = new FormData();
      if (k !== 'auto') form.append('kind', k);
      form.append('file', files[0]);
      return api.upload('/api/admin/imports', form);
    },
    onSuccess: (d) => {
      setCandidates(null);
      setFiles([]);
      qc.setQueryData(['import', d.job.id], { job: d.job });
      void qc.invalidateQueries({ queryKey: ['imports'] });
      onStarted(d.job.id);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'kind_required') setCandidates(e.candidates ?? Object.keys(KIND_LABEL));
    },
  });
  const isVisual = files[0] ? /\.(pdf|jpe?g|png|webp)$/i.test(files[0].name) : false;
  return (
    <section className="card stack enter enter-1">
      <div className="card-head">
        <h2>Yangi import</h2>
      </div>
      <div className="kind-grid" role="group" aria-label="Ma’lumot turi">
        {KINDS.map((k) => (
          <button key={k.value} type="button" className="kind" aria-pressed={kind === k.value} onClick={() => setKind(k.value)}>
            <strong>{k.label}</strong>
            <span className="tiny muted">{k.hint}</span>
          </button>
        ))}
      </div>
      <FilePicker
        files={files}
        onChange={(f) => {
          setFiles(f);
          setCandidates(null);
        }}
        accept="import"
        maxMb={10}
        label="Faylni tanlang"
      />
      {isVisual && (
        <div className={`alert ${aiReading ? 'alert-info' : 'alert-error'}`} role="note">
          <Bot size={18} aria-hidden style={{ flexShrink: 0 }} />
          <span>
            {aiReading
              ? 'PDF yoki rasm AI orqali o‘qiladi (1–3 daqiqa). Natijadagi har bir qatorni diqqat bilan tekshiring — tasdiqlamaguningizcha hech narsa saqlanmaydi.'
              : 'PDF va rasmlarni o‘qish o‘chirilgan: serverda Claude, ChatGPT yoki Gemini kaliti sozlanmagan. Ma’lumotni Excel yoki CSV ko‘rinishida yuboring.'}
          </span>
        </div>
      )}
      {m.error && !candidates && <ErrorState error={m.error} />}
      {candidates && (
        <div className="alert alert-gold stack" role="alert" style={{ gap: 10 }}>
          <span>Fayldagi ma’lumot qaysi bo‘limga import qilinadi? Turini tanlang:</span>
          <div className="row" style={{ gap: 8 }}>
            {candidates.map((c) => (
              <Button
                key={c}
                size="sm"
                variant="primary"
                loading={m.isPending && m.variables === c}
                onClick={() => {
                  setKind(c);
                  m.mutate(c);
                }}
              >
                {KIND_LABEL[c]}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div>
        <Button variant="primary" icon={<Upload size={18} />} disabled={files.length === 0} loading={m.isPending && !candidates} onClick={() => m.mutate(kind)}>
          Tekshirish
        </Button>
      </div>
    </section>
  );
}

function JobView({ id, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['import', id],
    queryFn: () => api.get(`/api/admin/imports/${id}`),
    refetchInterval: (query) => {
      const s = query.state.data?.job.status;
      return s === 'processing' || s === 'committing' ? 1500 : false;
    },
  });
  const status = q.data?.job.status;
  useEffect(() => {
    // The history below shows each job's status: refresh it whenever this one moves on (read → ready, failed…).
    if (status) void qc.invalidateQueries({ queryKey: ['imports'] });
    if (status === 'committed' || status === 'rolled_back') {
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: ['subjects'] });
      void qc.invalidateQueries({ queryKey: ['users'] });
    }
  }, [status, qc]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['import', id] });
    void qc.invalidateQueries({ queryKey: ['imports'] });
  };
  // The spreadsheet row being corrected in the preview ({ row, sheet }).
  const [fixing, setFixing] = useState(null);
  // AI-read rows (PDF/photo) are saved only after the director confirms comparing them with the original.
  const [reviewed, setReviewed] = useState(false);
  const commit = useMutation({ mutationFn: () => api.post(`/api/admin/imports/${id}/commit`, { reviewed }), onSuccess: refresh, onError: (e) => toast(errorText(e), 'error') });
  const cancel = useMutation({
    mutationFn: () => api.post(`/api/admin/imports/${id}/cancel`),
    onSuccess: () => {
      refresh();
      toast('Import bekor qilindi — hech narsa saqlanmadi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const regen = useMutation({
    mutationFn: () => api.post(`/api/admin/imports/${id}/regenerate-passwords`),
    onSuccess: (d) => {
      refresh();
      toast(d.accounts ? `${d.accounts} ta hisobga yangi vaqtinchalik parol berildi` : 'Parolini almashtirmagan hisob qolmagan');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <section className="card stack enter" aria-live="polite">
      <Async q={q}>
        {({ job }) => {
          const r = job.report;
          return (
            <>
              <div className="row-between">
                <div className="stack" style={{ gap: 4 }}>
                  <h2 style={{ fontSize: 20 }}>
                    {job.kindLabel} — {job.fileName}
                  </h2>
                  <span className="tiny muted">
                    {job.source.toUpperCase()} · {fmtSize(job.fileSize)} · {fmtDateTime(job.createdAt)} · partiya{' '}
                    <span className="num" title={job.id}>
                      {job.id.slice(0, 8)}
                    </span>
                  </span>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`badge ${STATUS[job.status].badge}`}>{STATUS[job.status].label}</span>
                  <Button size="sm" variant="ghost" className="btn-icon" aria-label="Yopish" onClick={onClose}>
                    <X size={16} />
                  </Button>
                </div>
              </div>

              {(job.status === 'processing' || job.status === 'committing') && (
                <div className="row" role="status">
                  <span className="spinner" aria-hidden />
                  <span>{job.status === 'processing' ? 'AI hujjatni o‘qimoqda… Bu sahifani yopsangiz ham ish davom etadi.' : 'Ma’lumotlar bitta tranzaksiyada saqlanmoqda…'}</span>
                </div>
              )}
              {job.status === 'failed' && (
                <div className="alert alert-error" role="alert">
                  {job.error ?? 'Import bajarilmadi.'}
                </div>
              )}
              {job.status === 'expired' && <div className="alert alert-info">Bu import 24 soat ichida tasdiqlanmadi. Faylni qayta yuboring.</div>}
              {job.status === 'cancelled' && <div className="alert alert-info">Bekor qilingan — hech narsa saqlanmagan.</div>}
              {job.status === 'ready' && job.error && (
                <div className="alert alert-error" role="alert">
                  {job.error}
                </div>
              )}

              {job.status === 'rolled_back' && <RolledBack job={job} />}
              {job.status === 'committed' && (
                <div className="alert alert-success stack" style={{ gap: 8 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <CheckCircle2 size={18} aria-hidden /> <strong>Saqlandi{job.committedAt ? ` · ${fmtDateTime(job.committedAt)}` : ''}</strong>
                  </span>
                  <span className="small">Yangi: {counts(job.result?.created, CREATED)}</span>
                  <span className="small">Yangilangan: {counts(job.result?.updated, UPDATED)}</span>
                  {(job.result?.credentials ?? 0) > 0 && (
                    <div className="stack" style={{ gap: 8 }}>
                      {job.credentialsAvailable ? (
                        <>
                          <span className="small icon-text-wrap">
                            <KeyRound size={14} aria-hidden /> {job.result.credentials} ta yangi hisob. Vaqtinchalik parollar faqat 1 soat yuklab olinadi va serverda saqlanmaydi.
                          </span>
                          <div className="row" style={{ gap: 8 }}>
                            <a className="btn btn-sm btn-gold" href={`/api/admin/imports/${job.id}/credentials.pdf`}>
                              <Download size={15} aria-hidden /> Login varaqalari (PDF)
                            </a>
                            <a className="btn btn-sm" href={`/api/admin/imports/${job.id}/credentials.csv`}>
                              <Download size={15} aria-hidden /> CSV
                            </a>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="small">
                            {job.slipsVia === 'telegram' && job.slipsExpireAt && new Date(job.slipsExpireAt).getTime() > Date.now()
                              ? `Login varaqalari ma’muriyat Telegram botida yuborilgan (${fmtDateTime(job.slipsExpireAt)} gacha). Yo‘qolgan bo‘lsa, parolini hali almashtirmagan hisoblar uchun yangilarini yarating — avvalgilari ishlamay qoladi.`
                              : 'Vaqtinchalik parollar muddati o‘tgan. Kerak bo‘lsa, parolini hali almashtirmagan hisoblar uchun yangilarini yarating.'}
                          </span>
                          <div>
                            <Button
                              size="sm"
                              icon={<RotateCcw size={15} />}
                              loading={regen.isPending}
                              onClick={() => confirm('Yangi vaqtinchalik parollar yaratilsinmi? Avvalgi varaqalar ishlamay qoladi.') && regen.mutate()}
                            >
                              Parollarni qayta yaratish
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {job.status === 'committed' && job.canRollback && <RollbackBox job={job} onDone={refresh} />}
              {fixing && job.status === 'ready' && <RowEditor jobId={job.id} at={fixing} onClose={() => setFixing(null)} onSaved={refresh} />}
              {r && (job.status === 'ready' || job.status === 'committed' || job.status === 'rolled_back') && (
                <>
                  {r.format === 'ai' && (
                    <div className="alert alert-gold">
                      <Bot size={18} aria-hidden style={{ flexShrink: 0 }} />
                      <span>
                        PDF/rasm AI orqali o‘qildi{r.ai?.provider ? ` (${AI_NAME[r.ai.provider] ?? r.ai.provider})` : ''} — har bir qatorni asl hujjat bilan solishtiring.
                        {r.ai?.failed?.length ? ` Avval urinilgan: ${r.ai.failed.map((f) => `${AI_NAME[f.provider] ?? f.provider} — ${f.message.replace(/[.\s]+$/, '')}`).join('; ')}.` : ''}
                        {r.ai?.notes ? ` AI izohi: ${r.ai.notes}` : ''}
                      </span>
                    </div>
                  )}
                  {r.duplicateOf && (
                    <div className="alert alert-gold">
                      <AlertTriangle size={18} aria-hidden style={{ flexShrink: 0 }} /> Bu fayl avval ham import qilingan
                      {r.duplicateOf.committedAt ? ` (${fmtDateTime(r.duplicateOf.committedAt)})` : ''}. Mavjud yozuvlar takrorlanmaydi.
                    </div>
                  )}
                  <div className="totals">
                    <Total label="Qatorlar" value={r.totals.rows} />
                    <Total label="Yangi" value={r.totals.create} tone="create" />
                    <Total label="Yangilanadi" value={r.totals.update} tone="update" />
                    <Total label="O‘tkaziladi" value={r.totals.skip} />
                    <Total label="Xato" value={r.totals.error} tone="error" />
                    <Total label="Ogohlantirish" value={r.totals.warnings} />
                  </div>
                  <Extras r={r} />
                  {r.issues.length > 0 && (
                    <details open={job.status === 'ready'}>
                      <summary className="row-between" style={{ cursor: 'pointer' }}>
                        <strong>Xato va ogohlantirishlar ({r.issues.length})</strong>
                        <span className="row" style={{ gap: 6 }}>
                          <a className="btn btn-sm" href={`/api/admin/imports/${job.id}/issues.xlsx`} onClick={(e) => e.stopPropagation()}>
                            <Download size={15} aria-hidden /> Excel
                          </a>
                          <a className="btn btn-sm btn-ghost" href={`/api/admin/imports/${job.id}/issues.csv`} onClick={(e) => e.stopPropagation()}>
                            CSV
                          </a>
                        </span>
                      </summary>
                      <div className="table-wrap" style={{ marginTop: 10 }}>
                        <table className="table table-responsive">
                          <thead>
                            <tr>
                              <th>Qator</th>
                              <th>Ustun</th>
                              <th>Xabar</th>
                              {job.status === 'ready' && <th aria-label="Amal" />}
                            </tr>
                          </thead>
                          <tbody>
                            {r.issues.slice(0, 200).map((i, k) => (
                              <tr key={k} className="issue-row" data-level={i.level}>
                                <td data-label="Qator" className="num">
                                  {i.sheet && r.sheets && r.sheets.length > 1 ? `${i.sheet}: ` : ''}
                                  {i.row}
                                </td>
                                <td data-label="Ustun">
                                  {i.column ?? '—'}
                                  {(i.className || i.group || i.subject) && (
                                    <span className="tiny muted" style={{ display: 'block' }}>
                                      {[i.className, i.group, i.subject].filter(Boolean).join(' · ')}
                                    </span>
                                  )}
                                </td>
                                <td data-label="Xabar">
                                  <span className={`badge ${i.level === 'error' ? 'badge-red' : 'badge-orange'}`}>{i.level === 'error' ? 'Xato' : 'Ogohlantirish'}</span> {i.message}
                                  {i.suggestion && (
                                    <span className="tiny" style={{ display: 'block', marginTop: 4 }}>
                                      Tavsiya: {i.suggestion}
                                    </span>
                                  )}
                                </td>
                                {job.status === 'ready' && (
                                  <td data-label="Amal">
                                    <Button size="sm" icon={<Pencil size={14} />} onClick={() => setFixing({ row: i.row, sheet: i.sheet })} aria-label={`${i.row}-qatorni tuzatish`}>
                                      Tuzatish
                                    </Button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}
                  {job.status === 'ready' && r.preview.length > 0 && (
                    <details>
                      <summary style={{ cursor: 'pointer' }}>
                        <strong>Qatorlar bo‘yicha natija ({r.preview.length})</strong>
                      </summary>
                      <div className="table-wrap" style={{ marginTop: 10 }}>
                        <table className="table table-responsive">
                          <thead>
                            <tr>
                              <th>Qator</th>
                              <th>Amal</th>
                              <th>Tafsilot</th>
                              <th aria-label="Tuzatish" />
                            </tr>
                          </thead>
                          <tbody>
                            {r.preview.map((p, k) => (
                              <tr key={k}>
                                <td data-label="Qator" className="num">
                                  {p.row}
                                </td>
                                <td data-label="Amal">
                                  <span className={`badge ${ACTION_BADGE[p.action]}`}>{ACTION_LABEL[p.action]}</span>
                                </td>
                                <td data-label="Tafsilot" className="small">
                                  {p.summary}
                                </td>
                                <td data-label="Tuzatish">
                                  <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => setFixing({ row: p.row, sheet: p.sheet })} aria-label={`${p.row}-qatorni tuzatish`} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}
                  {job.status === 'ready' && r.format === 'ai' && (
                    <label className="row ai-review" style={{ cursor: 'pointer' }}>
                      <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} style={{ width: 20, height: 20 }} />
                      <span className="small">Har bir qatorni asl hujjat bilan solishtirdim (ism, familiya, sinf, guruh to‘g‘ri o‘qilgan).</span>
                    </label>
                  )}
                  {job.status === 'ready' && (
                    <div className="form-actions">
                      <Button loading={cancel.isPending} onClick={() => cancel.mutate()}>
                        Bekor qilish
                      </Button>
                      <Button
                        variant="primary"
                        icon={<CheckCircle2 size={18} />}
                        disabled={r.totals.create + r.totals.update === 0 || (r.format === 'ai' && !reviewed)}
                        loading={commit.isPending}
                        onClick={() => commit.mutate()}
                      >
                        Tasdiqlash va saqlash
                      </Button>
                    </div>
                  )}
                </>
              )}
              {job.status === 'failed' && (
                <div>
                  <Button size="sm" onClick={onClose}>
                    Yopish
                  </Button>
                </div>
              )}
            </>
          );
        }}
      </Async>
    </section>
  );
}

const ACTION_LABEL = { create: 'Yangi', update: 'Yangilanadi', skip: 'O‘tkaziladi', error: 'Xato' };
const AI_NAME = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', groq: 'Groq' };
const ACTION_BADGE = { create: 'badge-green', update: 'badge-blue', skip: '', error: 'badge-red' };

/**
 * Correcting one spreadsheet row in the preview (a grid row may hold several lessons): edit cells or
 * exclude the row; the whole file is checked again. Nothing reaches the school's data before
 * «Tasdiqlash va saqlash».
 */
function RowEditor({ jobId, at, onClose, onSaved }) {
  const toast = useToast();
  const q = useQuery({
    queryKey: ['import-row', jobId, at.sheet ?? '', at.row],
    queryFn: () => api.get(`/api/admin/imports/${jobId}/rows?row=${encodeURIComponent(at.row)}${at.sheet ? `&sheet=${encodeURIComponent(at.sheet)}` : ''}`),
    gcTime: 0,
  });
  const save = useMutation({
    mutationFn: ({ index, body }) => api.patch(`/api/admin/imports/${jobId}/rows/${index}`, body),
    onSuccess: (_r, { body }) => {
      toast(body.excluded === true ? 'Qator importdan chiqarib qo‘yildi' : body.excluded === false ? 'Qator importga qaytarildi' : 'Qator tuzatildi — fayl qayta tekshirildi');
      onSaved();
      onClose();
    },
  });
  return (
    <Modal title={`${at.row}-qatorni tuzatish`} onClose={onClose} wide footer={<Button onClick={onClose}>Yopish</Button>}>
      <p className="small muted">Tuzatish faqat shu importdagi nusxaga yoziladi; maktab ma’lumotlari «Tasdiqlash va saqlash»dan keyingina o‘zgaradi.</p>
      {save.error && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error)}
        </div>
      )}
      <Async q={q}>
        {(d) => (
          <div className="stack">
            {d.issues.map((i, k) => (
              <div key={k} className={`alert ${i.level === 'error' ? 'alert-error' : 'alert-gold'} small`}>
                <span>
                  {i.message}
                  {i.suggestion ? ` — Tavsiya: ${i.suggestion}` : ''}
                </span>
              </div>
            ))}
            {d.items.map((item) => (
              <RowForm key={item.index} item={item} columns={d.columns} saving={save.isPending && save.variables?.index === item.index} onSave={(body) => save.mutate({ index: item.index, body })} />
            ))}
          </div>
        )}
      </Async>
    </Modal>
  );
}

function RowForm({ item, columns, saving, onSave }) {
  // The row's own columns first (as read from the file), then the kind's other columns.
  const keys = [...Object.keys(item.values), ...columns.map((c) => c.key).filter((k) => !(k in item.values))];
  const title = (k) => columns.find((c) => c.key === k)?.title ?? k;
  const [values, setValues] = useState(item.values);
  const changed = keys.some((k) => (values[k] ?? '') !== (item.values[k] ?? ''));
  return (
    <form
      className={`row-form${item.excluded ? ' is-excluded' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) onSave({ values: Object.fromEntries(keys.map((k) => [k, values[k] ?? ''])) });
      }}
    >
      {item.excluded && <div className="alert alert-gold small">Bu qator importdan chiqarib qo‘yilgan — saqlanmaydi.</div>}
      <div className="form-grid cols-2">
        {keys.map((k) => (
          <label key={k} className="field">
            <span className="label">{title(k)}</span>
            <input className="input" value={values[k] ?? ''} maxLength={500} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <Button size="sm" variant="ghost" onClick={() => onSave({ excluded: !item.excluded })} disabled={saving}>
          {item.excluded ? 'Importga qaytarish' : 'Importdan chiqarib qo‘yish'}
        </Button>
        <Button type="submit" size="sm" variant="primary" loading={saving} disabled={!changed}>
          Saqlash va qayta tekshirish
        </Button>
      </div>
    </form>
  );
}

/**
 * «Orqaga qaytarish»: the preview is computed by the server exactly as the rollback would run, and
 * nothing changes until the director confirms. History (grades, attendance…) is never deleted.
 */
function RollbackBox({ job, onDone }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const preview = useQuery({ queryKey: ['import-rollback', job.id], queryFn: () => api.get(`/api/admin/imports/${job.id}/rollback`), enabled: open, staleTime: 0, gcTime: 0 });
  const run = useMutation({
    mutationFn: () => api.post(`/api/admin/imports/${job.id}/rollback`),
    onSuccess: () => {
      setOpen(false);
      toast('Import orqaga qaytarildi');
      onDone();
    },
  });
  return (
    <div className="row-between rollback-row">
      <span className="small muted">Fayl xato bo‘lsa, shu import kiritgan o‘zgarishlarni orqaga qaytarish mumkin.</span>
      <Button size="sm" variant="ghost" icon={<Undo2 size={15} />} onClick={() => setOpen(true)}>
        Orqaga qaytarish
      </Button>
      {open && (
        <Modal
          title="Importni orqaga qaytarish"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Bekor qilish</Button>
              <Button variant="danger" loading={run.isPending} disabled={!preview.data} onClick={() => run.mutate()}>
                Ha, orqaga qaytarish
              </Button>
            </>
          }
        >
          <p className="small">
            «{job.fileName}» kiritgan yozuvlar olib tashlanadi, o‘zgartirgan qiymatlar avvalgi holiga qaytadi. Importdan keyin ishlatilgan yoki o‘zgartirilgan narsalar o‘z holicha qoladi. Baholar,
            davomat, vazifalar, sertifikatlar va to‘lovlar hech qachon o‘chirilmaydi.
          </p>
          {run.error && (
            <div className="alert alert-error" role="alert">
              {errorText(run.error)}
            </div>
          )}
          <Async q={preview}>{(d) => <RollbackSummary report={d.preview} future />}</Async>
        </Modal>
      )}
    </div>
  );
}

function RolledBack({ job }) {
  const rep = job.result?.rollback;
  return (
    <div className="alert alert-gold stack" style={{ gap: 8 }}>
      <strong className="row" style={{ gap: 8 }}>
        <Undo2 size={18} aria-hidden /> Orqaga qaytarilgan{job.rolledBackAt ? ` · ${fmtDateTime(job.rolledBackAt)}` : ''}
      </strong>
      {rep && <RollbackSummary report={rep} />}
    </div>
  );
}

function RollbackSummary({ report, future = false }) {
  const removed = counts(report.removed, CREATED);
  const restored = counts(Object.fromEntries(Object.entries(report.restored).filter(([k]) => k !== 'timetables')), RESTORED);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="small">
        <strong>{future ? 'Olib tashlanadi' : 'Olib tashlandi'}:</strong> {removed}
      </span>
      <span className="small">
        <strong>{future ? 'Avvalgi holiga qaytadi' : 'Avvalgi holiga qaytdi'}:</strong> {restored}
        {report.restored.timetables.length ? ` · jadval: ${report.restored.timetables.join(', ')}` : ''}
      </span>
      {report.kept.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <strong className="small">
            {future ? 'O‘z holicha qoladi' : 'O‘z holicha qoldi'} ({report.kept.length}):
          </strong>
          <ul className="kept-list">
            {report.kept.slice(0, 50).map((k, i) => (
              <li key={i} className="small">
                {k.what} — <span className="muted">{k.reason}</span>
              </li>
            ))}
          </ul>
          {report.kept.length > 50 && <span className="tiny muted">…va yana {report.kept.length - 50} ta</span>}
        </div>
      )}
    </div>
  );
}

function counts(c, names) {
  const parts = Object.entries(c ?? {})
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${names[k] ?? k}: ${n}`);
  return parts.length ? parts.join(', ') : 'yo‘q';
}

function Total({ label, value, tone }) {
  return (
    <div className="total" data-tone={tone}>
      <span className="tiny muted">{label}</span>
      <b className="num">{value}</b>
    </div>
  );
}

function Extras({ r }) {
  const e = r.extras;
  const items = [];
  if (e.newClasses?.length) items.push(`Yangi sinflar: ${e.newClasses.join(', ')}`);
  if (e.newSubjects?.length) items.push(`Yangi fanlar: ${e.newSubjects.join(', ')}`);
  const a = e.newAccounts;
  if (a && a.students + a.teachers + a.parents > 0) items.push(`Yangi hisoblar: o‘quvchi ${a.students}, o‘qituvchi ${a.teachers}, ota-ona ${a.parents}`);
  if (e.newLinks) items.push(`Ota-ona ⇄ farzand bog‘lanishlari: ${e.newLinks}`);
  if (e.newAssignments) items.push(`O‘qituvchi biriktiruvlari: ${e.newAssignments}`);
  if (e.newGroups?.length) items.push(`Yangi guruhlar: ${e.newGroups.join(', ')}`);
  if (e.groupMembers) items.push(`Guruhga qo‘shiladigan / o‘tkaziladigan o‘quvchilar: ${e.groupMembers}`);
  if (e.lessonTimes?.length) items.push(`Qo‘ng‘iroq vaqtlari: ${e.lessonTimes.map((t) => `${t.shift}-smena ${t.lessonNumber}-dars ${t.startsAt}–${t.endsAt}`).join('; ')}`);
  if (e.classesReplaced?.length) items.push(`Jadvali to‘liq almashtiriladigan sinflar: ${e.classesReplaced.map((c) => `${c.name} (${c.before} → ${c.after} dars)`).join(', ')}`);
  if (items.length === 0) return null;
  return (
    <ul className="stack small" style={{ gap: 4, paddingLeft: 18, margin: 0 }}>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

function Templates() {
  return (
    <section className="card stack enter enter-2">
      <div className="card-head">
        <h2>Shablonlar</h2>
        <span className="tiny muted">Birinchi varaqqa ma’lumot kiriting, sarlavhalarni o‘zgartirmang</span>
      </div>
      <div className="row" style={{ gap: 8 }}>
        {Object.keys(KIND_LABEL).map((k) => (
          <a key={k} className="btn btn-sm" href={`/api/admin/import-templates/${k}`}>
            <FileSpreadsheet size={15} aria-hidden /> {KIND_LABEL[k]}
          </a>
        ))}
      </div>
      <p className="tiny muted">
        Mavjud Excel fayllaringizni ham yuborishingiz mumkin: ustun nomlari o‘zbek, rus yoki ingliz tilida tanib olinadi; dars jadvali «kun × sinf» panjara ko‘rinishida ham bo‘lishi mumkin. Guruh
        darslari: katakka «Ingliz tili (1-guruh) Karimova 204 / Ingliz tili (2-guruh) Aliyev 205» yoki alohida qatorlarda «Guruh» ustuni bilan yozing — guruh ko‘rsatilmagan ikki dars hech qachon
        taxmin qilinmaydi. Shuningdek, faylni ma’muriyat Telegram botiga yuborsangiz ham bo‘ladi.
      </p>
    </section>
  );
}

function ImportHistory({ onOpen }) {
  const q = useQuery({ queryKey: ['imports'], queryFn: () => api.get('/api/admin/imports?limit=20').then((r) => r.items), placeholderData: keepPreviousData });
  return (
    <section className="card stack enter enter-3">
      <div className="card-head">
        <h2>Import tarixi</h2>
      </div>
      <Async q={q}>
        {(items) =>
          items.length === 0 ? (
            <Empty icon={<History size={26} />} title="Hali import qilinmagan" />
          ) : (
            <div className="table-wrap">
              <table className="table table-responsive">
                <thead>
                  <tr>
                    <th>Vaqt</th>
                    <th>Tur</th>
                    <th>Fayl</th>
                    <th>Holat</th>
                    <th>Kim</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((j) => (
                    <tr key={j.id}>
                      <td data-label="Vaqt" className="small num">
                        {fmtDateTime(j.createdAt)}
                      </td>
                      <td data-label="Tur">{j.kindLabel}</td>
                      <td data-label="Fayl" className="small" style={{ overflowWrap: 'anywhere' }}>
                        {j.fileName}
                      </td>
                      <td data-label="Holat">
                        <span className={`badge ${STATUS[j.status].badge}`}>{STATUS[j.status].label}</span>
                      </td>
                      <td data-label="Kim" className="small">
                        {j.createdByName ?? '—'}
                      </td>
                      <td data-label="" className="cell-actions">
                        <Button size="sm" variant="ghost" onClick={() => onOpen(j.id)}>
                          Ochish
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
  );
}
