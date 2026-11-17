import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Bell, CheckCheck } from 'lucide-react';
import { Async, Button, Empty, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';

export default function Notifications() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => api.get('/api/notifications?limit=50') });
  const readAll = useMutation({
    mutationFn: () => api.post('/api/notifications/read', { ids: 'all' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  return (
    <>
      <PageHeader
        eyebrow="Shaxsiy"
        title="Bildirishnomalar"
        actions={
          q.data && q.data.unread > 0 ? (
            <Button icon={<CheckCheck size={16} />} loading={readAll.isPending} onClick={() => readAll.mutate()}>
              Hammasini o‘qildi deb belgilash
            </Button>
          ) : undefined
        }
      />
      <section className="card enter enter-1">
        <Async q={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty icon={<Bell size={26} />} title="Bildirishnomalar yo‘q" text="Yangi baho, vazifa, davomat yoki e’lon bo‘lsa shu yerda ko‘rinadi." />
            ) : (
              <div className="stack" style={{ gap: 4 }}>
                {d.items.map((n) => (
                  <article key={n.id} className="notif" data-unread={!n.readAt}>
                    <span className="notif-dot" aria-hidden />
                    <div className="stack" style={{ gap: 4 }}>
                      <div className="row-between">
                        <strong>{n.title}</strong>
                        <span className="tiny muted">{fmtDateTime(n.createdAt)}</span>
                      </div>
                      <p className="small" style={{ whiteSpace: 'pre-line' }}>
                        {n.body}
                      </p>
                      {n.link && (
                        <Link className="small" to={n.link}>
                          Ochish <ArrowRight size={13} aria-hidden />
                        </Link>
                      )}
                      {!n.readAt && <span className="sr-only">o‘qilmagan</span>}
                    </div>
                  </article>
                ))}
              </div>
            )
          }
        </Async>
      </section>
    </>
  );
}
