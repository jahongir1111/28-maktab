import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Radio } from '../../components/icons';
import { Async, Button, Card, Field, ListSkeleton, Segmented, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { todayIso } from '../../lib/format';
import { useLiveStatus, useMyAssignments } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';
import type { Assignment } from '../../lib/types';

const label = (a: Assignment) => `${a.className}${a.groupName ? ` · ${a.groupName}` : ''} · ${a.subjectName}`;
const DURATIONS = ['30', '45', '60', '90'];

/**
 * «Jonli efir» in the app — two ways for one of the teacher's classes (and, if needed, more of their
 * classes or groups): «Hozir» starts the stream at once (one press: the lesson is made on the server's
 * clock and the room opens with the phone's front camera), «Rejalashtirish» puts it on the school's date
 * and time. The server checks the teacher may teach each of them and tells their students.
 */
export default function NewLiveLessonScreen() {
  const { c } = useAppTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const assignments = useMyAssignments(user?.role === 'teacher');
  const live = useLiveStatus();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  const [mode, setMode] = useState<'now' | 'plan'>('now');
  const [f, setF] = useState({ assignmentId: '', extra: [] as string[], title: '', topic: '', date: tomorrow, time: '09:00', durationMin: '45', notifyParents: true });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const now = useMutation({
    mutationFn: (assignmentId: string) =>
      api.post<{ id: string; resumed: boolean }>('/api/lessons/live-now', {
        assignmentId,
        title: f.title.trim() || null,
        durationMin: Number(f.durationMin) || 45,
        extraAssignmentIds: f.extra.filter((x) => x !== assignmentId),
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      toast(r.resumed ? 'Bu sinfda efir davom etmoqda — xonaga qaytdingiz' : 'Efir boshlandi — o‘quvchilarga xabar yuborildi');
      router.replace(`/live/lesson/${r.id}?speak=1`);
    },
  });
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
          <Txt variant="bodySm">Jonli efirni dars beradigan o‘qituvchi boshlaydi yoki rejalashtiradi.</Txt>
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
          const off = Boolean(live.data && !live.data.configured);
          return (
            <View style={{ gap: 14 }}>
              <Segmented
                value={mode}
                onChange={setMode}
                label="Jonli efir turi"
                items={[
                  { value: 'now', label: 'Hozir boshlash' },
                  { value: 'plan', label: 'Rejalashtirish' },
                ]}
              />
              {off ? (
                <Card>
                  <Txt variant="caption" color={c.danger}>
                    {live.data?.message} {mode === 'plan' ? 'Efirni rejalashtirish mumkin, lekin server sozlanmaguncha boshlab bo‘lmaydi.' : ''}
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
              {mode === 'now' ? (
                <>
                  <Field
                    label="Dars nomi (ixtiyoriy)"
                    value={f.title}
                    onChangeText={(v) => set({ title: v })}
                    maxLength={200}
                    placeholder={main ? `${main.subjectName} — jonli dars` : 'Masalan: Yorug‘likning sinishi'}
                  />
                  <Txt variant="caption" weight={800} color={c.ink2}>
                    DAVOMIYLIGI
                  </Txt>
                  <View style={styles.chips}>{DURATIONS.map((m) => chip(f.durationMin === m, `${m} daqiqa`, () => set({ durationMin: m }), `d-${m}`))}</View>
                  <Txt variant="caption" color={c.ink3}>
                    Bosishingiz bilan efir boshlanadi: telefon kamera va mikrofonga ruxsat so‘raydi — «Ruxsat berish»ni bosing. Old kamera ochiladi (efir ichida orqa kameraga almashtirish mumkin).
                    O‘quvchilarga darhol ilova va Telegram orqali xabar boradi.
                  </Txt>
                  {now.error ? <Txt color={c.danger}>{errorText(now.error)}</Txt> : null}
                  <Button title="Hozir jonli efirni boshlash" icon={Radio} full loading={now.isPending} disabled={!assignmentId || off} onPress={() => now.mutate(assignmentId)} />
                </>
              ) : (
                <>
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
                    Dars vaqtida (boshlanishidan 1 soat oldindan) dars sahifasida «Efirni boshlash» chiqadi; o‘quvchilarga 10 daqiqa oldin eslatma boradi. Sifat har bir o‘quvchining internetiga qarab
                    o‘zi moslashadi; efirni yozib olish mumkin.
                  </Txt>
                  {save.error ? <Txt color={c.danger}>{errorText(save.error)}</Txt> : null}
                  <Button
                    title="Jonli efirni rejalashtirish"
                    icon={Radio}
                    full
                    loading={save.isPending}
                    disabled={f.title.trim().length < 2 || !assignmentId}
                    onPress={() => save.mutate(assignmentId)}
                  />
                </>
              )}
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
