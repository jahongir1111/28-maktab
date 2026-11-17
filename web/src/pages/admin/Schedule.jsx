import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, CalendarDays, FileDown, Minus, Plus } from 'lucide-react';
import { Async, Button, Empty, Field, Modal, PageHeader, Tabs, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { WEEKDAYS } from '../../lib/format';
import { useAssignments, useClasses } from '../../lib/queries';
import { useToast } from '../../lib/toast';

const DAYS = [1, 2, 3, 4, 5, 6];

export default function AdminSchedule() {
  const classes = useClasses();
  const [classId, setClassId] = useState('');
  const [lessons, setLessons] = useState(7);
  const [slot, setSlot] = useState(null);

  useEffect(() => {
    if (!classId && classes.data?.[0]) setClassId(classes.data[0].id);
  }, [classes.data, classId]);

  const sched = useQuery({
    queryKey: ['schedule', classId],
    queryFn: () => api.get(`/api/schedule?classId=${classId}`).then((r) => r.items),
    enabled: Boolean(classId),
  });
  const maxUsed = Math.max(0, ...(sched.data?.map((s) => s.lessonNumber) ?? []));
  const rows = Math.max(lessons, maxUsed);
  const cls = classes.data?.find((c) => c.id === classId);
  const times = useQuery({ queryKey: ['lesson-times'], queryFn: () => api.get('/api/lesson-times').then((r) => r.items) });
  const timeOf = (n) => times.data?.find((t) => t.shift === (cls?.shift ?? 1) && t.lessonNumber === n);

  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Dars jadvali"
        subtitle="Katakni bosib dars qo‘ying yoki o‘zgartiring. Sinf guruhlari bir vaqtda turli darslarda bo‘lishi mumkin; o‘qituvchi va xona esa bir vaqtda faqat bitta joyda. Butun jadvalni Excel orqali «Import» bo‘limidan ham kiritish mumkin."
      />
      <section className="card stack enter enter-1">
        <div className="row">
          <Field label="Sinf" htmlFor="sc-class">
            <select id="sc-class" className="select" value={classId} onChange={(e) => setClassId(e.target.value)} style={{ minWidth: 160 }}>
              {classes.data?.length === 0 && <option value="">Sinflar yo‘q</option>}
              {classes.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kunlik darslar" htmlFor="sc-n">
            <select id="sc-n" className="select" value={lessons} onChange={(e) => setLessons(Number(e.target.value))}>
              {[5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          {cls && (
            <span className="badge badge-blue" style={{ alignSelf: 'flex-end', marginBottom: 10 }}>
              {cls.shift}-smena
            </span>
          )}
          {classId && (
            <a className="btn btn-sm" style={{ alignSelf: 'flex-end', marginBottom: 6 }} href={`/api/timetable/class/${classId}?format=pdf`} target="_blank" rel="noopener">
              <FileDown size={16} aria-hidden /> PDF
            </a>
          )}
        </div>
        {!classId ? (
          <Empty icon={<CalendarDays size={26} />} title="Avval sinf yarating" text="Jadval sinf bo‘yicha tuziladi." />
        ) : (
          <Async q={sched}>
            {(items) => (
              <div className="table-wrap">
                <table className="table sched-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      {DAYS.map((d) => (
                        <th key={d}>{WEEKDAYS[d]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: rows }, (_, i) => i + 1).map((n) => (
                      <tr key={n}>
                        <th scope="row">
                          {n}
                          {timeOf(n) && (
                            <span className="tiny muted" style={{ display: 'block', fontWeight: 500 }}>
                              {timeOf(n).startsAt}
                            </span>
                          )}
                        </th>
                        {DAYS.map((d) => {
                          // One whole-class lesson, or one lesson per group at the same time.
                          const here = items.filter((s) => s.weekday === d && s.lessonNumber === n);
                          return (
                            <td key={d} style={{ padding: 4 }}>
                              <button
                                type="button"
                                className="slot"
                                data-filled={here.length > 0}
                                onClick={() => setSlot({ weekday: d, lessonNumber: n, current: here })}
                                aria-label={`${WEEKDAYS[d]}, ${n}-dars: ${here.length ? here.map((c) => (c.groupName ? `${c.subjectName} (${c.groupName})` : c.subjectName)).join(', ') : 'bo‘sh'}`}
                              >
                                {here.length ? (
                                  here.map((cur) => (
                                    <span key={cur.id} className="slot-lesson">
                                      <strong>
                                        {cur.subjectName}
                                        {cur.groupName && <span className="slot-group"> · {cur.groupName}</span>}
                                      </strong>
                                      <span className="tiny muted">
                                        {cur.teacherName.split(' ')[0]}
                                        {cur.room ? ` · ${cur.room}` : ''}
                                      </span>
                                    </span>
                                  ))
                                ) : (
                                  <Plus size={16} style={{ margin: '0 auto' }} aria-hidden />
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Async>
        )}
      </section>
      {slot && classId && <SlotModal classId={classId} slot={slot} onClose={() => setSlot(null)} />}
      <BellsEditor />
    </>
  );
}
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Why a bell schedule cannot be saved yet (same rules as the server), or null. */
function bellsProblem(rows) {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!HHMM.test(r.startsAt) || !HHMM.test(r.endsAt)) return `${i + 1}-dars: vaqtni to‘liq kiriting`;
    if (r.startsAt >= r.endsAt) return `${i + 1}-dars: boshlanish vaqti tugashidan oldin bo‘lsin`;
    if (i > 0 && rows[i - 1].endsAt > r.startsAt) return `${i + 1}-dars oldingi dars tugamasdan boshlanadi`;
  }
  return null;
}

const addMinutes = (hhmm, minutes) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** Bell schedule ("qo‘ng‘iroqlar jadvali") of each shift: lesson times shown everywhere. */
function BellsEditor() {
  const qc = useQueryClient();
  const toast = useToast();
  const [shift, setShift] = useState('1');
  const q = useQuery({ queryKey: ['lesson-times'], queryFn: () => api.get('/api/lesson-times').then((r) => r.items) });
  // Unsaved edits are kept per shift, so the rows on screen always belong to the selected shift.
  const [drafts, setDrafts] = useState({});
  const saved = (q.data ?? []).filter((t) => t.shift === Number(shift)).sort((a, b) => a.lessonNumber - b.lessonNumber);
  const rows =
    drafts[shift] ?? (saved.length ? saved.map((t) => ({ startsAt: t.startsAt, endsAt: t.endsAt })) : [{ startsAt: shift === '1' ? '08:00' : '13:30', endsAt: shift === '1' ? '08:45' : '14:15' }]);
  const edit = (next) => setDrafts((d) => ({ ...d, [shift]: next }));
  const save = useMutation({
    mutationFn: (v) => api.put(`/api/admin/lesson-times/${v.shift}`, { items: v.rows.map((r, i) => ({ lessonNumber: i + 1, startsAt: r.startsAt, endsAt: r.endsAt })) }),
    onSuccess: (_d, v) => {
      setDrafts((d) => ({ ...d, [v.shift]: undefined }));
      void qc.invalidateQueries({ queryKey: ['lesson-times'] });
      void qc.invalidateQueries({ queryKey: ['timetable'] });
      toast('Qo‘ng‘iroqlar jadvali saqlandi');
    },
  });
  const problem = bellsProblem(rows);
  return (
    <section className="card stack enter enter-2">
      <div className="card-head">
        <h2 className="icon-text">
          <BellRing size={18} aria-hidden /> Qo‘ng‘iroqlar jadvali
        </h2>
        <Tabs
          label="Smena"
          value={shift}
          onChange={(v) => {
            setShift(v);
            save.reset();
          }}
          items={[
            { value: '1', label: '1-smena' },
            { value: '2', label: '2-smena' },
          ]}
        />
      </div>
      <p className="tiny muted">Har bir darsning boshlanish va tugash vaqti. Sinfning smenasi «Sinflar» bo‘limida belgilanadi; jadval, PDF va botlarda shu vaqtlar ko‘rsatiladi.</p>
      {save.error && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error)}
        </div>
      )}
      <Async q={q}>
        {() => (
          <div className="bells">
            {rows.map((r, i) => (
              <div key={i} className="bell-row">
                <strong className="small">{i + 1}-dars</strong>
                <input
                  className="input"
                  type="time"
                  aria-label={`${i + 1}-dars boshlanishi`}
                  value={r.startsAt}
                  onChange={(e) => edit(rows.map((x, k) => (k === i ? { ...x, startsAt: e.target.value } : x)))}
                />
                <input
                  className="input"
                  type="time"
                  aria-label={`${i + 1}-dars tugashi`}
                  value={r.endsAt}
                  onChange={(e) => edit(rows.map((x, k) => (k === i ? { ...x, endsAt: e.target.value } : x)))}
                />
                <span />
              </div>
            ))}
            {problem && (
              <span className="field-error" role="status">
                {problem}
              </span>
            )}
            <div className="row" style={{ gap: 8 }}>
              <Button
                size="sm"
                icon={<Plus size={15} />}
                disabled={rows.length >= 10}
                onClick={() => {
                  // Next lesson: 5-minute break, 45-minute lesson after the last one.
                  const start = addMinutes(rows.at(-1).endsAt, 5);
                  edit([...rows, { startsAt: start, endsAt: addMinutes(start, 45) }]);
                }}
              >
                Dars qo‘shish
              </Button>
              <Button size="sm" variant="ghost" icon={<Minus size={15} />} disabled={rows.length <= 1} onClick={() => edit(rows.slice(0, -1))}>
                Oxirgisini olib tashlash
              </Button>
              <Button size="sm" variant="primary" loading={save.isPending} disabled={problem !== null} onClick={() => save.mutate({ shift, rows })}>
                Saqlash
              </Button>
            </div>
          </div>
        )}
      </Async>
    </section>
  );
}

function SlotModal({ classId, slot, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const assignments = useAssignments({ classId });
  const lessons = slot.current ?? [];
  // Editing one of the lessons in the slot, or adding (a group's lesson next to another group's).
  const [editing, setEditing] = useState(lessons.length === 1 ? lessons[0] : null);
  const [assignmentId, setAssignmentId] = useState(editing?.assignmentId ?? '');
  const [room, setRoom] = useState(editing?.room ?? '');
  const pick = (l) => {
    setEditing(l);
    setAssignmentId(l?.assignmentId ?? '');
    setRoom(l?.room ?? '');
  };
  const done = (msg) => {
    void qc.invalidateQueries({ queryKey: ['schedule'] });
    void qc.invalidateQueries({ queryKey: ['timetable'] });
    toast(msg);
    onClose();
  };
  const save = useMutation({
    // replaceId: the lesson being edited is the one replaced (also by another group's or the whole class's lesson).
    mutationFn: () => api.put('/api/admin/schedule', { assignmentId, weekday: slot.weekday, lessonNumber: slot.lessonNumber, room: room.trim() || null, replaceId: editing?.id ?? null }),
    onSuccess: () => done('Jadval saqlandi'),
  });
  const remove = useMutation({ mutationFn: (id) => api.del(`/api/admin/schedule/${id}`), onSuccess: () => done('Dars olib tashlandi') });
  const label = (a) => `${a.subjectName}${a.groupName ? ` (${a.groupName})` : ''} — ${a.teacherName}`;
  return (
    <Modal
      title={`${WEEKDAYS[slot.weekday]}, ${slot.lessonNumber}-dars`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" disabled={!assignmentId} loading={save.isPending} onClick={() => save.mutate()}>
            Saqlash
          </Button>
        </>
      }
    >
      {(save.error || remove.error) && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error ?? remove.error)}
        </div>
      )}
      {lessons.length > 0 && (
        <ul className="lesson-list" aria-label="Shu vaqtdagi darslar">
          {lessons.map((l) => (
            <li key={l.id} className="lesson" data-active={editing?.id === l.id}>
              <div className="lesson-body" style={{ flex: 1 }}>
                <strong>
                  {l.subjectName}
                  {l.groupName && (
                    <span className="badge badge-blue" style={{ marginLeft: 6 }}>
                      {l.groupName}
                    </span>
                  )}
                </strong>
                <span className="tiny muted">
                  {l.teacherName}
                  {l.room ? ` · ${l.room}` : ''}
                </span>
              </div>
              <Button size="sm" onClick={() => pick(l)} aria-pressed={editing?.id === l.id}>
                O‘zgartirish
              </Button>
              <Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === l.id} onClick={() => remove.mutate(l.id)}>
                Olib tashlash
              </Button>
            </li>
          ))}
        </ul>
      )}
      {lessons.length > 0 && lessons.every((l) => l.groupName) && (
        <Button size="sm" icon={<Plus size={15} />} onClick={() => pick(null)} aria-pressed={!editing}>
          Boshqa guruh darsini qo‘shish
        </Button>
      )}
      <Field
        label={editing ? 'Fan va o‘qituvchi' : lessons.length ? 'Yangi guruh darsi' : 'Fan va o‘qituvchi'}
        htmlFor="sl-a"
        hint={
          assignments.data?.length === 0
            ? 'Bu sinfga hali fan biriktirilmagan («Fanlar va biriktiruv» bo‘limi)'
            : 'Bir bo‘linishning guruh darslari bir vaqtda bo‘lishi mumkin; butun sinf darsi esa shu vaqtni to‘liq egallaydi'
        }
      >
        <select id="sl-a" className="select" value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
          <option value="">Tanlang…</option>
          {assignments.data?.map((a) => (
            <option key={a.id} value={a.id}>
              {label(a)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Xona (ixtiyoriy)" htmlFor="sl-r">
        <input id="sl-r" className="input" value={room} onChange={(e) => setRoom(e.target.value)} maxLength={30} />
      </Field>
      <p className="tiny muted">O‘zgarish sinf o‘quvchilari va ota-onalariga bildirishnoma sifatida yuboriladi.</p>
    </Modal>
  );
}
