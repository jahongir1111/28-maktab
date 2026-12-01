import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MapPinned, XCircle } from 'lucide-react';
import { Async, Button, Empty, PageHeader, errorText } from '../../components/ui';
import { TileMap } from '../../components/Location';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';

const clock = (ts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const day = (ts) => new Intl.DateTimeFormat('uz-Latn-UZ', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'long' }).format(new Date(ts));
const STATUS = {
  pending: { text: 'Javobingiz kutilmoqda', badge: 'badge-orange' },
  allowed: { text: 'HA — ruxsat bilan, uyga qaytyapti', badge: 'badge-green' },
  denied: { text: 'YO‘Q — ruxsatsiz, tekshirilmoqda', badge: 'badge-red' },
  returned: { text: 'Maktab hududiga qaytdi', badge: 'badge-blue' },
};

/**
 * «Hududdan chiqishlar» — the homeroom teacher's page: the reported exits of their class's children from the
 * school's area (the last week): name, class, time, accuracy and a map of the exit point only (never a live
 * position). HA — «ruxsat bilan chiqdi, uyga qaytyapti», YO‘Q — «ruxsat yo‘q, tekshirish kerak»: the parents
 * get the matching message at once; the decision is stored and audited. A notification opens it (`?exit=`).
 */
export default function ZoneExitsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const focus = params.get('exit');
  const q = useQuery({ queryKey: ['teacher-zone-exits'], queryFn: () => api.get('/api/teacher/zone-exits') });
  const decide = useMutation({
    mutationFn: ({ id, approved }) => api.post(`/api/teacher/zone-exits/${id}`, { approved }),
    onSuccess: (d, v) => {
      qc.setQueryData(['teacher-zone-exits'], d);
      toast(v.approved ? 'HA — ota-onaga «farzandingiz uyga qaytmoqda» xabari yuborildi' : 'YO‘Q — ota-onaga ogohlantirish yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  useEffect(() => {
    if (!focus || !q.data) return;
    document.getElementById(`exit-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [focus, q.data]);
  return (
    <>
      <PageHeader eyebrow="Sinf rahbari" title="Hududdan chiqishlar" subtitle="Sinfingiz o‘quvchilari dars vaqtida maktab hududidan chiqqanda shu yerda ko‘rinadi — HA yoki YO‘Q deb javob bering." />
      <Async q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <Empty
              icon={<MapPinned size={28} aria-hidden />}
              title="Hozircha hodisa yo‘q"
              text={
                !d.homeroomClasses?.length
                  ? 'Siz hech bir sinfga sinf rahbari etib belgilanmagansiz — bu xabarlar faqat sinf rahbariga keladi. Ma’muriyat «Sinflar» bo‘limida belgilaydi.'
                  : d.zone
                    ? `Sinfingiz: ${d.homeroomClasses.join(', ')}. Maktab hududi: radius ${d.zone.radiusM} m (${d.zone.hours}). Joylashuvini ota-onasi bilan ulashayotgan o‘quvchingiz shu vaqtda hududdan aniq chiqsa, sizga darhol xabar keladi.`
                    : 'Maktab hududi hali belgilanmagan — ma’muriyat «Maktab va sozlamalar»da belgilaydi.'
              }
            />
          ) : (
            <div className="stack">
              {d.items.map((x) => {
                const st = STATUS[x.status] ?? STATUS.pending;
                const open = x.status !== 'returned';
                return (
                  <section
                    key={x.id}
                    id={`exit-${x.id}`}
                    className="card stack"
                    style={focus === x.id ? { outline: '2px solid var(--focus)', outlineOffset: 2 } : undefined}
                    aria-labelledby={`exit-h-${x.id}`}
                    data-testid="zone-exit"
                  >
                    <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <h2 id={`exit-h-${x.id}`} style={{ margin: 0, fontSize: '1.05rem' }}>
                        {x.studentName}
                        {x.className ? ` · ${x.className}` : ''}
                      </h2>
                      <span className={`badge ${st.badge}`}>{st.text}</span>
                    </div>
                    <p className="small" style={{ margin: 0 }}>
                      {day(x.exitedAt)}, <strong>{clock(x.exitedAt)}</strong> da maktab hududidan chiqdi
                      {x.accuracyM ? ` · aniqlik ±${Math.round(x.accuracyM)} m` : ''}
                      {x.confirmedAt ? ` · oxirgi yangilanish ${clock(x.confirmedAt)}` : ''}
                      {x.returnedAt ? ` · ${clock(x.returnedAt)} da qaytdi` : ''}
                    </p>
                    {x.lat !== null && x.lng !== null && (
                      <TileMap lat={x.lat} lng={x.lng} accuracyM={x.accuracyM} zone={d.zone} height={220} initialZoom={16} label={`${x.studentName} maktab hududidan chiqqan nuqta xaritada`} />
                    )}
                    {open && (
                      <div className="stack" style={{ gap: 8 }}>
                        <p className="small muted" style={{ margin: 0 }}>
                          Dars tugadimi, ruxsat bilan chiqdimi? Javobingiz ota-onasiga darhol boradi.
                        </p>
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <Button
                            variant={x.status === 'allowed' ? 'primary' : undefined}
                            icon={<CheckCircle2 size={18} aria-hidden />}
                            aria-pressed={x.status === 'allowed'}
                            loading={decide.isPending && decide.variables?.id === x.id && decide.variables?.approved}
                            onClick={() => decide.mutate({ id: x.id, approved: true })}
                          >
                            HA — ruxsat bilan, uyga qaytyapti
                          </Button>
                          <Button
                            variant={x.status === 'denied' ? 'danger' : undefined}
                            icon={<XCircle size={18} aria-hidden />}
                            aria-pressed={x.status === 'denied'}
                            loading={decide.isPending && decide.variables?.id === x.id && decide.variables?.approved === false}
                            onClick={() => decide.mutate({ id: x.id, approved: false })}
                          >
                            YO‘Q — ruxsat yo‘q, tekshirish kerak
                          </Button>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
              <p className="tiny muted" style={{ margin: 0 }}>
                Siz faqat chiqish paytidagi nuqtani ko‘rasiz — o‘quvchining joriy joylashuvini emas. Hodisalar 7 kundan keyin o‘chiriladi.
              </p>
            </div>
          )
        }
      </Async>
    </>
  );
}
