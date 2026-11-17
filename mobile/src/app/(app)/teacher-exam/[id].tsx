import { StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Users } from '../../../components/icons';
import { Screen } from '../../../components/Screen';
import { Async, Badge, Card, EmptyState, ListRow, ListSkeleton, SectionTitle, Txt } from '../../../components/ui';
import { api } from '../../../lib/api';
import { classLabel, fmtDateTime, type Tone } from '../../../lib/format';
import { useAppTheme } from '../../../lib/theme';
import type { ExamPhase, TeacherExamDetail } from '../../../lib/types';

const PHASE_TONE: Record<ExamPhase, Tone> = { draft: 'neutral', scheduled: 'blue', open: 'green', ended: 'neutral' };
const ROSTER: Record<TeacherExamDetail['roster'][number]['status'], { text: string; tone: Tone }> = {
  submitted: { text: 'Topshirdi', tone: 'green' },
  in_progress: { text: 'Topshirmoqda', tone: 'blue' },
  not_started: { text: 'Topshirmagan', tone: 'orange' },
};

/**
 * One test for its teacher (or the administration): its state, who submitted and who did not, and each
 * result with the right and wrong answers counted on the server.
 */
export default function TeacherExamResults() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useAppTheme();
  const q = useQuery({ queryKey: ['exam', id], queryFn: () => api.get<TeacherExamDetail>(`/api/exams/${id}`), enabled: typeof id === 'string' });
  return (
    <Screen header={false} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Async q={q} skeleton={<ListSkeleton rows={5} />}>
        {(d) => {
          const done = d.attempts.filter((a) => a.status !== 'in_progress');
          const missing = d.roster.filter((s) => s.status !== 'submitted');
          return (
            <>
              <Stack.Screen options={{ title: d.exam.title }} />
              <Card>
                <View style={{ gap: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                    <FlaskConical size={22} color={c.primaryText} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt variant="titleSm">{d.exam.title}</Txt>
                      <Txt variant="caption" color={c.ink3}>
                        {[d.exam.subjectName, classLabel(d.exam)].filter(Boolean).join(' · ')}
                      </Txt>
                    </View>
                    <Badge text={d.exam.phaseLabel} tone={PHASE_TONE[d.exam.phase]} />
                  </View>
                  {d.exam.topic ? (
                    <Txt variant="bodySm" color={c.ink2}>
                      Mavzu: {d.exam.topic}
                    </Txt>
                  ) : null}
                  <Txt variant="bodySm" color={c.ink2}>
                    {d.exam.opensAt ? `${d.exam.day}, ${d.exam.time}` : 'E’lon qilingandan'}
                    {d.exam.timeLimitMin ? ` · ${d.exam.timeLimitMin} daqiqa` : ''}
                  </Txt>
                  <View style={styles.stats}>
                    <Stat label="O‘quvchilar" value={d.summary.students} />
                    <Stat label="Topshirdi" value={d.summary.submitted} tone={c.success} />
                    <Stat label="Topshirmadi" value={d.summary.notSubmitted} tone={d.summary.notSubmitted ? c.warning : undefined} />
                  </View>
                </View>
              </Card>

              <SectionTitle title="Natijalar" />
              {done.length === 0 ? (
                <Card>
                  <EmptyState icon={Users} title="Hali hech kim topshirmagan" text="O‘quvchilar topshirgach natijalar shu yerda ko‘rinadi." compact />
                </Card>
              ) : (
                <Card padded={false}>
                  <View style={{ padding: 4 }}>
                    {done.map((a) => (
                      <ListRow
                        key={a.id}
                        title={a.studentName}
                        subtitle={[
                          a.counts ? `to‘g‘ri ${a.counts.correct} · noto‘g‘ri ${a.counts.wrong}${a.counts.empty ? ` · bo‘sh ${a.counts.empty}` : ''}` : null,
                          a.attemptNo > 1 ? `${a.attemptNo}-urinish` : null,
                          a.submittedAt ? fmtDateTime(a.submittedAt) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        right={
                          a.status === 'graded' && a.score !== null ? (
                            <Badge text={`${a.score}/${a.maxScore}`} tone={a.score / (a.maxScore || 1) >= 0.6 ? 'green' : 'red'} />
                          ) : (
                            <Badge text="tekshirish kerak" tone="orange" />
                          )
                        }
                        onPress={() => router.push({ pathname: '/attempt/[id]', params: { id: a.id } })}
                      />
                    ))}
                  </View>
                </Card>
              )}

              {missing.length ? (
                <>
                  <SectionTitle title={`Topshirmaganlar (${missing.length})`} />
                  <Card padded={false}>
                    <View style={{ padding: 4 }}>
                      {missing.map((s) => (
                        <ListRow key={s.id} title={s.fullName} right={<Badge text={ROSTER[s.status].text} tone={ROSTER[s.status].tone} />} />
                      ))}
                    </View>
                  </Card>
                </>
              ) : null}
              <Txt variant="caption" color={c.ink3}>
                Qisqa javoblarni qo‘lda baholash va testni tahrirlash saytda «Imtihon va testlar» bo‘limida.
              </Txt>
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  const { c } = useAppTheme();
  return (
    <View style={[styles.stat, { backgroundColor: c.surface2 }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Txt variant="titleSm" color={tone ?? c.ink}>
        {value}
      </Txt>
      <Txt variant="caption" color={c.ink3}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
});
