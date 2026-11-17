import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CheckCircle2, MessageSquareText, NotebookPen, Send } from 'lucide-react';
import { api } from '../lib/api';
import { dueLabel, fmtDate, fmtDateTime, gradeTone, SUBMISSION_BADGE, SUBMISSION_LABEL } from '../lib/format';
import { useToast } from '../lib/toast';

import { FilePicker, StoredFile } from './Files';
import { Async, Button, Empty, Field, ListSkeleton, Modal, errorText } from './ui';

export function StatusBadge({ item }) {
  if (item.status) return <span className={`badge ${SUBMISSION_BADGE[item.status]}`}>{SUBMISSION_LABEL[item.status]}</span>;
  return item.overdue ? <span className="badge badge-red">Topshirilmagan</span> : <span className="badge">Topshirilmagan</span>;
}

/** The student's own homework list with submission status; each item opens its page. */
export function StudentHomeworkList({ studentId }) {
  const q = useQuery({ queryKey: ['student-homework', studentId], queryFn: () => api.get(`/api/students/${studentId}/homework`).then((r) => r.items) });
  return (
    <Async q={q}>
      {(items) =>
        items.length === 0 ? (
          <Empty icon={<NotebookPen size={26} />} title="Yaqin kunlarga uy vazifasi yo‘q" text="O‘qituvchi vazifa berganda shu yerda va bildirishnomalarda ko‘rinadi." />
        ) : (
          <div className="hw-list">
            {[...items].reverse().map((h) => {
              const due = dueLabel(h.dueDate);
              return (
                <Link key={h.id} to={`/app/homework/${h.id}`} className="hw-card">
                  <div className="row-between" style={{ gap: 8 }}>
                    <span className="row" style={{ gap: 6 }}>
                      <span className="badge">{h.subjectName}</span>
                      <StatusBadge item={h} />
                      {h.gradeValue && <span className={`badge ${gradeTone(h.gradeValue)}`}>Baho: {h.gradeValue}</span>}
                    </span>
                    <span className={`badge ${h.status ? '' : due.tone}`}>
                      {fmtDate(h.dueDate)}
                      {h.status ? '' : ` · ${due.text}`}
                    </span>
                  </div>
                  <strong>{h.title}</strong>
                  {h.topicTitle && (
                    <span className="small muted icon-text">
                      <BookOpen size={13} aria-hidden /> {h.topicTitle}
                      {h.materials ? ` · ${h.materials} ta material` : ''}
                    </span>
                  )}
                  {h.feedback && (
                    <span className="small icon-text-wrap">
                      <MessageSquareText size={13} aria-hidden /> {h.feedback}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )
      }
    </Async>
  );
}

/** Parent view: list + read-only detail in a dialog. */
export function ChildHomework({ studentId }) {
  const [open, setOpen] = useState(null);
  const q = useQuery({ queryKey: ['student-homework', studentId], queryFn: () => api.get(`/api/students/${studentId}/homework`).then((r) => r.items) });
  return (
    <>
      <Async q={q}>
        {(items) =>
          items.length === 0 ? (
            <Empty icon={<NotebookPen size={26} />} title="Yaqin kunlarga uy vazifasi yo‘q" />
          ) : (
            <div className="hw-list">
              {[...items].reverse().map((h) => {
                const due = dueLabel(h.dueDate);
                return (
                  <button key={h.id} type="button" className="hw-card" onClick={() => setOpen(h.id)}>
                    <div className="row-between" style={{ gap: 8 }}>
                      <span className="row" style={{ gap: 6 }}>
                        <span className="badge">{h.subjectName}</span>
                        <StatusBadge item={h} />
                        {h.gradeValue && <span className={`badge ${gradeTone(h.gradeValue)}`}>Baho: {h.gradeValue}</span>}
                      </span>
                      <span className={`badge ${h.status ? '' : due.tone}`}>{fmtDate(h.dueDate)}</span>
                    </div>
                    <strong>{h.title}</strong>
                    {h.feedback && (
                      <span className="small icon-text-wrap">
                        <MessageSquareText size={13} aria-hidden /> O‘qituvchi: {h.feedback}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )
        }
      </Async>
      {open && (
        <Modal title="Uy vazifasi" onClose={() => setOpen(null)} wide>
          <HomeworkDetailView homeworkId={open} studentId={studentId} canSubmit={false} />
        </Modal>
      )}
    </>
  );
}

export function SubmissionView({ s }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className={`badge ${SUBMISSION_BADGE[s.status]}`}>{SUBMISSION_LABEL[s.status]}</span>
        {s.isLate && <span className="badge badge-orange">Muddatidan keyin</span>}
        {s.gradeValue && <span className={`badge ${gradeTone(s.gradeValue)}`}>Baho: {s.gradeValue}</span>}
        <span className="tiny muted">
          {fmtDateTime(s.submittedAt)}
          {s.version > 1 ? ` · ${s.version}-urinish` : ''}
        </span>
      </div>
      {s.text && <div className="answer-text">{s.text}</div>}
      {s.files.length > 0 && (
        <div className="file-list">
          {s.files.map((f) => (
            <StoredFile key={f.id} file={f} />
          ))}
        </div>
      )}
      {s.feedback && (
        <div className="feedback">
          <strong className="small">O‘qituvchi izohi</strong>
          <div>{s.feedback}</div>
        </div>
      )}
    </div>
  );
}

/** One homework with its topic materials and the student's answer; students can (re)submit. */
export function HomeworkDetailView({ homeworkId, studentId, canSubmit }) {
  const q = useQuery({
    queryKey: ['homework-detail', homeworkId, studentId ?? 'me'],
    queryFn: () => api.get(`/api/homework/${homeworkId}${studentId ? `?studentId=${studentId}` : ''}`),
  });
  return (
    <Async q={q} skeleton={<ListSkeleton rows={3} />}>
      {({ homework: h, submission, materials }) => {
        const due = dueLabel(h.dueDate);
        const locked = submission?.status === 'reviewed';
        return (
          <div className="stack">
            <section className="card stack">
              <div className="row" style={{ gap: 6 }}>
                <span className="badge">{h.subjectName}</span>
                <span className={`badge ${due.tone}`}>
                  {fmtDate(h.dueDate)} · {due.text}
                </span>
              </div>
              <h2 style={{ fontSize: 22 }}>{h.title}</h2>
              {h.description ? <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{h.description}</p> : <p className="muted small">Tavsif yozilmagan.</p>}
              {h.topicTitle && (
                <div className="stack" style={{ gap: 6 }}>
                  <strong className="small icon-text">
                    <BookOpen size={14} aria-hidden /> Mavzu: {h.topicTitle}
                  </strong>
                  {materials.length === 0 ? (
                    <span className="small muted">Bu mavzuga hali material yuklanmagan.</span>
                  ) : (
                    <div className="file-list">
                      {materials.map((m) => (
                        <StoredFile key={m.id} file={m.file} title={m.title} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
            <section className="card stack">
              <div className="card-head">
                <h2>Javob</h2>
              </div>
              {submission ? <SubmissionView s={submission} /> : <p className="muted small">Hali topshirilmagan.</p>}
              {canSubmit &&
                (locked ? (
                  <div className="alert alert-success">
                    <CheckCircle2 size={18} aria-hidden /> Javob tekshirilgan. Qayta topshirish uchun o‘qituvchi uni qaytarishi kerak.
                  </div>
                ) : (
                  <SubmitForm homeworkId={homeworkId} resubmit={Boolean(submission)} />
                ))}
            </section>
          </div>
        );
      }}
    </Async>
  );
}

function SubmitForm({ homeworkId, resubmit }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const m = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('text', text.trim());
      for (const f of files) form.append('files', f);
      return api.upload(`/api/homework/${homeworkId}/submission`, form);
    },
    onSuccess: (d) => {
      setText('');
      setFiles([]);
      void qc.invalidateQueries({ queryKey: ['homework-detail', homeworkId] });
      void qc.invalidateQueries({ queryKey: ['student-homework'] });
      toast(d.item.isLate ? 'Topshirildi (muddatidan keyin)' : 'Javob topshirildi — o‘qituvchiga xabar yuborildi');
    },
  });
  const valid = text.trim().length > 0 || files.length > 0;
  const submit = (e) => {
    e.preventDefault();
    if (valid) m.mutate();
  };
  return (
    <form className="form-grid" onSubmit={submit} style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
      <strong>{resubmit ? 'Qayta topshirish' : 'Topshirish'}</strong>
      {resubmit && <p className="tiny muted">Yangi javob avvalgisining o‘rniga saqlanadi (eski fayllar o‘chiriladi).</p>}
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <Field label="Javob matni" htmlFor={`sub-${homeworkId}`}>
        <textarea id={`sub-${homeworkId}`} className="textarea" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Yechim, javob yoki izoh…" />
      </Field>
      <FilePicker files={files} onChange={setFiles} accept="pdfImage" max={5} maxMb={20} label="Daftar rasmi yoki PDF qo‘shish" />
      <div>
        <Button type="submit" variant="primary" icon={<Send size={16} />} loading={m.isPending} disabled={!valid}>
          {resubmit ? 'Qayta topshirish' : 'Topshirish'}
        </Button>
      </div>
    </form>
  );
}

/** Next homework of a student with status (dashboard card). */
export function HomeworkStatusMini({ studentId, limit = 5, linkable }) {
  const q = useQuery({ queryKey: ['student-homework', studentId], queryFn: () => api.get(`/api/students/${studentId}/homework`).then((r) => r.items) });
  return (
    <Async q={q} skeleton={<ListSkeleton rows={3} />}>
      {(items) => {
        const upcoming = items.filter((h) => !h.status || h.status === 'returned').slice(0, limit);
        if (upcoming.length === 0) return <Empty icon={<NotebookPen size={26} />} title="Bajarilmagan vazifa yo‘q" text="Yangi vazifa berilganda shu yerda ko‘rinadi." />;
        return (
          <div className="hw-list">
            {upcoming.map((h) => {
              const due = dueLabel(h.dueDate);
              const body = (
                <>
                  <div className="row-between" style={{ gap: 8 }}>
                    <span className="row" style={{ gap: 6 }}>
                      <span className="badge">{h.subjectName}</span>
                      <StatusBadge item={h} />
                    </span>
                    <span className={`badge ${due.tone}`}>
                      {fmtDate(h.dueDate)} · {due.text}
                    </span>
                  </div>
                  <strong>{h.title}</strong>
                </>
              );
              return linkable ? (
                <Link key={h.id} to={`/app/homework/${h.id}`} className="hw-card">
                  {body}
                </Link>
              ) : (
                <div key={h.id} className="hw-card">
                  {body}
                </div>
              );
            })}
          </div>
        );
      }}
    </Async>
  );
}
