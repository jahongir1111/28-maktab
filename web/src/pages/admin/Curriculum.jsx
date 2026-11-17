import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Trash2, UserRoundCog } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { classLabel } from '../../lib/format';
import { useAssignments, useClasses, useSubjects, useTeachers } from '../../lib/queries';
import { useToast } from '../../lib/toast';

export default function AdminCurriculum() {
  return (
    <>
      <PageHeader eyebrow="Ma’muriyat" title="Fanlar va biriktiruv" subtitle="Qaysi o‘qituvchi qaysi sinfga qaysi fandan dars beradi." />
      <div className="grid-2 enter enter-1" style={{ alignItems: 'start' }}>
        <Subjects />
        <Assignments />
      </div>
    </>
  );
}

function Subjects() {
  const qc = useQueryClient();
  const toast = useToast();
  const subjects = useSubjects();
  const [name, setName] = useState('');
  const add = useMutation({
    mutationFn: () => api.post('/api/admin/subjects', { name: name.trim() }),
    onSuccess: () => {
      setName('');
      void qc.invalidateQueries({ queryKey: ['subjects'] });
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      toast('Fan qo‘shildi');
    },
  });
  const del = useMutation({
    mutationFn: (id) => api.del(`/api/admin/subjects/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['subjects'] });
      toast('Fan o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <section className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>Fanlar</h2>
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2) add.mutate();
        }}
      >
        <input className="input" style={{ flex: 1 }} placeholder="Masalan: Matematika" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Fan nomi" />
        <Button type="submit" variant="primary" loading={add.isPending} disabled={name.trim().length < 2} icon={<Plus size={18} />}>
          Qo‘shish
        </Button>
      </form>
      {add.error && <div className="alert alert-error">{errorText(add.error)}</div>}
      <Async q={subjects}>
        {(items) =>
          items.length === 0 ? (
            <Empty icon={<BookOpen size={26} />} title="Fanlar yo‘q" text="Maktabda o‘qitiladigan fanlarni kiriting." />
          ) : (
            <ul className="lesson-list">
              {items.map((s) => (
                <li key={s.id} className="lesson">
                  <span style={{ flex: 1, fontWeight: 650 }}>{s.name}</span>
                  <Button size="sm" variant="ghost" className="btn-icon" aria-label={`${s.name} fanini o‘chirish`} loading={del.isPending && del.variables === s.id} onClick={() => del.mutate(s.id)}>
                    <Trash2 size={15} />
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Async>
    </section>
  );
}

function Assignments() {
  const qc = useQueryClient();
  const toast = useToast();
  const [filterClass, setFilterClass] = useState('');
  const list = useAssignments(filterClass ? { classId: filterClass } : {});
  const classes = useClasses();
  const subjects = useSubjects();
  const teachers = useTeachers();
  const [f, setF] = useState({ teacherId: '', classId: '', subjectId: '', groupId: '' });
  const [reassign, setReassign] = useState(null);
  const groups = useQuery({
    queryKey: ['class-groups', f.classId],
    queryFn: () => api.get(`/api/admin/classes/${f.classId}/groups`),
    enabled: Boolean(f.classId),
  });
  const add = useMutation({
    mutationFn: () => api.post('/api/admin/assignments', { ...f, groupId: f.groupId || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['assignments'] });
      setF({ ...f, subjectId: '' });
      toast('Biriktirildi');
    },
  });
  const del = useMutation({
    mutationFn: (id) => api.del(`/api/admin/assignments/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['assignments'] });
      toast('Biriktiruv olib tashlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const ready = f.teacherId && f.classId && f.subjectId;
  return (
    <section className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>Dars biriktiruvlari</h2>
      </div>
      <div className="form-grid">
        <Field label="O‘qituvchi" htmlFor="as-t">
          <select id="as-t" className="select" value={f.teacherId} onChange={(e) => setF({ ...f, teacherId: e.target.value })}>
            <option value="">Tanlang…</option>
            {teachers.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-grid cols-2">
          <Field label="Sinf" htmlFor="as-c">
            <select id="as-c" className="select" value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value, groupId: '' })}>
              <option value="">Tanlang…</option>
              {classes.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fan" htmlFor="as-s">
            <select id="as-s" className="select" value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}>
              <option value="">Tanlang…</option>
              {subjects.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {f.classId && (groups.data?.items.length ?? 0) > 0 && (
          <Field label="Kimga" htmlFor="as-g" hint="Guruh tanlansa, darslar, vazifalar, baholar va davomat faqat shu guruh o‘quvchilariga tegishli bo‘ladi">
            <select id="as-g" className="select" value={f.groupId} onChange={(e) => setF({ ...f, groupId: e.target.value })}>
              <option value="">Butun sinf</option>
              {groups.data.divisions.length > 1
                ? groups.data.divisions.map((dv) => (
                    <optgroup key={dv} label={dv}>
                      {groups.data.items
                        .filter((g) => g.division === dv)
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.memberCount} o‘quvchi)
                          </option>
                        ))}
                    </optgroup>
                  ))
                : groups.data.items.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.memberCount} o‘quvchi)
                    </option>
                  ))}
            </select>
          </Field>
        )}
        {add.error && <div className="alert alert-error">{errorText(add.error)}</div>}
        <Button variant="primary" disabled={!ready} loading={add.isPending} onClick={() => add.mutate()} icon={<Plus size={18} />}>
          Biriktirish
        </Button>
      </div>
      <hr className="divider" />
      <div className="row-between">
        <span className="label">Mavjud biriktiruvlar</span>
        <select className="select" style={{ maxWidth: 170 }} value={filterClass} onChange={(e) => setFilterClass(e.target.value)} aria-label="Sinf bo‘yicha filtr">
          <option value="">Barcha sinflar</option>
          {classes.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <Async q={list}>
        {(items) =>
          items.length === 0 ? (
            <p className="small muted">Biriktiruvlar yo‘q.</p>
          ) : (
            <ul className="lesson-list">
              {items.map((a) => (
                <li key={a.id} className="lesson">
                  <span className="lesson-num" style={{ width: 'auto', padding: '0 10px' }}>
                    {a.className}
                  </span>
                  <div className="lesson-body" style={{ flex: 1 }}>
                    <strong>
                      {a.subjectName}
                      {a.groupName && (
                        <span className="badge badge-blue" style={{ marginLeft: 6 }}>
                          {a.groupName}
                        </span>
                      )}
                    </strong>
                    <span className="tiny muted">{a.teacherName}</span>
                  </div>
                  <Button size="sm" variant="ghost" className="btn-icon" aria-label={`${classLabel(a)} ${a.subjectName}: o‘qituvchini almashtirish`} onClick={() => setReassign(a)}>
                    <UserRoundCog size={15} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="btn-icon"
                    aria-label={`${classLabel(a)} ${a.subjectName}: biriktiruvni olib tashlash`}
                    loading={del.isPending && del.variables === a.id}
                    onClick={() => {
                      if (confirm('Biriktiruv olib tashlansinmi? Unda baholar, davomat yoki vazifalar bo‘lsa, u o‘chirilmaydi (tarix saqlanadi) — o‘qituvchini almashtiring.')) del.mutate(a.id);
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Async>
      {reassign && <ReassignModal assignment={reassign} teachers={teachers.data ?? []} onClose={() => setReassign(null)} />}
    </section>
  );
}

/** Another teacher takes the assignment over: its grades, homework and attendance stay. */
function ReassignModal({ assignment: a, teachers, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [teacherId, setTeacherId] = useState(a.teacherId);
  const m = useMutation({
    mutationFn: () => api.patch(`/api/admin/assignments/${a.id}`, { teacherId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['assignments'] });
      void qc.invalidateQueries({ queryKey: ['schedule'] });
      void qc.invalidateQueries({ queryKey: ['timetable'] });
      toast('O‘qituvchi almashtirildi — baholar, vazifalar va davomat saqlandi');
      onClose();
    },
  });
  return (
    <Modal
      title={`${a.className}${a.groupName ? ` · ${a.groupName}` : ''} — ${a.subjectName}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={m.isPending} disabled={teacherId === a.teacherId} onClick={() => m.mutate()}>
            Almashtirish
          </Button>
        </>
      }
    >
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <Field label="Yangi o‘qituvchi" htmlFor="ra-t" hint="Jadvaldagi darslari ham unga o‘tadi; u shu vaqtlarda bo‘sh bo‘lishi kerak">
        <select id="ra-t" className="select" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fullName}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}
