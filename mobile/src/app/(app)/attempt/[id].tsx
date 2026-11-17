import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { AuthImage } from '../../../components/AuthImage';
import { CheckCircle2, Hourglass, XCircle } from '../../../components/icons';
import { Screen } from '../../../components/Screen';
import { Async, Badge, Card, Skeleton, Txt } from '../../../components/ui';
import { api } from '../../../lib/api';
import { fmtDateTime } from '../../../lib/format';
import { T, useAppTheme } from '../../../lib/theme';
import type { AttemptView, ExamAnswer } from '../../../lib/types';

/** The result of one attempt (the student, a linked parent, the teacher, the administration). */
export default function AttemptResult() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ['attempt', id], queryFn: () => api.get<AttemptView>(`/api/exam-attempts/${id}`), enabled: typeof id === 'string' });
  return (
    <Screen header={false}>
      <Async
        q={q}
        skeleton={
          <View style={{ gap: 14 }}>
            <Skeleton height={130} radius={24} />
            <Skeleton height={160} radius={20} />
          </View>
        }
      >
        {(d) => <Result d={d} />}
      </Async>
    </Screen>
  );
}

function answerText(q: AttemptView['questions'][number], a: ExamAnswer | null | (number | string)[]): string {
  if (a === null || a === undefined) return '—';
  if (typeof a === 'string') return a || '—';
  if (q.type === 'short') return a.map(String).join(' / ') || '—';
  return a.map((i) => q.options[Number(i)] ?? '?').join(', ') || '—';
}

function Result({ d }: { d: AttemptView }) {
  const { c } = useAppTheme();
  const a = d.attempt;
  const graded = a.status === 'graded' && a.score !== null;
  const percent = graded && a.maxScore ? Math.round(((a.score ?? 0) / a.maxScore) * 100) : null;
  return (
    <>
      <Stack.Screen options={{ title: d.exam.title }} />
      <LinearGradient colors={['#0F2A57', '#06152E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: T.radius.xl, padding: 20, gap: 6 }}>
        <Txt variant="caption" weight={800} color="#FFC94D">
          {a.studentName ? `${a.studentName.toUpperCase()} · ` : ''}
          {a.attemptNo}-URINISH
        </Txt>
        {graded ? (
          <>
            <Txt variant="displayMd" color="#FFFFFF" accessibilityRole="header">
              {a.score}/{a.maxScore}
            </Txt>
            <Txt variant="body" color="#C6D3EA">
              {percent}% · {a.submittedAt ? fmtDateTime(a.submittedAt) : ''}
            </Txt>
            {d.counts ? (
              <Txt variant="bodySm" color="#C6D3EA">
                To‘g‘ri: {d.counts.correct} · Noto‘g‘ri: {d.counts.wrong}
                {d.counts.empty ? ` · Javobsiz: ${d.counts.empty}` : ''}
                {d.counts.pending ? ` · Tekshirilmoqda: ${d.counts.pending}` : ''}
              </Txt>
            ) : null}
          </>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Hourglass size={20} color="#FFFFFF" />
            <Txt variant="titleSm" color="#FFFFFF">
              O‘qituvchi tekshirmoqda
            </Txt>
          </View>
        )}
      </LinearGradient>
      {!d.exam.showAnswers && d.questions.every((q) => q.correct === null) ? (
        <Txt variant="caption" color={c.ink3}>
          To‘g‘ri javoblar o‘qituvchining sozlamasi bo‘yicha ko‘rsatilmaydi.
        </Txt>
      ) : null}
      {d.questions.map((q, i) => {
        const ok = q.earned !== null && q.earned >= q.points;
        const none = q.earned === null;
        return (
          <Card key={q.id}>
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Txt variant="caption" weight={800} color={c.primaryText}>
                  {i + 1}-SAVOL
                </Txt>
                <Badge text={none ? 'tekshirilmoqda' : `${q.earned}/${q.points} ball`} tone={none ? 'blue' : ok ? 'green' : 'red'} />
              </View>
              <Txt variant="body" weight={600}>
                {q.text}
              </Txt>
              {q.imageUrl ? <AuthImage path={q.imageUrl} label={`${i + 1}-savol rasmi`} /> : null}
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                {none ? null : ok ? <CheckCircle2 size={18} color={c.success} /> : <XCircle size={18} color={c.danger} />}
                <Txt variant="bodySm" style={{ flex: 1 }}>
                  Javob: {answerText(q, q.answer)}
                </Txt>
              </View>
              {q.correct ? (
                <Txt variant="bodySm" color={c.success}>
                  To‘g‘ri javob: {answerText(q, q.correct)}
                </Txt>
              ) : null}
            </View>
          </Card>
        );
      })}
    </>
  );
}
