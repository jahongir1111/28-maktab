import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Radio } from '../../components/icons';
import { Async, Button, Card, Field, ListSkeleton, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { todayIso } from '../../lib/format';
import { useLiveStatus, useMyAssignments } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';
import type { Assignment } from '../../lib/types';

const label = (a: Assignment) => `${a.className}${a.groupName ? ` · ${a.groupName}` : ''} · ${a.subjectName}`;

/**
 * «Jonli efir rejalashtirish» in the app: a lesson streamed on the platform for one of the teacher's classes
 * (and, if needed, more of their classes or groups), on the school's date and time. The server checks the
 * teacher may teach each of them and tells their students (and, if chosen, the parents).
 */
export default function NewLiveLessonScreen() {
  const { c } = useAppTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const assignments = useMyAssignments(user?.role === 'teacher');
  const live = useLiveStatus();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  const [f, setF] = useState({ assignmentId: '', extra: [] as string[], title: '', topic: '', date: tomorrow, time: '09:00', durationMin: '45', notifyParents: true });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = useMutation({
    mutationFn: (assignmentId: string) =>
      api.post<{ id: string }>('/api/lessons', {
        assignmentId,
        title: f.title.trim(),
        topic: f.topic.trim() || null,
        date: f.date.trim(),
        time: f.time.trim(),
        durationMin: Number(f.durationMin),
        liveMode: 'platform',
        extraAssignmentIds: f.extra.filter((x) => x !== assignmentId),
        notifyParents: f.notifyParents,
        videoUpload: false,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      toast('Jonli efir rejalashtirildi — sinfga xabar yuborildi');
      router.replace(`/lesson/${r.id}`);
    },
  });
  if (user?.role !== 'teacher')
    return (
      <Screen header={false}>
        <Card>
          <Txt variant="bodySm">Jonli efirni dars beradigan o‘qituvchi rejalashtiradi.</Txt>
        </Card>
      </Screen>
    );
  return (
    <Screen header={false} keyboard>
      <Async q={assignments} skeleton={<ListSkeleton rows={3} />}>
        {(items) => {
          if (!items.length)
            return (
              <Card>
                <Txt variant="bodySm">Sizga hali sinf va fan biriktirilmagan — ma’muriyatga murojaat qiling.</Txt>
              </Card>
            );
          const assignmentId = f.assignmentId || items[0]!.id;
          const main = items.find((a) => a.id === assignmentId);
          const others = items.filter((a) => a.id !== assignmentId);
          const chip = (on: boolean, text: string, onPress: () => void, key: string) => (
            <Pressable
              key={key}
              onPress={onPress}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.chip, { borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primarySoft : c.surface }]}
            >
              <Txt variant="bodySm" weight={on ? 800 : 600} color={on ? c.primaryText : c.ink}>
                {text}
              </Txt>
            </Pressable>
          );
          return (
            <View style={{ gap: 14 }}>
              {live.data && !live.data.configured ? (
                <Card>
                  <Txt variant="caption" color={c.danger}>
                    {live.data.message} Efirni rejalashtirish mumkin, lekin server sozlanmaguncha boshlab bo‘lmaydi.
                  </Txt>
                </Card>
              ) : null}
              <Txt variant="caption" weight={800} color={c.ink2}>
                SINF VA FAN
              </Txt>
              <View style={styles.chips}>{items.map((a) => chip(a.id === assignmentId, label(a), () => set({ assignmentId: a.id, extra: f.extra.filter((x) => x !== a.id) }), a.id))}</View>
              {others.length ? (
                <>
                  <Txt variant="caption" weight={800} color={c.ink2}>
                    YANA QAYSI SINF (GURUH) UCHUN — IXTIYORIY
                  </Txt>
                  <View style={styles.chips}>
                    {others.map((a) =>
                      chip(f.extra.includes(a.id), label(a), () => set({ extra: f.extra.includes(a.id) ? f.extra.filter((x) => x !== a.id) : [...f.extra, a.id].slice(0, 8) }), `x-${a.id}`),
                    )}
                  </View>
                </>
              ) : null}
              <Txt variant="caption" color={c.ink3}>
                Efirni faqat {[main ? label(main) : '', ...others.filter((a) => f.extra.includes(a.id)).map(label)].filter(Boolean).join(', ')} o‘quvchilari ko‘radi.
              </Txt>
              <Field label="Dars nomi" value={f.title} onChangeText={(v) => set({ title: v })} maxLength={200} placeholder="Masalan: Yorug‘likning sinishi" />
              <Field label="Mavzu (ixtiyoriy)" value={f.topic} onChangeText={(v) => set({ topic: v })} maxLength={200} />
              <Field label="Sana (YYYY-MM-DD)" value={f.date} onChangeText={(v) => set({ date: v })} autoCapitalize="none" keyboardType="numbers-and-punctuation" />
              <Field label="Boshlanish vaqti (SS:DD, Toshkent)" value={f.time} onChangeText={(v) => set({ time: v })} keyboardType="numbers-and-punctuation" />
              <Field label="Davomiyligi (daqiqa, 10–240)" value={f.durationMin} onChangeText={(v) => set({ durationMin: v.replace(/\D/g, '') })} keyboardType="number-pad" />
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Txt variant="body" weight={700}>
                    Ota-onalarga ham xabar
                  </Txt>
                  <Txt variant="caption" color={c.ink3}>
                    Ota-onalar efirga kirmaydi — faqat farzandining jonli darsi borligini bilib turadi.
                  </Txt>
                </View>
                <Switch value={f.notifyParents} onValueChange={(v) => set({ notifyParents: v })} accessibilityLabel="Ota-onalarga ham xabar" />
              </View>
              <Txt variant="caption" color={c.ink3}>
                Dars vaqtida (boshlanishidan 1 soat oldindan) dars sahifasida «Efirni boshlash» chiqadi; o‘quvchilarga 10 daqiqa oldin eslatma boradi. Sifat har bir o‘quvchining internetiga qarab o‘zi
                moslashadi; efirni yozib olish mumkin.
              </Txt>
              {save.error ? <Txt color={c.danger}>{errorText(save.error)}</Txt> : null}
              <Button title="Jonli efirni rejalashtirish" icon={Radio} full loading={save.isPending} disabled={f.title.trim().length < 2 || !assignmentId} onPress={() => save.mutate(assignmentId)} />
            </View>
          );
        }}
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
