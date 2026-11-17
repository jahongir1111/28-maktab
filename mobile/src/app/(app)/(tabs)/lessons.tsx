import { useState } from 'react';
import { WeekLessons } from '../../../components/features';
import { Screen } from '../../../components/Screen';
import { Async } from '../../../components/ui';
import { useAuth } from '../../../lib/auth';
import { useMyOverview, useTeacherSchedule } from '../../../lib/queries';

/** Weekly timetable: the student's class schedule or the teacher's own lessons. */
export default function Lessons() {
  const { user } = useAuth();
  return user?.role === 'teacher' ? <TeacherLessons /> : <StudentLessons />;
}

function StudentLessons() {
  const o = useMyOverview();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      title="Dars jadvali"
      subtitle={o.data?.profile.className ? `${o.data.profile.className} sinf` : undefined}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void o.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Async q={o}>{(d) => <WeekLessons items={d.schedule} />}</Async>
    </Screen>
  );
}

function TeacherLessons() {
  const s = useTeacherSchedule();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      title="Dars jadvali"
      subtitle="Sizning darslaringiz"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void s.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Async q={s}>{(items) => <WeekLessons items={items} showClass />}</Async>
    </Screen>
  );
}
