import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MEETING_TONE, meetingDay, RSVP_TEXT, RsvpButtons } from '../../components/meetings';
import { Screen } from '../../components/Screen';
import { CalendarClock, Circle, Plus, Radio, UsersRound } from '../../components/icons';
import { Async, Badge, Button, Card, EmptyState, ListSkeleton, Segmented, Txt } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useMeetings } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';

/** «Ota-onalar majlisi»: the class's meetings; the administrator and homeroom teachers set new ones. */
export default function MeetingsScreen() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const staff = user?.role === 'admin' || user?.role === 'teacher';
  const parent = user?.role === 'parent';
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const q = useMeetings(tab);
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
      {staff ? <Button title="Ota-onalar majlisi" icon={Plus} full onPress={() => router.push('/new-meeting')} /> : null}
      <Segmented
        value={tab}
        onChange={setTab}
        label="Majlislar"
        items={[
          { value: 'upcoming', label: 'Yaqin majlislar' },
          { value: 'past', label: 'O‘tgan majlislar' },
        ]}
      />
      <Async q={q} skeleton={<ListSkeleton />}>
        {(items) =>
          items.length === 0 ? (
            <Card>
              <EmptyState
                icon={UsersRound}
                title={tab === 'upcoming' ? 'Yaqin majlis yo‘q' : 'O‘tgan majlis yo‘q'}
                text={staff ? '«Ota-onalar majlisi» tugmasi bilan majlis belgilang.' : 'Maktab majlis belgilaganda shu yerda va bildirishnomalarda chiqadi.'}
              />
            </Card>
          ) : (
            <View style={{ gap: 12 }}>
              {items.map((m) => (
                <Card key={m.id}>
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <Txt variant="caption" weight={800} color={c.primaryText}>
                        {m.className}
                      </Txt>
                      <Badge text={m.statusLabel} tone={MEETING_TONE[m.status]} />
                    </View>
                    <Pressable onPress={() => router.push(`/meeting/${m.id}`)} accessibilityRole="link" accessibilityLabel={`${m.topic} — majlis sahifasi`} hitSlop={4}>
                      <Txt variant="titleSm">{m.topic}</Txt>
                    </Pressable>
                    <View style={styles.meta}>
                      <CalendarClock size={14} color={c.ink3} />
                      <Txt variant="caption" color={c.ink3}>
                        {meetingDay(m.date)}, {m.time} · {m.durationMin} daqiqa
                      </Txt>
                      {m.recordingPlanned ? <Badge text="Yozib olinadi" tone="red" /> : null}
                    </View>
                    {parent ? (
                      <>
                        <Txt variant="caption">Javobingiz: {RSVP_TEXT[m.myRsvp ?? 'pending']}</Txt>
                        <RsvpButtons m={m} />
                      </>
                    ) : m.rsvpCounts ? (
                      <Txt variant="caption" color={c.ink2}>
                        ✅ {m.rsvpCounts.going} · 🚫 {m.rsvpCounts.busy} · ❔ {m.rsvpCounts.pending}
                      </Txt>
                    ) : null}
                    <Button
                      title={m.status === 'live' ? 'Majlisga qo‘shilish' : 'Ochish'}
                      icon={m.status === 'live' ? Radio : Circle}
                      variant={m.status === 'live' ? 'primary' : 'secondary'}
                      size="sm"
                      full
                      onPress={() => router.push(`/meeting/${m.id}`)}
                    />
                  </View>
                </Card>
              ))}
            </View>
          )
        }
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
});
