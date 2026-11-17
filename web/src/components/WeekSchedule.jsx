import { CalendarDays } from 'lucide-react';
import { Empty } from './ui';
import { classLabel, schoolWeekday, WEEKDAYS } from '../lib/format';

/** Weekly schedule as day cards; `showClass` for teacher view. */
export function WeekSchedule({ items, showClass }) {
  const today = schoolWeekday();
  if (items.length === 0)
    return (
      <div className="card">
        <Empty icon={<CalendarDays size={26} />} title="Dars jadvali hali kiritilmagan" text="Jadval ma’muriyat tomonidan kiritilgach shu yerda ko‘rinadi." />
      </div>
    );
  return (
    <div className="week-grid">
      {[1, 2, 3, 4, 5, 6].map((d) => {
        const lessons = items.filter((l) => l.weekday === d);
        return (
          <section key={d} className="card day-card" data-today={d === today}>
            <h3>
              {WEEKDAYS[d]}
              {d === today && <span className="badge badge-gold">bugun</span>}
            </h3>
            {lessons.length === 0 ? (
              <p className="small muted">Darslar yo‘q</p>
            ) : (
              <ol className="lesson-list">
                {lessons.map((l) => (
                  <LessonRow key={l.id} l={l} showClass={showClass} />
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function LessonRow({ l, showClass }) {
  return (
    <li className="lesson">
      <span className="lesson-num">{l.lessonNumber}</span>
      <div className="lesson-body">
        <strong>
          {showClass ? `${classLabel(l)} — ${l.subjectName}` : l.subjectName}
          {!showClass && l.groupName ? ` · ${l.groupName}` : ''}
        </strong>
        <span className="tiny muted">{showClass ? (l.room ? `${l.room}-xona` : '') : `${l.teacherName}${l.room ? ` · ${l.room}-xona` : ''}`}</span>
      </div>
    </li>
  );
}
