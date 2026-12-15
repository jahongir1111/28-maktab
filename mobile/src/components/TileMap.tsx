import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { Minus, Plus } from './icons';
import { Txt } from './ui';
import { useAppTheme } from '../lib/theme';

const TILE = 256;
/** OpenStreetMap's tile policy asks apps to say who they are. */
const TILE_HEADERS = { 'User-Agent': '28-Global-maktab/1.0 (school app; +https://28-globalmaktab.uz)' };

/** Web-Mercator position of a point in tile units at `zoom`. */
function project(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom;
  const rad = (lat * Math.PI) / 180;
  return { x: ((lng + 180) / 360) * n, y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n, n };
}

/** Accuracy levels — the same as the server's: «aniq» ≤ 100 m, «o‘rtacha» ≤ 1 km, «past» (an area, not a point). */
export const accuracyLevel = (m: number | null | undefined) => (m === null || m === undefined || !Number.isFinite(m) ? 'unknown' : m <= 100 ? 'good' : m <= 1000 ? 'fair' : 'poor');

/** The zoom at which the accuracy circle takes about 40 % of the map's height (the website's `fitZoom`). */
export function fitZoom(lat: number, accuracyM: number | null | undefined, height = 240) {
  const acc = Math.max(accuracyM !== null && accuracyM !== undefined && Number.isFinite(accuracyM) ? accuracyM : 30, 15);
  const metresPerPxAtZero = 156_543.033_92 * Math.cos((lat * Math.PI) / 180);
  return Math.min(17, Math.max(10, Math.floor(Math.log2((metresPerPxAtZero * height * 0.4) / acc))));
}

/**
 * A small map from OpenStreetMap tiles with the point and its accuracy circle (the same as the website's) — no
 * map SDK or key: the few tiles around the point are placed directly. A stale point is drawn grey; `zone`
 * draws the school's area as a dashed green circle.
 */
export function TileMap({
  lat,
  lng,
  accuracyM,
  live,
  label,
  height = 240,
  zone,
}: {
  lat: number;
  lng: number;
  accuracyM: number | null;
  live: boolean;
  label: string;
  height?: number;
  zone?: { lat: number; lng: number; radiusM: number } | null;
}) {
  const { c } = useAppTheme();
  const [width, setWidth] = useState(320);
  const [zoom, setZoom] = useState(() => fitZoom(lat, accuracyM, height));
  const level = accuracyLevel(accuracyM);
  const [failed, setFailed] = useState(0);
  const { x, y, n } = project(lat, lng, zoom);
  const left = x * TILE - width / 2;
  const top = y * TILE - height / 2;
  const tiles: { key: string; uri: string; left: number; top: number }[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      tiles.push({ key: `${zoom}:${tx}:${ty}`, uri: `https://tile.openstreetmap.org/${zoom}/${((tx % n) + n) % n}/${ty}.png`, left: tx * TILE - left, top: ty * TILE - top });
    }
  }
  const metersPerPx = (156_543.033_92 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const radius = accuracyM ? Math.min(Math.max(accuracyM / metersPerPx, 6), Math.max(width, height)) : 0;
  const tone = live ? c.primary : c.ink3;
  let ring: { left: number; top: number; size: number } | null = null;
  if (zone) {
    const z = project(zone.lat, zone.lng, zoom);
    const r = zone.radiusM / metersPerPx;
    ring = { left: (z.x - x) * TILE + width / 2 - r, top: (z.y - y) * TILE + height / 2 - r, size: r * 2 };
  }
  return (
    <View
      style={[styles.map, { height, backgroundColor: c.surface2, borderColor: c.line }]}
      onLayout={(e) => setWidth(Math.max(200, Math.round(e.nativeEvent.layout.width)))}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {tiles.map((t) => (
        <Image
          key={t.key}
          source={{ uri: t.uri, headers: TILE_HEADERS }}
          style={{ position: 'absolute', left: t.left, top: t.top, width: TILE, height: TILE }}
          onError={() => setFailed((f) => f + 1)}
        />
      ))}
      {failed > 0 && failed >= tiles.length ? (
        <View style={styles.offline}>
          <Txt variant="caption" color={c.ink3} align="center">
            Xarita rasmlari yuklanmadi — «Xaritada ochish» tugmasi bilan oching
          </Txt>
        </View>
      ) : null}
      {ring ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: ring.left,
            top: ring.top,
            width: ring.size,
            height: ring.size,
            borderRadius: ring.size / 2,
            borderWidth: 2,
            borderStyle: 'dashed',
            borderColor: 'rgba(15, 122, 74, 0.85)',
            backgroundColor: 'rgba(15, 122, 74, 0.1)',
          }}
        />
      ) : null}
      {radius > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: width / 2 - radius,
            top: height / 2 - radius,
            width: radius * 2,
            height: radius * 2,
            borderRadius: radius,
            borderWidth: 1.5,
            borderColor: tone,
            backgroundColor: live ? 'rgba(17, 92, 235, 0.16)' : 'rgba(120, 130, 150, 0.18)',
          }}
        />
      ) : null}
      {level === 'poor' ? (
        // An area, not a point (worse than 1 km): no dot pretending to be exact.
        <View pointerEvents="none" style={[styles.area, { left: width / 2 - 60, top: height / 2 - 13 }]}>
          <Txt variant="caption" weight={800} color="#8a4b00" align="center">
            Taxminiy hudud
          </Txt>
        </View>
      ) : (
        <View pointerEvents="none" style={[styles.pin, { left: width / 2 - 9, top: height / 2 - 9, backgroundColor: tone }]} />
      )}
      <View style={styles.zoom}>
        <Pressable
          onPress={() => setZoom((z) => Math.min(18, z + 1))}
          accessibilityRole="button"
          accessibilityLabel="Yaqinlashtirish"
          style={[styles.zoomBtn, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <Plus size={16} color={c.ink} />
        </Pressable>
        <Pressable
          onPress={() => setZoom((z) => Math.max(5, z - 1))}
          accessibilityRole="button"
          accessibilityLabel="Uzoqlashtirish"
          style={[styles.zoomBtn, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <Minus size={16} color={c.ink} />
        </Pressable>
      </View>
      <Pressable onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')} style={[styles.credit, { backgroundColor: c.surface }]} accessibilityRole="link">
        <Txt variant="caption" color={c.ink3} raw>
          © OpenStreetMap
        </Txt>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { position: 'relative', overflow: 'hidden', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  offline: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 16 },
  pin: { position: 'absolute', width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: '#FFFFFF' },
  area: {
    position: 'absolute',
    width: 120,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(209, 138, 0, 0.6)',
    backgroundColor: 'rgba(255, 244, 222, 0.94)',
  },
  zoom: { position: 'absolute', right: 8, top: 8, gap: 6 },
  zoomBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  credit: { position: 'absolute', right: 6, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, opacity: 0.9 },
});
