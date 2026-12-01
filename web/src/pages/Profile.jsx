import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, History, Send, Unlink } from 'lucide-react';
import { Async, Button, Empty, PageHeader, ThemeToggle, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime, initials, ROLE_LABEL } from '../lib/format';
import { useToast } from '../lib/toast';
import { ChangePasswordForm } from './ChangePassword';
import { VerificationCard } from '../components/VerificationCard';
import { TelegramIdentityCard } from '../components/TelegramIdentity';
import { SubscriptionCard } from '../components/Subscription';
import { StudentLocationCard } from '../components/Location';
import { MyLanguage } from '../components/Languages';
import { TwoFactorCard } from '../components/TwoFactor';

export default function Profile() {
  const { user } = useAuth();
  const toast = useToast();
  if (!user) return null;
  return (
    <>
      <PageHeader eyebrow="Shaxsiy" title="Profil va Telegram" subtitle="Telegram akkauntini bog‘lash, akkaunt tasdiqlash, obuna, parol va faollik tarixi." />
      <div className="grid-2 enter enter-1" style={{ alignItems: 'start' }}>
        <div className="stack">
          <section className="card row" style={{ flexWrap: 'nowrap' }}>
            <span className="avatar" style={{ width: 56, height: 56, fontSize: 18, borderRadius: 16 }} aria-hidden>
              {initials(user.fullName)}
            </span>
            <div style={{ minWidth: 0 }}>
              <strong style={{ fontSize: 18, display: 'block' }}>{user.fullName}</strong>
              <span className="small muted">
                {ROLE_LABEL[user.role]} · <span className="num">{user.login}</span>
              </span>
            </div>
          </section>
          {user.role !== 'super_admin' && <VerificationCard />}
          {user.role === 'student' && <StudentLocationCard />}
          {(user.role === 'student' || user.role === 'parent') && <SubscriptionCard />}
          {user.role === 'super_admin' ? <TelegramCard /> : <TelegramIdentityCard fallback={<TelegramCard />} />}
          <NotificationSettings />
          <MyLanguage />
          <section className="card row-between">
            <div>
              <strong>Ko‘rinish</strong>
              <p className="small muted">Kunduzgi yoki tungi rejim. Tanlov shu qurilmada saqlanadi.</p>
            </div>
            <ThemeToggle />
          </section>
        </div>
        <section className="card">
          <div className="card-head">
            <h2>Parolni almashtirish</h2>
          </div>
          <ChangePasswordForm onDone={() => toast('Parol yangilandi. Boshqa qurilmalardagi sessiyalar yopildi.')} />
        </section>
      </div>
      <div className="enter enter-2" style={{ marginTop: 16 }}>
        <TwoFactorCard />
      </div>
      <ActivityCard />
    </>
  );
}

function TelegramCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useAuth();
  const status = useQuery({ queryKey: ['tg-status'], queryFn: () => api.get('/api/telegram/status') });
  const code = useMutation({ mutationFn: () => api.post('/api/telegram/link-code') });
  const unlink = useMutation({
    mutationFn: () => api.del('/api/telegram/link'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tg-status'] });
      code.reset();
      toast('Telegram uzildi');
    },
  });
  return (
    <section className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>Telegram bot</h2>
        <span className="badge badge-blue">{user ? ROLE_LABEL[user.role] : ''} boti</span>
      </div>
      <Async q={status} skeleton={<p className="small muted">Yuklanmoqda…</p>}>
        {(s) => {
          const linked = s.linked[0];
          if (linked)
            return (
              <div className="stack">
                <div className="alert alert-info">Telegram ulangan · {fmtDateTime(linked.linkedAt)}. Bildirishnomalar botga ham keladi.</div>
                <div className="row">
                  {s.botUsername && (
                    <a className="btn btn-primary btn-sm" href={`https://t.me/${s.botUsername}`} target="_blank" rel="noopener noreferrer">
                      <Send size={16} /> Botni ochish
                    </a>
                  )}
                  <Button size="sm" variant="danger" icon={<Unlink size={16} />} loading={unlink.isPending} onClick={() => unlink.mutate()}>
                    Uzish
                  </Button>
                </div>
              </div>
            );
          if (!s.botUsername) return <p className="small muted">Bot hozircha sozlanmagan (server tomonida token kiritilmagan). Ma’muriyatga murojaat qiling.</p>;
          return (
            <div className="stack">
              <p className="small">
                Tugmani bosing — Telegram ochiladi va «Start» bosganingizda hisobingiz xavfsiz ulanadi. Havola {code.data?.expiresInMinutes ?? 15} daqiqa amal qiladi va bir marta ishlaydi.
              </p>
              {code.error && <div className="alert alert-error">{errorText(code.error)}</div>}
              {code.data?.deepLink ? (
                <div className="row">
                  <a
                    className="btn btn-gold"
                    href={code.data.deepLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setTimeout(() => void qc.invalidateQueries({ queryKey: ['tg-status'] }), 8000)}
                  >
                    <Send size={16} /> @{code.data.botUsername} ni ochish <ExternalLink size={14} aria-hidden />
                  </a>
                  <Button size="sm" variant="ghost" onClick={() => void qc.invalidateQueries({ queryKey: ['tg-status'] })}>
                    Holatni yangilash
                  </Button>
                </div>
              ) : (
                <div>
                  <Button variant="gold" icon={<Send size={16} />} loading={code.isPending} onClick={() => code.mutate()}>
                    Telegramni ulash
                  </Button>
                </div>
              )}
            </div>
          );
        }}
      </Async>
    </section>
  );
}

/** The user's own recent actions ("Faollik tarixi") — labels and times only. */
function ActivityCard() {
  const q = useQuery({ queryKey: ['my-activity'], queryFn: () => api.get('/api/me/activity?limit=20').then((r) => r.items) });
  return (
    <section className="card enter enter-2">
      <div className="card-head">
        <h2>Faollik tarixi</h2>
        <span className="tiny muted">so‘nggi 20 ta amal</span>
      </div>
      <Async q={q}>
        {(items) =>
          items.length === 0 ? (
            <Empty icon={<History size={26} />} title="Hali amallar yo‘q" />
          ) : (
            <ul className="lesson-list">
              {items.map((a) => (
                <li key={a.id} className="row-between">
                  <span>{a.label}</span>
                  <span className="tiny muted num">{fmtDateTime(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Async>
    </section>
  );
}

/** Which notifications also go to Telegram (the website always keeps them all). */
function NotificationSettings() {
  const q = useQuery({ queryKey: ['notification-settings'], queryFn: () => api.get('/api/me/notification-settings') });
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body) => api.put('/api/me/notification-settings', body),
    onSuccess: (d) => {
      qc.setQueryData(['notification-settings'], d);
      toast('Bildirishnoma sozlamalari saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const send = (telegram, categories) => save.mutate({ telegram, muted: categories.filter((c) => !c.telegram).map((c) => c.key) });
  return (
    <section className="card stack">
      <div>
        <strong>Bildirishnomalar</strong>
        <p className="small muted">Saytda hammasi saqlanadi. Telegram’ga qaysilari yuborilishini tanlang.</p>
      </div>
      <Async q={q}>
        {(d) => (
          <div className="stack" style={{ gap: 8 }}>
            <label className="row small" style={{ gap: 8 }}>
              <input type="checkbox" checked={d.telegram} disabled={save.isPending} onChange={(e) => send(e.target.checked, d.categories)} />
              <strong>Telegram’ga yuborish</strong>
            </label>
            <div className="pref-grid" aria-disabled={!d.telegram}>
              {d.categories.map((c) => (
                <label key={c.key} className="row small" style={{ gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={c.telegram}
                    disabled={!d.telegram || save.isPending}
                    onChange={(e) =>
                      send(
                        d.telegram,
                        d.categories.map((x) => (x.key === c.key ? { ...x, telegram: e.target.checked } : x)),
                      )
                    }
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </div>
        )}
      </Async>
    </section>
  );
}
