import { Linking, Platform, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Battery, BatteryCharging, BatteryLow, Crown, ExternalLink, MapPin, Pause, Play, Radio, ShieldCheck, StopCircle } from './icons';
import { accuracyLevel, TileMap } from './TileMap';
import { useToast } from './Feedback';
import { Async, Badge, Button, Card, SectionTitle, Txt } from './ui';
import { api, errorText } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useAppTheme } from '../lib/theme';
import type { DeviceBattery, LocationDevice, ParentLocation as View_, ZoneExit } from '../lib/types';

const clock = (ts: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
/** What the homeroom teacher answered (HA — with permission, going home; YO‘Q — to be checked). */
const EXIT_TEXT: Record<ZoneExit['status'], string> = {
  uncertain: 'aniqlanmoqda',
  pending: 'sinf rahbari javobi kutilmoqda',
  allowed: 'HA — ruxsat bilan, uyga qaytyapti',
  denied: 'YO‘Q — ruxsatsiz chiqish ehtimoli',
  returned: 'maktab hududiga qaytdi',
};
const EXIT_TONE = { uncertain: 'blue', pending: 'orange', allowed: 'green', denied: 'red', returned: 'blue' } as const;

/** The last day's reported exits from the school's area: the time and the homeroom teacher's answer. */
export function ZoneExitList({ exits, self }: { exits: ZoneExit[]; self?: boolean }) {
  const { c } = useAppTheme();
  if (!exits.length) return null;
  return (
    <View style={{ gap: 10 }}>
      {exits.map((x) => (
        <View key={x.id} style={{ gap: 8, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: c.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Txt variant="body" weight={800} raw>
              {clock(x.exitedAt)}
            </Txt>
            <Txt variant="bodySm" color={c.ink2}>
              {self ? 'hududdan chiqdingiz' : 'hududdan chiqdi'}
            </Txt>
            <Badge text={`${EXIT_TEXT[x.status]}${x.status === 'returned' && x.returnedAt ? ` ${clock(x.returnedAt)}` : ''}`} tone={EXIT_TONE[x.status]} />
          </View>
          {x.answeredByName && (x.status === 'allowed' || x.status === 'denied') ? (
            <Txt variant="caption" color={c.ink3}>
              Sinf rahbari: {x.answeredByName}
            </Txt>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ago(ts: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return 'hozirgina';
  if (s < 3600) return `${Math.round(s / 60)} daqiqa oldin`;
  if (s < 86_400) return `${Math.round(s / 3600)} soat oldin`;
  return fmtDateTime(ts);
}

/**
 * The child's phone battery as the phone itself reported it — never estimated: «Zaryad: 76%» while fresh,
 * «Oxirgi ma’lum qiymat — 76% (14:05)» when old, «Batareya holati mavjud emas» when none was sent.
 */
export function BatteryRow({ battery }: { battery: DeviceBattery | null | undefined }) {
  const { c } = useAppTheme();
  if (!battery)
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Battery size={18} color={c.ink3} />
        <Txt variant="caption" color={c.ink3}>
          Batareya holati mavjud emas
        </Txt>
      </View>
    );
  const low = battery.levelPct <= 20 && !battery.charging;
  const Icon = battery.charging ? BatteryCharging : low ? BatteryLow : Battery;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Icon size={18} color={low ? c.danger : c.ink2} />
      <Txt variant="caption" color={low ? c.danger : c.ink2} style={{ flex: 1 }}>
        {battery.fresh
          ? `Zaryad: ${battery.levelPct}%${battery.charging ? ' (quvvatlanmoqda)' : ''} · ${battery.source === 'web' ? 'brauzer' : 'telefon'}, ${ago(battery.recordedAt)}`
          : `Oxirgi ma’lum qiymat — ${battery.levelPct}% (${fmtDateTime(battery.recordedAt)})`}
      </Txt>
    </View>
  );
}

const fmtAccuracy = (m: number | null) => (m === null ? 'noma’lum' : m >= 1000 ? `±${(m / 1000).toFixed(1)} km` : `±${Math.round(m)} m`);
const ACCURACY_TEXT = {
  good: 'aniq',
  fair: 'o‘rtacha — bir necha ko‘cha atrofida',
  poor: 'past — faqat taxminiy hudud, aniq nuqta ma’lum emas',
  unknown: 'telefon aniqlikni aytmadi',
} as const;
const GPS_TEXT = {
  on: 'yoqilgan',
  off: 'o‘chirilgan — yangi joylashuv kelmaydi',
  denied: 'ilovaga joylashuv ruxsati berilmagan — yangi joylashuv kelmaydi',
  unavailable: 'signal yo‘q — telefon joyni aniqlay olmayapti',
} as const;

/**
 * What the parent needs to trust the point (the website's PositionFacts): exact coordinates, how precise, when the
 * phone took it, the phone's GPS state and its last contact — as the phone said, nothing guessed.
 */
function PositionFacts({ position, device }: { position: NonNullable<View_['position']>; device: LocationDevice | null }) {
  const { c } = useAppTheme();
  const level = position.accuracyLevel ?? accuracyLevel(position.accuracyM);
  const contactAge = device?.lastContactAt ? Date.now() - new Date(device.lastContactAt).getTime() : null;
  const contactOk = contactAge !== null && contactAge <= 3 * 60_000;
  const tone = (ok: boolean | null) => (ok === null ? c.ink3 : ok ? c.success : c.danger);
  const line = (text: string, color: string) => (
    <Txt variant="caption" color={color}>
      {text}
    </Txt>
  );
  return (
    <View style={{ gap: 4 }}>
      <Txt variant="bodySm" weight={700} selectable>
        {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
      </Txt>
      {line(`Aniqlik: ${fmtAccuracy(position.accuracyM)} — ${ACCURACY_TEXT[level]}`, level === 'good' ? c.success : level === 'poor' ? c.danger : c.warning)}
      {line(
        `Telefon olgan vaqt: ${fmtDateTime(position.recordedAt)} (${ago(position.recordedAt)}) · ${position.source === 'telegram' ? 'Telegram' : position.source === 'web' ? 'sayt' : 'mobil ilova'}`,
        c.ink2,
      )}
      {device
        ? line(
            `GPS: ${device.gps ? GPS_TEXT[device.gps] : 'ma’lum emas'}${device.gps && device.gps !== 'on' && device.gpsAt ? ` (${fmtDateTime(device.gpsAt)} dan)` : ''}`,
            tone(device.gps ? device.gps === 'on' : null),
          )
        : null}
      {device
        ? line(
            contactAge === null
              ? 'Telefon hali aloqaga chiqmagan'
              : contactOk
                ? 'Telefon aloqada'
                : `Oxirgi aloqa: ${ago(device.lastContactAt!)} — telefon o‘chgan, internet yo‘q yoki ilova yopilgan bo‘lishi mumkin`,
            tone(contactOk),
          )
        : null}
    </View>
  );
}

/** Opens the point in the phone's map app (or a web map). */
function openMap(lat: number, lng: number, label: string) {
  const url = Platform.select({
    ios: `maps:0,0?q=${encodeURIComponent(label)}@${lat},${lng}`,
    android: `geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(label)})`,
    default: `https://yandex.uz/maps/?pt=${lng},${lat}&z=17&l=map`,
  });
  void Linking.openURL(url).catch(() => Linking.openURL(`https://yandex.uz/maps/?pt=${lng},${lat}&z=17&l=map`));
}

/** The parent's live-location section for one of their own children (same rules as the website). */
export function ParentLocation({ studentId, childName }: { studentId: string; childName: string }) {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['location', studentId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<View_>(`/api/parent/children/${studentId}/location`),
    refetchInterval: (query) => (query.state.data?.consent?.status === 'active' ? 15_000 : false),
  });
  const ask = useMutation({
    mutationFn: () => api.post<View_>(`/api/parent/children/${studentId}/location`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('So‘rov farzandingizga yuborildi');
    },
  });
  const stop = useMutation({ mutationFn: () => api.del<View_>(`/api/parent/children/${studentId}/location`), onSuccess: (d) => qc.setQueryData(key, d) });
  // Only a parent pauses (and resumes) the child's sharing; the child is told and sees it.
  const pause = useMutation({
    mutationFn: () => api.post<View_>(`/api/parent/children/${studentId}/location/pause`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('Ulashish to‘xtatildi — farzandingizga xabar berildi');
    },
  });
  const resume = useMutation({
    mutationFn: () => api.post<View_>(`/api/parent/children/${studentId}/location/resume`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('Ulashish qayta yoqildi — farzandingiz telefonida ilovani ochsa, joylashuv keladi');
    },
  });
  return (
    <Async q={q}>
      {(d) => {
        const r = d.requirements;
        const st = d.consent?.status;
        const blocked = !r.parentVerified
          ? 'Avval akkauntingizni SMS kod bilan tasdiqlang.'
          : !r.childVerified
            ? 'Farzandingiz akkaunti hali tasdiqlanmagan.'
            : !r.premium
              ? 'Jonli lokatsiya Premium obunada ishlaydi.'
              : null;
        return (
          <Card>
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <SectionTitle title="Jonli lokatsiya" />
                {st === 'active' ? (
                  <Badge text={d.position?.live ? 'jonli' : 'rozilik bor'} tone={d.position?.live ? 'green' : 'blue'} />
                ) : st === 'requested' ? (
                  <Badge text="kutilmoqda" tone="orange" />
                ) : null}
              </View>
              {blocked ? (
                <View style={{ gap: 8 }}>
                  <Txt variant="bodySm" color={c.warning}>
                    {blocked}
                  </Txt>
                  {!r.parentVerified ? <Button title="Akkauntni tasdiqlash" icon={ShieldCheck} variant="secondary" onPress={() => router.push('/verify')} /> : null}
                  {r.parentVerified && r.childVerified && !r.premium ? <Button title="Premium" icon={Crown} variant="gold" onPress={() => router.push('/premium')} /> : null}
                </View>
              ) : null}
              {st === 'active' && !blocked && d.zone ? (
                <View style={{ gap: 8 }}>
                  {d.zoneExits?.some((x) => x.status === 'pending') ? (
                    <Txt variant="body" weight={800} color={c.warning}>
                      {childName} maktab hududidan chiqdi — sinf rahbariga xabar berildi, uning javobi sizga darhol keladi.
                    </Txt>
                  ) : null}
                  {d.zoneExits?.some((x) => x.status === 'denied') ? (
                    <Txt variant="body" weight={800} color={c.danger}>
                      Sinf rahbari bu chiqishni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda. Iltimos, maktab bilan bog‘laning.
                    </Txt>
                  ) : null}
                  <Txt variant="caption" color={c.ink3}>
                    Maktab hududi: radius {d.zone.radiusM} m ({d.zone.hours}). Shu vaqtda farzandingiz hududdan aniq chiqsa, sinf rahbariga xabar boradi va uning javobi sizga keladi.
                  </Txt>
                  <ZoneExitList exits={d.zoneExits ?? []} />
                </View>
              ) : null}
              {st === 'active' && !blocked && d.position ? (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    {d.position.live ? <Radio size={20} color={c.success} /> : <MapPin size={20} color={c.ink3} />}
                    <Txt variant="body" weight={800} color={d.position.live ? c.success : c.warning} style={{ flex: 1 }}>
                      {d.position.live ? 'Joriy joylashuv' : 'Oxirgi ma’lum joylashuv — hozirgi joy emas'}
                    </Txt>
                  </View>
                  <TileMap
                    // A new accuracy level opens the map at the zoom that fits it.
                    key={accuracyLevel(d.position.accuracyM)}
                    lat={d.position.lat}
                    lng={d.position.lng}
                    accuracyM={d.position.accuracyM}
                    live={d.position.live}
                    zone={d.zone}
                    label={`${childName}: ${d.position.live ? 'jonli joylashuv' : 'oxirgi ma’lum joylashuv (jonli emas)'}, aniqlik ±${Math.round(d.position.accuracyM ?? 0)} metr`}
                  />
                  {d.share && d.parentControlled ? (
                    <Txt variant="caption" color={c.ink2}>
                      Doimiy ulashilmoqda — farzandingiz o‘zi to‘xtata olmaydi, faqat ota-ona to‘xtatadi. Telefon 30 daqiqa jim qolsa, sizga xabar keladi.
                    </Txt>
                  ) : d.share?.persistent ? (
                    <Txt variant="caption" color={c.ink2}>
                      Farzandingiz doimiy ulashmoqda — o‘zi to‘xtatmaguncha. To‘xtatsa, sizga xabar keladi.
                    </Txt>
                  ) : null}
                  <PositionFacts position={d.position} device={d.device ?? null} />
                  <Button title="Xaritada ochish" icon={ExternalLink} variant="secondary" onPress={() => openMap(d.position!.lat, d.position!.lng, childName)} />
                </View>
              ) : null}
              {st === 'active' && !blocked && d.paused ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Pause size={18} color={c.ink2} />
                  <Txt variant="bodySm" color={c.ink2} style={{ flex: 1 }}>
                    Ulashishni {d.paused.byName ?? 'ota-ona'} {fmtDateTime(d.paused.at)} da to‘xtatgan. Farzandingiz o‘zi qayta yoqa olmaydi.
                  </Txt>
                </View>
              ) : null}
              {st === 'active' && !blocked && !d.position && !d.paused ? (
                <Txt variant="bodySm" color={c.ink3}>
                  {d.share
                    ? 'Ulashish yoqilgan — birinchi joylashuv kelishini kuting (telefonda ilova ochilishi, GPS va internet kerak).'
                    : 'Farzandingiz rozilik bergan, lekin hozir joylashuvi yuborilmayapti. U telefonda ilovani yoki saytni ochganda, yoki Telegram botda «jonli joylashuv» yuborganda ko‘rinadi.'}
                </Txt>
              ) : null}
              {st === 'active' && !blocked && (d.position || d.share || d.battery) ? <BatteryRow battery={d.battery} /> : null}
              {st === 'requested' ? (
                <Txt variant="bodySm" color={c.ink3}>
                  So‘rov yuborildi ({fmtDateTime(d.consent!.requestedAt)}). Farzandingiz o‘z akkauntida rozilik berishi kerak.
                </Txt>
              ) : null}
              {!st || st === 'declined' || st === 'revoked' ? (
                <Txt variant="bodySm" color={c.ink3}>
                  {st === 'declined' ? 'Oldingi so‘rov rad etilgan. ' : st === 'revoked' ? 'Ulashish to‘xtatilgan. ' : ''}
                  {d.consentText}
                </Txt>
              ) : null}
              {ask.error || stop.error || pause.error || resume.error ? <Txt color={c.danger}>{errorText(ask.error ?? stop.error ?? pause.error ?? resume.error)}</Txt> : null}
              {!st || st === 'declined' || st === 'revoked' ? (
                <Button title="Rozilik so‘rash" icon={ShieldCheck} disabled={Boolean(blocked)} loading={ask.isPending} onPress={() => ask.mutate()} />
              ) : null}
              {st === 'active' && d.controls?.canPause ? <Button title="Ulashishni to‘xtatish" icon={Pause} variant="secondary" loading={pause.isPending} onPress={() => pause.mutate()} /> : null}
              {st === 'active' && d.controls?.canResume ? (
                <Button title={d.paused ? 'Qayta yoqish' : 'Ulashishni yoqish'} icon={Play} loading={resume.isPending} onPress={() => resume.mutate()} />
              ) : null}
              {st === 'requested' || st === 'active' ? (
                <Button
                  title={st === 'requested' ? 'So‘rovni bekor qilish' : 'Kuzatishni butunlay bekor qilish'}
                  icon={StopCircle}
                  variant="danger"
                  loading={stop.isPending}
                  onPress={() => stop.mutate()}
                />
              ) : null}
              {st === 'active' ? (
                <Txt variant="caption" color={c.ink3}>
                  «Ulashishni to‘xtatish» — vaqtincha (keyin qayta yoqasiz); «Kuzatishni butunlay bekor qilish» — rozilik tugaydi, qayta so‘rash kerak bo‘ladi.
                </Txt>
              ) : null}
            </View>
          </Card>
        );
      }}
    </Async>
  );
}
