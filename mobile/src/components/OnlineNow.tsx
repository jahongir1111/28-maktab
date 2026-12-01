import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Globe, Smartphone } from './icons';
import { Sheet } from './Feedback';
import { Async, Badge, Card, Skeleton, Txt } from './ui';
import { useAuth } from '../lib/auth';
import { usePresence } from '../lib/queries';
import { T, useAppTheme } from '../lib/theme';
import type { Presence, SchoolRole } from '../lib/types';

/**
 * «Hozir onlayn» in the app (the same numbers as the website — server/src/realtime.ts): a pill in the home
 * screen's top bar for everyone (their school's number), and the breakdown for the school's administrator
 * and the platform owner. Real counts of people with the website or the app open; nothing is shown before
 * the first answer. The live «presence» events keep it current while the app is open (lib/live.ts).
 */

const ROLE_LABEL: Record<SchoolRole, string> = { student: 'O‘quvchilar', teacher: 'O‘qituvchilar', parent: 'Ota-onalar', admin: 'Ma’muriyat' };
const NOTE = 'Sayt yoki ilovani hozir ochib turgan, tizimga kirgan foydalanuvchilar (bir kishi bir nechta oynada ham — bitta). Ilova orqa fonda bo‘lsa, hisoblanmaydi.';
const fmt = (n: number | undefined) => (n ?? 0).toLocaleString('ru-RU');

function Dot({ size = 8 }: { size?: number }) {
  const { c } = useAppTheme();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.success, borderWidth: 2, borderColor: c.successSoft }} />;
}

/** The top bar: «● 12 onlayn»; the administrator and the platform owner open the breakdown. */
export function OnlinePill() {
  const { c } = useAppTheme();
  const { user } = useAuth();
  const q = usePresence(Boolean(user));
  const [open, setOpen] = useState(false);
  // A narrow phone: the dot and the number only (the label says the rest).
  const narrow = useWindowDimensions().width < 380;
  const n = q.data?.online;
  if (n === undefined) return null;
  const detailed = user?.role === 'admin' || user?.role === 'super_admin';
  const label = `Hozir onlayn: ${fmt(n)} kishi`;
  const body = (
    <>
      <Dot />
      <Txt variant="label" weight={800} raw>
        {fmt(n)}
      </Txt>
      {narrow ? null : (
        <Txt variant="caption" weight={700} color={c.ink2}>
          onlayn
        </Txt>
      )}
    </>
  );
  const style = [styles.pill, { backgroundColor: c.successSoft, borderColor: c.line }];
  if (!detailed)
    return (
      <View style={style} accessible accessibilityLabel={label} testID="online-pill">
        {body}
      </View>
    );
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label} — batafsil`}
        hitSlop={6}
        style={({ pressed }) => [...style, pressed ? { opacity: 0.8 } : null]}
        testID="online-pill"
      >
        {body}
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Hozir onlayn">
        <Breakdown d={q.data} />
      </Sheet>
    </>
  );
}

/** The administrator's (or the platform owner's) home: the number and the breakdown, live. */
export function OnlineCard() {
  const { user } = useAuth();
  const q = usePresence(Boolean(user));
  return (
    <Card>
      <View style={{ gap: 12 }}>
        <View style={styles.head}>
          <Dot size={11} />
          <Txt variant="titleSm" accessibilityRole="header">
            Hozir onlayn
          </Txt>
        </View>
        <Async q={q} skeleton={<Skeleton height={110} radius={16} />}>
          {(d) => <Breakdown d={d} />}
        </Async>
      </View>
    </Card>
  );
}

function Breakdown({ d }: { d: Presence | undefined }) {
  const { c } = useAppTheme();
  if (!d) return null;
  return (
    <View style={{ gap: 12 }} testID="online-breakdown">
      <View style={styles.total} accessible accessibilityLabel={`${fmt(d.online)} kishi onlayn`}>
        <Txt variant="displayMd" style={{ fontFamily: T.fonts.display[700] }} raw>
          {fmt(d.online)}
        </Txt>
        <Txt variant="bodySm" color={c.ink2} style={{ flex: 1 }}>
          {d.scope === 'platform' ? 'kishi platformada (barcha maktablar)' : 'kishi hozir saytda yoki ilovada'}
        </Txt>
      </View>
      {d.byRole ? (
        <View style={styles.roles}>
          {(Object.keys(ROLE_LABEL) as SchoolRole[]).map((r) => (
            <View key={r} style={[styles.role, { backgroundColor: c.surface2 }]} accessible accessibilityLabel={`${ROLE_LABEL[r]}: ${fmt(d.byRole?.[r])}`}>
              <Txt variant="caption" color={c.ink3} weight={700}>
                {ROLE_LABEL[r]}
              </Txt>
              <Txt variant="titleSm" raw>
                {fmt(d.byRole?.[r])}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {d.byClient ? (
        <View style={styles.clients}>
          <View style={styles.client}>
            <Globe size={15} color={c.primaryText} />
            <Badge text={`Saytda: ${fmt(d.byClient.web)}`} tone="blue" />
          </View>
          <View style={styles.client}>
            <Smartphone size={15} color={c.accent} />
            <Badge text={`Ilovada: ${fmt(d.byClient.app)}`} tone="cyan" />
          </View>
        </View>
      ) : null}
      {d.schools ? (
        <View style={{ gap: 6 }}>
          <Txt variant="label" color={c.ink2}>
            Maktablar bo‘yicha
          </Txt>
          {d.schools.length === 0 ? (
            <Txt variant="bodySm" color={c.ink3}>
              Hozir hech bir maktabdan onlayn foydalanuvchi yo‘q.
            </Txt>
          ) : (
            d.schools.map((s) => (
              <View key={s.schoolId} style={styles.school}>
                <Txt variant="bodySm" style={{ flex: 1 }} raw>
                  {s.name}
                </Txt>
                <Txt variant="label" weight={800} raw>
                  {fmt(s.online)}
                </Txt>
              </View>
            ))
          )}
        </View>
      ) : null}
      <Txt variant="caption" color={c.ink3}>
        {NOTE}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: T.radius.pill, borderWidth: StyleSheet.hairlineWidth, flexShrink: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  total: { flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' },
  roles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  role: { flexGrow: 1, flexBasis: '45%', padding: 10, borderRadius: T.radius.md, gap: 2 },
  clients: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  client: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  school: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
});
