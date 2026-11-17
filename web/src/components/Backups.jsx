import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Async, Button, Empty, errorText, Skeleton } from './ui';
import { api } from '../lib/api';
import { fmtDateTime, fmtInt, fmtSize } from '../lib/format';
import { useToast } from '../lib/toast';

const TRIGGER = { scheduled: 'jadval bo‘yicha', manual: 'direktor', cli: 'buyruq' };

function RunState({ run, kind }) {
  if (!run) return <span className="badge">{kind === 'backup' ? 'hali olinmagan' : 'hali tekshirilmagan'}</span>;
  if (run.status === 'running') return <span className="badge badge-orange">bajarilmoqda…</span>;
  if (run.status === 'failed') return <span className="badge badge-red">xato</span>;
  return <span className="badge badge-green">{kind === 'backup' ? 'olindi' : 'o‘tdi'}</span>;
}

/** What a finished restore test proved, in words. */
function restoreText(r) {
  const d = r?.details ?? {};
  if (r?.status !== 'ok') return r?.error ?? '';
  const parts = [`${fmtInt(d.tables ?? 0)} jadval`, `${fmtInt(d.rows ?? 0)} qator`];
  if (typeof d.files === 'number') parts.push(`${fmtInt(d.files)} fayl`);
  return `Yangi bazaga tiklandi: ${parts.join(', ')} nusxadagi bilan bir xil (${((d.ms ?? 0) / 1000).toFixed(1).replace('.', ',')} s). Sinov bazasi o‘chirildi.`;
}

/**
 * Director: backups of the database and the files, and the proof that they restore. A backup is
 * shown as usable only after its own restore test passed. The files stay on the server.
 */
export function BackupsCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['admin-backups'],
    queryFn: () => api.get('/api/admin/backups'),
    refetchInterval: (query) => (query.state.data?.running ? 3000 : 30_000),
  });
  const start = useMutation({
    mutationFn: () => api.post('/api/admin/backups'),
    onSuccess: () => {
      toast('Zaxira nusxa olinmoqda. Tugagach, tiklash sinovi ham avtomatik o‘tkaziladi.');
      void qc.invalidateQueries({ queryKey: ['admin-backups'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <section className="card stack enter enter-3">
      <div className="card-head">
        <h2>Zaxira nusxa</h2>
        {q.data && (
          <Button
            size="sm"
            icon={<DatabaseBackup size={16} />}
            loading={start.isPending || q.data.running}
            disabled={!q.data.tools.pgDump || !q.data.tools.pgRestore || q.data.running}
            onClick={() => start.mutate()}
          >
            {q.data.running ? 'Olinmoqda…' : 'Hozir zaxira nusxa olish'}
          </Button>
        )}
      </div>
      <Async q={q} skeleton={<Skeleton h={140} />}>
        {(d) => (
          <>
            {(!d.tools.pgDump || !d.tools.pgRestore) && (
              <div className="alert alert-error" role="alert">
                <TriangleAlert size={18} aria-hidden style={{ flexShrink: 0 }} />
                <span>
                  Serverda <code>pg_dump</code> / <code>pg_restore</code> topilmadi — zaxira nusxa <strong>olinmayapti</strong>. PostgreSQL mijoz dasturlarini o‘rnating yoki <code>PG_BIN_DIR</code> ni
                  ularning papkasiga yo‘naltiring (Docker image’da ular bor).
                </span>
              </div>
            )}
            <dl className="sub-facts monitor-facts">
              <div>
                <dt>Oxirgi zaxira nusxa</dt>
                <dd>
                  <RunState run={d.lastBackup} kind="backup" />
                  {d.lastBackup && (
                    <span className="tiny muted" style={{ display: 'block', marginTop: 4 }}>
                      {fmtDateTime(d.lastBackup.startedAt)} · {TRIGGER[d.lastBackup.trigger] ?? d.lastBackup.trigger}
                      {d.lastBackup.sizeBytes ? ` · ${fmtSize(d.lastBackup.sizeBytes)}` : ''}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Oxirgi tiklash sinovi</dt>
                <dd>
                  <RunState run={d.lastRestoreTest} kind="restore_test" />
                  {d.lastRestoreTest && (
                    <span className="tiny muted" style={{ display: 'block', marginTop: 4 }}>
                      {fmtDateTime(d.lastRestoreTest.startedAt)}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Jadval</dt>
                <dd>{d.config.hour === 'off' ? 'avtomatik o‘chirilgan' : `har kuni soat ${String(d.config.hour).padStart(2, '0')}:00 da`}</dd>
              </div>
              <div>
                <dt>Saqlanadi</dt>
                <dd>
                  oxirgi {d.config.keep} tasi{d.config.files ? (d.config.videos ? ', fayllar va video darslar bilan' : ', fayllar bilan (video darslarsiz)') : ''}
                </dd>
              </div>
            </dl>
            {d.lastBackup?.status === 'failed' && (
              <div className="alert alert-error small" role="status">
                Zaxira nusxa olinmadi: {d.lastBackup.error}
              </div>
            )}
            {d.lastRestoreTest && d.lastRestoreTest.status !== 'running' && (
              <div className={`alert ${d.lastRestoreTest.status === 'ok' ? 'alert-success' : 'alert-error'} small`} role="status">
                {d.lastRestoreTest.status === 'ok' ? <ShieldCheck size={18} aria-hidden style={{ flexShrink: 0 }} /> : <TriangleAlert size={18} aria-hidden style={{ flexShrink: 0 }} />}
                <span>{d.lastRestoreTest.status === 'ok' ? restoreText(d.lastRestoreTest) : `Tiklash sinovi o‘tmadi: ${d.lastRestoreTest.error ?? ''}`}</span>
              </div>
            )}
            {d.backups.length === 0 ? (
              <Empty icon={<DatabaseBackup size={22} />} title="Zaxira nusxa hali yo‘q" text="Birinchisi jadval bo‘yicha yoki «Hozir zaxira nusxa olish» tugmasi bilan olinadi." />
            ) : (
              <div className="table-wrap">
                <table className="table table-responsive">
                  <thead>
                    <tr>
                      <th>Olingan vaqt</th>
                      <th>Baza</th>
                      <th>Fayllar</th>
                      <th>Holat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.backups.map((b) => (
                      <tr key={b.stamp}>
                        <td data-label="Olingan vaqt">{fmtDateTime(b.at)}</td>
                        <td data-label="Baza">{fmtSize(b.dumpBytes)}</td>
                        <td data-label="Fayllar">{b.filesBytes === null ? '—' : fmtSize(b.filesBytes)}</td>
                        <td data-label="Holat">{b.verified ? <span className="badge badge-green">tiklash sinovidan o‘tgan</span> : <span className="badge">tiklash sinovi yo‘q</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="tiny muted">
              Nusxalar serverdagi <code>{d.config.dir}</code> papkasida turadi va sayt orqali yuklab olinmaydi — ularda shaxsiy ma’lumotlar bor. Har bir nusxa alohida bazaga tiklab ko‘riladi; ishlab
              turgan bazaga hech narsa yozilmaydi. Nusxani boshqa joyga ko‘chirish va haqiqiy tiklash — README’dagi «Zaxira nusxa» bo‘limi.
            </p>
          </>
        )}
      </Async>
    </section>
  );
}
