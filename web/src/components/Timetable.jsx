import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Clock, FileDown, MapPin, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { classLabel, schoolWeekday, WEEKDAYS } from '../lib/format';

import { Async, Empty, Skeleton } from './ui';

/** A class's week; with `studentId` that student's own (the whole class's lessons and their group's). */
export const useClassTimetable = (classId, studentId) =>
  useQuery({
    queryKey: ['timetable', 'class', classId, studentId ?? null],
    queryFn: () => api.get(`/api/timetable/class/${classId}${studentId ? `?student=${studentId}` : ''}`),
    enabled: Boolean(classId),
  });
export const useTeacherTimetable = (teacherId) =>
  useQuery({ queryKey: ['timetable', 'teacher', teacherId], queryFn: () => api.get(`/api/timetable/teacher/${teacherId}`), enabled: Boolean(teacherId) });

/** The week laid out by weekday: lesson number, bell times, subject, teacher (or class) and room. */
export function TimetableView({ t, pdfUrl }) {
  const today = schoolWeekday();
  const empty = t.days.every((d) => d.lessons.length === 0);
  if (empty)
    return (
      <div className="card">
        <Empty icon={<CalendarDays size={26} />} title="Dars jadvali hali kiritilmagan" text="Jadval ma’muriyat tomonidan kiritilgach shu yerda ko‘rinadi." />
      </div>
    );
  return (
    <div className="stack">
      {pdfUrl && (
        <div className="row-between">
          <span className="small muted">{t.kind === 'class' && t.class ? `${t.class.name} sinf${t.class.shift === 2 ? ' · 2-smena' : ''}` : t.title}</span>
          <a className="btn btn-sm" href={pdfUrl} target="_blank" rel="noopener">
            <FileDown size={16} aria-hidden /> PDF
          </a>
        </div>
      )}
      <div className="week-grid">
        {t.days.map((d) => (
          <DayCard key={d.weekday} d={d} today={d.weekday === today} mode={t.kind} />
        ))}
      </div>
    </div>
  );
}

function DayCard({ d, today, mode }) {
  return (
    <section className="card day-card" data-today={today}>
      <h3>
        {d.name}
        {today && <span className="badge badge-gold">bugun</span>}
      </h3>
      {d.lessons.length === 0 ? (
        <p className="small muted">Darslar yo‘q</p>
      ) : (
        <ol className="lesson-list">
          {d.lessons.map((l) => (
            <li key={l.id} className="lesson">
              <span className="lesson-num">{l.lessonNumber}</span>
              <div className="lesson-body">
                <strong>
                  {mode === 'teacher' ? `${classLabel(l)} — ${l.subjectName}` : l.subjectName}
                  {mode !== 'teacher' && l.groupName ? ` · ${l.groupName}` : ''}
                </strong>
                <span className="lesson-meta tiny muted">
                  {l.startsAt && (
                    <span>
                      <Clock size={12} aria-hidden /> {l.startsAt}–{l.endsAt}
                    </span>
                  )}
                  {mode === 'class' && (
                    <span>
                      <UserRound size={12} aria-hidden /> {l.teacherName}
                    </span>
                  )}
                  {l.room && (
                    <span>
                      <MapPin size={12} aria-hidden /> {l.room}-xona
                    </span>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Today's lessons of a class with times (card for dashboards). */
export function TodayTimetable({ classId, className, studentId }) {
  const q = useClassTimetable(classId, studentId);
  const wd = schoolWeekday();
  return (
    <section className="card">
      <div className="card-head">
        <h2>Bugun · {WEEKDAYS[wd]}</h2>
        {className && <span className="badge badge-blue">{className}</span>}
      </div>
      {!classId ? (
        <p className="muted small">Sinf biriktirilmagan.</p>
      ) : wd === 7 ? (
        <p className="muted small">Bugun yakshanba — dam olish kuni.</p>
      ) : (
        <Async q={q} skeleton={<Skeleton h={160} />}>
          {(t) => {
            const day = t.days.find((d) => d.weekday === wd);
            if (!day || day.lessons.length === 0) return <p className="muted small">Bugun darslar yo‘q.</p>;
            return (
              <ol className="lesson-list">
                {day.lessons.map((l) => (
                  <li key={l.id} className="lesson">
                    <span className="lesson-num">{l.lessonNumber}</span>
                    <div className="lesson-body">
                      <strong>{l.subjectName}</strong>
                      <span className="tiny muted">
                        {l.startsAt ? `${l.startsAt}–${l.endsAt} · ` : ''}
                        {l.teacherName}
                        {l.room ? ` · ${l.room}-xona` : ''}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            );
          }}
        </Async>
      )}
    </section>
  );
}
