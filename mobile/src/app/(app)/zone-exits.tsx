import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MapPinned, XCircle } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { TileMap } from '../../components/TileMap';
import { Async, Badge, Button, Card, EmptyState, ListSkeleton, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useAppTheme } from '../../lib/theme';
import type { TeacherZoneExits, ZoneExitStatus } from '../../lib/types';

const clock = (ts: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const STATUS: Record<ZoneExitStatus, { text: string; tone: 'orange' | 'green' | 'red' | 'blue' }> = {
  uncertain: { text: 'Aniqlanmoqda', tone: 'blue' },
  pending: { text: 'Javobingiz kutilmoqda', tone: 'orange' },
  allowed: { text: 'HA — ruxsat bilan', tone: 'green' },
  denied: { text: 'YO‘Q — tekshirilmoqda', tone: 'red' },
  returned: { text: 'Hududga qaytdi', tone: 'blue' },
};

/**
 * «Hududdan chiqishlar» — the homeroom teacher: their class's children who reliably left the school's area
 * during its hours (the last week): name, class, time, accuracy and a map of the exit point only (never a
 * live position). HA — «ruxsat bilan chiqdi, uyga qaytyapti», YO‘Q — «ruxsat yo‘q, tekshirish kerak»: the
 * parents get the matching message at once; the answer is stored and audited. A notification opens it.
 */
export default function ZoneExitsScreen() {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const { exit: focus } = useLocalSearchParams<{ exit?: string }>();
  const q = useQuery({ queryKey: ['teacher-zone-exits'], queryFn: () => api.get<TeacherZoneExits>('/api/teacher/zone-exits') });
  const [refreshing, setRefreshing] = useState(false);
  const decide = useMutation({
    mutationFn: (v: { id: string; approved: boolean }) => api.post<TeacherZoneExits>(`/api/teacher/zone-exits/${v.id}`, { approved: v.approved }),
    onSuccess: (d, v) => {
      qc.setQueryData(['teacher-zone-exits'], d);
      toast(v.approved ? 'HA — ota-onaga «farzandingiz uyga qaytmoqda» xabari yuborildi' : 'YO‘Q — ota-onaga ogohlantirish yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Screen
      header={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Async q={q} skeleton={<ListSkeleton />}>
        {(d) =>
          d.items.length === 0 ? (
            <Card>
              <EmptyState
                icon={MapPinned}
                title="Hozircha hodisa yo‘q"
                text={
                  !d.homeroomClasses.length
                    ? 'Siz hech bir sinfga sinf rahbari etib belgilanmagansiz — bu xabarlar faqat sinf rahbariga keladi.'
                    : d.zone
                      ? `Sinfingiz: ${d.homeroomClasses.join(', ')}. Maktab hududi: radius ${d.zone.radiusM} m (${d.zone.hours}). O‘quvchingiz shu vaqtda hududdan aniq chiqsa, sizga darhol xabar keladi.`
                      : 'Maktab hududi hali belgilanmagan — ma’muriyat saytda «Maktab va sozlamalar»da belgilaydi.'
                }
              />
            </Card>
          ) : (
            <View style={{ gap: 12 }}>
              {d.items.map((x) => {
                const st = STATUS[x.status] ?? STATUS.pending;
                const open = x.status !== 'returned';
                const busy = decide.isPending && decide.variables?.id === x.id;
                return (
                  <Card key={x.id} style={focus === x.id ? { borderWidth: 2, borderColor: c.primary } : undefined}>
                    <View style={{ gap: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <Txt variant="body" weight={800} style={{ flexShrink: 1 }}>
                          {x.studentName}
                          {x.className ? ` · ${x.className}` : ''}
                        </Txt>
                        <Badge text={st.text} tone={st.tone} />
                      </View>
                      <Txt variant="bodySm" color={c.ink2}>
                        {fmtDateTime(x.exitedAt)} — maktab hududidan chiqdi
                        {x.accuracyM ? ` · aniqlik ±${Math.round(x.accuracyM)} m` : ''}
                        {x.confirmedAt ? ` · oxirgi yangilanish ${clock(x.confirmedAt)}` : ''}
                        {x.returnedAt ? ` · ${clock(x.returnedAt)} da qaytdi` : ''}
                      </Txt>
                      {x.lat !== null && x.lng !== null ? (
                        <TileMap lat={x.lat} lng={x.lng} accuracyM={x.accuracyM} live={false} zone={d.zone} height={200} label={`${x.studentName} maktab hududidan chiqqan nuqta`} />
                      ) : null}
                      {open ? (
                        <View style={{ gap: 8 }}>
                          <Txt variant="caption" color={c.ink3}>
                            Dars tugadimi, ruxsat bilan chiqdimi? Javobingiz ota-onasiga darhol boradi.
                          </Txt>
                          <Button
                            title="HA — ruxsat bilan, uyga qaytyapti"
                            icon={CheckCircle2}
                            variant={x.status === 'allowed' ? 'primary' : 'secondary'}
                            loading={busy && decide.variables?.approved === true}
                            onPress={() => decide.mutate({ id: x.id, approved: true })}
                            full
                          />
                          <Button
                            title="YO‘Q — ruxsat yo‘q, tekshirish kerak"
                            icon={XCircle}
                            variant={x.status === 'denied' ? 'danger' : 'secondary'}
                            loading={busy && decide.variables?.approved === false}
                            onPress={() => decide.mutate({ id: x.id, approved: false })}
                            full
                          />
                        </View>
                      ) : null}
                    </View>
                  </Card>
                );
              })}
              <Txt variant="caption" color={c.ink3}>
                Siz faqat chiqish paytidagi nuqtani ko‘rasiz — o‘quvchining joriy joylashuvini emas. Hodisalar 7 kundan keyin o‘chiriladi.
              </Txt>
            </View>
          )
        }
      </Async>
    </Screen>
  );
}
