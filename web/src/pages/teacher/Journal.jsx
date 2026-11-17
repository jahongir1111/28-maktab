import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, ClipboardList, FileSpreadsheet, Save, Trash2 } from 'lucide-react';
import { Async, Button, Empty, Field, PageHeader, Tabs, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { classLabel, fmtDate, gradeKindLabel, gradeTone, STATUS_LABEL, todayIso } from '../../lib/format';
import { useMyAssignments } from '../../lib/queries';
import { useToast } from '../../lib/toast';

export default function TeacherJournal() {
  const mine = useMyAssignments();
  const [params, setParams] = useSearchParams();
  const assignmentId = params.get('a') ?? '';
  const [tab, setTab] = useState('attendance');

  useEffect(() => {
    if (!assignmentId && mine.data?.[0]) setParams({ a: mine.data[0].id }, { replace: true });
  }, [assignmentId, mine.data, setParams]);

  const students = useQuery({
    queryKey: ['assignment-students', assignmentId],
    queryFn: () => api.get(`/api/teacher/assignments/${assignmentId}/students`).then((r) => r.items),
    enabled: Boolean(assignmentId),
  });

  return (
    <>
      <PageHeader eyebrow="O‘qituvchi" title="Sinf jurnali" subtitle="Davomat va baholar. O‘zgarishlar o‘quvchi va ota-onalarga bildirishnoma bo‘lib boradi." />
      <Async q={mine}>
        {(items) =>
          items.length === 0 ? (
            <div className="card">
              <Empty icon={<ClipboardList size={26} />} title="Sizga hali sinf biriktirilmagan" text="Ma’muriyat biriktirgach jurnal ochiladi." />
            </div>
          ) : (
            <section className="card stack enter enter-1">
              <div className="row-between">
                <Field label="Sinf va fan" htmlFor="j-a">
                  <select id="j-a" className="select" value={assignmentId} onChange={(e) => setParams({ a: e.target.value })} style={{ minWidth: 240 }}>
                    {items.map((a) => (
                      <option key={a.id} value={a.id}>
                        {classLabel(a)} — {a.subjectName}
                      </option>
                    ))}
                  </select>
                </Field>
                <Tabs
                  label="Jurnal bo‘limi"
                  value={tab}
                  onChange={setTab}
                  items={[
                    { value: 'attendance', label: 'Davomat' },
                    { value: 'grades', label: 'Baholar' },
                  ]}
                />
              </div>
              {assignmentId && (
                <div className="row journal-export" style={{ gap: 8 }}>
                  <span className="small muted">Oxirgi 3 oy, Excel yoki CSV:</span>
                  <a className="btn btn-sm" href={`/api/export/${tab === 'grades' ? 'grades' : 'attendance'}?assignmentId=${assignmentId}&format=xlsx`} download>
                    <FileSpreadsheet size={15} aria-hidden /> {tab === 'grades' ? 'Baholar' : 'Davomat'} (Excel)
                  </a>
                  <a className="btn btn-sm btn-ghost" href={`/api/export/${tab === 'grades' ? 'grades' : 'attendance'}?assignmentId=${assignmentId}&format=csv`} download>
                    CSV
                  </a>
                </div>
              )}
              {assignmentId && (
                <Async q={students}>
                  {(list) =>
                    list.length === 0 ? (
                      <Empty title="Sinfda o‘quvchilar yo‘q" text="O‘quvchilar ma’muriyat tomonidan sinfga qo‘shiladi." />
                    ) : tab === 'attendance' ? (
                      <Attendance key={assignmentId} assignmentId={assignmentId} students={list} />
                    ) : (
                      <Grades key={assignmentId} assignmentId={assignmentId} students={list} />
                    )
                  }
                </Async>
              )}
            </section>
          )
        }
      </Async>
    </>
  );
}

const STATUSES = ['present', 'absent', 'late', 'left_early', 'excused'];

function Attendance({ assignmentId, students }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [marks, setMarks] = useState({});
  // The teacher's short note per pupil (why late, left early…): kept with the mark, seen by the pupil and parents.
  const [notes, setNotes] = useState({});
  const [dirty, setDirty] = useState(false);
  const existing = useQuery({
    queryKey: ['attendance', assignmentId, date],
    queryFn: () => api.get(`/api/teacher/attendance?assignmentId=${assignmentId}&date=${date}`).then((r) => r.items),
  });
  useEffect(() => {
    if (!existing.data) return;
    const m = {};
    const n = {};
    for (const s of students) {
      const row = existing.data.find((e) => e.studentId === s.id);
      m[s.id] = row?.status ?? 'present';
      n[s.id] = row?.note ?? '';
    }
    setMarks(m);
    setNotes(n);
    setDirty(false);
  }, [existing.data, students]);

  const save = useMutation({
    mutationFn: () =>
      api.put('/api/teacher/attendance', {
        assignmentId,
        date,
        entries: students.map((s) => ({ studentId: s.id, status: marks[s.id] ?? 'present', note: (marks[s.id] ?? 'present') === 'present' ? null : notes[s.id]?.trim() || null })),
      }),
    onSuccess: () => {
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ['attendance', assignmentId, date] });
      toast('Davomat saqlandi');
    },
  });
  const counts = useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, left_early: 0, excused: 0 };
    for (const s of students) c[marks[s.id] ?? 'present']++;
    return c;
  }, [marks, students]);
  const recorded = (existing.data?.length ?? 0) > 0;

  return (
    <div className="stack">
      <div className="row-between">
        <div className="row">
          <Field label="Sana" htmlFor="att-date">
            <input id="att-date" className="input" type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
          <span className={`badge ${recorded ? 'badge-green' : 'badge-orange'}`} style={{ alignSelf: 'flex-end', marginBottom: 12 }}>
            {recorded ? 'yozilgan' : 'hali yozilmagan'}
          </span>
        </div>
        <Button
          size="sm"
          icon={<CheckCheck size={16} />}
          onClick={() => {
            setMarks(Object.fromEntries(students.map((s) => [s.id, 'present'])));
            setDirty(true);
          }}
        >
          Hammasi keldi
        </Button>
      </div>
      {existing.isPending ? (
        <p className="muted small">Yuklanmoqda…</p>
      ) : (
        <div>
          {students.map((s, i) => (
            <div key={s.id} className="journal-row">
              <span className="journal-name">
                <span className="muted num">{i + 1}.</span> {s.fullName}
              </span>
              <div className="seg" role="group" aria-label={`${s.fullName} davomati`}>
                {STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    data-tone={st}
                    aria-pressed={marks[s.id] === st}
                    onClick={() => {
                      setMarks((m) => ({ ...m, [s.id]: st }));
                      setDirty(true);
                    }}
                  >
                    {STATUS_LABEL[st]}
                  </button>
                ))}
              </div>
              {(marks[s.id] ?? 'present') !== 'present' && (
                <input
                  className="input journal-note"
                  placeholder="Izoh (ixtiyoriy)"
                  maxLength={200}
                  value={notes[s.id] ?? ''}
                  aria-label={`${s.fullName} uchun davomat izohi`}
                  onChange={(e) => {
                    setNotes((n) => ({ ...n, [s.id]: e.target.value }));
                    setDirty(true);
                  }}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {save.error && (
        <div className="alert alert-error" role="alert">
          {errorText(save.error)}
        </div>
      )}
      <div className="row-between">
        <span className="small muted">
          Keldi {counts.present} · Kelmadi {counts.absent} · Kechikdi {counts.late} · Erta ketdi {counts.left_early} · Sababli {counts.excused}
        </span>
        <Button variant="primary" icon={<Save size={18} />} loading={save.isPending} disabled={!dirty && recorded} onClick={() => save.mutate()}>
          Davomatni saqlash
        </Button>
      </div>
    </div>
  );
}

function Grades({ assignmentId, students }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [draft, setDraft] = useState({});
  // A lesson grade, or one final grade per pupil for a term / semester / the year.
  const [period, setPeriod] = useState('lesson:0');
  const [kind, term] = period.split(':');
  const history = useQuery({
    queryKey: ['grades', assignmentId],
    queryFn: () => api.get(`/api/teacher/grades?assignmentId=${assignmentId}`).then((r) => r.items),
  });
  const entries = students.filter((s) => draft[s.id]?.value).map((s) => ({ studentId: s.id, value: draft[s.id].value, comment: draft[s.id].comment.trim() || null }));
  const save = useMutation({
    mutationFn: () => api.post('/api/teacher/grades', { assignmentId, gradedOn: date, kind, term: Number(term), entries }),
    onSuccess: () => {
      setDraft({});
      void qc.invalidateQueries({ queryKey: ['grades', assignmentId] });
      toast(`${entries.length} ta baho saqlandi`);
    },
  });
  const fix = useMutation({
    mutationFn: (v) => api.patch(`/api/teacher/grades/${v.id}`, { value: v.value, reason: v.reason || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['grades', assignmentId] });
      toast('Baho tuzatildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const del = useMutation({
    mutationFn: ({ id, reason }) => api.del(`/api/teacher/grades/${id}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['grades', assignmentId] });
      toast('Baho o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <div className="stack-lg">
      <div className="stack">
        <div className="row">
          <Field label="Sana" htmlFor="gr-date">
            <input id="gr-date" className="input" type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ maxWidth: 200 }} />
          </Field>
          <Field label="Baho turi" hint={kind === 'lesson' ? 'Kuniga bir nechta bo‘lishi mumkin' : 'Har o‘quvchiga bittadan'} htmlFor="gr-kind">
            <select id="gr-kind" className="select" value={period} onChange={(e) => setPeriod(e.target.value)} style={{ maxWidth: 220 }}>
              <option value="lesson:0">Dars bahosi</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={`term:${n}`}>
                  {n}-chorak (yakuniy)
                </option>
              ))}
              <option value="semester:1">1-semestr (yakuniy)</option>
              <option value="semester:2">2-semestr (yakuniy)</option>
              <option value="year:0">Yillik (yakuniy)</option>
            </select>
          </Field>
        </div>
        <div>
          {students.map((s, i) => {
            const d = draft[s.id] ?? { comment: '' };
            return (
              <div key={s.id} className="journal-row">
                <span className="journal-name">
                  <span className="muted num">{i + 1}.</span> {s.fullName}
                </span>
                <div className="row" style={{ gap: 8 }}>
                  <div className="seg" role="group" aria-label={`${s.fullName} bahosi`}>
                    {[5, 4, 3, 2].map((v) => (
                      <button
                        key={v}
                        type="button"
                        data-tone={String(v)}
                        aria-pressed={d.value === v}
                        onClick={() => setDraft((m) => ({ ...m, [s.id]: { ...d, value: d.value === v ? undefined : v } }))}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  {d.value && (
                    <input
                      className="input"
                      style={{ minHeight: 38, maxWidth: 200 }}
                      placeholder="Izoh (ixtiyoriy)"
                      value={d.comment}
                      maxLength={300}
                      onChange={(e) => setDraft((m) => ({ ...m, [s.id]: { ...d, comment: e.target.value } }))}
                      aria-label={`${s.fullName} uchun izoh`}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {save.error && (
          <div className="alert alert-error" role="alert">
            {errorText(save.error)}
          </div>
        )}
        <div className="row-between">
          <span className="small muted">{entries.length ? `${entries.length} ta baho tanlandi` : 'Baho qo‘yish uchun raqamni bosing'}</span>
          <Button variant="primary" icon={<Save size={18} />} disabled={entries.length === 0} loading={save.isPending} onClick={() => save.mutate()}>
            Baholarni saqlash
          </Button>
        </div>
      </div>

      <div className="stack">
        <h3 style={{ fontSize: 20 }}>Qo‘yilgan baholar</h3>
        <Async q={history}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="small muted">Bu fan bo‘yicha hali baho qo‘yilmagan.</p>
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Sana</th>
                      <th>O‘quvchi</th>
                      <th>Baho</th>
                      <th>Izoh</th>
                      <th>
                        <span className="sr-only">Amallar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 100).map((g) => (
                      <tr key={g.id}>
                        <td data-label="Sana" className="small">
                          {fmtDate(g.gradedOn)}
                          {g.kind && g.kind !== 'lesson' && <span className="badge badge-gold"> {gradeKindLabel(g.kind, g.term)}</span>}
                        </td>
                        <td data-label="O‘quvchi">{g.studentName}</td>
                        <td data-label="Baho">
                          <select
                            className="select"
                            style={{ minHeight: 36, width: 72, padding: '4px 8px' }}
                            value={g.value}
                            aria-label={`${g.studentName} bahosini tuzatish`}
                            onChange={(e) => {
                              const value = Number(e.target.value);
                              // The reason is kept in the audit log and told to the pupil and parents.
                              const reason = prompt(`${g.studentName}: ${g.value} → ${value}. O‘zgartirish sababi:`, '');
                              if (reason !== null) fix.mutate({ id: g.id, value, reason: reason.trim() });
                            }}
                          >
                            {[5, 4, 3, 2, 1].map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                          <span className={`badge ${gradeTone(g.value)} sr-only`}>{g.value}</span>
                        </td>
                        <td data-label="Izoh" className="small muted">
                          {g.comment ?? '—'}
                        </td>
                        <td data-label="">
                          <div className="cell-actions">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="btn-icon"
                              aria-label="Bahoni o‘chirish"
                              loading={del.isPending && del.variables?.id === g.id}
                              onClick={() => {
                                if (!confirm(`${g.studentName}: ${g.value} bahosini o‘chirasizmi?`)) return;
                                const reason = prompt('O‘chirish sababi (audit jurnaliga yoziladi):', '');
                                if (reason !== null) del.mutate({ id: g.id, reason: reason.trim() });
                              }}
                            >
                              <Trash2 size={15} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Async>
      </div>
    </div>
  );
}
