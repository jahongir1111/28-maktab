/**
 * Illustrative device mockups for the marketing page, built from CSS (no screenshots).
 * Decorative only: hidden from assistive tech, no personal names, no invented statistics —
 * just generic subject names and feature labels that show what each screen does.
 */

import { Bell, CalendarDays, Check, ClipboardList, GraduationCap, LayoutGrid, Megaphone, NotebookPen, Sparkles, Star, Users } from 'lucide-react';

export function Laptop({ children, label }) {
  return (
    <div className="mk-laptop" aria-hidden="true">
      <div className="mk-laptop-screen">
        <div className="mk-browser">
          <span />
          <span />
          <span />
          <em>28-Global maktab · {label}</em>
        </div>
        <div className="mk-app">{children}</div>
      </div>
      <div className="mk-laptop-base" />
    </div>
  );
}

export function Phone({ children }) {
  return (
    <div className="mk-phone" aria-hidden="true">
      <div className="mk-phone-notch" />
      <div className="mk-phone-screen">{children}</div>
    </div>
  );
}

const Row = ({ n, t, s, tone }) => (
  <div className="mk-row">
    <span className={`mk-num ${tone ? `mk-${tone}` : ''}`}>{n}</span>
    <span className="mk-row-t">
      <b>{t}</b>
      {s && <i>{s}</i>}
    </span>
  </div>
);

function Sidebar({ items, active }) {
  return (
    <div className="mk-side">
      <span className="mk-logo" />
      {items.map((icon, i) => (
        <span key={i} className={`mk-side-i ${i === active ? 'on' : ''}`}>
          {icon}
        </span>
      ))}
    </div>
  );
}

/** Role-specific dashboard previews used in the "Rollar" showcase. */
export function RoleScreen({ role }) {
  const nav = [<LayoutGrid key="a" size={14} />, <CalendarDays key="b" size={14} />, <NotebookPen key="c" size={14} />, <Star key="d" size={14} />, <Sparkles key="e" size={14} />];
  return (
    <div className="mk-screen">
      <Sidebar items={nav} active={0} />
      <div className="mk-main">
        <div className="mk-welcome">
          <span className="mk-chip-date">Bugun</span>
          <b>{role === 'student' ? 'Bugungi darslar va vazifalar' : role === 'parent' ? 'Farzandlarim' : role === 'teacher' ? 'Sinf jurnali' : 'Bosh panel'}</b>
          <span className="mk-chips">
            <i />
            <i />
            <i />
          </span>
        </div>
        {role === 'student' && (
          <div className="mk-grid">
            <div className="mk-card">
              <span className="mk-h">Dars jadvali</span>
              <Row n="1" t="Matematika" s="08:30" />
              <Row n="2" t="Ona tili" s="09:20" />
              <Row n="3" t="Ingliz tili" s="10:10" />
            </div>
            <div className="mk-card">
              <span className="mk-h">Uy vazifalari</span>
              <Row n="!" t="Fizika: mashqlar" s="Ertaga" tone="gold" />
              <Row n="✓" t="Tarix: konspekt" s="Topshirildi" tone="cyan" />
              <div className="mk-bars">
                <i style={{ height: '55%' }} />
                <i style={{ height: '80%' }} />
                <i style={{ height: '65%' }} />
                <i style={{ height: '90%' }} />
                <i style={{ height: '72%' }} />
              </div>
            </div>
          </div>
        )}
        {role === 'parent' && (
          <div className="mk-grid">
            <div className="mk-card">
              <span className="mk-h">Farzand kartasi</span>
              <div className="mk-kid">
                <GraduationCap size={16} />
                <span>
                  <b>O‘quvchi</b>
                  <i>Sinf · jadval · baholar</i>
                </span>
              </div>
              <div className="mk-dots">
                {Array.from({ length: 10 }, (_, i) => (
                  <i key={i} className={i === 6 ? 'late' : ''} />
                ))}
              </div>
              <span className="mk-caption">Davomat</span>
            </div>
            <div className="mk-card">
              <span className="mk-h">Bildirishnomalar</span>
              <Row n="•" t="Yangi uy vazifasi" s="Matematika" tone="blue" />
              <Row n="•" t="Baho qo‘yildi" s="Ona tili" tone="gold" />
              <Row n="•" t="Maktab e’loni" s="Majlis" tone="cyan" />
            </div>
          </div>
        )}
        {role === 'teacher' && (
          <div className="mk-card mk-journal">
            <span className="mk-h">Davomat · 7-sinf · Matematika</span>
            {['1-o‘quvchi', '2-o‘quvchi', '3-o‘quvchi', '4-o‘quvchi'].map((n, i) => (
              <div key={n} className="mk-jrow">
                <span>{n}</span>
                <span className="mk-seg">
                  <i className={i !== 2 ? 'on ok' : ''}>Keldi</i>
                  <i>Kelmadi</i>
                  <i className={i === 2 ? 'on late' : ''}>Kechikdi</i>
                </span>
              </div>
            ))}
          </div>
        )}
        {role === 'admin' && (
          <div className="mk-grid">
            <div className="mk-card">
              <span className="mk-h">Boshqaruv</span>
              <div className="mk-tiles">
                <span>
                  <Users size={14} /> Foydalanuvchilar
                </span>
                <span>
                  <CalendarDays size={14} /> Jadval
                </span>
                <span>
                  <Megaphone size={14} /> E’lonlar
                </span>
                <span>
                  <ClipboardList size={14} /> Audit
                </span>
              </div>
            </div>
            <div className="mk-card">
              <span className="mk-h">Tizim holati</span>
              <Row n="✓" t="Ma’lumotlar bazasi" s="ishlayapti" tone="cyan" />
              <Row n="✓" t="Telegram botlar" s="4 ta" tone="cyan" />
              <Row n="✓" t="AI yordamchi" s="sozlanadi" tone="gold" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The phone screen used in the mobile section. */
export function PhoneScreen() {
  return (
    <div className="mk-phone-app">
      <div className="mk-phone-top">
        <span className="mk-logo" />
        <b>28-Global maktab</b>
        <Bell size={13} />
      </div>
      <div className="mk-welcome mk-welcome-sm">
        <span className="mk-chip-date">Xayrli tong</span>
        <b>Bugungi darslar</b>
      </div>
      <div className="mk-card">
        <Row n="1" t="Matematika" s="08:30" />
        <Row n="2" t="Ona tili" s="09:20" />
        <Row n="3" t="Kimyo" s="10:10" />
      </div>
      <div className="mk-card">
        <Row n="!" t="Uy vazifasi" s="Ertaga" tone="gold" />
        <Row n="✓" t="Davomat" s="Keldi" tone="cyan" />
      </div>
      <div className="mk-card mk-ai">
        <span className="mk-h">
          <Sparkles size={11} /> Ziyo
        </span>
        <span className="mk-ai-q">Bugun nimani takrorlashim kerak?</span>
        <span className="mk-ai-a" />
        <span className="mk-ai-a short" />
      </div>
      <div className="mk-tabbar">
        <i className="on">
          <LayoutGrid size={13} />
        </i>
        <i>
          <CalendarDays size={13} />
        </i>
        <i>
          <NotebookPen size={13} />
        </i>
        <i>
          <Check size={13} />
        </i>
      </div>
    </div>
  );
}
