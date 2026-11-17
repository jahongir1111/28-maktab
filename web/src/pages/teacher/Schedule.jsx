import { Async, PageHeader } from '../../components/ui';
import { TimetableView, useTeacherTimetable } from '../../components/Timetable';
import { useAuth } from '../../lib/auth';

export default function TeacherSchedule() {
  const { user } = useAuth();
  const q = useTeacherTimetable(user?.id);
  return (
    <>
      <PageHeader eyebrow="O‘qituvchi" title="Dars jadvalim" subtitle="Kun bo‘yicha: dars vaqti, sinf, fan va xona." />
      <div className="enter enter-1">
        <Async q={q}>{(t) => <TimetableView t={t} pdfUrl={user ? `/api/timetable/teacher/${user.id}?format=pdf` : undefined} />}</Async>
      </div>
    </>
  );
}
