import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AlertTriangle } from './icons';
import { Button, Txt } from './ui';

/**
 * A lesson recording in the phone's own player (expo-video): play/pause, the seek bar with the time and
 * the duration, full screen and picture-in-picture are the system controls; a loading state and a clear
 * error with «Qayta urinish». The address is a short-lived link the server checks on every range request.
 */
export function LessonVideo({ uri, title }: { uri: string; title: string }) {
  const player = useVideoPlayer({ uri, metadata: { title } }, (p) => {
    p.loop = false;
  });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  return (
    <View style={styles.box} accessibilityLabel={`Video pleer: ${title}`}>
      <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} allowsPictureInPicture />
      {status === 'loading' ? (
        <View style={styles.overlay} pointerEvents="none" accessibilityLiveRegion="polite">
          <ActivityIndicator size="large" color="#FFFFFF" accessibilityLabel="Video yuklanmoqda" />
        </View>
      ) : null}
      {status === 'error' ? (
        <View style={[styles.overlay, styles.error]} accessibilityRole="alert">
          <AlertTriangle size={26} color="#FFC94D" />
          <Txt variant="bodySm" color="#FFFFFF" style={{ textAlign: 'center' }}>
            Video ochilmadi{error?.message ? `: ${error.message}` : ''}. Internetni tekshirib, qayta urinib ko‘ring.
          </Txt>
          <Button title="Qayta urinish" size="sm" variant="secondary" onPress={() => player.replace({ uri, metadata: { title } })} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16 },
  error: { backgroundColor: 'rgba(6,21,46,0.85)' },
});
