import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, View } from 'react-native';
import { ImageOff } from './icons';
import { Button, Txt } from './ui';
import { authHeaders } from '../lib/api';
import { apiUrl } from '../lib/config';
import { T, useAppTheme } from '../lib/theme';

const isWeb = Platform.OS === 'web';

/** The picture's own width / height from the load event (phone: `source`, web preview: the <img>). */
function ratioOf(e: unknown): number | null {
  const ne = (e as { nativeEvent?: { source?: { width?: number; height?: number }; target?: { naturalWidth?: number; naturalHeight?: number } } }).nativeEvent;
  const w = ne?.source?.width ?? ne?.target?.naturalWidth;
  const h = ne?.source?.height ?? ne?.target?.naturalHeight;
  return w && h ? w / h : null;
}

/**
 * A picture that needs the session — a test question's image (`/api/files/…`, checked on the server for
 * every request). On the phone the request carries the bearer token; the web preview has no headers on
 * <img>, so it fetches the picture with the token and shows it from memory. Loading and failure are
 * visible, with «Qayta urinish».
 */
export function AuthImage({ path, label }: { path: string; label: string }) {
  const { c } = useAppTheme();
  const [ratio, setRatio] = useState(4 / 3);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [webUri, setWebUri] = useState<string | null>(null);
  const url = `${apiUrl()}${path}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the request for «Qayta urinish».
  useEffect(() => {
    if (!isWeb) return;
    let alive = true;
    let objectUrl: string | null = null;
    setState('loading');
    setWebUri(null);
    fetch(url, { headers: authHeaders('GET') })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const made = URL.createObjectURL(await r.blob());
        if (alive) {
          objectUrl = made;
          setWebUri(made);
        } else URL.revokeObjectURL(made);
      })
      .catch(() => {
        if (alive) setState('failed');
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, attempt]);

  const source = isWeb ? (webUri ? { uri: webUri } : null) : { uri: url, headers: authHeaders('GET') };
  // Very tall pictures stay inside the card (the whole picture is shown, letterboxed).
  const shown = Math.min(Math.max(ratio, 0.8), 3);

  return (
    <View style={[styles.box, { aspectRatio: shown, backgroundColor: c.surface2, borderColor: c.line }]} accessible accessibilityRole="image" accessibilityLabel={label}>
      {source && state !== 'failed' ? (
        <Image
          key={attempt}
          source={source}
          resizeMode="contain"
          style={StyleSheet.absoluteFill}
          onLoad={(e) => {
            const r = ratioOf(e);
            if (r) setRatio(r);
            setState('ready');
          }}
          onError={() => setState('failed')}
        />
      ) : null}
      {state === 'loading' ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={c.ink3} accessibilityLabel="Rasm yuklanmoqda" />
        </View>
      ) : null}
      {state === 'failed' ? (
        <View style={styles.overlay} accessibilityRole="alert">
          <ImageOff size={22} color={c.ink3} />
          <Txt variant="caption" color={c.ink2} style={{ textAlign: 'center' }}>
            Rasm yuklanmadi. Internetni tekshiring.
          </Txt>
          <Button
            title="Qayta urinish"
            size="sm"
            variant="secondary"
            onPress={() => {
              setState('loading');
              setAttempt((n) => n + 1);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', borderRadius: T.radius.md, borderWidth: 1, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
});
