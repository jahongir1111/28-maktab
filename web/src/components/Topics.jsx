import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { BookOpen, ChevronDown, ChevronUp, FilePlus2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import { useToast } from '../lib/toast';

import { FilePicker, StoredFile } from './Files';
import { Async, Button, Empty, Field, ListSkeleton, Modal, errorText } from './ui';

/**
 * Curriculum topics by subject and grade with their PDF materials and linked homework.
 * Teachers of the subject at that grade (and admins) can add topics and PDFs; students and
 * parents (with `studentId`) only read.
 */
export function TopicsBrowser({ studentId }) {
  const { user } = useAuth();
  const editor = user?.role === 'teacher' || user?.role === 'admin';
  const scopes = useQuery({ queryKey: ['topic-scopes', studentId ?? 'me'], queryFn: () => api.get(`/api/topics/scopes${qs({ studentId })}`).then((r) => r.items) });
  const [scopeKey, setScopeKey] = useState('');
  useEffect(() => {
    if (!scopeKey && scopes.data?.[0]) setScopeKey(`${scopes.data[0].subjectId}:${scopes.data[0].gradeLevel}`);
  }, [scopes.data, scopeKey]);
  const scope = scopes.data?.find((s) => `${s.subjectId}:${s.gradeLevel}` === scopeKey);
  const [adding, setAdding] = useState(false);

  return (
    <section className="card stack">
      <Async q={scopes}>
        {(items) =>
          items.length === 0 ? (
            <Empty icon={<BookOpen size={26} />} title="Fanlar hali biriktirilmagan" text="Sinfga fan va o‘qituvchi biriktirilgach, mavzular shu yerda ko‘rinadi." />
          ) : (
            <>
              <div className="row-between">
                <Field label="Fan va sinf" htmlFor="tp-scope">
                  <select id="tp-scope" className="select" value={scopeKey} onChange={(e) => setScopeKey(e.target.value)} style={{ minWidth: 220 }}>
                    {items.map((s) => (
                      <option key={`${s.subjectId}:${s.gradeLevel}`} value={`${s.subjectId}:${s.gradeLevel}`}>
                        {s.subjectName} · {s.gradeLevel}-sinf
                      </option>
                    ))}
                  </select>
                </Field>
                {editor && scope && (
                  <Button variant="primary" icon={<Plus size={18} />} onClick={() => setAdding(true)}>
                    Mavzu qo‘shish
                  </Button>
                )}
              </div>
              {scope && <TopicList scope={scope} editor={editor} />}
              {adding && scope && <TopicForm scope={scope} onClose={() => setAdding(false)} />}
            </>
          )
        }
      </Async>
    </section>
  );
}

function TopicList({ scope, editor }) {
  const [open, setOpen] = useState(null);
  const q = useQuery({
    queryKey: ['topics', scope.subjectId, scope.gradeLevel],
    queryFn: () => api.get(`/api/topics${qs({ subjectId: scope.subjectId, gradeLevel: scope.gradeLevel })}`).then((r) => r.items),
  });
  return (
    <Async q={q}>
      {(items) =>
        items.length === 0 ? (
          <Empty
            icon={<BookOpen size={26} />}
            title="Mavzular hali kiritilmagan"
            text={editor ? '«Mavzu qo‘shish» tugmasi yoki ma’muriyatning Excel importi (tematik reja) orqali qo‘shing.' : 'O‘qituvchi mavzularni kiritgach shu yerda ko‘rinadi.'}
          />
        ) : (
          <ol className="roster" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {items.map((t) => (
              <li key={t.id} className="stack" style={{ gap: 0 }}>
                <button type="button" className="roster-row" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
                  <span className="lesson-num">{t.position}</span>
                  <span className="name">{t.title}</span>
                  {t.quarter && <span className="badge">{t.quarter}-chorak</span>}
                  {Boolean(t.materialsCount) && <span className="badge badge-blue">📎 {t.materialsCount}</span>}
                  {open === t.id ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
                </button>
                {open === t.id && <TopicPanel id={t.id} scope={scope} onDeleted={() => setOpen(null)} />}
              </li>
            ))}
          </ol>
        )
      }
    </Async>
  );
}

function TopicPanel({ id, scope, onDeleted }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['topic', id], queryFn: () => api.get(`/api/topics/${id}`) });
  const [files, setFiles] = useState([]);
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['topic', id] });
    void qc.invalidateQueries({ queryKey: ['topics'] });
  };
  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      if (title.trim()) form.append('title', title.trim());
      form.append('file', files[0]);
      return api.upload(`/api/topics/${id}/materials`, form);
    },
    onSuccess: () => {
      setFiles([]);
      setTitle('');
      refresh();
      toast('Material qo‘shildi — o‘quvchilarga xabar yuborildi');
    },
  });
  const delMaterial = useMutation({
    mutationFn: (materialId) => api.del(`/api/materials/${materialId}`),
    onSuccess: () => {
      refresh();
      toast('Material o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const delTopic = useMutation({
    mutationFn: () => api.del(`/api/topics/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['topics'] });
      toast('Mavzu o‘chirildi');
      onDeleted();
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <div className="stack" style={{ padding: '12px 4px 16px 44px', gap: 12 }}>
      <Async q={q} skeleton={<ListSkeleton rows={2} />}>
        {(d) => (
          <>
            {d.topic.description && (
              <p className="small" style={{ whiteSpace: 'pre-wrap' }}>
                {d.topic.description}
              </p>
            )}
            {(user?.role === 'student' || user?.role === 'parent') && (
              <div>
                <Link
                  className="btn btn-sm btn-gold"
                  to={`/app/assistant?${new URLSearchParams({
                    ask: `«${d.topic.title}» mavzusini ${scope?.gradeLevel ?? ''}-sinf ${scope?.subjectName ? `${scope.subjectName} darsi` : 'darsi'} uchun sodda qilib tushuntirib bering: asosiy tushunchalar, 2 ta misol va o‘zimni tekshirish uchun 3 ta savol (javoblarini oxirida).`,
                  }).toString()}`}
                >
                  <Sparkles size={15} aria-hidden /> Ziyo tushuntirsin
                </Link>
              </div>
            )}
            {(d.topic.hours || d.topic.quarter) && (
              <span className="tiny muted">
                {d.topic.quarter ? `${d.topic.quarter}-chorak` : ''}
                {d.topic.quarter && d.topic.hours ? ' · ' : ''}
                {d.topic.hours ? `${d.topic.hours} soat` : ''}
              </span>
            )}
            <div className="stack" style={{ gap: 6 }}>
              <strong className="small">Materiallar</strong>
              {d.materials.length === 0 ? (
                <span className="small muted">Hali yuklanmagan.</span>
              ) : (
                d.materials.map((m) => (
                  <div key={m.id} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <StoredFile file={m.file} title={m.title} />
                    </div>
                    {d.canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="btn-icon"
                        aria-label={`${m.title} — o‘chirish`}
                        loading={delMaterial.isPending && delMaterial.variables === m.id}
                        onClick={() => confirm(`«${m.title}» o‘chirilsinmi?`) && delMaterial.mutate(m.id)}
                      >
                        <Trash2 size={15} />
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
            {d.homework.length > 0 && (
              <div className="stack" style={{ gap: 4 }}>
                <strong className="small">Shu mavzu bo‘yicha vazifalar</strong>
                {d.homework.map((h) => (
                  <span key={h.id} className="small">
                    {h.className}: {h.title} <span className="muted">· {fmtDate(h.dueDate)}</span>
                  </span>
                ))}
              </div>
            )}
            {d.canEdit && (
              <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                <strong className="small">PDF material qo‘shish</strong>
                <FilePicker files={files} onChange={setFiles} accept="pdf" maxMb={20} label="PDF faylni tanlang" />
                {files.length > 0 && (
                  <Field label="Nomi (ixtiyoriy — bo‘sh qolsa fayl nomi olinadi)" htmlFor={`mt-${id}`}>
                    <input id={`mt-${id}`} className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
                  </Field>
                )}
                {upload.error && (
                  <div className="alert alert-error" role="alert">
                    {errorText(upload.error)}
                  </div>
                )}
                <div className="row" style={{ gap: 8 }}>
                  <Button size="sm" variant="primary" icon={<FilePlus2 size={15} />} disabled={files.length === 0} loading={upload.isPending} onClick={() => upload.mutate()}>
                    Yuklash
                  </Button>
                  <Button size="sm" variant="ghost" icon={<Pencil size={15} />} onClick={() => setEditing(true)}>
                    Tahrirlash
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={15} />}
                    loading={delTopic.isPending}
                    onClick={() => confirm(`«${d.topic.title}» mavzusi va uning materiallari o‘chirilsinmi?`) && delTopic.mutate()}
                  >
                    Mavzuni o‘chirish
                  </Button>
                </div>
              </div>
            )}
            {editing && <TopicForm scope={{ subjectId: d.topic.subjectId, subjectName: d.topic.subjectName, gradeLevel: d.topic.gradeLevel }} topic={d.topic} onClose={() => setEditing(false)} />}
          </>
        )}
      </Async>
    </div>
  );
}

function TopicForm({ scope, topic, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    title: topic?.title ?? '',
    description: topic?.description ?? '',
    quarter: topic?.quarter ? String(topic.quarter) : '',
    hours: topic?.hours ? String(topic.hours) : '',
    position: topic ? String(topic.position) : '',
  });
  const m = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title.trim(),
        description: f.description.trim(),
        quarter: f.quarter ? Number(f.quarter) : null,
        hours: f.hours ? Number(f.hours) : null,
        ...(f.position ? { position: Number(f.position) } : {}),
      };
      return topic ? api.patch(`/api/topics/${topic.id}`, body) : api.post('/api/topics', { ...body, subjectId: scope.subjectId, gradeLevel: scope.gradeLevel });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['topics'] });
      if (topic) void qc.invalidateQueries({ queryKey: ['topic', topic.id] });
      toast(topic ? 'Mavzu yangilandi' : 'Mavzu qo‘shildi');
      onClose();
    },
  });
  const valid = f.title.trim().length >= 2;
  const submit = (e) => {
    e.preventDefault();
    if (valid) m.mutate();
  };
  return (
    <Modal
      title={topic ? 'Mavzuni tahrirlash' : `Yangi mavzu · ${scope.subjectName}, ${scope.gradeLevel}-sinf`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" type="submit" form="topic-form" loading={m.isPending} disabled={!valid}>
            Saqlash
          </Button>
        </>
      }
    >
      <form id="topic-form" className="form-grid" onSubmit={submit}>
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
        <Field label="Mavzu nomi" htmlFor="tf-title">
          <input id="tf-title" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={300} />
        </Field>
        <Field label="Izoh (ixtiyoriy)" htmlFor="tf-desc">
          <textarea id="tf-desc" className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={2000} />
        </Field>
        <div className="row" style={{ gap: 12 }}>
          <Field label="Tartib №" htmlFor="tf-pos" hint={topic ? undefined : 'Bo‘sh — oxiriga'}>
            <input
              id="tf-pos"
              className="input"
              inputMode="numeric"
              value={f.position}
              onChange={(e) => setF({ ...f, position: e.target.value.replace(/\D/g, '').slice(0, 3) })}
              style={{ maxWidth: 110 }}
            />
          </Field>
          <Field label="Chorak" htmlFor="tf-q">
            <select id="tf-q" className="select" value={f.quarter} onChange={(e) => setF({ ...f, quarter: e.target.value })}>
              <option value="">—</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}-chorak
                </option>
              ))}
            </select>
          </Field>
          <Field label="Soat" htmlFor="tf-h">
            <input id="tf-h" className="input" inputMode="numeric" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value.replace(/\D/g, '').slice(0, 3) })} style={{ maxWidth: 90 }} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
