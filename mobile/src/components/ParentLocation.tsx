import { Linking, Platform, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, ExternalLink, MapPin, Radio, ShieldCheck, StopCircle } from './icons';
import { TileMap } from './TileMap';
import { useToast } from './Feedback';
import { Async, Badge, Button, Card, SectionTitle, Txt } from './ui';
import { api, errorText } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useAppTheme } from '../lib/theme';
import type { ParentLocation as View_, ZoneExit } from '../lib/types';

const clock = (ts: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const EXIT_TEXT: Record<ZoneExit['status'], string> = { pending: 'javob kutilmoqda', allowed: 'ruxsat berildi', denied: 'ruxsat berilmadi', returned: 'maktabga qaytdi' };
const EXIT_TONE = { pending: 'orange', allowed: 'green', denied: 'red', returned: 'blue' } as const;

/** The last day's exits from the school's area: the time, the answer, and (for a parent) the two answers. */
export function ZoneExitList({ exits, self, onAnswer, busy }: { exits: ZoneExit[]; self?: boolean; onAnswer?: (exitId: string, allow: boolean) => void; busy?: boolean }) {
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
              Javob bergan: {x.answeredByName}
            </Txt>
          ) : null}
          {onAnswer && x.status !== 'returned' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button title="Ruxsat beraman" variant={x.status === 'allowed' ? 'primary' : 'secondary'} loading={busy} onPress={() => onAnswer(x.id, true)} full />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Ruxsat bermayman" variant={x.status === 'denied' ? 'danger' : 'secondary'} loading={busy} onPress={() => onAnswer(x.id, false)} full />
              </View>
            </View>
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
  const answer = useMutation({
    mutationFn: (v: { exitId: string; allow: boolean }) => api.post<View_>(`/api/parent/children/${studentId}/location/exits/${v.exitId}`, { allow: v.allow }),
    onSuccess: (d, v) => {
      qc.setQueryData(key, d);
      toast(v.allow ? 'Ruxsat berildi — farzandingizga xabar yuborildi' : 'Ruxsat berilmadi — farzandingizga xabar yuborildi');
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
                      {childName} maktab hududidan chiqdi — ruxsat berasizmi?
                    </Txt>
                  ) : null}
                  <Txt variant="caption" color={c.ink3}>
                    Maktab hududi: radius {d.zone.radiusM} m ({d.zone.hours}). Shu vaqtda farzandingiz hududdan chiqsa, sizdan ruxsat so‘raladi.
                  </Txt>
                  <ZoneExitList exits={d.zoneExits ?? []} onAnswer={(exitId, allow) => answer.mutate({ exitId, allow })} busy={answer.isPending} />
                  {answer.error ? <Txt color={c.danger}>{errorText(answer.error)}</Txt> : null}
                </View>
              ) : null}
              {st === 'active' && !blocked && d.position ? (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    {d.position.live ? <Radio size={20} color={c.success} /> : <MapPin size={20} color={c.ink3} />}
                    <Txt variant="body" weight={700} style={{ flex: 1 }}>
                      {d.position.lat.toFixed(5)}, {d.position.lng.toFixed(5)}
                    </Txt>
                  </View>
                  <TileMap
                    lat={d.position.lat}
                    lng={d.position.lng}
                    accuracyM={d.position.accuracyM}
                    live={d.position.live}
                    zone={d.zone}
                    label={`${childName}: ${d.position.live ? 'jonli joylashuv' : 'oxirgi ma’lum joylashuv (jonli emas)'}, aniqlik ±${Math.round(d.position.accuracyM ?? 0)} metr`}
                  />
                  {d.share?.persistent ? (
                    <Txt variant="caption" color={c.ink2}>
                      Farzandingiz doimiy ulashmoqda — o‘zi to‘xtatmaguncha. To‘xtatsa, sizga xabar keladi.
                    </Txt>
                  ) : null}
                  <Txt variant="caption" color={c.ink3}>
                    Oxirgi yangilanish: {ago(d.position.recordedAt)} · {d.position.source === 'telegram' ? 'Telegram' : d.position.source === 'web' ? 'sayt' : 'mobil ilova'}
                    {d.position.accuracyM ? ` · aniqlik ±${Math.round(d.position.accuracyM)} m` : ''}
                    {d.position.live ? '' : ' · hozir ulashilmayapti (jonli emas)'}
                  </Txt>
                  <Button title="Xaritada ochish" icon={ExternalLink} variant="secondary" onPress={() => openMap(d.position!.lat, d.position!.lng, childName)} />
                </View>
              ) : null}
              {st === 'active' && !blocked && !d.position ? (
                <Txt variant="bodySm" color={c.ink3}>
                  Farzandingiz rozilik bergan, lekin hozir ulashmayapti. Joylashuv u Telegram botda «jonli joylashuv» yuborganda yoki ilovadagi «Joylashuv» ekranini ochganda ko‘rinadi.
                </Txt>
              ) : null}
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
              {ask.error || stop.error ? <Txt color={c.danger}>{errorText(ask.error ?? stop.error)}</Txt> : null}
              {!st || st === 'declined' || st === 'revoked' ? (
                <Button title="Rozilik so‘rash" icon={ShieldCheck} disabled={Boolean(blocked)} loading={ask.isPending} onPress={() => ask.mutate()} />
              ) : null}
              {st === 'requested' || st === 'active' ? (
                <Button title={st === 'requested' ? 'So‘rovni bekor qilish' : 'Kuzatishni to‘xtatish'} icon={StopCircle} variant="danger" loading={stop.isPending} onPress={() => stop.mutate()} />
              ) : null}
            </View>
          </Card>
        );
      }}
    </Async>
  );
}
