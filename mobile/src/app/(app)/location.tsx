import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import * as Location from 'expo-location';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Navigation, Radio, ShieldCheck, StopCircle } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Badge, Button, Card, SectionTitle, Txt } from '../../components/ui';
import { ZoneExitList } from '../../components/ParentLocation';
import { api, errorText } from '../../lib/api';
import { backgroundSharingOn, backgroundSupported, BG_PREF_KEY, startBackgroundSharing, stopBackgroundSharing } from '../../lib/backgroundLocation';
import { refreshLocationStatus, useShareState } from '../../lib/locationShare';
import { getItem, setItem } from '../../lib/storage';
import { useOnline } from '../../lib/net';
import { fmtDateTime } from '../../lib/format';
import { useAppTheme } from '../../lib/theme';
import type { StudentLocation } from '../../lib/types';

/**
 * The student's location screen: answer a parent's request («Ota-onam joylashuvimni ko‘rishiga ruxsat
 * berish»; accepting asks for the phone's location permission at once), start a sharing session — for a time
 * or «o‘zim to‘xtatmagunimcha» — see that it is on, stop it or withdraw the consent at any time. The school's
 * area and the parents' answers when the child left it are shown here.
 */
export default function LocationScreen() {
  const q = useQuery({ queryKey: ['my-location'], queryFn: () => api.get<StudentLocation>('/api/me/location') });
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
      <Async q={q}>{(s) => <Body s={s} />}</Async>
    </Screen>
  );
}

function Body({ s }: { s: StudentLocation }) {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const set = (d: StudentLocation) => qc.setQueryData(['my-location'], d);
  const answer = useMutation({
    mutationFn: (v: { id: string; accept: boolean }) => api.post<StudentLocation>(`/api/me/location/consents/${v.id}/${v.accept ? 'accept' : 'decline'}`),
    onSuccess: (d, v) => {
      set(d);
      toast(v.accept ? 'Rozilik berildi — endi telefon joylashuvga ruxsat so‘raydi' : 'Rad etildi');
      // The consent is given: the phone's own permission is asked right away (the system dialog), so
      // «Ulashishni boshlash» works with one press. Nothing is sent until sharing is started.
      if (v.accept) void Location.requestForegroundPermissionsAsync().then(() => refreshLocationStatus());
    },
  });
  const revokeOne = useMutation({ mutationFn: (id: string) => api.del<StudentLocation>(`/api/me/location/consents/${id}`), onSuccess: set });
  const revokeAll = useMutation({
    mutationFn: () => api.del<StudentLocation>('/api/me/location'),
    onSuccess: (d) => {
      set(d);
      toast('Hammasi to‘xtatildi, joylashuv o‘chirildi');
    },
  });
  const err = answer.error ?? revokeOne.error ?? revokeAll.error;

  return (
    <View style={{ gap: 14 }}>
      {s.requests.map((r) => (
        <Card key={r.id}>
          <View style={{ gap: 10 }}>
            <Txt variant="titleSm" accessibilityRole="header">
              {s.requestTitle ?? 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish'}
            </Txt>
            <Txt variant="body" weight={700}>
              {r.parentName} joylashuvingizni ko‘rishni so‘radi
            </Txt>
            <Txt variant="bodySm" color={c.ink3}>
              {s.consentText}
            </Txt>
            <Button title="Roziman" icon={ShieldCheck} loading={answer.isPending} onPress={() => answer.mutate({ id: r.id, accept: true })} />
            <Button title="Rad etish" variant="ghost" loading={answer.isPending} onPress={() => answer.mutate({ id: r.id, accept: false })} />
          </View>
        </Card>
      ))}
      {s.requests.length === 0 && s.active.length === 0 ? (
        <Card>
          <Txt variant="bodySm">Hech kim joylashuvingizni ko‘rmaydi. Ota-onangiz so‘rov yuborsa, shu yerda ko‘rinadi.</Txt>
        </Card>
      ) : null}
      {s.active.length > 0 ? (
        <>
          <Sharer s={s} />
          {s.zone ? (
            <Card>
              <View style={{ gap: 10 }}>
                <SectionTitle title="Maktab hududi" />
                <Txt variant="bodySm" color={c.ink2}>
                  Radius {s.zone.radiusM} m ({s.zone.hours}). Joylashuvni ulashayotganingizda shu vaqtda hududdan chiqsangiz, ota-onangizdan ruxsat so‘raladi — javobi shu yerda ko‘rinadi.
                </Txt>
                <ZoneExitList exits={s.zoneExits ?? []} self />
              </View>
            </Card>
          ) : null}
          <Card>
            <SectionTitle title="Kim ko‘ra oladi" />
            <View style={{ gap: 8, marginTop: 8 }}>
              {s.active.map((a) => (
                <View key={a.id} style={[styles.row, { borderColor: c.line }]}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="body" weight={700}>
                      {a.parentName}
                    </Txt>
                    <Txt variant="caption" color={c.ink3}>
                      {a.canSee ? 'ko‘ra oladi' : 'hozir ko‘ra olmaydi (Premium yo‘q)'}
                    </Txt>
                  </View>
                  <Button title="To‘xtatish" size="sm" variant="ghost" loading={revokeOne.isPending} onPress={() => revokeOne.mutate(a.id)} />
                </View>
              ))}
              <Txt variant="caption" color={c.ink3}>
                {s.sharing
                  ? `Oxirgi yuborilgan: ${fmtDateTime(s.sharing.recordedAt)} (${s.sharing.source === 'telegram' ? 'Telegram' : s.sharing.source === 'web' ? 'sayt' : 'ilova'}).`
                  : 'Hozircha joylashuv yuborilmagan.'}{' '}
                Telegram botda ham ulashish mumkin: 📎 → «Joylashuv» → «Jonli joylashuvni ulashish».
              </Txt>
              <Button title="Hammasini to‘xtatish va o‘chirish" variant="danger" loading={revokeAll.isPending} onPress={() => revokeAll.mutate()} />
            </View>
          </Card>
        </>
      ) : null}
      {err ? <Txt color={c.danger}>{errorText(err)}</Txt> : null}
    </View>
  );
}

/** 0: «O‘zim to‘xtatmagunimcha» — no end (the parents are told when it is stopped). */
const FOREVER = 0;
const SHARE_OPTIONS = [
  { minutes: FOREVER, label: 'O‘zim to‘xtatmagunimcha' },
  { minutes: 15, label: '15 daq.' },
  { minutes: 30, label: '30 daq.' },
  { minutes: 60, label: '1 soat' },
  { minutes: 120, label: '2 soat' },
  { minutes: 240, label: '4 soat' },
  { minutes: 480, label: '8 soat' },
  { minutes: 720, label: '12 soat' },
];
const clock = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/**
 * The sharing session: the child picks how long (15 minutes – 12 hours) and starts it; it is sent from the
 * phone while the app is open (the red strip above every screen says so) and stops at the end, with
 * «To‘xtatish», or when the consent is withdrawn. GPS, internet and the phone's permission are shown.
 */
function Sharer({ s }: { s: StudentLocation }) {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const online = useOnline();
  const st = useShareState();
  const [minutes, setMinutes] = useState(60);
  const active = Boolean(s.share && new Date(s.share.until).getTime() > Date.now());
  // «Ilova yopiq bo‘lsa ham yuborish»: the child's choice (kept on the phone) and whether it runs now.
  const [bgPref, setBgPref] = useState(false);
  const [bgOn, setBgOn] = useState(false);
  useEffect(() => {
    void refreshLocationStatus();
  }, []);
  // Read again whenever the session starts or ends (no session: nothing runs in the background).
  useEffect(() => {
    void getItem(BG_PREF_KEY).then((v) => setBgPref(v === '1'));
    void backgroundSharingOn().then((on) => setBgOn(on && active));
  }, [active]);
  const set = (d: StudentLocation) => qc.setQueryData(['my-location'], d);
  /** Starts the closed-app sending for this session; a refusal is said and the choice switched off. */
  const runBackground = async (until: string, persistent?: boolean) => {
    const r = await startBackgroundSharing(until, persistent);
    setBgOn(r === 'started');
    if (r !== 'started') {
      setBgPref(false);
      await setItem(BG_PREF_KEY, '0');
      toast(
        r === 'denied'
          ? 'Telefon «Har doim» ruxsatini bermadi — joylashuv faqat ilova ochiq turganda yuboriladi.'
          : 'Bu telefonda ilova yopiq turganda yuborib bo‘lmaydi — faqat ilova ochiq turganda.',
        'error',
      );
    }
  };
  const toggleBackground = async (v: boolean) => {
    setBgPref(v);
    await setItem(BG_PREF_KEY, v ? '1' : '0');
    if (!v) {
      await stopBackgroundSharing();
      setBgOn(false);
    } else if (active && s.share?.source === 'app') await runBackground(s.share.until, s.share.persistent);
  };
  const start = useMutation({
    mutationFn: async () => {
      // The phone's permission first, so nothing starts that cannot be sent.
      const perm = await Location.requestForegroundPermissionsAsync();
      await refreshLocationStatus();
      if (perm.status !== 'granted') throw new Error('Joylashuvga ruxsat berilmadi. Telefon sozlamalarida 28-Global maktab uchun joylashuvni yoqing.');
      return api.post<StudentLocation>('/api/me/location/share', minutes === FOREVER ? { persistent: true, source: 'app' } : { minutes, source: 'app' });
    },
    onSuccess: (d) => {
      set(d);
      toast(d.share?.persistent ? 'Ulashish boshlandi — «To‘xtatish»ni bosmaguningizcha davom etadi' : 'Ulashish boshlandi');
      if (bgPref && backgroundSupported && d.share) void runBackground(d.share.until, d.share.persistent);
    },
  });
  const stop = useMutation({
    mutationFn: async () => {
      await stopBackgroundSharing();
      setBgOn(false);
      return api.del<StudentLocation>('/api/me/location/share');
    },
    onSuccess: (d) => {
      set(d);
      toast('Ulashish to‘xtatildi');
    },
  });
  const err = start.error ?? stop.error;
  const row = (ok: boolean | null, text: string) => (
    <View style={styles.status}>
      <View style={[styles.dot, { backgroundColor: ok === null ? c.warning : ok ? c.success : c.danger }]} />
      <Txt variant="caption" style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );
  return (
    <Card>
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SectionTitle title="Joylashuvni ulashish" />
          {active ? <Badge text="ulashilmoqda" tone="red" /> : <Badge text="o‘chiq" />}
        </View>
        {active && s.share ? (
          <View style={[styles.live, { backgroundColor: c.dangerSoft, borderColor: c.danger }]} accessibilityLiveRegion="polite">
            <Radio size={20} color={c.danger} />
            <Txt variant="body" weight={700} color={c.danger} style={{ flex: 1 }}>
              Joylashuvingiz{' '}
              {s.active
                .filter((a) => a.canSee)
                .map((a) => a.parentName)
                .join(', ') || 'ota-onangiz'}
              ga ulashilmoqda — {s.share.persistent ? 'siz to‘xtatmaguningizcha' : `${clock(s.share.until)} gacha`}
              {s.share.source === 'web'
                ? ' (saytda yoqilgan: sayt sahifasi ochiq turganda yuboriladi)'
                : bgOn
                  ? ' (ilova yopiq bo‘lsa ham yuboriladi — telefonda bildirishnoma turadi)'
                  : ' (ilova ochiq turganda yuboriladi)'}
              .
            </Txt>
          </View>
        ) : (
          <Txt variant="bodySm" color={c.ink3}>
            {s.sharingAllowed
              ? 'Qancha vaqt ulashishni tanlang. Muddat tugaganda yoki «To‘xtatish» ni bossangiz to‘xtaydi; «O‘zim to‘xtatmagunimcha» tanlansa, o‘z-o‘zidan o‘chmaydi. Tarix yig‘ilmaydi — faqat oxirgi joy saqlanadi.'
              : 'Ota-onangizda Premium yo‘q — hozir hech kim ko‘ra olmaydi, shuning uchun yuborilmaydi.'}
          </Txt>
        )}
        <View style={{ gap: 6 }}>
          {row(
            st.permission === 'granted' ? true : st.permission === 'denied' ? false : null,
            `Telefon ruxsati: ${st.permission === 'granted' ? 'berilgan' : st.permission === 'denied' ? 'berilmagan (sozlamalardan yoqing)' : 'so‘raladi'}`,
          )}
          {row(st.services, `GPS: ${st.services === null ? 'tekshirilmoqda' : st.services ? 'yoqiq' : 'o‘chiq — telefon sozlamalaridan yoqing'}`)}
          {row(online, `Internet: ${online ? 'bor' : 'yo‘q — joylashuv yuborilmayapti'}`)}
          {backgroundSupported && active && s.share?.source === 'app' ? row(bgOn ? true : null, `Ilova yopiq bo‘lsa: ${bgOn ? 'ham yuboriladi' : 'yuborilmaydi (faqat ilova ochiq turganda)'}`) : null}
          {active && s.share?.source === 'app'
            ? row(
                st.lastSentAt ? true : null,
                st.lastSentAt
                  ? `Oxirgi yuborilgan: ${fmtDateTime(new Date(st.lastSentAt).toISOString())}${st.accuracy ? ` (±${Math.round(st.accuracy)} m)` : ''}`
                  : 'Hali yuborilmadi — GPS joyni aniqlamoqda',
              )
            : null}
        </View>
        {backgroundSupported && (active ? s.share?.source === 'app' : s.sharingAllowed) ? (
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Txt variant="body" weight={700}>
                Ilova yopiq bo‘lsa ham yuborish
              </Txt>
              <Txt variant="caption" color={c.ink3}>
                Telefon «Joylashuv ulashilmoqda» bildirishnomasini doim ko‘rsatadi; muddat tugaganda yoki «To‘xtatish» bilan to‘xtaydi («O‘zim to‘xtatmagunimcha»da — faqat «To‘xtatish» bilan). Buning
                uchun telefon joylashuvga «Har doim» ruxsatini so‘raydi.
              </Txt>
            </View>
            <Switch value={bgPref} onValueChange={(v) => void toggleBackground(v)} accessibilityLabel="Ilova yopiq bo‘lsa ham yuborish" />
          </View>
        ) : null}
        {st.error && active ? <Txt color={c.danger}>{st.error}</Txt> : null}
        {err ? <Txt color={c.danger}>{errorText(err)}</Txt> : null}
        {active ? (
          <Button title="To‘xtatish" icon={StopCircle} variant="danger" full loading={stop.isPending} onPress={() => stop.mutate()} />
        ) : (
          <>
            <View style={styles.chips}>
              {SHARE_OPTIONS.map((o) => (
                <Pressable
                  key={o.minutes}
                  onPress={() => setMinutes(o.minutes)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: minutes === o.minutes }}
                  style={[styles.chip, { borderColor: minutes === o.minutes ? c.primary : c.line, backgroundColor: minutes === o.minutes ? c.primarySoft : c.surface }]}
                >
                  <Txt variant="caption" weight={minutes === o.minutes ? 800 : 600} color={minutes === o.minutes ? c.primaryText : c.ink2}>
                    {o.label}
                  </Txt>
                </Pressable>
              ))}
            </View>
            <Button
              title="Ulashishni boshlash"
              icon={s.sharingAllowed ? Navigation : MapPin}
              full
              disabled={!s.sharingAllowed || !s.verified}
              loading={start.isPending}
              onPress={() => start.mutate()}
            />
            {!s.verified ? (
              <Txt variant="caption" color={c.danger}>
                Avval akkauntingizni SMS kod bilan tasdiqlang.
              </Txt>
            ) : null}
          </>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  live: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
