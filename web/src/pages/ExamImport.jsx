import { useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronLeft, FileText, FileUp, Info, Pencil, Trash2, Upload } from 'lucide-react';
import { Button, Field, Modal, errorText } from '../components/ui';
import { fromServer, QuestionEditor, QuestionImage, toServer, TYPE_LABEL } from '../components/ExamQuestion';
import { api } from '../lib/api';
import { classLabel, todayIso } from '../lib/format';
import { useToast } from '../lib/toast';

/**
 * «Fayldan test»: 1) the teacher picks the class and the file; 2) the server reads it and the questions
 * come back with what is wrong in each and the answers still to confirm; 3) the teacher fixes and
 * confirms, picks the day and the start time — and saves. Nothing is saved before that last step.
 */
const ACCEPT =
  '.docx,.pdf,.xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain';
const FROM_LABEL = { marker: 'Belgidan', key: 'Javoblar kalitidan', table: 'Jadvaldan', format: 'Shriftdan', ai: 'AI o‘qidi' };
const FORMAT_LABEL = { docx: 'Word', pdf: 'PDF', xlsx: 'Excel', csv: 'CSV', txt: 'Matn' };

/** The next whole hour on the school's clock, with its date (23:20 → tomorrow 00:00). */
const nextSlot = () => {
  const d = new Date(Date.now() + 3_600_000);
  return { date: todayIso(d), time: `${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hourCycle: 'h23' }).format(d)}:00` };
};

const norm = (t) =>
  t
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ʻʼ‘’`´']/g, "'")
    .replace(/[^\p{L}\p{N}'+#]+/gu, ' ')
    .trim();

/** The same checks as the server: errors stop saving; an answer to confirm stops it too. */
function problemsOf(q, index, all) {
  const out = [];
  if (!q.text.trim()) out.push({ level: 'error', message: 'Savol matni yo‘q.' });
  if (q.type === 'single' || q.type === 'multiple') {
    const opts = q.options.map((o) => o.trim());
    if (opts.length < 2) out.push({ level: 'error', message: 'Javob variantlari yetishmaydi (kamida 2 ta).' });
    if (opts.some((o) => !o)) out.push({ level: 'error', message: 'Bo‘sh variant bor — to‘ldiring yoki o‘chiring.' });
    const keys = opts.map(norm);
    const dup = opts.find((o, k) => o && keys.indexOf(keys[k]) !== k);
    if (dup) out.push({ level: 'error', message: `Variantlar takrorlangan: «${dup}».` });
    if (!q.correct.length) out.push({ level: 'error', message: 'To‘g‘ri javob belgilanmagan — variantni tanlang.' });
    if (q.type === 'single' && q.correct.length > 1) out.push({ level: 'error', message: 'Bir javobli savolda bitta to‘g‘ri javob bo‘ladi (yoki turini «Ko‘p javobli» qiling).' });
  }
  if (q.needsConfirm && !q.confirmed) out.push({ level: 'confirm', message: q.confirmReason || 'To‘g‘ri javobni tasdiqlang.' });
  if (q.text.trim()) {
    const k = `${norm(q.text)}|${q.options.map(norm).sort().join('|')}`;
    const before = all.findIndex((x, i) => i < index && x.text.trim() && `${norm(x.text)}|${x.options.map(norm).sort().join('|')}` === k);
    if (before >= 0) out.push({ level: 'error', message: `Bu savol ${before + 1}-savol bilan bir xil — birini o‘chiring yoki o‘zgartiring.` });
  }
  for (const n of q.notes) out.push({ level: 'info', message: n });
  return out;
}

export function ExamImport({ assignments, defaultAssignment, onClose }) {
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef(null);
  const [assignmentId, setAssignmentId] = useState(defaultAssignment || assignments[0]?.id || '');
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(() => ({ title: '', topic: '', ...nextSlot(), minutes: '' }));

  const read = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('file', file, file.name);
      return api.upload('/api/exams/import', fd);
    },
    onSuccess: (r) => {
      setResult(r);
      setQuestions(
        r.questions.map((q) => ({
          ...fromServer(q),
          number: q.number,
          correctFrom: q.correctFrom,
          needsConfirm: q.needsConfirm,
          confirmReason: q.confirmReason,
          confirmed: false,
          // Remarks that do not stop saving (a picture that could not be kept, an answer letter not found …).
          notes: q.issues.filter((i) => i.level === 'warning' && i.code !== 'unconfirmed').map((i) => i.message),
        })),
      );
      setForm((f) => ({ ...f, title: r.title ?? '', topic: r.topic ?? '', minutes: String(r.timeLimitMin ?? r.defaultTimeLimitMin) }));
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const problems = useMemo(() => questions.map((q, i) => problemsOf(q, i, questions)), [questions]);
  const errors = problems.filter((p) => p.some((x) => x.level === 'error')).length;
  const toConfirm = problems.filter((p) => p.some((x) => x.level === 'confirm')).length;
  const ready = result && questions.length > 0 && errors === 0 && toConfirm === 0 && form.title.trim().length >= 2 && form.date && form.time && editing === null;

  const setQ = (i, patch) => setQuestions((qs) => qs.map((q, k) => (k === i ? { ...q, ...patch } : q)));
  // Choosing the right option yourself is the confirmation.
  const pick = (i, k) =>
    setQuestions((qs) =>
      qs.map((q, j) => {
        if (j !== i) return q;
        const correct = q.type === 'multiple' ? (q.correct.includes(k) ? q.correct.filter((x) => x !== k) : [...q.correct, k].sort()) : [k];
        return { ...q, correct, confirmed: true };
      }),
    );
  const unconfirmed = questions.filter((q) => q.needsConfirm && !q.confirmed && q.correct.length);

  const save = useMutation({
    mutationFn: () =>
      api.post('/api/exams/schedule', {
        assignmentId,
        title: form.title.trim(),
        topic: form.topic.trim() || null,
        date: form.date,
        time: form.time,
        timeLimitMin: Number(form.minutes) || null,
        sourceName: result.fileName,
        questions: questions.map(toServer),
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['exams'] });
      toast(
        r.exam.phase === 'scheduled' ? `Test saqlandi: ${r.exam.day}, ${r.exam.time} da o‘zi ochiladi — o‘quvchilarga xabar yuborildi` : 'Test saqlandi va ochildi — o‘quvchilarga xabar yuborildi',
      );
      onClose();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const chooseFile = (f) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return toast('Fayl juda katta (eng ko‘pi 10 MB).', 'error');
    setFile(f);
  };

  return (
    <Modal
      wide
      title={result ? 'Testni tekshiring va vaqtini belgilang' : 'Fayldan test'}
      onClose={onClose}
      footer={
        result ? (
          <>
            <Button
              icon={<ChevronLeft size={16} />}
              onClick={() => {
                setResult(null);
                setQuestions([]);
                setEditing(null);
              }}
            >
              Boshqa fayl
            </Button>
            <span className="import-status tiny" role="status" aria-live="polite">
              {errors ? `${errors} ta savolda xato` : toConfirm ? `${toConfirm} ta javob tasdiqlanmagan` : editing !== null ? 'Tahrirlashni tugating' : 'Tayyor'}
            </span>
            <Button variant="primary" loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
              Testni saqlash
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Bekor qilish</Button>
            <Button variant="primary" icon={<Upload size={16} />} loading={read.isPending} disabled={!file || !assignmentId} onClick={() => read.mutate()}>
              Faylni o‘qish
            </Button>
          </>
        )
      }
    >
      {!result ? (
        <div className="stack">
          <Field label="Sinf (guruh) va fan" htmlFor="imp-assign">
            <select id="imp-assign" className="select" value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
              {assignments.map((a) => (
                <option key={a.id} value={a.id}>
                  {classLabel(a)} · {a.subjectName}
                </option>
              ))}
            </select>
          </Field>
          <label
            className="import-drop"
            data-drag={drag || undefined}
            data-file={file ? true : undefined}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              chooseFile(e.dataTransfer.files?.[0]);
            }}
          >
            <input ref={input} id="imp-file" type="file" accept={ACCEPT} className="sr-only" onChange={(e) => chooseFile(e.target.files?.[0])} />
            {file ? <FileText size={30} aria-hidden /> : <FileUp size={30} aria-hidden />}
            <strong>{file ? file.name : 'Test faylini tanlang yoki shu yerga tashlang'}</strong>
            <span className="small muted">
              {file ? `${Math.max(1, Math.round(file.size / 1024))} KB — boshqasini tanlash uchun bosing` : 'Word (.docx), PDF, Excel (.xlsx), CSV yoki TXT · 10 MB gacha'}
            </span>
          </label>
          <details className="import-help">
            <summary>
              <Info size={15} aria-hidden /> Fayl qanday yozilsin?
            </summary>
            <ul className="small">
              <li>Har savol raqam bilan boshlansin: «1.», «2)» yoki «1-savol».</li>
              <li>Variantlar harf bilan: «A)», «B)», «C)», «D)» (kirillcha «А) Б) В) Г)» ham bo‘ladi).</li>
              <li>
                To‘g‘ri javob: oldiga «*» qo‘ying («*B) …»), yoki savol ostiga «Javob: B», yoki oxirida «Javoblar: 1-B 2-A …». Word’da qalin / rangli qilingan javob ham topiladi — lekin uni siz
                tasdiqlaysiz.
              </li>
              <li>Excel / CSV: «Savol», «A», «B», «C», «D», «Javob» ustunlari. HEMIS ko‘rinishi («++++», «====», «#») ham o‘qiladi.</li>
              <li>Boshida «Mavzu: …» va «Vaqt: 40 daqiqa» yozsangiz — ular ham olinadi.</li>
            </ul>
            <p className="small">
              Namuna:{' '}
              <a href="/namuna/test-namuna.docx" download>
                Word
              </a>{' '}
              ·{' '}
              <a href="/namuna/test-namuna.xlsx" download>
                Excel
              </a>{' '}
              ·{' '}
              <a href="/namuna/test-namuna.txt" download>
                TXT
              </a>
            </p>
          </details>
        </div>
      ) : (
        <div className="stack">
          <div className="import-summary">
            <span className="badge">
              {FORMAT_LABEL[result.format]} · {result.fileName}
            </span>
            <span className="badge badge-blue">{questions.length} ta savol</span>
            <span className={`badge ${errors ? 'badge-red' : 'badge-green'}`}>{errors ? `${errors} ta xato` : 'Xato yo‘q'}</span>
            {toConfirm > 0 && <span className="badge badge-gold">{toConfirm} ta javobni tasdiqlang</span>}
            {result.summary.images > 0 && <span className="badge">{result.summary.images} ta rasm</span>}
          </div>
          {result.notes.map((n) => (
            <p key={n.code} className="import-note small" role="note">
              <AlertTriangle size={15} aria-hidden /> {n.message}
            </p>
          ))}
          <div className="form-grid cols-2">
            <Field label="Test nomi" htmlFor="imp-title">
              <input id="imp-title" className="input" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="Mavzu" htmlFor="imp-topic">
              <input id="imp-topic" className="input" maxLength={200} value={form.topic} placeholder="Masalan: 1-bob" onChange={(e) => setForm({ ...form, topic: e.target.value })} />
            </Field>
            <Field label="Test kuni" htmlFor="imp-date">
              <input id="imp-date" className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Boshlanish vaqti" hint="Toshkent vaqti — test shu vaqtda o‘zi ochiladi" htmlFor="imp-time">
              <input id="imp-time" className="input" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </Field>
          </div>
          <details className="import-help">
            <summary>
              Davomiyligi: {form.minutes || result.defaultTimeLimitMin} daqiqa{result.timeLimitMin ? ' (fayldan)' : ' (standart)'} — o‘zgartirish
            </summary>
            <Field label="Davomiyligi (daqiqa)" hint="Test boshlanganidan shuncha vaqt o‘tib o‘zi yopiladi" htmlFor="imp-min">
              <input id="imp-min" className="input" style={{ maxWidth: 140 }} type="number" min={1} max={300} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} />
            </Field>
          </details>
          {unconfirmed.length > 1 && (
            <div className="row-between import-bulk">
              <span className="small">{unconfirmed.length} ta javob faylning shriftidan yoki AI orqali aniqlangan — har birini ko‘rib chiqing.</span>
              <Button
                size="sm"
                icon={<CheckCircle2 size={14} />}
                onClick={() =>
                  confirm(`${unconfirmed.length} ta savolning to‘g‘ri javobini ko‘rib chiqdingizmi? Ular tasdiqlanadi.`) &&
                  setQuestions((qs) => qs.map((q) => (q.needsConfirm && q.correct.length ? { ...q, confirmed: true } : q)))
                }
              >
                Ko‘rib chiqdim — hammasini tasdiqlash
              </Button>
            </div>
          )}
          <ol className="import-questions">
            {questions.map((q, i) => {
              const list = problems[i];
              const bad = list.some((x) => x.level === 'error');
              const waiting = list.some((x) => x.level === 'confirm');
              if (editing === i)
                return (
                  <li key={q.key} className="import-question" data-state="editing">
                    <QuestionEditor
                      q={q}
                      index={i}
                      total={questions.length}
                      onChange={(patch) => setQ(i, { ...patch, ...(patch.correct ? { confirmed: true } : {}) })}
                      onRemove={() => {
                        setQuestions((qs) => qs.filter((_, k) => k !== i));
                        setEditing(null);
                      }}
                    />
                    <ul className="import-issues">
                      {list.map((x) => (
                        <li key={x.message} data-level={x.level}>
                          {x.message}
                        </li>
                      ))}
                    </ul>
                    <div className="row">
                      <Button size="sm" variant="primary" onClick={() => setEditing(null)}>
                        Tayyor
                      </Button>
                    </div>
                  </li>
                );
              return (
                <li key={q.key} className="import-question" data-state={bad ? 'error' : waiting ? 'confirm' : 'ok'}>
                  <div className="row-between">
                    <span className="row" style={{ gap: 8 }}>
                      <strong>{i + 1}.</strong>
                      <span className="badge">{TYPE_LABEL[q.type]}</span>
                      {q.correctFrom && <span className="badge">{FROM_LABEL[q.correctFrom]}</span>}
                      {!bad && !waiting && <CheckCircle2 size={16} className="text-ok" aria-label="Tayyor" />}
                    </span>
                    <span className="cell-actions">
                      <Button size="sm" variant="ghost" icon={<Pencil size={14} />} disabled={editing !== null} onClick={() => setEditing(i)}>
                        Tahrirlash
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="btn-icon"
                        aria-label={`${i + 1}-savolni o‘chirish`}
                        disabled={questions.length === 1}
                        onClick={() => setQuestions((qs) => qs.filter((_, k) => k !== i))}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </span>
                  </div>
                  <p className="question-text">{q.text || <em className="muted">matn yo‘q</em>}</p>
                  <QuestionImage url={q.imageUrl} alt={`${i + 1}-savol rasmi`} />
                  {(q.type === 'single' || q.type === 'multiple') && q.options.length > 0 && (
                    <div className="import-options" role="group" aria-label={`${i + 1}-savol variantlari — to‘g‘ri javobni tanlang`}>
                      {q.options.map((o, k) => {
                        const on = q.correct.includes(k);
                        return (
                          <label key={k} className="option-pick" data-on={on || undefined}>
                            <input type={q.type === 'multiple' ? 'checkbox' : 'radio'} name={`imp-${q.key}`} checked={on} onChange={() => pick(i, k)} />
                            <span>
                              <b>{String.fromCharCode(65 + k)})</b> {o || <em className="muted">bo‘sh</em>}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  {q.type === 'short' && <p className="small">Qabul qilinadigan javob: {q.accepted || <em className="muted">o‘qituvchi baholaydi</em>}</p>}
                  {list.length > 0 && (
                    <ul className="import-issues">
                      {list.map((x) => (
                        <li key={x.message} data-level={x.level}>
                          {x.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  {waiting && q.correct.length > 0 && (
                    <div className="row">
                      <Button size="sm" variant="gold" icon={<CheckCircle2 size={14} />} onClick={() => setQ(i, { confirmed: true })}>
                        Javob to‘g‘ri — tasdiqlash
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Modal>
  );
}
