import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, School, Trash2, Users } from 'lucide-react';
import { ClassGroupsModal } from '../../components/ClassGroups';
import { Async, Button, Empty, Field, Modal, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { useClasses, useTeachers } from '../../lib/queries';
import { useToast } from '../../lib/toast';

export default function AdminClasses() {
  const classes = useClasses();
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const [groupsOf, setGroupsOf] = useState(null);
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Sinflar"
        subtitle="Sinf, xona va sinf rahbari. Sinf rahbarini bu yerda yoki «Foydalanuvchilar»da o‘qituvchi ismini bosib tayinlang."
        actions={
          <Button variant="primary" icon={<Plus size={18} />} onClick={() => setEdit('new')}>
            Sinf qo‘shish
          </Button>
        }
      />
      <section className="enter enter-1">
        <Async q={classes}>
          {(items) =>
            items.length === 0 ? (
              <div className="card">
                <Empty
                  icon={<School size={26} />}
                  title="Hali sinflar yo‘q"
                  text="Masalan: 5-A, 5-B, 9-A. Sinflardan keyin o‘quvchilarni ularga biriktirasiz."
                  action={
                    <Button variant="primary" onClick={() => setEdit('new')} icon={<Plus size={18} />}>
                      Birinchi sinfni qo‘shish
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="grid-auto">
                {items.map((c) => (
                  <article key={c.id} className="card card-lift stack" style={{ gap: 10 }}>
                    <div className="row-between">
                      <h2 style={{ fontSize: 28 }}>{c.name}</h2>
                      <span className="badge badge-gold">{c.gradeLevel}-sinf</span>
                    </div>
                    <div className="small muted">
                      <div>
                        O‘quvchilar: <strong style={{ color: 'var(--ink)' }}>{c.studentCount}</strong>
                      </div>
                      <div>
                        Xona: {c.room ?? '—'} · {c.shift ?? 1}-smena
                      </div>
                      <div>
                        Sinf rahbari:{' '}
                        {c.homeroomTeacherName ?? (
                          <button type="button" className="name-link" onClick={() => setEdit(c)} aria-label={`${c.name} sinfiga sinf rahbarini tayinlash`}>
                            tayinlanmagan — tayinlash
                          </button>
                        )}
                      </div>
                      <div>Guruhlar: {c.groupCount ? `${c.groupCount} ta` : 'yo‘q'}</div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <Button size="sm" icon={<Pencil size={15} />} onClick={() => setEdit(c)}>
                        Tahrirlash
                      </Button>
                      <Button size="sm" icon={<Users size={15} />} onClick={() => setGroupsOf(c)}>
                        Guruhlar
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Trash2 size={15} />} onClick={() => setDel(c)} aria-label={`${c.name} sinfini o‘chirish`}>
                        O‘chirish
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )
          }
        </Async>
      </section>
      {edit && <ClassModal cls={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {del && <DeleteClass cls={del} onClose={() => setDel(null)} />}
      {groupsOf && <ClassGroupsModal cls={groupsOf} onClose={() => setGroupsOf(null)} />}
    </>
  );
}

function ClassModal({ cls, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const teachers = useTeachers();
  const [f, setF] = useState({ name: cls?.name ?? '', gradeLevel: cls?.gradeLevel ?? 5, room: cls?.room ?? '', homeroomTeacherId: cls?.homeroomTeacherId ?? '', shift: cls?.shift ?? 1 });
  const m = useMutation({
    mutationFn: () => {
      const body = { name: f.name.trim(), gradeLevel: Number(f.gradeLevel), room: f.room.trim() || null, homeroomTeacherId: f.homeroomTeacherId || null, shift: Number(f.shift) === 2 ? 2 : 1 };
      return cls ? api.patch(`/api/admin/classes/${cls.id}`, body) : api.post('/api/admin/classes', body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      toast(cls ? 'Sinf yangilandi' : 'Sinf qo‘shildi');
      onClose();
    },
  });
  return (
    <Modal
      title={cls ? `${cls.name} sinfi` : 'Yangi sinf'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={m.isPending} disabled={!f.name.trim()} onClick={() => m.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <div className="form-grid cols-2">
        <Field label="Nomi" htmlFor="c-name" hint="masalan: 7-A">
          <input id="c-name" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={20} autoComplete="off" />
        </Field>
        <Field label="Parallel (1–11)" htmlFor="c-grade">
          <select id="c-grade" className="select" value={f.gradeLevel} onChange={(e) => setF({ ...f, gradeLevel: Number(e.target.value) })}>
            {Array.from({ length: 11 }, (_, i) => i + 1).map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Smena" htmlFor="c-shift" hint="Dars vaqtlari shu smenaning qo‘ng‘iroqlar jadvalidan olinadi">
        <select id="c-shift" className="select" value={f.shift} onChange={(e) => setF({ ...f, shift: Number(e.target.value) })} style={{ maxWidth: 160 }}>
          <option value={1}>1-smena</option>
          <option value={2}>2-smena</option>
        </select>
      </Field>
      <Field label="Xona (ixtiyoriy)" htmlFor="c-room">
        <input id="c-room" className="input" value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} maxLength={30} />
      </Field>
      <Field
        label="Sinf rahbari"
        htmlFor="c-teacher"
        hint={teachers.data?.length === 0 ? 'Hali o‘qituvchi hisoblari yo‘q' : 'Tanlangan o‘qituvchiga (va avvalgisiga) sayt, ilova va Telegram orqali xabar boradi'}
      >
        <select id="c-teacher" className="select" value={f.homeroomTeacherId} onChange={(e) => setF({ ...f, homeroomTeacherId: e.target.value })}>
          <option value="">— Tanlanmagan —</option>
          {/* The current one stays selectable even if switched off since (saving the room keeps them). */}
          {cls?.homeroomTeacherId && !teachers.data?.some((t) => t.id === cls.homeroomTeacherId) && (
            <option value={cls.homeroomTeacherId}>{cls.homeroomTeacherName ?? 'Joriy sinf rahbari'} (faol emas)</option>
          )}
          {teachers.data?.map((t) => {
            const others = (t.homeroomClasses ?? []).filter((n) => n !== cls?.name);
            return (
              <option key={t.id} value={t.id}>
                {t.fullName}
                {others.length ? ` — ${others.join(', ')} sinf rahbari` : ''}
              </option>
            );
          })}
        </select>
      </Field>
    </Modal>
  );
}

function DeleteClass({ cls, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.del(`/api/admin/classes/${cls.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      toast('Sinf o‘chirildi');
      onClose();
    },
  });
  return (
    <Modal
      title={`${cls.name} sinfini o‘chirish`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>
            O‘chirish
          </Button>
        </>
      }
    >
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <p>Sinfning dars biriktiruvlari, jadvali va guruhlari ham o‘chiriladi. Sinfda o‘quvchilar yoki baholar, davomat, vazifalar tarixi bo‘lsa, sinf o‘chirilmaydi.</p>
    </Modal>
  );
}
