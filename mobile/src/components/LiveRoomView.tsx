import { useEffect, useState } from 'react';
import { ActivityIndicator, PermissionsAndroid, Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { AlertTriangle } from './icons';
import { Button, Txt } from './ui';
import { api, errorText } from '../lib/api';
import { apiUrl } from '../lib/config';
import { secureOrigin, stopSecureOrigin } from '../lib/localProxy';

/**
 * A live lesson's or parents' meeting's room inside the app (docs/LIVE.md): the platform's own room page
 * in a web view, signed in with a one-time ticket (the app's token never goes into the page). The page
 * uses WebRTC (LiveKit): each viewer receives the quality their internet carries. The camera and the
 * microphone are asked for only when the person may speak (`speak`), right before the room opens; the room
 * starts with the front camera (it can switch to the back one). With a school computer in the Wi-Fi as the
 * server (http) the page is opened through the loopback forwarder (lib/localProxy.ts) — a browser gives the
 * camera only to a secure page, and this device's own http://localhost counts as one.
 */
export function LiveRoomView({ kind, id, speak, onClose }: { kind: 'lesson' | 'meeting'; id: string; speak: boolean; onClose: () => void }) {
  const [uri, setUri] = useState<string | null>(null);
  const [origin, setOrigin] = useState<string>(apiUrl());
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks for a new ticket after «Qayta urinish»
  useEffect(() => {
    let alive = true;
    setUri(null);
    setError(null);
    (async () => {
      try {
        if (speak && Platform.OS === 'android') {
          await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.CAMERA, PermissionsAndroid.PERMISSIONS.RECORD_AUDIO]);
        }
        const [t, page] = await Promise.all([api.post<{ ticket: string }>('/api/live/ticket', { kind, id }), secureOrigin(apiUrl())]);
        if (alive) {
          setOrigin(page.origin);
          setUri(`${page.origin}/live/${kind}/${id}?t=${encodeURIComponent(t.ticket)}`);
        }
      } catch (e) {
        if (alive) setError(errorText(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [kind, id, speak, attempt]);
  // The forwarder runs only while a room is open.
  useEffect(() => () => void stopSecureOrigin(), []);
  if (error)
    return (
      <View style={styles.center} accessibilityRole="alert">
        <AlertTriangle size={28} color="#FFC94D" />
        <Txt variant="bodySm" color="#FFFFFF" style={{ textAlign: 'center' }}>
          {error}
        </Txt>
        <Button title="Qayta urinish" size="sm" variant="secondary" onPress={() => setAttempt((n) => n + 1)} />
        <Button title="Yopish" size="sm" variant="ghost" onPress={onClose} />
      </View>
    );
  if (!uri)
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#FFFFFF" accessibilityLabel="Jonli efir ochilmoqda" />
      </View>
    );
  return (
    <WebView
      source={{ uri }}
      style={{ flex: 1, backgroundColor: '#020a18' }}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsFullscreenVideo
      // iOS 15+: the page asks for the camera and the microphone of its own address only.
      mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
      setSupportMultipleWindows={false}
      originWhitelist={[origin || 'https://*', apiUrl() || 'https://*']}
      onMessage={(e) => {
        try {
          if (JSON.parse(e.nativeEvent.data)?.type === 'close') onClose();
        } catch {
          /* not ours */
        }
      }}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: '#020a18' },
});
