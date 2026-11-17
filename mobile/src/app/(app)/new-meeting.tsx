import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Save } from '../../components/icons';
import { Async, Button, Card, Field, ListSkeleton, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { todayIso } from '../../lib/format';
import { useMeetingClasses } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';

/**
 * «Ota-onalar majlisi» — a new meeting: the class, the day, the start (Tashkent time), the length and the
 * topic. The class's linked parents are invited at once (app, website, Telegram); when it is recorded,
 * the invitation says so and each parent is asked for consent on entering.
 */
export default function NewMeetingScreen() {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const classes = useMeetingClasses();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  const [f, setF] = useState({ classId: '', date: tomorrow, time: '18:00', durationMin: '45', topic: '', agenda: '', recordingPlanned: false });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = useMutation({
    mutationFn: (classId: string) =>
      api.post<{ id: string; invited: number }>('/api/meetings', {
        classId,
        date: f.date.trim(),
        time: f.time.trim(),
        durationMin: Number(f.durationMin),
        topic: f.topic.trim(),
        agenda: f.agenda.trim() || null,
        recordingPlanned: f.recordingPlanned,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['meetings'] });
      toast(`Majlis belgilandi — ${r.invited} ta ota-onaga taklif yuborildi`);
      router.replace(`/meeting/${r.id}`);
    },
  });
  return (
    <Screen header={false} keyboard>
      <Async q={classes} skeleton={<ListSkeleton rows={3} />}>
        {(items) => {
          const classId = f.classId || items[0]?.id || '';
          const chosen = items.find((x) => x.id === classId);
          if (!items.length)
            return (
              <Card>
                <Txt variant="bodySm">Majlisni ma’muriyat yoki sinf rahbari o‘tkazadi — sizga sinf rahbarligi biriktirilmagan.</Txt>
              </Card>
            );
          return (
            <View style={{ gap: 14 }}>
              <Txt variant="caption" weight={800} color={c.ink2}>
                SINF
              </Txt>
              <View style={styles.chips}>
                {items.map((x) => (
                  <Pressable
                    key={x.id}
                    onPress={() => set({ classId: x.id })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: x.id === classId }}
                    style={[styles.chip, { borderColor: x.id === classId ? c.primary : c.line, backgroundColor: x.id === classId ? c.primarySoft : c.surface }]}
                  >
                    <Txt variant="bodySm" weight={x.id === classId ? 800 : 600} color={x.id === classId ? c.primaryText : c.ink}>
                      {x.name}
                    </Txt>
                  </Pressable>
                ))}
              </View>
              {chosen ? (
                <Txt variant="caption" color={c.ink3}>
                  {chosen.parents} ta bog‘langan ota-onaga taklif boradi.
                </Txt>
              ) : null}
              <Field label="Mavzu" value={f.topic} onChangeText={(v) => set({ topic: v })} maxLength={200} placeholder="Masalan: 2-chorak natijalari" />
              <Field label="Sana (YYYY-MM-DD)" value={f.date} onChangeText={(v) => set({ date: v })} autoCapitalize="none" keyboardType="numbers-and-punctuation" />
              <Field label="Boshlanish vaqti (SS:DD, Toshkent)" value={f.time} onChangeText={(v) => set({ time: v })} keyboardType="numbers-and-punctuation" />
              <Field label="Davomiyligi (daqiqa, 15–240)" value={f.durationMin} onChangeText={(v) => set({ durationMin: v.replace(/\D/g, '') })} keyboardType="number-pad" />
              <Field label="Kun tartibi (ixtiyoriy)" value={f.agenda} onChangeText={(v) => set({ agenda: v })} multiline maxLength={2000} />
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Txt variant="body" weight={700}>
                    Majlis yozib olinadi
                  </Txt>
                  <Txt variant="caption" color={c.ink3}>
                    Taklifda oldindan aytiladi. Kirishda rozilik so‘raladi: rozilar gapira oladi, qolganlar faqat tinglaydi. Yozuv faqat shu sinf ota-onalariga ochiq.
                  </Txt>
                </View>
                <Switch value={f.recordingPlanned} onValueChange={(v) => set({ recordingPlanned: v })} accessibilityLabel="Majlis yozib olinadi" />
              </View>
              {save.error ? <Txt color={c.danger}>{errorText(save.error)}</Txt> : null}
              <Button title="Majlis belgilash" icon={Save} full loading={save.isPending} disabled={f.topic.trim().length < 3 || !classId} onPress={() => save.mutate(classId)} />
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
