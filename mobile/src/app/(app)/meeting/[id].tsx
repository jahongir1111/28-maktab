import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog, useToast } from '../../../components/Feedback';
import { MEETING_TONE, meetingDay, RSVP_TEXT, RsvpButtons } from '../../../components/meetings';
import { Recordings } from '../../../components/Recordings';
import { Screen } from '../../../components/Screen';
import { CalendarClock, Circle, Radio, StopCircle, XCircle } from '../../../components/icons';
import { Async, Badge, Button, Card, SectionTitle, Skeleton, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { fmtDateTime } from '../../../lib/format';
import { useMeeting } from '../../../lib/queries';
import { useAppTheme } from '../../../lib/theme';
import type { MeetingDetail } from '../../../lib/types';

/** One parents' meeting: the answer, the way into the live room, the recording; the host's controls and answers. */
export default function MeetingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useMeeting(typeof id === 'string' ? id : undefined);
  const [refreshing, setRefreshing] = useState(false);
  return (
    <>
      <Stack.Screen options={{ title: q.data?.className ? `${q.data.className} — majlis` : 'Ota-onalar majlisi' }} />
      <Screen
        header={false}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void q.refetch().finally(() => setRefreshing(false));
        }}
      >
        <Async q={q} skeleton={<Skeleton height={260} radius={18} />}>
          {(m) => <Body m={m} />}
        </Async>
      </Screen>
    </>
  );
}

function Body({ m }: { m: MeetingDetail }) {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const host = m.role === 'host';
  const startsAt = new Date(m.startsAt).getTime();
  const canStart = host && m.status === 'scheduled' && Date.now() >= startsAt - 30 * 60_000 && Date.now() <= startsAt + m.durationMin * 60_000;
  // A parent who may speak (not recorded, or agreed) is asked for the microphone before the room opens.
  const enter = () => router.push(`/live/meeting/${m.id}${host || !m.recordingPlanned || m.consentGiven ? '?speak=1' : ''}`);
  const [askCancel, setAskCancel] = useState(false);
  const act = useMutation({
    mutationFn: (what: 'start' | 'end' | 'cancel') => api.post(`/api/meetings/${m.id}/${what}`, what === 'cancel' ? { reason: null } : undefined),
    onSuccess: (_d, what) => {
      setAskCancel(false);
      void qc.invalidateQueries({ queryKey: ['meeting', m.id] });
      void qc.invalidateQueries({ queryKey: ['meetings'] });
      if (what === 'start') router.push(`/live/meeting/${m.id}?speak=1`);
      else toast(what === 'end' ? 'Majlis tugatildi' : 'Majlis bekor qilindi — ota-onalarga xabar yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const going = m.invites?.filter((i) => i.rsvp === 'going').length ?? 0;
  const busy = m.invites?.filter((i) => i.rsvp === 'busy').length ?? 0;
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 8 }}>
        <View style={styles.badges}>
          <Badge text={m.statusLabel} tone={MEETING_TONE[m.status]} />
          <Badge text={m.className} tone="blue" />
          {m.recordingPlanned ? <Badge text="Yozib olinadi" tone="red" /> : null}
        </View>
        <Txt variant="titleMd" accessibilityRole="header">
          {m.topic}
        </Txt>
        <View style={styles.row}>
          <CalendarClock size={15} color={c.ink3} />
          <Txt variant="bodySm" color={c.ink2}>
            {meetingDay(m.date)}, {m.time} (Toshkent) · {m.durationMin} daqiqa
          </Txt>
        </View>
        {m.hostName ? (
          <Txt variant="caption" color={c.ink3}>
            O‘tkazuvchi: {m.hostName}
          </Txt>
        ) : null}
      </View>

      <View style={[styles.stage, { backgroundColor: c.surface2, borderColor: m.status === 'live' ? c.danger : c.line }]}>
        <Radio size={30} color={m.status === 'live' ? c.danger : c.ink3} />
        {m.status === 'live' ? (
          <>
            <Txt variant="body" weight={700}>
              Majlis jonli efirda
            </Txt>
            {m.liveConfigured ? <Button title="Majlisga qo‘shilish" icon={Radio} full onPress={enter} /> : <Txt color={c.danger}>Jonli efir serveri sozlanmagan.</Txt>}
            {host ? <Button title="Majlisni tugatish" icon={StopCircle} variant="danger" full loading={act.isPending && act.variables === 'end'} onPress={() => act.mutate('end')} /> : null}
          </>
        ) : m.status === 'scheduled' ? (
          <>
            <Txt variant="body" weight={700}>
              Majlis hali boshlanmagan
            </Txt>
            <Txt variant="caption" color={c.ink3} align="center">
              {host ? 'Vaqti kelganda shu yerdan boshlaysiz — ota-onalarga darhol xabar boradi.' : 'Boshlanganda bildirishnoma keladi va shu yerdan qo‘shilasiz.'}
            </Txt>
            {host ? (
              <>
                {m.liveConfigured ? (
                  <>
                    <Button title="Majlisni boshlash" icon={Radio} full disabled={!canStart} loading={act.isPending && act.variables === 'start'} onPress={() => act.mutate('start')} />
                    {!canStart ? (
                      <Txt variant="caption" color={c.ink3}>
                        Boshlanishidan 30 daqiqa oldindan ochish mumkin.
                      </Txt>
                    ) : null}
                  </>
                ) : (
                  <Txt color={c.danger} align="center">
                    Jonli efir serveri sozlanmagan — majlisni boshlab bo‘lmaydi.
                  </Txt>
                )}
                {/* Cancelling needs no media server: the parents are told in any case. */}
                <Button title="Majlisni bekor qilish" icon={XCircle} variant="ghost" size="sm" onPress={() => setAskCancel(true)} />
                <ConfirmDialog
                  visible={askCancel}
                  title="Majlis bekor qilinsinmi?"
                  text={`${m.className} sinfining ${m.invites?.length ?? 0} ta ota-onasiga «bekor qilindi» xabari yuboriladi.`}
                  confirmLabel="Majlisni bekor qilish"
                  cancelLabel="Yopish"
                  icon={XCircle}
                  busy={act.isPending && act.variables === 'cancel'}
                  onConfirm={() => act.mutate('cancel')}
                  onCancel={() => setAskCancel(false)}
                />
              </>
            ) : null}
          </>
        ) : m.status === 'cancelled' ? (
          <Txt variant="bodySm">Majlis bekor qilingan{m.cancelReason ? `: ${m.cancelReason}` : ''}.</Txt>
        ) : (
          <Txt variant="bodySm">Majlis tugagan.</Txt>
        )}
      </View>

      {m.recordingPlanned && m.notice ? (
        <View style={styles.row}>
          <Circle size={12} color={c.danger} />
          <Txt variant="caption" style={{ flex: 1 }}>
            {m.notice}
          </Txt>
        </View>
      ) : null}

      {!host ? (
        <Card>
          <View style={{ gap: 10 }}>
            <Txt variant="body">
              Javobingiz: <Txt weight={700}>{RSVP_TEXT[m.myRsvp ?? 'pending']}</Txt>
            </Txt>
            <RsvpButtons m={m} />
            {m.children?.length ? (
              <Txt variant="caption" color={c.ink3}>
                Farzandingiz: {m.children.join(', ')}
              </Txt>
            ) : null}
            {m.recordingViewed ? <Txt variant="caption">✅ Yozuvni ko‘rgansiz — eslatmalar to‘xtatilgan.</Txt> : null}
          </View>
        </Card>
      ) : null}

      {m.agenda ? (
        <Card>
          <View style={{ gap: 6 }}>
            <SectionTitle title="Kun tartibi" />
            <Txt variant="bodySm">{m.agenda}</Txt>
          </View>
        </Card>
      ) : null}

      <Card>
        <View style={{ gap: 10 }}>
          <SectionTitle title="Majlis yozuvi" />
          <Recordings items={m.recordings ?? []} emptyText={m.recordingPlanned ? 'Yozuv majlisdan keyin shu yerda chiqadi.' : 'Bu majlis yozib olinmaydi.'} />
        </View>
      </Card>

      {host && m.invites ? (
        <Card>
          <View style={{ gap: 8 }}>
            <SectionTitle title={`Ota-onalar (${m.invites.length})`} />
            <Txt variant="caption" color={c.ink2}>
              ✅ {going} · 🚫 {busy} · ❔ {m.invites.length - going - busy}
            </Txt>
            {m.invites.map((i) => (
              <View key={i.parentId} style={[styles.invite, { borderColor: c.line }]}>
                <View style={{ flex: 1 }}>
                  <Txt variant="body" weight={700}>
                    {i.fullName}
                  </Txt>
                  <Txt variant="caption" color={c.ink3}>
                    {i.children.join(', ')}
                    {i.joinedAt ? ` · majlisda ${Math.max(1, Math.round(i.attendedSeconds / 60))} daq.` : ''}
                    {i.viewedAt ? ` · yozuvni ko‘rgan (${fmtDateTime(i.viewedAt)})` : i.recordingSentAt ? ' · yozuv yuborilgan' : ''}
                  </Txt>
                </View>
                <Badge text={i.rsvpLabel} tone={i.rsvp === 'going' ? 'green' : i.rsvp === 'busy' ? 'orange' : 'neutral'} />
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stage: { borderRadius: 18, borderWidth: 1, alignItems: 'center', gap: 10, padding: 20 },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
