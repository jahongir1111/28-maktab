import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { BackupsCard } from '../../components/Backups';
import { Kpis } from '../../components/Reports';
import { Async, Button, Empty, ListSkeleton, PageHeader, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime, fmtInt } from '../../lib/format';
import { useToast } from '../../lib/toast';

const SOURCE_LABEL = { server: 'Server', bot: 'Telegram bot', web: 'Sayt', mobile: 'Ilova' };
const SOURCE_BADGE = { server: 'badge-red', bot: 'badge-orange', web: 'badge-blue', mobile: 'badge-gold' };
const SOURCES = [{ value: '', label: 'Hammasi' }, ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))];

/** «3 kun 4 soat», «2 soat 5 daqiqa», «45 daqiqa». */
export function fmtUptime(sec) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} kun${h ? ` ${h} soat` : ''}`;
  if (h) return `${h} soat${m ? ` ${m} daqiqa` : ''}`;
  return m ? `${m} daqiqa` : '1 daqiqadan kam';
}

const ms = (v) => `${String(v).replace('.', ',')} ms`;

/** The server's background jobs (names as in server/src/jobs.ts). */
const JOB_LABEL = {
  deadline: 'Uy vazifasi muddati eslatmalari',
  subscriptions: 'Obunalar, to‘lovlar va joylashuv tozalash',
  backup: 'Zaxira nusxa (belgilangan soatda)',
  cleanup: 'Tozalash: sessiyalar, importlar, eski loglar',
  lessons: 'Onlayn darslar: kechikkan xabarlar',
  exams: 'Vaqti tugagan testlarni yopish',
  'exam-images': 'Saqlanmagan test fayllari rasmlarini tozalash',
};
const interval = (msValue) => (msValue >= 3_600_000 ? `${Math.round(msValue / 3_600_000)} soatda` : `${Math.round(msValue / 60_000)} daqiqada`);

function JobState({ j }) {
  if (j.running) return <span className="badge badge-blue">ishlamoqda</span>;
  if (j.lastError)
    return (
      <span className="stack" style={{ gap: 2 }}>
        <span className="badge badge-red">xato · {j.lastErrorAt ? fmtDateTime(j.lastErrorAt) : ''}</span>
        <span className="tiny muted">{j.lastError}</span>
      </span>
    );
  if (j.lastOkAt) return <span className="badge badge-green">bajarildi{j.lastMs !== null ? ` · ${ms(j.lastMs)}` : ''}</span>;
  return <span className="badge">navbatda</span>;
}

/**
 * Director: the state of the server right now — every number here is measured by the server
 * itself at the moment of the request (nothing estimated), plus the errors it has caught.
 */
export default function AdminMonitoring() {
  const qc = useQueryClient();
  const toast = useToast();
  const [source, setSource] = useState('');
  const q = useQuery({ queryKey: ['admin-monitoring'], queryFn: () => api.get('/api/admin/monitoring'), refetchInterval: 15_000 });
  const resolve = useMutation({
    mutationFn: (id) => api.post(`/api/admin/monitoring/errors/${id}/resolve`),
    onSuccess: () => {
      toast('Xato hal qilingan deb belgilandi. Yana takrorlansa, ro‘yxatga qaytadi.');
      void qc.invalidateQueries({ queryKey: ['admin-monitoring'] });
    },
  });

  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Tizim monitoringi"
        subtitle="Server, ma’lumotlar bazasi, jonli ulanishlar, xatolar va zaxira nusxalar. Barcha raqamlar shu daqiqada o‘lchangan — har 15 soniyada yangilanadi."
        actions={
          <Button size="sm" icon={<RefreshCw size={16} />} loading={q.isFetching} onClick={() => void q.refetch()}>
            Yangilash
          </Button>
        }
      />
      <Async q={q} skeleton={<ListSkeleton rows={6} />}>
        {(d) => {
          const errors = d.recentErrors.filter((e) => !source || e.source === source);
          return (
            <>
              <section className="card stack enter enter-1">
                <div className="card-head">
                  <h2>Hozirgi holat</h2>
                  <span className={`badge ${d.database.ok ? 'badge-green' : 'badge-red'}`}>{d.database.ok ? 'baza ishlayapti' : 'baza bilan aloqa yo‘q'}</span>
                </div>
                <div className="monitor-kpis">
                  <Kpis
                    items={[
                      { label: 'Server ishlamoqda', value: fmtUptime(d.uptimeSec) },
                      { label: 'Bazaga javob', value: d.database.ok ? ms(d.database.latencyMs) : '—' },
                      { label: 'API javobi (median)', value: d.requests.sample ? ms(d.requests.p50) : '—' },
                      { label: 'API javobi (95 %)', value: d.requests.sample ? ms(d.requests.p95) : '—' },
                      { label: 'So‘rovlar / daqiqa', value: String(d.requests.perMinute).replace('.', ',') },
                      { label: 'Jonli ulanishlar', value: `${fmtInt(d.realtime.connections)} (${fmtInt(d.realtime.people)} kishi)` },
                      { label: 'Ochiq xatolar', value: String(d.errors.open) },
                      { label: 'Oxirgi 24 soatda', value: String(d.errors.last24h) },
                    ]}
                  />
                </div>
                <dl className="sub-facts monitor-facts">
                  <div>
                    <dt>Bazadagi ulanishlar</dt>
                    <dd>
                      {d.database.pool.total} ochiq · {d.database.pool.idle} bo‘sh{d.database.pool.waiting ? ` · ${d.database.pool.waiting} navbatda` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>Xotira (RSS / heap)</dt>
                    <dd>
                      {d.memoryMb.rss} / {d.memoryMb.heapUsed} MB
                    </dd>
                  </div>
                  <div>
                    <dt>Jonli yangilanish kanali</dt>
                    <dd>{d.realtime.listening ? 'tinglanmoqda' : d.realtime.connections ? 'ulanmoqda…' : 'hozir ochiq sahifa yo‘q'}</dd>
                  </div>
                  <div>
                    <dt>Ishga tushgandan beri</dt>
                    <dd>
                      {fmtInt(d.requests.sinceStart.total)} so‘rov · {fmtInt(d.requests.sinceStart.serverErrors)} ta 5xx
                    </dd>
                  </div>
                  <div>
                    <dt>Node.js</dt>
                    <dd>{d.node}</dd>
                  </div>
                </dl>
                <p className="tiny muted">
                  API javob vaqtlari — shu server jarayonining oxirgi {fmtInt(d.requests.sample)} ta javobidan hisoblangan (qayta ishga tushganda noldan boshlanadi). Jonli oqimlar (/api/events)
                  hisobga kirmaydi.
                </p>
              </section>

              <section className="card stack enter enter-2">
                <div className="card-head">
                  <h2>Fon vazifalari va kirish</h2>
                  {(() => {
                    const failing = d.jobs.filter((j) => j.lastError).length;
                    return <span className={`badge ${failing ? 'badge-red' : 'badge-green'}`}>{failing ? `${failing} ta vazifada xato` : 'xato yo‘q'}</span>;
                  })()}
                </div>
                <div className="table-wrap">
                  <table className="table table-responsive">
                    <thead>
                      <tr>
                        <th>Vazifa</th>
                        <th>Har</th>
                        <th>Oxirgi ishga tushish</th>
                        <th>Natija</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.jobs.map((j) => (
                        <tr key={j.name}>
                          <td data-label="Vazifa">{JOB_LABEL[j.name] ?? j.name}</td>
                          <td data-label="Har">{interval(j.everyMs)}</td>
                          <td data-label="Oxirgi">{j.lastStartAt ? fmtDateTime(j.lastStartAt) : 'hali ishlamagan'}</td>
                          <td data-label="Natija">
                            <JobState j={j} />
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td data-label="Vazifa">«Ziyo» savollari navbati (Telegram bot)</td>
                        <td data-label="Har">doimiy</td>
                        <td data-label="Oxirgi">—</td>
                        <td data-label="Natija">
                          {d.aiWorker.listening ? (
                            <span className="badge badge-green">tinglanmoqda{d.aiWorker.active ? ` · ${d.aiWorker.active} ta savol` : ''}</span>
                          ) : (
                            <span className="badge badge-orange">{d.aiWorker.running ? 'bazaga ulanmoqda…' : 'ishlamayapti'}</span>
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <dl className="sub-facts monitor-facts">
                  <div>
                    <dt>Kirish</dt>
                    <dd>
                      {d.auth.ok ? `${fmtInt(d.auth.activeSessions)} ta faol sessiya · ${d.auth.activeAdmins} administrator` : d.auth.activeAdmins ? 'tekshirib bo‘lmadi' : 'faol administrator yo‘q'}
                    </dd>
                  </div>
                </dl>
              </section>

              {d.requests.slowest.length > 0 && (
                <section className="card stack enter enter-2">
                  <div className="card-head">
                    <h2>Eng sekin javoblar</h2>
                    <span className="tiny muted">kamida 3 marta chaqirilgan yo‘llar</span>
                  </div>
                  <div className="table-wrap">
                    <table className="table table-responsive">
                      <thead>
                        <tr>
                          <th>Yo‘l</th>
                          <th>Soni</th>
                          <th>Median</th>
                          <th>95 %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.requests.slowest.map((r) => (
                          <tr key={r.route}>
                            <td data-label="Yo‘l">
                              <code className="tiny">{r.route}</code>
                            </td>
                            <td data-label="Soni">{fmtInt(r.count)}</td>
                            <td data-label="Median">{ms(r.p50)}</td>
                            <td data-label="95 %">{ms(r.p95)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="card stack enter enter-3">
                <div className="card-head">
                  <h2>Xatolar</h2>
                  <span className="tiny muted">bir xil xatolar bitta qatorga yig‘iladi; maxfiy qiymatlar yashiriladi</span>
                </div>
                <Tabs value={source} onChange={setSource} items={SOURCES} label="Manba" />
                {errors.length === 0 ? (
                  <Empty icon={<CheckCircle2 size={22} />} title="Ochiq xato yo‘q" text="Server, bot, sayt yoki ilovada kutilmagan xato yuz bersa, shu yerda paydo bo‘ladi." />
                ) : (
                  <ul className="error-list">
                    {errors.map((e) => (
                      <li key={e.id} className="error-item">
                        <div className="error-item-head">
                          <span className={`badge ${SOURCE_BADGE[e.source] ?? ''}`}>{SOURCE_LABEL[e.source] ?? e.source}</span>
                          <strong className="error-item-message">{e.message}</strong>
                        </div>
                        <div className="error-item-meta tiny muted">
                          {e.path && <code>{e.path}</code>}
                          <span>{fmtInt(e.count)} marta</span>
                          <span>oxirgisi: {fmtDateTime(e.lastAt)}</span>
                          {e.count > 1 && <span>birinchisi: {fmtDateTime(e.firstAt)}</span>}
                        </div>
                        {e.detail && (
                          <details>
                            <summary className="tiny">Texnik tafsilot</summary>
                            <pre className="error-item-stack">{e.detail}</pre>
                          </details>
                        )}
                        <div>
                          <Button size="sm" icon={<CheckCircle2 size={16} />} loading={resolve.isPending && resolve.variables === e.id} onClick={() => resolve.mutate(e.id)}>
                            Hal qilindi
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          );
        }}
      </Async>
      <BackupsCard />
    </>
  );
}
