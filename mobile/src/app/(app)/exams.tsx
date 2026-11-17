import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { FlaskConical, Info } from '../../components/icons';
import { ExamList } from '../../components/modules';
import { Screen } from '../../components/Screen';
import { Async, Badge, Card, EmptyState, ListRow, ListSkeleton, Txt } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { classLabel, type Tone } from '../../lib/format';
import { useMyExams, useTeacherExams } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';
import type { ExamPhase, StudentExam, TeacherExam } from '../../lib/types';

/** Tests: a student takes them here; a teacher (or the administration) sees results. */
export default function ExamsScreen() {
  const { user } = useAuth();
  return user?.role === 'student' ? <StudentExams /> : <StaffExams />;
}

/**
 * When a test opens or closes, the list is fetched again — at the server's time, not the phone's (the
 * difference comes from the response). Long waits are re-armed every minute, since timers drift while
 * the phone sleeps; coming back to the app refetches anyway.
 */
function useOpeningRefresh(q: { data: { items: StudentExam[]; now: string } | undefined; dataUpdatedAt: number; refetch: () => unknown }) {
  const { data, dataUpdatedAt, refetch } = q;
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` re-arms a long wait every minute.
  useEffect(() => {
    if (!data) return;
    const offset = new Date(data.now).getTime() - dataUpdatedAt;
    const moments = data.items
      .flatMap((e) => [e.phase === 'scheduled' ? e.opensAt : null, e.phase === 'open' ? e.closesAt : null])
      .filter((m): m is string => Boolean(m))
      .map((m) => new Date(m).getTime());
    if (!moments.length) return;
    const wait = Math.max(1000, Math.min(...moments) - (Date.now() + offset) + 1500);
    const t = setTimeout(() => (wait <= 60_000 ? void refetch() : setTick((n) => n + 1)), Math.min(wait, 60_000));
    return () => clearTimeout(t);
  }, [data, dataUpdatedAt, refetch, tick]);
}

function StudentExams() {
  const { c } = useAppTheme();
  const q = useMyExams();
  useOpeningRefresh(q);
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      header={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Txt variant="bodySm" color={c.ink2}>
        Test belgilangan kun va vaqtda o‘zi ochiladi — shunda «Testni boshlash» tugmasi chiqadi. Javoblaringiz har o‘zgarishda saqlanadi, internet uzilsa ham yo‘qolmaydi.
      </Txt>
      <Async q={q} skeleton={<ListSkeleton rows={3} />}>
        {(d) => <ExamList items={d.items} canTake />}
      </Async>
    </Screen>
  );
}

const PHASE: Record<ExamPhase, { text: string; tone: Tone }> = {
  draft: { text: 'Qoralama', tone: 'neutral' },
  scheduled: { text: 'Rejalashtirilgan', tone: 'blue' },
  open: { text: 'Ochiq', tone: 'green' },
  ended: { text: 'Yakunlangan', tone: 'neutral' },
};

const staffLine = (e: TeacherExam) =>
  [
    classLabel(e),
    e.opensAt ? `${e.day}, ${e.time}` : null,
    `${e.questions} savol`,
    `topshirgan ${e.students}`,
    e.waiting ? `tekshirish kerak ${e.waiting}` : null,
    e.average !== null ? `o‘rtacha ${e.average}%` : null,
  ]
    .filter(Boolean)
    .join(' · ');

function StaffExams() {
  const { c } = useAppTheme();
  const q = useTeacherExams();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      header={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Card>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <Info size={18} color={c.primaryText} />
          <Txt variant="bodySm" color={c.ink2} style={{ flex: 1 }}>
            Testlar saytda «Imtihon va testlar» bo‘limida tuziladi — Word, PDF, Excel yoki matn faylidan ham yuklanadi. Bu yerda holati, kim topshirgani va natijalar ko‘rinadi.
          </Txt>
        </View>
      </Card>
      <Async q={q} skeleton={<ListSkeleton rows={4} />}>
        {(items) =>
          items.length === 0 ? (
            <Card>
              <EmptyState icon={FlaskConical} title="Hali test yo‘q" text="Saytda test tuzib (yoki fayldan yuklab) kun va vaqtini belgilasangiz, o‘quvchilarga bildirishnoma boradi." />
            </Card>
          ) : (
            <Card padded={false}>
              <View style={{ padding: 4 }}>
                {items.map((e) => {
                  const badge = e.waiting ? { text: 'Tekshirish kerak', tone: 'orange' as const } : PHASE[e.phase];
                  return (
                    <ListRow
                      key={e.id}
                      icon={FlaskConical}
                      title={`${e.subjectName}: ${e.title}`}
                      subtitle={staffLine(e)}
                      right={<Badge text={badge.text} tone={badge.tone} />}
                      onPress={() => router.push({ pathname: '/teacher-exam/[id]', params: { id: e.id } })}
                    />
                  );
                })}
              </View>
            </Card>
          )
        }
      </Async>
    </Screen>
  );
}
