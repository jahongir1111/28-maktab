import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Inbox, NotebookPen, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { classLabel, dueLabel, fmtDate, todayIso } from '../../lib/format';
import { useMyAssignments } from '../../lib/queries';
import { useToast } from '../../lib/toast';
import { ZiyoMaterialModal } from '../../components/ZiyoMaterial';

export default function TeacherHomework() {
  const list = useQuery({ queryKey: ['teacher-homework'], queryFn: () => api.get('/api/teacher/homework').then((r) => r.items) });
  const [edit, setEdit] = useState(null);
  const [ziyo, setZiyo] = useState(false);
  // A Ziyo draft opens the usual homework form, filled in.
  const [initial, setInitial] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const del = useMutation({
    mutationFn: (id) => api.del(`/api/teacher/homework/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-homework'] });
      toast('Vazifa o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const pending = useQuery({ queryKey: ['pending-reviews'], queryFn: () => api.get('/api/teacher/pending-reviews').then((r) => r.items) });
  const waiting = new Map((pending.data ?? []).map((p) => [p.homeworkId, p.waiting]));
  const totalWaiting = [...waiting.values()].reduce((a, b) => a + Number(b), 0);
  return (
    <>
      <PageHeader
        eyebrow="O‘qituvchi"
        title="Uy vazifalari"
        subtitle="Yangi vazifa sinf o‘quvchilari va ota-onalariga darhol yuboriladi. Javoblarni shu yerda tekshirasiz."
        actions={
          <>
            <Button variant="gold" icon={<Sparkles size={18} aria-hidden />} onClick={() => setZiyo(true)}>
              Ziyo bilan tayyorlash
            </Button>
            <Button variant="primary" icon={<Plus size={18} />} onClick={() => setEdit('new')}>
              Vazifa berish
            </Button>
          </>
        }
      />
      {totalWaiting > 0 && (
        <div className="alert alert-gold enter" role="status">
          <Inbox size={18} aria-hidden style={{ flexShrink: 0 }} /> Tekshirilmagan javoblar: <strong>{totalWaiting}</strong> ta. Vazifadagi «Javoblar» tugmasini bosing.
        </div>
      )}
      <section className="card enter enter-1">
        <Async q={list}>
          {(items) =>
            items.length === 0 ? (
              <Empty
                icon={<NotebookPen size={26} />}
                title="Hali vazifa berilmagan"
                action={
                  <Button variant="primary" onClick={() => setEdit('new')} icon={<Plus size={18} />}>
                    Birinchi vazifani berish
                  </Button>
                }
              />
            ) : (
              <div>
                {items.map((h) => {
                  const due = dueLabel(h.dueDate);
                  return (
                    <article key={h.id} className="hw-item">
                      <div className="row-between">
                        <div className="row" style={{ gap: 8 }}>
                          <span className="badge badge-blue">{classLabel(h)}</span>
                          <span className="badge">{h.subjectName}</span>
                          <span className={`badge ${due.tone}`}>
                            {fmtDate(h.dueDate)} · {due.text}
                          </span>
                          {h.topicTitle && (
                            <span className="badge badge-cyan">
                              <BookOpen size={12} aria-hidden /> {h.topicTitle}
                            </span>
                          )}
                        </div>
                        <div className="cell-actions">
                          <Link to={`/app/homework/${h.id}`} className={`btn btn-sm ${waiting.get(h.id) ? 'btn-gold' : 'btn-ghost'}`}>
                            <Inbox size={15} aria-hidden /> Javoblar{waiting.get(h.id) ? ` (${waiting.get(h.id)})` : ''}
                          </Link>
                          <Button size="sm" variant="ghost" icon={<Pencil size={15} />} onClick={() => setEdit(h)}>
                            Tahrirlash
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="btn-icon"
                            aria-label="Vazifani o‘chirish"
                            loading={del.isPending && del.variables === h.id}
                            onClick={() => {
                              if (confirm(`«${h.title}» vazifasini o‘chirasizmi?`)) del.mutate(h.id);
                            }}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </div>
                      </div>
                      <strong>{h.title}</strong>
                      {h.description && <p>{h.description}</p>}
                    </article>
                  );
                })}
              </div>
            )
          }
        </Async>
      </section>
      {edit && (
        <HomeworkModal
          hw={edit === 'new' ? null : edit}
          initial={edit === 'new' ? initial : null}
          onClose={() => {
            setEdit(null);
            setInitial(null);
          }}
        />
      )}
      {ziyo && (
        <ZiyoMaterialModal
          onClose={() => setZiyo(false)}
          onUse={(draft) => {
            setZiyo(false);
            setInitial(draft);
            setEdit('new');
          }}
        />
      )}
    </>
  );
}

function HomeworkModal({ hw, initial, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const mine = useMyAssignments();
  const from = hw ?? initial;
  const [f, setF] = useState({ assignmentId: from?.assignmentId ?? '', title: from?.title ?? '', description: from?.description ?? '', dueDate: hw?.dueDate ?? '', topicId: from?.topicId ?? '' });
  const assignment = mine.data?.find((a) => a.id === f.assignmentId);
  const topics = useQuery({
    queryKey: ['topics', assignment?.subjectId, assignment?.gradeLevel],
    queryFn: () => api.get(`/api/topics?subjectId=${assignment.subjectId}&gradeLevel=${assignment.gradeLevel}`).then((r) => r.items),
    enabled: Boolean(assignment),
  });
  const m = useMutation({
    mutationFn: () =>
      hw
        ? api.patch(`/api/teacher/homework/${hw.id}`, { title: f.title.trim(), description: f.description.trim(), dueDate: f.dueDate, topicId: f.topicId || null })
        : api.post('/api/teacher/homework', { assignmentId: f.assignmentId, title: f.title.trim(), description: f.description.trim(), dueDate: f.dueDate, topicId: f.topicId || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-homework'] });
      toast(hw ? 'Vazifa yangilandi' : 'Vazifa berildi va yuborildi');
      onClose();
    },
  });
  const valid = (hw || f.assignmentId) && f.title.trim().length >= 2 && f.dueDate;
  const submit = (e) => {
    e.preventDefault();
    if (valid) m.mutate();
  };
  return (
    <Modal
      title={hw ? 'Vazifani tahrirlash' : 'Yangi uy vazifasi'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" type="submit" form="hw-form" loading={m.isPending} disabled={!valid}>
            {hw ? 'Saqlash' : 'Berish'}
          </Button>
        </>
      }
    >
      <form id="hw-form" className="form-grid" onSubmit={submit}>
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
        {!hw && (
          <Field label="Sinf va fan" htmlFor="hw-a">
            <select id="hw-a" className="select" value={f.assignmentId} onChange={(e) => setF({ ...f, assignmentId: e.target.value, topicId: '' })}>
              <option value="">Tanlang…</option>
              {mine.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {classLabel(a)} — {a.subjectName}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field
          label="Mavzu (ixtiyoriy)"
          htmlFor="hw-topic"
          hint={assignment && topics.data?.length === 0 ? 'Bu fan va sinf uchun mavzular hali kiritilmagan («Mavzular» bo‘limi).' : 'Mavzuning PDF materiallari vazifa bilan birga ko‘rsatiladi.'}
        >
          <select id="hw-topic" className="select" value={f.topicId} onChange={(e) => setF({ ...f, topicId: e.target.value })} disabled={!assignment || !topics.data?.length}>
            <option value="">Mavzusiz</option>
            {topics.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.position}. {t.title}
                {t.materialsCount ? ` (📎 ${t.materialsCount})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sarlavha" htmlFor="hw-t">
          <input id="hw-t" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} placeholder="Masalan: 12-mashq, 45-bet" />
        </Field>
        <Field label="Tavsif (ixtiyoriy)" htmlFor="hw-d">
          <textarea id="hw-d" className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={4000} />
        </Field>
        <Field label="Topshirish muddati" htmlFor="hw-due">
          <input id="hw-due" className="input" type="date" min={todayIso()} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} style={{ maxWidth: 220 }} />
        </Field>
      </form>
    </Modal>
  );
}
