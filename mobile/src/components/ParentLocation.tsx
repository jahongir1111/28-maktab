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
import type { ParentLocation as View_ } from '../lib/types';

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
                    label={`${childName}: ${d.position.live ? 'jonli joylashuv' : 'oxirgi ma’lum joylashuv (jonli emas)'}, aniqlik ±${Math.round(d.position.accuracyM ?? 0)} metr`}
                  />
                  <Txt variant="caption" color={c.ink3}>
                    Oxirgi yangilanish: {ago(d.position.recordedAt)} · {d.position.source === 'telegram' ? 'Telegram' : 'mobil ilova'}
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
