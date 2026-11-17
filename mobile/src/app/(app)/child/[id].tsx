import { useState } from 'react';
import { View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { GraduationCap, Sparkles } from '../../../components/icons';
import { type OverviewTab, StudentOverviewTabs } from '../../../components/features';
import { ExamList, LessonList } from '../../../components/modules';
import { ParentLocation } from '../../../components/ParentLocation';
import { Screen } from '../../../components/Screen';
import { Async, Button, Card, ListSkeleton, Skeleton, Txt } from '../../../components/ui';
import { useStudentExams, useStudentLessons, useStudentOverview } from '../../../lib/queries';
import type { HistoryPeriod } from '../../../lib/types';
import { useAppTheme } from '../../../lib/theme';

/** Parent view of one linked child (the server checks the parent–child link). */
export default function ChildScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useAppTheme();
  const [tab, setTab] = useState<OverviewTab>('schedule');
  const [period, setPeriod] = useState<HistoryPeriod | null>(null);
  const childId = typeof id === 'string' ? id : undefined;
  const o = useStudentOverview(childId, tab === 'grades' || tab === 'attendance' ? period : null);
  // Loaded only when their tab is open.
  const exams = useStudentExams(tab === 'exams' ? childId : undefined);
  const lessons = useStudentLessons(tab === 'lessons' ? childId : undefined);
  const [refreshing, setRefreshing] = useState(false);
  return (
    <>
      <Stack.Screen options={{ title: o.data?.profile.fullName ?? 'Farzand' }} />
      <Screen
        header={false}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void o.refetch().finally(() => setRefreshing(false));
        }}
      >
        <Async
          q={o}
          skeleton={
            <View style={{ gap: 14 }}>
              <Skeleton height={76} radius={20} />
              <Skeleton height={44} />
              <Skeleton height={260} radius={20} />
            </View>
          }
        >
          {(d) => (
            <>
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                    <GraduationCap size={24} color={c.primaryText} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="titleSm" accessibilityRole="header">
                      {d.profile.fullName}
                    </Txt>
                    <Txt variant="caption" color={c.ink3}>
                      {d.profile.className ? `${d.profile.className} sinf o‘quvchisi` : 'Sinf biriktirilmagan'}
                    </Txt>
                  </View>
                </View>
              </Card>
              <Button
                title="Ziyo natijalarni tushuntirsin"
                icon={Sparkles}
                variant="gold"
                onPress={() =>
                  router.push({
                    pathname: '/assistant',
                    params: {
                      ask: 'Farzandimning oxirgi natijalarini sodda tilda tushuntirib bering: qaysi fanlarda yaxshi, qayerda yordam kerak, davomat qanday va uyda qanday yordam bera olaman?',
                      data: '1',
                      child: d.profile.id,
                    },
                  })
                }
              />
              <StudentOverviewTabs
                o={d}
                onPeriod={setPeriod}
                tab={tab}
                onTab={setTab}
                location={<ParentLocation studentId={d.profile.id} childName={d.profile.fullName} />}
                exams={
                  <Async q={exams} skeleton={<ListSkeleton rows={2} />}>
                    {(items) => <ExamList items={items} canTake={false} />}
                  </Async>
                }
                lessons={
                  <Async q={lessons} skeleton={<ListSkeleton rows={2} />}>
                    {(items) => <LessonList items={items} />}
                  </Async>
                }
              />
            </>
          )}
        </Async>
      </Screen>
    </>
  );
}
