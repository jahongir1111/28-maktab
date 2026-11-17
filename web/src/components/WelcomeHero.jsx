import { CalendarDays } from 'lucide-react';
import { fmtDate, schoolWeekday, todayIso, WEEKDAYS } from '../lib/format';

/** Greeting that matches the time of day in Tashkent. */
export function greeting(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (h >= 5 && h < 11) return 'Xayrli tong';
  if (h >= 11 && h < 17) return 'Xayrli kun';
  if (h >= 17 && h < 22) return 'Xayrli kech';
  return 'Xayrli tun';
}

/** Uzbek full names are usually "Familiya Ism Otasining ismi" → the given name is the 2nd word. */
export function givenName(fullName) {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  return parts[1] ?? parts[0] ?? '';
}

/**
 * Contextual welcome band used at the top of every role's home screen. All chips are
 * derived from the user's real data by the caller — nothing is filled in here.
 */
export function WelcomeHero({ name, text, chips = [], actions, art }) {
  return (
    <section className="welcome enter enter-1" aria-label="Xush kelibsiz">
      <div className="welcome-bg" aria-hidden />
      <div className="welcome-body">
        <span className="welcome-date">
          <CalendarDays size={15} aria-hidden /> {WEEKDAYS[schoolWeekday()]}, {fmtDate(todayIso())}
        </span>
        <h2>
          {greeting()}
          {name ? `, ${givenName(name)}` : ''}!
        </h2>
        {text && <p>{text}</p>}
        {chips.length > 0 && (
          <ul className="welcome-chips">
            {chips.map((c) => (
              <li key={c.text}>
                <span aria-hidden>{c.icon}</span>
                {c.text}
              </li>
            ))}
          </ul>
        )}
        {actions && <div className="welcome-actions">{actions}</div>}
      </div>
      {art && (
        <div className="welcome-art" aria-hidden>
          {art}
        </div>
      )}
    </section>
  );
}
