import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarCheck2, Crown, Lock, NotebookPen, Star } from 'lucide-react';
import { Async, Empty } from './ui';
import { HomeworkStatusMini } from './Homework';
import { TimetableView, TodayTimetable, useClassTimetable } from './Timetable';
import { LessonRow } from './WeekSchedule';
import { dueLabel, fmtDate, gradeTone, schoolWeekday, STATUS_BADGE, STATUS_LABEL, WEEKDAYS } from '../lib/format';

export function TodayLessons({ o }) {
  const wd = schoolWeekday();
  const today = o.schedule.filter((l) => l.weekday === wd);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Bugun · {WEEKDAYS[wd]}</h2>
        {o.profile.className && <span className="badge badge-blue">{o.profile.className}</span>}
      </div>
      {wd === 7 ? (
        <p className="muted small">Bugun yakshanba — dam olish kuni.</p>
      ) : today.length === 0 ? (
        <p className="muted small">Bugun darslar yo‘q.</p>
      ) : (
        <ol className="lesson-list">
          {today.map((l) => (
            <LessonRow key={l.id} l={l} />
          ))}
        </ol>
      )}
    </section>
  );
}

export function HomeworkList({ o, limit }) {
  const items = limit ? o.homework.slice(0, limit) : o.homework;
  if (items.length === 0) return <Empty icon={<NotebookPen size={26} />} title="Yaqin kunlarga uy vazifasi yo‘q" text="O‘qituvchi vazifa berganda shu yerda va bildirishnomalarda ko‘rinadi." />;
  return (
    <div>
      {items.map((h) => {
        const due = dueLabel(h.dueDate);
        return (
          <article key={h.id} className="hw-item">
            <div className="row-between">
              <span className="badge">{h.subjectName}</span>
              <span className={`badge ${due.tone}`}>
                {fmtDate(h.dueDate)} · {due.text}
              </span>
            </div>
            <strong>{h.title}</strong>
            {h.description && <p>{h.description}</p>}
            <span className="tiny muted">{h.teacherName}</span>
          </article>
        );
      })}
    </div>
  );
}

/** "oxirgi 3 kun" / "oxirgi 3 oy" for headings; staff views (no window) say nothing. */
export const periodText = (o) => (o.history ? `oxirgi ${o.history.label}` : null);

/**
 * 3 days / 1 / 2 / 3 months of grades and attendance (the options and locks come from the server).
 * Without Premium the longer periods are locked: choosing one explains how to open them instead of
 * asking the server for data it would refuse.
 */
export function HistoryPeriod({ o, onChange }) {
  const [nudge, setNudge] = useState(false);
  const h = o.history;
  if (!h?.options || !onChange) return null;
  return (
    <div className="history-period">
      <div className="seg" role="group" aria-label="Davr">
        {h.options.map((p) => (
          <button
            key={p.key}
            type="button"
            data-tone="period"
            aria-pressed={h.key === p.key}
            aria-label={p.locked ? `${p.label} — Premium` : p.label}
            onClick={() => {
              setNudge(p.locked);
              if (!p.locked) onChange(p.key);
            }}
          >
            {p.label}
            {p.locked && <Lock size={13} aria-hidden style={{ marginLeft: 4 }} />}
          </button>
        ))}
      </div>
      {nudge && (
        <div className="alert alert-gold history-nudge" role="status">
          <Crown size={18} aria-hidden style={{ flexShrink: 0 }} />
          <span>
            3 oygacha bo‘lgan baholar, davomat va hisobot Premium obunada ochiladi. Bepul — oxirgi {h.freeDays} kun. <Link to="/app/premium">Tariflarni ko‘rish</Link>
          </span>
        </div>
      )}
    </div>
  );
}

export function Averages({ o }) {
  if (o.averages.length === 0) return <p className="muted small">Hozircha baholar yo‘q.</p>;
  return (
    <ul className="lesson-list">
      {o.averages.map((a) => (
        <li key={a.subject} className="stack" style={{ gap: 6 }}>
          <div className="row-between">
            <span style={{ fontWeight: 650 }}>{a.subject}</span>
            <span className="small">
              <strong className="num">{a.average.toFixed(2)}</strong> <span className="muted">· {a.count} ta</span>
            </span>
          </div>
          <div className="avg-bar" aria-hidden>
            <span style={{ width: `${(a.average / 5) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function GradesView({ o, period }) {
  const when = periodText(o);
  return (
    <div className="stack">
      {period}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="card-head">
            <h2>Fanlar bo‘yicha o‘rtacha</h2>
            {when && <span className="small muted">{when}</span>}
          </div>
          <Averages o={o} />
        </section>
        <section className="card">
          <div className="card-head">
            <h2>{when ? 'Baholar' : 'Barcha baholar'}</h2>
            {when && <span className="small muted">{when}</span>}
          </div>
          {o.grades.length === 0 ? (
            <Empty
              icon={<Star size={26} />}
              title={when ? `${when[0].toUpperCase()}${when.slice(1)}da baho yo‘q` : 'Hozircha baholar yo‘q'}
              text={o.history && !o.history.premium ? 'Oldingi baholar o‘chirilmagan — ular Premium obunada ko‘rinadi (3 oygacha).' : undefined}
            />
          ) : (
            <div className="table-wrap">
              <table className="table table-responsive">
                <thead>
                  <tr>
                    <th>Sana</th>
                    <th>Fan</th>
                    <th>Baho</th>
                    <th>Izoh</th>
                  </tr>
                </thead>
                <tbody>
                  {o.grades.map((g) => (
                    <tr key={g.id}>
                      <td data-label="Sana" className="small">
                        {fmtDate(g.gradedOn)}
                      </td>
                      <td data-label="Fan">{g.subjectName}</td>
                      <td data-label="Baho">
                        <span className={`badge ${gradeTone(g.value)}`}>{g.value}</span>
                      </td>
                      <td data-label="Izoh" className="small muted">
                        {g.comment ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function AttendanceView({ o, period }) {
  const s = o.attendance.summary;
  const total = s.present + s.absent + s.late + s.excused;
  return (
    <div className="stack">
      {period}
      <div className="stat-grid">
        {['present', 'absent', 'late', 'excused'].map((k) => (
          <div key={k} className="stat">
            <span className="stat-label">{STATUS_LABEL[k]}</span>
            <span className="stat-value">{s[k]}</span>
          </div>
        ))}
      </div>
      <section className="card">
        <div className="card-head">
          <h2>{o.history ? `Oxirgi ${o.history.label}` : 'So‘nggi 60 kun'}</h2>
          {total > 0 && <span className="small muted">Qatnashish: {Math.round(((s.present + s.late) / total) * 100)}%</span>}
        </div>
        {o.attendance.items.length === 0 ? (
          <Empty
            icon={<CalendarCheck2 size={26} />}
            title="Davomat yozuvlari yo‘q"
            text={o.history && !o.history.premium ? 'Bepul rejimda oxirgi 3 kun ko‘rinadi; oldingi yozuvlar Premium obunada.' : undefined}
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-responsive">
              <thead>
                <tr>
                  <th>Sana</th>
                  <th>Fan</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {o.attendance.items.map((a) => (
                  <tr key={a.id}>
                    <td data-label="Sana" className="small">
                      {fmtDate(a.date)}
                    </td>
                    <td data-label="Fan">{a.subjectName}</td>
                    <td data-label="Holat">
                      <span className={`badge ${STATUS_BADGE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function OverviewSummary({ o, linkHomework }) {
  return (
    <div className="grid-2" style={{ alignItems: 'start' }}>
      <TodayTimetable classId={o.profile.classId} className={o.profile.className} studentId={o.profile.id} />
      <section className="card">
        <div className="card-head">
          <h2>O‘rtacha baholar</h2>
          {periodText(o) && <span className="small muted">{periodText(o)}</span>}
        </div>
        <Averages o={o} />
      </section>
      <section className="card" style={{ gridColumn: '1 / -1' }}>
        <div className="card-head">
          <h2>Bajarilishi kerak bo‘lgan vazifalar</h2>
        </div>
        <HomeworkStatusMini studentId={o.profile.id} linkable={Boolean(linkHomework)} />
      </section>
    </div>
  );
}

/** The class timetable with times, teachers and rooms (and its PDF). */
export function ScheduleView({ o }) {
  // The student's own week: the whole class's lessons and only their group's.
  const q = useClassTimetable(o.profile.classId, o.profile.id);
  if (!o.profile.classId)
    return (
      <div className="card">
        <Empty title="Sinf biriktirilmagan" text="Ma’muriyatga murojaat qiling." />
      </div>
    );
  return <Async q={q}>{(t) => <TimetableView t={t} pdfUrl={`/api/timetable/class/${o.profile.classId}?format=pdf&student=${o.profile.id}`} />}</Async>;
}
