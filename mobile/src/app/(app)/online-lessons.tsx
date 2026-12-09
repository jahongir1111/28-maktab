import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { LessonList } from '../../components/modules';
import { Screen } from '../../components/Screen';
import { Async, Button, Card, Field, ListSkeleton, Segmented, Txt } from '../../components/ui';
import { Radio, Search } from '../../components/icons';
import { useAuth } from '../../lib/auth';
import { type LessonQuery, useLessonFilters, useLessons, useLiveStatus } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';

type Tab = 'upcoming' | 'live' | 'library';
const SORTS = [
  { value: 'date_desc', label: 'Yangilari' },
  { value: 'date_asc', label: 'Eskilari' },
  { value: 'subject', label: 'Fan' },
  { value: 'teacher', label: 'O‘qituvchi' },
] as const;

/**
 * Online lessons: the coming ones (the button follows the server's clock), and the video library of
 * finished lessons with a recording — search, subject and sorting. The server decides who sees what.
 */
export default function OnlineLessonsScreen() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const staff = user?.role === 'teacher' || user?.role === 'admin';
  const canLive = user?.role !== 'parent';
  const [tab, setTab] = useState<Tab>(params.tab === 'live' && canLive ? 'live' : 'upcoming');
  const [text, setText] = useState('');
  const [f, setF] = useState<LessonQuery>({ scope: 'library', recording: true, sort: 'date_desc' });
  const query: LessonQuery = tab === 'library' ? f : { scope: 'upcoming' };
  const q = useLessons(query);
  const live = useLiveStatus();
  const opts = useLessonFilters();
  const [refreshing, setRefreshing] = useState(false);
  const chip = (on: boolean, label: string, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, { borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primarySoft : c.surface }]}
    >
      <Txt variant="caption" weight={on ? 800 : 600} color={on ? c.primaryText : c.ink2}>
        {label}
      </Txt>
    </Pressable>
  );
  return (
    <Screen
      header={false}
      keyboard
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Segmented
        value={tab}
        onChange={setTab}
        label="Onlayn darslar bo‘limlari"
        items={[{ value: 'upcoming', label: 'Yaqin darslar' }, ...(canLive ? [{ value: 'live' as const, label: 'Jonli efir' }] : []), { value: 'library', label: 'Video kutubxona' }]}
      />
      {tab === 'live' && user?.role === 'teacher' ? <Button title="Jonli efir: hozir yoki rejalashtirish" icon={Radio} full onPress={() => router.push('/new-live-lesson')} /> : null}
      {tab === 'live' ? (
        <Card>
          <Txt variant="bodySm" color={c.ink2}>
            {staff
              ? 'Platformadagi jonli darslar: «Hozir boshlash» — darhol efir (telefonning old kamerasi), rejalashtirilgan dars vaqti kelganda — dars sahifasida «Efirni boshlash». Efirni faqat tanlangan sinf (guruh) o‘quvchilari ko‘radi.'
              : 'Sinfingiz jonli darslari. O‘qituvchi efirni boshlaganda xabar keladi va dars sahifasidan qo‘shilasiz.'}
          </Txt>
          {live.data && !live.data.configured ? (
            <Txt variant="caption" color={c.danger} style={{ marginTop: 6 }}>
              {live.data.message}
            </Txt>
          ) : null}
        </Card>
      ) : null}
      {tab === 'library' ? (
        <View style={{ gap: 10 }}>
          <Field
            label="Qidirish"
            placeholder="Dars, mavzu, bob, fan yoki o‘qituvchi"
            value={text}
            onChangeText={setText}
            returnKeyType="search"
            onSubmitEditing={() => setF((x) => ({ ...x, q: text.trim() }))}
            autoCapitalize="none"
          />
          <Button title="Qidirish" icon={Search} variant="secondary" full onPress={() => setF((x) => ({ ...x, q: text.trim() }))} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel="Fan">
            {chip(!f.subjectId, 'Hamma fanlar', () => setF((x) => ({ ...x, subjectId: undefined })))}
            {(opts.data?.subjects ?? []).map((s) => chip(f.subjectId === s.id, s.name, () => setF((x) => ({ ...x, subjectId: s.id }))))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel="Saralash">
            {SORTS.map((s) => chip(f.sort === s.value, s.label, () => setF((x) => ({ ...x, sort: s.value }))))}
            {chip(Boolean(f.recording), 'Faqat yozuvi borlar', () => setF((x) => ({ ...x, recording: !x.recording })))}
          </ScrollView>
        </View>
      ) : null}
      <Async q={q} skeleton={<ListSkeleton rows={3} />}>
        {(d) => (
          <View style={{ gap: 8 }}>
            {tab === 'library' ? (
              <Txt variant="caption" color={c.ink3} accessibilityLiveRegion="polite">
                Topildi: {d.total} ta dars
              </Txt>
            ) : null}
            <LessonList
              items={tab === 'live' ? d.items.filter((l) => l.liveMode === 'platform' && l.phase !== 'cancelled') : d.items}
              staff={staff}
              empty={tab === 'library' ? 'Bu filtr bo‘yicha dars yo‘q' : tab === 'live' ? 'Rejalashtirilgan jonli efir yo‘q' : 'Yaqin darslar yo‘q'}
            />
          </View>
        )}
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { gap: 8, paddingVertical: 2 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
