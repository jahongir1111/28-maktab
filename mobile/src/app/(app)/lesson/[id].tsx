import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LessonVideo } from '../../../components/LessonVideo';
import { Recordings } from '../../../components/Recordings';
import { LessonButton, lessonClass, lessonDay } from '../../../components/modules';
import { Screen } from '../../../components/Screen';
import { YouTubePlayer } from '../../../components/YouTubePlayer';
import { BookOpen, FileText, Radio, StopCircle, Video, XCircle } from '../../../components/icons';
import { Async, Badge, Button, Card, SectionTitle, Skeleton, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { apiUrl } from '../../../lib/config';
import { useAuth } from '../../../lib/auth';
import { useLesson, useLessonRecordings, useLiveStatus } from '../../../lib/queries';
import { useAppTheme } from '../../../lib/theme';
import { ConfirmDialog, useToast } from '../../../components/Feedback';
import type { LessonDetail } from '../../../lib/types';

const sizeText = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const PHASE_TONE = { scheduled: 'blue', open: 'green', live: 'red', ended: 'neutral', cancelled: 'orange' } as const;

/** One online lesson: the video in the app's own player, the live link at its time, the materials. */
export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useLesson(typeof id === 'string' ? id : undefined);
  const [refreshing, setRefreshing] = useState(false);
  return (
    <>
      <Stack.Screen options={{ title: q.data?.subjectName ?? 'Onlayn dars' }} />
      <Screen
        header={false}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void q.refetch().finally(() => setRefreshing(false));
        }}
      >
        <Async q={q} skeleton={<Skeleton height={260} radius={18} />}>
          {(l) => <LessonBody l={l} />}
        </Async>
      </Screen>
    </>
  );
}

function LessonBody({ l }: { l: LessonDetail }) {
  const { c } = useAppTheme();
  const toast = useToast();
  const topic = [l.topic, l.chapter].filter(Boolean).join(', ');
  const open = useMutation({
    // The phone's viewer cannot send the app's token: a 2-minute link for this file.
    mutationFn: async (materialId: string) => {
      const t = await api.post<{ path: string }>(`/api/lessons/${l.id}/materials/${materialId}/ticket`);
      await Linking.openURL(`${apiUrl()}${t.path}`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 8 }}>
        <View style={styles.badges}>
          <Badge text={l.statusLabel} tone={PHASE_TONE[l.phase]} />
          <Badge text={l.subjectName} tone="blue" />
          <Badge text={lessonClass(l)} tone="neutral" />
        </View>
        <Txt variant="titleMd" accessibilityRole="header">
          {l.title}
        </Txt>
        {topic ? (
          <View style={styles.row}>
            <BookOpen size={15} color={c.ink3} />
            <Txt variant="bodySm" color={c.ink2}>
              {topic}
            </Txt>
          </View>
        ) : null}
      </View>
      <Stage l={l} />
      <Card>
        <View style={{ gap: 8 }}>
          {[
            ['Sana', lessonDay(l.date)],
            ['Boshlanish vaqti', `${l.time} (Toshkent)`],
            ['Davomiyligi', `${l.durationMin} daqiqa`],
            ['O‘qituvchi', l.teacherName],
          ].map(([k, v]) => (
            <View key={k} style={styles.fact}>
              <Txt variant="caption" color={c.ink3}>
                {k}
              </Txt>
              <Txt variant="body" weight={700} style={{ flexShrink: 1, textAlign: 'right' }}>
                {v}
              </Txt>
            </View>
          ))}
          {/* The video plays on this screen: only the live link goes elsewhere. */}
          {l.action.enabled && l.action.target === 'meeting' ? <LessonButton l={l} /> : null}
        </View>
      </Card>
      <Card>
        <View style={{ gap: 10 }}>
          <Txt variant="titleSm" accessibilityRole="header">
            Dars materiallari
          </Txt>
          {l.materials.length === 0 ? (
            <Txt variant="bodySm" color={c.ink3}>
              Material biriktirilmagan.
            </Txt>
          ) : (
            l.materials.map((m) => (
              <View key={m.id} style={[styles.material, { borderColor: c.line }]}>
                <FileText size={18} color={c.primaryText} />
                <View style={{ flex: 1 }}>
                  <Txt variant="body" weight={700}>
                    {m.title}
                  </Txt>
                  <Txt variant="caption" color={c.ink3}>
                    {sizeText(m.file.size)}
                  </Txt>
                </View>
                <Txt variant="label" color={c.primaryText} accessibilityRole="link" onPress={() => open.mutate(m.id)}>
                  Ochish
                </Txt>
              </View>
            ))
          )}
        </View>
      </Card>
      {l.notes ? (
        <Card>
          <Txt variant="bodySm">{l.notes}</Txt>
        </Card>
      ) : null}
    </View>
  );
}

/**
 * A lesson streamed on the platform: the teacher goes on air from here (an hour before the start at the
 * earliest), the class's students join the room; afterwards the stream's recordings with what this viewer
 * may watch (the server decides — Premium for high quality and saving).
 */
function PlatformStage({ l }: { l: LessonDetail }) {
  const { c } = useAppTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const host = user?.role === 'teacher' && l.canManage;
  const live = useLiveStatus();
  const recs = useLessonRecordings(l.id);
  const start = useMutation({
    mutationFn: () => api.post(`/api/lessons/${l.id}/live/start`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
      router.push(`/live/lesson/${l.id}?speak=1`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const end = useMutation({
    mutationFn: () => api.post(`/api/lessons/${l.id}/live/end`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
      toast('Efir tugatildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const [askCancel, setAskCancel] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api.post(`/api/lessons/${l.id}/status`, { status: 'cancelled' }),
    onSuccess: () => {
      setAskCancel(false);
      void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      toast('Efir bekor qilindi — o‘quvchilarga xabar yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const canStart = host && !l.onAir && l.phase !== 'ended' && l.phase !== 'cancelled' && new Date(l.startsAt).getTime() - Date.now() <= 60 * 60_000;
  return (
    <View style={{ gap: 12 }}>
      <View style={[styles.liveBox, { backgroundColor: c.surface2, borderColor: l.onAir ? c.danger : c.line }]} accessibilityRole="summary">
        <Radio size={30} color={l.onAir ? c.danger : c.ink3} />
        {l.onAir ? (
          user?.role === 'parent' ? (
            <Txt variant="bodySm" align="center">
              Dars jonli efirda. Jonli darsni shu dars o‘quvchilari ko‘radi; yozuv saqlansa, dars tugagach shu yerda chiqadi.
            </Txt>
          ) : (
            <>
              <Txt variant="body" weight={700}>
                Dars jonli efirda
              </Txt>
              <Button title={host ? 'Efirga qaytish' : 'Jonli darsga kirish'} icon={Radio} full onPress={() => router.push(`/live/lesson/${l.id}${host ? '?speak=1' : ''}`)} />
              {host ? <Button title="Efirni tugatish" icon={StopCircle} variant="danger" full loading={end.isPending} onPress={() => end.mutate()} /> : null}
            </>
          )
        ) : l.phase === 'cancelled' ? (
          <Txt variant="bodySm">Dars bekor qilingan.</Txt>
        ) : l.phase === 'ended' || l.liveEndedAt ? (
          <Txt variant="bodySm" align="center">
            Efir tugagan.
          </Txt>
        ) : (
          <>
            <Txt variant="body" weight={700}>
              {host ? 'Efir hali boshlanmagan' : 'Efir boshlanishini kuting'}
            </Txt>
            <Txt variant="caption" color={c.ink3} align="center">
              Dars {lessonDay(l.date)}, {l.time} da. {host ? 'Boshlanishidan 1 soat oldindan efirni boshlashingiz mumkin.' : 'Ustoz efirni boshlaganda bildirishnoma keladi.'}
            </Txt>
            {host ? (
              live.data?.configured === false ? (
                <Txt variant="caption" color={c.danger}>
                  {live.data.message}
                </Txt>
              ) : (
                <Button title="Efirni boshlash" icon={Radio} full disabled={!canStart} loading={start.isPending} onPress={() => start.mutate()} />
              )
            ) : null}
            {host ? (
              <>
                {/* Cancelling needs no media server: the class is told in any case. */}
                <Button title="Efirni bekor qilish" icon={XCircle} variant="ghost" size="sm" onPress={() => setAskCancel(true)} />
                <ConfirmDialog
                  visible={askCancel}
                  title="Efir bekor qilinsinmi?"
                  text="Darsning o‘quvchilariga (va tanlangan bo‘lsa ota-onalarga) «bekor qilindi» xabari yuboriladi."
                  confirmLabel="Efirni bekor qilish"
                  cancelLabel="Yopish"
                  icon={XCircle}
                  busy={cancel.isPending}
                  onConfirm={() => cancel.mutate()}
                  onCancel={() => setAskCancel(false)}
                />
              </>
            ) : null}
          </>
        )}
      </View>
      {(recs.data?.length ?? 0) > 0 || l.phase === 'ended' ? (
        <Card>
          <View style={{ gap: 10 }}>
            <SectionTitle title="Efir yozuvi" />
            <Recordings items={recs.data ?? []} emptyText="Bu efir yozib olinmagan (yoki yozuv hali tayyorlanmoqda)." />
          </View>
        </Card>
      ) : null}
    </View>
  );
}

/** Where the video goes: the player, or an honest message (no video is ever made up). */
function Stage({ l }: { l: LessonDetail }) {
  if (l.liveMode === 'platform' && !l.video) return <PlatformStage l={l} />;
  return <VideoStage l={l} />;
}

function VideoStage({ l }: { l: LessonDetail }) {
  const { c } = useAppTheme();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const v = l.video;
  useEffect(() => {
    if (v?.kind !== 'file') return;
    let live = true;
    api
      .post<{ path: string }>(`/api/lessons/${l.id}/video-ticket`)
      .then((t) => live && setUri(`${apiUrl()}${t.path}`))
      .catch((e) => live && setFailed(errorText(e)));
    return () => {
      live = false;
    };
  }, [l.id, v?.kind]);
  if (v?.kind === 'file') {
    if (failed)
      return (
        <View style={[styles.empty, { borderColor: c.line, backgroundColor: c.surface }]}>
          <Txt variant="bodySm" color={c.danger}>
            {failed}
          </Txt>
        </View>
      );
    return uri ? <LessonVideo uri={uri} title={l.title} /> : <Skeleton height={200} radius={18} />;
  }
  if (v?.kind === 'youtube') return <YouTubePlayer embedUrl={v.embedUrl} title={l.title} />;
  if (v?.kind === 'link') return <LessonVideo uri={v.url} title={l.title} />;
  const [title, text] =
    l.phase === 'cancelled'
      ? ['Dars bekor qilingan', 'Bu dars o‘tkazilmaydi.']
      : l.phase === 'scheduled'
        ? ['Dars hali boshlanmagan', `Dars ${lessonDay(l.date)}, ${l.time} da boshlanadi. Boshlanishiga 10 daqiqa qolganda shu yerda ochiladi.`]
        : l.meetingUrl
          ? ['Jonli dars', `Dars ${l.provider ?? 'video aloqa'} orqali jonli o‘tadi — «${l.action.label}» tugmasini bosing.`]
          : l.phase === 'ended'
            ? ['Yozuv yo‘q', 'Bu dars uchun video yozuv joylanmagan.']
            : ['Video hali qo‘shilmagan', 'O‘qituvchi videoni joylagach shu yerda ochiladi.'];
  return (
    <View style={[styles.empty, { borderColor: c.line, backgroundColor: c.surface }]} accessibilityRole="summary">
      <Video size={30} color={c.primaryText} />
      <Txt variant="titleSm">{title}</Txt>
      <Txt variant="bodySm" color={c.ink2} style={{ textAlign: 'center' }}>
        {text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  material: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, borderRadius: 14 },
  empty: { aspectRatio: 16 / 9, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 20 },
  liveBox: { borderRadius: 18, borderWidth: 1, alignItems: 'center', gap: 10, padding: 20 },
});
