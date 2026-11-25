import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { AlertTriangle, Crown, Download, Film } from './icons';
import { Badge, Button, Card, Segmented, Txt } from './ui';
import { api, errorText } from '../lib/api';
import { apiUrl } from '../lib/config';
import { fmtDateTime } from '../lib/format';

const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);
import { useAppTheme } from '../lib/theme';
import type { LiveRecording, RecordingQuality } from '../lib/types';

const QUALITY_LABEL: Record<RecordingQuality, string> = { hq: 'Yuqori sifat', sd: 'Standart (360p)' };
const dur = (s: number | null) => (s ? (s >= 3600 ? `${Math.floor(s / 3600)} soat ${Math.floor((s % 3600) / 60)} daq.` : `${Math.max(1, Math.round(s / 60))} daq.`) : '—');

/**
 * The phone's player for a recording, by a short-lived link: what was really watched is reported (about
 * every 15 s, at a pause and at the end) — the host sees it, and a meeting's daily reminders stop.
 */
function RecordingVideo({ rec, quality }: { rec: LiveRecording; quality: RecordingQuality }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUri(null);
    api
      .post<{ ticket: string; quality: RecordingQuality }>(`/api/recordings/${rec.id}/ticket`, { q: quality })
      .then((t) => alive && setUri(`${apiUrl()}/api/recordings/${rec.id}/file?q=${t.quality}&ticket=${encodeURIComponent(t.ticket)}`))
      .catch((e) => alive && setFailed(errorText(e)));
    return () => {
      alive = false;
    };
  }, [rec.id, quality]);
  if (failed)
    return (
      <View style={[styles.box, styles.center]} accessibilityRole="alert">
        <AlertTriangle size={24} color="#FFC94D" />
        <Txt variant="bodySm" color="#FFFFFF" style={{ textAlign: 'center' }}>
          {failed}
        </Txt>
      </View>
    );
  if (!uri)
    return (
      <View style={[styles.box, styles.center]}>
        <ActivityIndicator color="#FFFFFF" accessibilityLabel="Yuklanmoqda" />
      </View>
    );
  return <Player uri={uri} rec={rec} quality={quality} />;
}

function Player({ uri, rec, quality }: { uri: string; rec: LiveRecording; quality: RecordingQuality }) {
  const player = useVideoPlayer({ uri, metadata: { title: 'Efir yozuvi' } }, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 1;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const w = useRef({ last: -1, acc: 0, viewId: null as string | null });
  const report = (ended: boolean) => {
    const x = w.current;
    if (!ended && x.acc < 1) return;
    const body = { deltaSec: Math.round(x.acc), positionSec: Math.round(player.currentTime || 0), ended, quality, viewId: x.viewId };
    x.acc = 0;
    void api
      .post<{ viewId: string }>(`/api/recordings/${rec.id}/progress`, body)
      .then((r) => {
        w.current.viewId = r.viewId;
      })
      .catch(() => undefined);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: listeners live as long as this player (report reads refs)
  useEffect(() => {
    const t = player.addListener('timeUpdate', ({ currentTime }) => {
      const x = w.current;
      if (x.last >= 0 && player.playing) {
        const d = currentTime - x.last;
        if (d > 0 && d < 2) x.acc += d;
      }
      x.last = currentTime;
      if (x.acc >= 15) report(false);
    });
    const end = player.addListener('playToEnd', () => report(true));
    const play = player.addListener('playingChange', ({ isPlaying }) => {
      if (!isPlaying) report(false);
    });
    return () => {
      t.remove();
      end.remove();
      play.remove();
      report(false);
    };
  }, [player]);
  return (
    <View style={styles.box} accessibilityLabel="Efir yozuvi pleeri">
      <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} allowsPictureInPicture />
      {status === 'loading' ? (
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      ) : null}
      {status === 'error' ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: 'rgba(6,21,46,0.85)' }]} accessibilityRole="alert">
          <Txt variant="bodySm" color="#FFFFFF">
            Video ochilmadi. Internetni tekshirib, qayta urinib ko‘ring.
          </Txt>
          <Button title="Qayta urinish" size="sm" variant="secondary" onPress={() => player.replace({ uri })} />
        </View>
      ) : null}
    </View>
  );
}

/** A lesson's or meeting's recordings with what this person may watch (the server decides). */
export function Recordings({ items, emptyText }: { items: LiveRecording[]; emptyText: string }) {
  const { c } = useAppTheme();
  const ready = items.filter((r) => r.status === 'ready');
  const [current, setCurrent] = useState<string | null>(ready[0]?.id ?? null);
  const [quality, setQuality] = useState<RecordingQuality | null>(null);
  const sel = items.find((r) => r.id === current) ?? ready[0] ?? null;
  const q = sel ? (quality && sel.access.qualities.includes(quality) ? quality : (sel.access.qualities[0] ?? null)) : null;
  if (!items.length)
    return (
      <Txt variant="bodySm" color={c.ink3}>
        {emptyText}
      </Txt>
    );
  return (
    <View style={{ gap: 10 }}>
      {sel && sel.status === 'ready' && q ? <RecordingVideo key={`${sel.id}-${q}`} rec={sel} quality={q} /> : null}
      {sel && sel.status === 'ready' && !q ? (
        <View style={[styles.hint, { backgroundColor: c.goldSoft, borderColor: c.gold }]}>
          <Crown size={18} color={c.gold} />
          <Txt variant="bodySm" style={{ flex: 1 }}>
            {sel.access.reason}
          </Txt>
          {sel.access.premiumNeeded ? <Button title="Premium" size="sm" variant="gold" onPress={() => router.push('/premium')} /> : null}
        </View>
      ) : null}
      {sel && q && sel.access.qualities.length > 1 ? (
        <Segmented value={q} onChange={(v) => setQuality(v)} label="Video sifati" items={sel.access.qualities.map((x) => ({ value: x, label: QUALITY_LABEL[x] }))} />
      ) : null}
      {sel && q === 'sd' && !sel.access.qualities.includes('hq') ? (
        <View style={[styles.hint, { backgroundColor: c.goldSoft, borderColor: c.gold }]}>
          <Crown size={18} color={c.gold} />
          <Txt variant="caption" style={{ flex: 1 }}>
            Standart sifat{sel.access.freeUntil ? ` (bepul — ${fmtDateTime(sel.access.freeUntil)} gacha)` : ''}. Yuqori sifat va saqlab olish — Premium bilan.
          </Txt>
          <Button title="Premium" size="sm" variant="gold" onPress={() => router.push('/premium')} />
        </View>
      ) : null}
      {items.map((r) => (
        <Card key={r.id}>
          <View style={styles.row}>
            <Film size={18} color={c.primaryText} />
            <View style={{ flex: 1 }}>
              <Txt variant="body" weight={700}>
                {r.title ?? fmtDateTime(r.startedAt)} · {dur(r.durationSec)}
              </Txt>
              <Txt variant="caption" color={c.ink3}>
                {[r.title ? fmtDateTime(r.startedAt) : null, r.height ? `${r.height}p${r.hasSd ? ' (+360p)' : ''}` : null, r.sizeBytes ? mb(r.sizeBytes) : null, r.essential ? 'Asosiy material' : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
              {r.retainUntil ? (
                <Txt variant="caption" color={c.ink3}>
                  {fmtDateTime(r.retainUntil)} gacha saqlanadi
                </Txt>
              ) : null}
            </View>
            {r.status === 'ready' ? (
              sel?.id !== r.id ? (
                <Button title="Ko‘rish" size="sm" variant="secondary" onPress={() => setCurrent(r.id)} />
              ) : (
                <Badge text="tayyor · ochiq" tone="green" />
              )
            ) : r.status === 'failed' ? (
              <Badge text="xato" tone="red" />
            ) : (
              <Badge text={r.status === 'recording' ? 'yozilmoqda' : 'tayyorlanmoqda'} tone="blue" />
            )}
          </View>
          {r.status === 'ready' && r.access.download ? (
            <Button
              title="Saqlab olish"
              size="sm"
              variant="ghost"
              icon={Download}
              onPress={() =>
                void api
                  .post<{ ticket: string }>(`/api/recordings/${r.id}/ticket`, { q: 'hq' })
                  .then((t) => Linking.openURL(`${apiUrl()}/api/recordings/${r.id}/file?q=hq&download=1&ticket=${encodeURIComponent(t.ticket)}`))
                  .catch(() => undefined)
              }
            />
          ) : null}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: 1 },
});
