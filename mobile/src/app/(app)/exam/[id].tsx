import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthImage } from '../../../components/AuthImage';
import { Circle, CircleDot, Send, Square, SquareCheck, Timer, WifiOff } from '../../../components/icons';
import { ConfirmDialog, useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Badge, Button, Card, ErrorView, Skeleton, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { isTransient, loadStart, useAnswerSync } from '../../../lib/exam-offline';
import { T, useAppTheme } from '../../../lib/theme';
import type { ExamAnswer, ExamStart, TakeQuestion } from '../../../lib/types';
import { useTr } from '../../../lib/language';

type Started = { data: ExamStart; cached: boolean };

/**
 * Taking a test: the server starts (or continues) the attempt — only while the test is open, never
 * before its time; every change is kept on the phone and sent; the timer comes from the server's
 * deadline and the server grades — the right answers never reach the phone. Without internet a running
 * attempt reopens from what this phone kept.
 */
export default function TakeExam() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const start = useQuery({
    queryKey: ['exam-start', id],
    queryFn: async (): Promise<Started> => {
      try {
        return { data: await api.post<ExamStart>(`/api/exams/${id}/start`), cached: false };
      } catch (e) {
        const kept = isTransient(e) ? loadStart(id) : null;
        if (kept) return { data: kept, cached: true };
        throw e;
      }
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    enabled: typeof id === 'string',
  });
  if (start.isPending)
    return (
      <Screen header={false}>
        <Skeleton height={60} radius={16} />
        <Skeleton height={220} radius={20} />
        <Skeleton height={220} radius={20} />
      </Screen>
    );
  if (start.error)
    return (
      <Screen header={false}>
        <ErrorView error={start.error} onRetry={() => void start.refetch()} />
        <Button title="Testlarga qaytish" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  return <Attempt examId={id} data={start.data.data} cached={start.data.cached} />;
}

function useCountdown(deadline: string | null) {
  const [left, setLeft] = useState<number | null>(() => (deadline ? Math.max(0, Math.round((new Date(deadline).getTime() - Date.now()) / 1000)) : null));
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setLeft(Math.max(0, Math.round((new Date(deadline).getTime() - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return left;
}

function Attempt({ examId, data, cached }: { examId: string; data: ExamStart; cached: boolean }) {
  const { c } = useAppTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const attemptId = data.attempt.id;
  const sync = useAnswerSync(examId, data);
  const { answers, change, pendingSubmit, setPendingSubmit, online } = sync;
  const [confirm, setConfirm] = useState(false);
  const left = useCountdown(data.attempt.deadlineAt);

  const submit = useMutation({
    mutationFn: () => api.post<{ already?: boolean }>(`/api/exam-attempts/${attemptId}/submit`, { answers: sync.latest.current }),
    onSuccess: (r) => {
      sync.finish();
      void qc.invalidateQueries({ queryKey: ['exams'] });
      toast(r?.already ? 'Test allaqachon topshirilgan' : 'Test topshirildi');
      router.replace({ pathname: '/attempt/[id]', params: { id: attemptId } });
    },
    onError: (e) => {
      // No connection: the submit waits on the phone and goes by itself when the internet is back.
      if (isTransient(e)) {
        setPendingSubmit(true);
        return;
      }
      // Refused for another reason: no automatic retries; the answers keep being saved and it can be pressed again.
      setPendingSubmit(false);
      sync.release();
      toast(errorText(e), 'error');
    },
  });
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const send = () => {
    // From here the submit carries the answers: no separate save races it.
    sync.hold();
    if (!onlineManager.isOnline()) setPendingSubmit(true);
    else submit.mutate();
  };

  // A submit pressed offline (now, or before the app was closed) is sent once the internet is back.
  useEffect(() => {
    if (!pendingSubmit || !online) return;
    const go = () => {
      if (!submitRef.current.isPending && onlineManager.isOnline()) submitRef.current.mutate();
    };
    go();
    const t = setInterval(go, 15_000);
    return () => clearInterval(t);
  }, [pendingSubmit, online]);

  // Time is up: the answers given so far are submitted (the server also closes late attempts itself).
  const autoSent = useRef(false);
  useEffect(() => {
    if (left === 0 && !autoSent.current && !submit.isPending && !pendingSubmit) {
      autoSent.current = true;
      toast('Vaqt tugadi — javoblar yuborilmoqda');
      send();
    }
  });

  const answered = useMemo(() => data.questions.filter((q) => isAnswered(answers[q.id])).length, [answers, data.questions]);
  const mm = left !== null ? `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : null;

  return (
    <>
      <Stack.Screen options={{ title: data.exam.title }} />
      <Screen
        header={false}
        keyboard
        footer={
          <View style={{ gap: 10 }}>
            <View style={styles.bar}>
              <Txt variant="bodySm" weight={700}>
                Javob berildi: {answered}/{data.questions.length}
              </Txt>
              <View style={styles.save} accessibilityLiveRegion="polite">
                {sync.state === 'offline' ? <WifiOff size={13} color={c.warning} /> : null}
                <Txt variant="caption" color={sync.state === 'offline' || sync.state === 'closed' ? c.warning : sync.state === 'error' ? c.danger : c.ink3}>
                  {saveText(sync.state, sync.message)}
                </Txt>
              </View>
              {mm ? <Badge text={`⏱ ${mm}`} tone={left !== null && left < 60 ? 'red' : 'blue'} /> : null}
            </View>
            <Button title="Testni yakunlash" icon={Send} full loading={submit.isPending || pendingSubmit} onPress={() => setConfirm(true)} />
          </View>
        }
      >
        {pendingSubmit ? (
          <View style={[styles.note, { backgroundColor: c.warningSoft }]} accessibilityRole="alert">
            <WifiOff size={18} color={c.warning} />
            <Txt variant="bodySm" color={c.ink} style={{ flex: 1 }}>
              Internet yo‘q. Test topshirilishi kutilmoqda — aloqa tiklanishi bilan o‘zi yuboriladi. Vaqt tugaguncha serverga yetib borgan javoblar hisoblanadi.
            </Txt>
          </View>
        ) : null}
        {sync.state === 'closed' && !pendingSubmit ? (
          <View style={[styles.note, { backgroundColor: c.warningSoft }]} accessibilityRole="alert">
            <Timer size={18} color={c.warning} />
            <View style={{ flex: 1, gap: 8 }}>
              <Txt variant="bodySm" color={c.ink}>
                {sync.message || 'Urinish yakunlangan'}. Serverga vaqtida yetib borgan javoblar hisoblanadi.
              </Txt>
              {/* Submitting a closed attempt is safe: the server grades it once and returns that result. */}
              <Button title="Natijani ko‘rish" size="sm" variant="secondary" loading={submit.isPending} onPress={send} />
            </View>
          </View>
        ) : null}
        {cached ? (
          <View style={[styles.note, { backgroundColor: c.surface2 }]}>
            <WifiOff size={18} color={c.ink3} />
            <Txt variant="bodySm" color={c.ink2} style={{ flex: 1 }}>
              Internet yo‘q — test shu telefonda saqlangan nusxadan ochildi. Javoblar telefonda saqlanadi va aloqa tiklanganda yuboriladi.
            </Txt>
          </View>
        ) : null}
        {data.exam.description ? (
          <Card>
            <Txt variant="bodySm" color={c.ink2}>
              {data.exam.description}
            </Txt>
          </Card>
        ) : null}
        {data.exam.timeLimitMin ? (
          <View style={styles.hint}>
            <Timer size={16} color={c.ink3} />
            <Txt variant="caption" color={c.ink3} style={{ flex: 1 }}>
              {data.exam.timeLimitMin} daqiqa. Vaqt tugasa, berilgan javoblar o‘zi yuboriladi.
            </Txt>
          </View>
        ) : null}
        {data.questions.map((q, i) => (
          <Question key={q.id} n={i + 1} q={q} value={answers[q.id]} onChange={(v) => change(q.id, v)} />
        ))}
      </Screen>
      <ConfirmDialog
        visible={confirm}
        title="Testni yakunlaysizmi?"
        text={
          answered < data.questions.length
            ? `${data.questions.length - answered} ta savolga javob berilmagan. Yakunlangandan keyin javobni o‘zgartirib bo‘lmaydi.`
            : 'Yakunlangandan keyin javobni o‘zgartirib bo‘lmaydi.'
        }
        confirmLabel="Yakunlash"
        icon={Send}
        busy={submit.isPending}
        onConfirm={() => {
          setConfirm(false);
          send();
        }}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}

function saveText(state: ReturnType<typeof useAnswerSync>['state'], message: string): string {
  if (state === 'saving') return 'Saqlanmoqda…';
  if (state === 'offline') return 'Internet yo‘q — javoblar telefonda saqlandi, ulanganda o‘zi yuboriladi';
  if (state === 'closed') return message || 'Urinish yakunlangan';
  if (state === 'error') return message || 'Saqlanmadi';
  return 'Saqlangan';
}

const isAnswered = (a: ExamAnswer | undefined) => (typeof a === 'string' ? a.trim().length > 0 : Array.isArray(a) && a.length > 0);

function Question({ n, q, value, onChange }: { n: number; q: TakeQuestion; value: ExamAnswer | undefined; onChange: (v: ExamAnswer) => void }) {
  const tr = useTr();
  const { c } = useAppTheme();
  const picked = Array.isArray(value) ? value : [];
  const multiple = q.type === 'multiple';
  return (
    <Card>
      <View style={{ gap: 12 }}>
        <View style={styles.qHead}>
          <Txt variant="caption" weight={800} color={c.primaryText}>
            {n}-SAVOL
          </Txt>
          <Txt variant="caption" color={c.ink3}>
            {q.points} ball{multiple ? ' · bir nechta javob' : ''}
          </Txt>
        </View>
        <Txt variant="body" weight={600}>
          {q.text}
        </Txt>
        {q.imageUrl ? <AuthImage path={q.imageUrl} label={`${n}-savol rasmi`} /> : null}
        {q.type === 'short' ? (
          <TextInput
            value={typeof value === 'string' ? value : ''}
            onChangeText={(t) => onChange(t.slice(0, 1000))}
            placeholder={tr('Javobingiz')}
            placeholderTextColor={c.ink3}
            accessibilityLabel={`${n}-savol javobi`}
            style={[styles.input, { borderColor: c.lineInput, color: c.ink, backgroundColor: c.surface }]}
          />
        ) : (
          <View style={{ gap: 8 }} accessibilityRole={multiple ? undefined : 'radiogroup'}>
            {q.options.map((opt, i) => {
              const on = picked.includes(i);
              const Icon = multiple ? (on ? SquareCheck : Square) : on ? CircleDot : Circle;
              return (
                <Pressable
                  key={`${q.id}-${i}`}
                  onPress={() => onChange(multiple ? (on ? picked.filter((x) => x !== i) : [...picked, i].sort((a, b) => a - b)) : [i])}
                  accessibilityRole={multiple ? 'checkbox' : 'radio'}
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={opt}
                  style={({ pressed }) => [styles.option, { borderColor: on ? c.primary : c.lineInput, backgroundColor: on ? c.primarySoft : pressed ? c.surface2 : c.surface }]}
                >
                  <Icon size={20} color={on ? c.primaryText : c.ink3} />
                  <Txt variant="body" style={{ flex: 1 }}>
                    {opt}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  save: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: T.radius.md },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10, borderRadius: T.radius.md, borderWidth: 1.5 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: T.radius.md, paddingHorizontal: 14, fontSize: 16 },
});
