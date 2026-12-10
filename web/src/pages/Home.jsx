import { useCallback, useEffect, useRef, useState } from 'react';
import { SiteCredit } from '../components/SiteCredit';
import { PublicOnline } from '../components/OnlineNow';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BellRing,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Download,
  ExternalLink,
  Globe,
  GraduationCap,
  KeyRound,
  Link2,
  LockKeyhole,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  MessageCircleQuestion,
  Newspaper,
  NotebookPen,
  Phone as PhoneIcon,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { Logo } from '../components/Crest';
import { usePlatformBrand } from '../lib/brand';
import { HeroCrest } from '../components/HeroCrest';
import { Mascot } from '../components/Mascot';
import { Laptop, Phone, PhoneScreen, RoleScreen } from '../components/Mockups';
import { Async, Empty, Modal, Skeleton, ThemeToggle } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import { usePwaInstall } from '../lib/pwa';
import { useToast } from '../lib/toast';

const NAV = [
  { href: '#imkoniyatlar', label: 'Imkoniyatlar' },
  { href: '#rollar', label: 'Rollar' },
  { href: '#ai', label: 'AI yordamchi' },
  { href: '#yangiliklar', label: 'Yangiliklar' },
  { href: '#aloqa', label: 'Aloqa' },
];
/** Separate information pages (pages/Public.jsx). */
const PAGES = [
  { to: '/about', label: 'Biz haqimizda' },
  { to: '/pricing', label: 'Narxlar' },
  { to: '/faq', label: 'Savol-javob' },
  { to: '/apply', label: 'Maktabni ulash' },
  { to: '/privacy', label: 'Maxfiylik siyosati' },
  { to: '/terms', label: 'Foydalanish shartlari' },
];

const usePublicInfo = () => useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000 });

export default function Home() {
  const { user } = useAuth();
  const cta = user ? { to: '/app', label: 'Kabinetga o‘tish' } : { to: '/login', label: 'Platformaga kirish' };
  const info = usePublicInfo();
  const rootRef = useRef(null);

  // Scroll reveal: content is only hidden once this effect runs, so it never stays invisible.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.classList.add('reveal-ready');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    for (const el of root.querySelectorAll('.reveal')) io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div className="home" ref={rootRef}>
      <a className="skip-link" href="#main">
        Asosiy mazmunga o‘tish
      </a>
      <HomeNav cta={cta} />
      <main id="main">
        <Hero cta={cta} />
        <TrustStrip />
        <Capabilities />
        <RoleShowcase cta={cta} />
        <AiSection enabled={info.data?.features.ai ?? null} />
        <MobileSection />
        <NewsSection />
        <SecuritySection />
        <section className="section cta-band reveal">
          <span className="cta-icon" aria-hidden>
            <CalendarDays size={26} />
          </span>
          <h2>Bugungi darslaringiz allaqachon kabinetingizda.</h2>
          <p className="muted">Login va parolni maktab ma’muriyatidan oling — birinchi kirishda o‘zingizning parolingizni o‘rnatasiz.</p>
          <Link to={cta.to} className="btn btn-gold">
            {cta.label} <ArrowRight size={18} aria-hidden />
          </Link>
        </section>
      </main>
      <Footer info={info.data} />
    </div>
  );
}

/* ---------------- Navigation ---------------- */
function HomeNav({ cta }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector('a')?.focus();
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="home-nav" data-scrolled={scrolled || open}>
      <Link to="/" aria-label="28-Global maktab bosh sahifa" className="home-brand">
        <Logo platform />
      </Link>
      <nav aria-label="Bo‘limlar" className="home-links">
        {NAV.slice(0, 3).map((n) => (
          <a key={n.href} href={n.href}>
            {n.label}
          </a>
        ))}
        <Link to="/pricing">Narxlar</Link>
        <Link to="/faq">Savol-javob</Link>
      </nav>
      <div className="home-nav-actions">
        <ThemeToggle compact />
        <Link to={cta.to} className="btn btn-primary btn-sm home-nav-cta">
          {cta.label}
        </Link>
        <button
          type="button"
          className="btn btn-ghost btn-icon home-menu"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="home-menu"
          aria-label={open ? 'Menyuni yopish' : 'Menyuni ochish'}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {open && (
        <div id="home-menu" className="home-menu-panel" ref={panelRef}>
          {NAV.map((n) => (
            <a key={n.href} href={n.href} onClick={() => setOpen(false)}>
              {n.label}
            </a>
          ))}
          {PAGES.slice(0, 4).map((p) => (
            <Link key={p.to} to={p.to} onClick={() => setOpen(false)}>
              {p.label}
            </Link>
          ))}
          <Link to={cta.to} className="btn btn-gold btn-block" onClick={() => setOpen(false)}>
            {cta.label} <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
      )}
    </header>
  );
}

/* ---------------- Hero ---------------- */
function Hero({ cta }) {
  const { name: siteName } = usePlatformBrand();
  useEffect(() => {
    document.title = `${siteName} — raqamli maktab`;
  }, [siteName]);
  const ref = useRef(null);
  const frame = useRef(0);
  // Pointer parallax for the floating cards (mouse only; CSS disables it for reduced motion).
  const onMove = useCallback((e) => {
    if (e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    const y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty('--px', x.toFixed(3));
      el.style.setProperty('--py', y.toFixed(3));
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <section className="hero stage" ref={ref} onPointerMove={onMove} aria-labelledby="hero-title">
      <div className="stage-grid hero-floor" aria-hidden />
      <div className="hero-beams" aria-hidden />
      <div className="hero-inner">
        <div className="hero-copy">
          <span className="hero-eyebrow enter">
            <span className="pulse-dot" aria-hidden /> Raqamli maktab platformasi
          </span>
          <h1 id="hero-title" className="hero-title enter enter-1">
            <span translate="no">{siteName}</span>&nbsp;— Ta’lim, texnologiya va <span className="text-glow">kelajak</span> birgalikda.
          </h1>
          <p className="hero-lead enter enter-2">Darslar, topshiriqlar, baholar va maktab bilan aloqalar — bitta zamonaviy raqamli platformada.</p>
          <div className="hero-ctas enter enter-3">
            <Link to={cta.to} className="btn btn-gold btn-lg">
              {cta.label} <ArrowRight size={18} aria-hidden />
            </Link>
            <a href="#imkoniyatlar" className="btn btn-glass btn-lg">
              Imkoniyatlarni ko‘rish
            </a>
          </div>
          <p className="hero-note enter enter-3">
            <KeyRound size={14} aria-hidden /> Hisoblar maktab ma’muriyati tomonidan beriladi — ochiq ro‘yxatdan o‘tish yo‘q.
          </p>
          <PublicOnline className="hero-online enter enter-3" />
        </div>
        <div className="hero-visual">
          <HeroCrest />
          <div className="float-card fc-a" aria-hidden>
            <span className="fc-head">
              <CalendarDays size={14} /> Bugungi darslar
            </span>
            <span className="fc-row">
              <b>1</b> Matematika <i>08:30</i>
            </span>
            <span className="fc-row">
              <b>2</b> Ona tili <i>09:20</i>
            </span>
            <span className="fc-row">
              <b>3</b> Ingliz tili <i>10:10</i>
            </span>
          </div>
          <div className="float-card fc-b" aria-hidden>
            <span className="fc-icon gold">
              <NotebookPen size={15} />
            </span>
            <span>
              <b>Yangi uy vazifasi</b>
              <i>Fizika · muddat ertaga</i>
            </span>
          </div>
          <div className="float-card fc-c" aria-hidden>
            <span className="fc-icon">
              <Send size={14} />
            </span>
            <span>
              <b>Ota-ona boti</b>
              <i>Farzandingiz darsga keldi</i>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  const items = [
    { icon: <Globe size={18} />, t: 'Veb-sayt', d: 'Kompyuter va planshetda' },
    { icon: <Smartphone size={18} />, t: 'Telefonda', d: 'O‘rnatiladigan veb-ilova' },
    { icon: <Send size={18} />, t: '4 ta Telegram bot', d: 'Har bir rol uchun alohida' },
    { icon: <Sparkles size={18} />, t: 'AI yordamchi', d: 'Rolga moslashgan Ziyo' },
  ];
  return (
    <div className="trust">
      <ul className="trust-inner">
        {items.map((i) => (
          <li key={i.t}>
            <span className="trust-icon" aria-hidden>
              {i.icon}
            </span>
            <span>
              <b>{i.t}</b>
              <i>{i.d}</i>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- Capabilities (bento) ---------------- */
function Tilt({ children, className = '' }) {
  const ref = useRef(null);
  const onMove = (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = ref.current;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    el.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
    el.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 6}deg`);
    el.style.setProperty('--rx', `${-((e.clientY - r.top) / r.height - 0.5) * 5}deg`);
  };
  const reset = () => {
    ref.current?.style.setProperty('--rx', '0deg');
    ref.current?.style.setProperty('--ry', '0deg');
  };
  return (
    <div ref={ref} className={`tilt ${className}`} onPointerMove={onMove} onPointerLeave={reset}>
      {children}
    </div>
  );
}

function Capabilities() {
  return (
    <section id="imkoniyatlar" className="section" aria-labelledby="cap-title">
      <div className="section-head reveal">
        <span className="eyebrow">Platforma imkoniyatlari</span>
        <h2 id="cap-title">Maktab kundaligi — bitta ishonchli tizimda</h2>
        <p className="muted">Har bir yozuv bir marta kiritiladi va kerakli odamga darhol yetib boradi: saytda, telefonda va Telegramda.</p>
      </div>
      <div className="bento">
        <Tilt className="bento-card bento-wide reveal">
          <span className="bento-icon" aria-hidden>
            <CalendarDays size={22} />
          </span>
          <h3>Dars jadvali</h3>
          <p>Haftalik jadval, bugungi darslar va xona raqamlari. Jadval o‘zgarsa — o‘quvchi va ota-onaga bildirishnoma boradi.</p>
          <div className="mini-week" aria-hidden>
            {['Du', 'Se', 'Ch', 'Pa', 'Ju'].map((d, i) => (
              <span key={d} className="mini-day">
                <em>{d}</em>
                {Array.from({ length: 4 }, (_, j) => (
                  <i key={j} className={(i + j) % 3 === 0 ? 'a' : (i + j) % 3 === 1 ? 'b' : 'c'} />
                ))}
              </span>
            ))}
          </div>
        </Tilt>
        <Tilt className="bento-card reveal">
          <span className="bento-icon gold" aria-hidden>
            <NotebookPen size={22} />
          </span>
          <h3>Uy vazifalari</h3>
          <p>Vazifa, tavsif va muddat. Muddatdan bir kun oldin avtomatik eslatma.</p>
          <div className="mini-due" aria-hidden>
            <span className="badge badge-gold">Ertaga</span>
            <span className="badge badge-blue">3 kun qoldi</span>
          </div>
        </Tilt>
        <Tilt className="bento-card reveal">
          <span className="bento-icon" aria-hidden>
            <Star size={22} />
          </span>
          <h3>Baholar</h3>
          <p>5 ballik tizim, izoh va fanlar bo‘yicha o‘rtacha ko‘rsatkich.</p>
          <div className="mini-bars" aria-hidden>
            <i style={{ height: '58%' }} />
            <i style={{ height: '82%' }} />
            <i style={{ height: '70%' }} />
            <i style={{ height: '94%' }} />
            <i style={{ height: '76%' }} />
            <i style={{ height: '88%' }} />
          </div>
        </Tilt>
        <Tilt className="bento-card reveal">
          <span className="bento-icon cyan" aria-hidden>
            <ClipboardCheck size={22} />
          </span>
          <h3>Davomat</h3>
          <p>Keldi, kelmadi, kechikdi yoki sababli. Ota-ona darhol xabardor bo‘ladi.</p>
          <div className="mini-dots" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <i key={i} className={i === 4 ? 'late' : i === 9 ? 'abs' : ''} />
            ))}
          </div>
        </Tilt>
        <Tilt className="bento-card reveal">
          <span className="bento-icon" aria-hidden>
            <BellRing size={22} />
          </span>
          <h3>E’lonlar va bildirishnomalar</h3>
          <p>Maktab, sinf yoki rol bo‘yicha e’lon. Bildirishnoma faqat tegishli odamga boradi.</p>
        </Tilt>
        <Tilt className="bento-card bento-wide bento-dark reveal">
          <span className="bento-icon cyan" aria-hidden>
            <Send size={22} />
          </span>
          <h3>To‘rtta Telegram bot — bitta baza</h3>
          <p>O‘quvchi, ota-ona, o‘qituvchi va ma’muriyat botlari saytdagi ma’lumotlar bilan bir zumda sinxron ishlaydi.</p>
          <div className="bot-chips" aria-hidden>
            <span>
              <GraduationCap size={14} /> O‘quvchi
            </span>
            <span>
              <Users size={14} /> Ota-ona
            </span>
            <span>
              <BookOpenCheck size={14} /> O‘qituvchi
            </span>
            <span>
              <UserCog size={14} /> Ma’muriyat
            </span>
          </div>
        </Tilt>
        <Tilt className="bento-card bento-ai reveal">
          <div className="bento-ai-top">
            <Mascot size={56} />
            <div>
              <h3>Ziyo — AI yordamchi</h3>
            </div>
          </div>
          <p>Mavzuni tushuntiradi, dars rejasi va e’lon matnini tayyorlaydi. Har bir rolga moslashadi.</p>
          <a href="#ai" className="bento-link">
            Batafsil <ArrowRight size={16} aria-hidden />
          </a>
        </Tilt>
      </div>
    </section>
  );
}

/* ---------------- Role showcase (tabs) ---------------- */
const ROLE_TABS = [
  {
    role: 'student',
    label: 'O‘quvchi',
    icon: <GraduationCap size={18} />,
    title: 'O‘quvchi — darslar va natijalar bir joyda',
    text: 'Bugungi darslar, muddati yaqin vazifalar va baholar ochilishi bilan ko‘rinadi.',
    points: ['Bugungi va haftalik dars jadvali', 'Uy vazifalari va muddat eslatmalari', 'Baholar va fanlar bo‘yicha o‘rtacha', 'Ziyo — mavzuni tushuntiruvchi AI yordamchi'],
  },
  {
    role: 'parent',
    label: 'Ota-ona',
    icon: <Users size={18} />,
    title: 'Ota-ona — farzandingiz har doim ko‘z oldingizda',
    text: 'Farzand maktab bergan bir martalik kod bilan xavfsiz bog‘lanadi. Boshqa oilaning ma’lumoti hech qachon ko‘rinmaydi.',
    points: ['Baho, davomat va vazifalar kuzatuvi', 'Darsga kelmaganda darhol xabar', 'Bir nechta farzand — bitta hisob', 'Telegram orqali bildirishnomalar'],
  },
  {
    role: 'teacher',
    label: 'O‘qituvchi',
    icon: <BookOpenCheck size={18} />,
    title: 'O‘qituvchi — jurnal bir necha bosishda',
    text: 'Davomat, baho va uy vazifasi — faqat o‘zingiz dars beradigan sinflar uchun.',
    points: ['Tezkor davomat va baholash', 'Uy vazifasi berish va tahrirlash', 'O‘z sinflariga e’lon yuborish', 'Dars rejasi tuzishda AI yordami'],
  },
  {
    role: 'admin',
    label: 'Ma’muriyat',
    icon: <UserCog size={18} />,
    title: 'Ma’muriyat — butun maktab nazorat ostida',
    text: 'Foydalanuvchilar, sinflar, fanlar va jadval — har bir muhim amal audit jurnaliga yoziladi.',
    points: ['Hisoblar, rollar va ruxsatlar', 'Jadval va o‘qituvchi biriktiruvi', 'Maktab va saytdagi e’lonlar', 'Tizim holati va audit jurnali'],
  },
];

function RoleShowcase({ cta }) {
  const [active, setActive] = useState(0);
  const tabs = useRef([]);
  const tab = ROLE_TABS[active];
  const onKey = (e) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? ROLE_TABS.length - 1 : dir ? (active + dir + ROLE_TABS.length) % ROLE_TABS.length : null;
    if (to === null) return;
    e.preventDefault();
    setActive(to);
    tabs.current[to]?.focus();
  };
  return (
    <section id="rollar" className="section" aria-labelledby="roles-title">
      <div className="section-head reveal">
        <span className="eyebrow">Har bir rol uchun</span>
        <h2 id="roles-title">To‘rt xil kabinet, bitta vizual til</h2>
        <p className="muted">Har kim faqat o‘ziga ruxsat berilgan ma’lumotni ko‘radi — ruxsatlar har bir so‘rovda serverda tekshiriladi.</p>
      </div>
      <div className="role-tabs" role="tablist" aria-label="Rollar" onKeyDown={onKey}>
        {ROLE_TABS.map((t, i) => (
          <button
            type="button"
            key={t.role}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            role="tab"
            id={`role-tab-${t.role}`}
            aria-selected={i === active}
            aria-controls="role-panel"
            tabIndex={i === active ? 0 : -1}
            className="role-tab"
            onClick={() => setActive(i)}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      <div id="role-panel" role="tabpanel" aria-labelledby={`role-tab-${tab.role}`} className="role-panel" key={tab.role}>
        <div className="role-copy">
          <h3>{tab.title}</h3>
          <p className="muted">{tab.text}</p>
          <ul className="check-list">
            {tab.points.map((p) => (
              <li key={p}>
                <CheckCircle2 size={18} aria-hidden /> {p}
              </li>
            ))}
          </ul>
          <Link to={cta.to} className="btn btn-primary">
            {cta.label} <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
        <div className="role-device">
          <Laptop label={tab.label}>
            <RoleScreen role={tab.role} />
          </Laptop>
          <span className="mock-caption">Interfeys namunasi</span>
        </div>
      </div>
    </section>
  );
}

/* ---------------- AI assistant ---------------- */
function AiSection({ enabled }) {
  return (
    <section id="ai" className="band stage" aria-labelledby="ai-title">
      <div className="stage-grid" aria-hidden />
      <div className="band-inner ai-grid">
        <div className="ai-visual reveal" aria-hidden>
          <div className="ai-halo" />
          <Mascot size={210} float />
          <div className="ai-bubble ai-bubble-q">Kasrlarni qanday qo‘shaman?</div>
          <div className="ai-bubble ai-bubble-a">
            Avval maxrajlarni tenglashtiramiz. Keling, <b>1/2 + 1/3</b> misolida birga ko‘ramiz…
          </div>
          <span className="mock-caption on-dark">Namuna suhbat</span>
        </div>
        <div className="ai-copy reveal">
          <span className="eyebrow on-dark">
            <Sparkles size={14} aria-hidden /> AI yordamchi
          </span>
          <h2 id="ai-title">Ziyo — maktabning aqlli yordamchisi</h2>
          <p>Mavzuni sodda tushuntiradi, reja va matn tayyorlaydi, savollarga javob beradi. Har bir rolga moslashadi.</p>
          <ul className="check-list on-dark">
            <li>
              <CheckCircle2 size={18} aria-hidden /> O‘quvchiga vazifani o‘rniga yechib bermaydi — tushuntiradi va yo‘naltiradi
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden /> O‘qituvchiga dars rejasi, test va e’lon matnlarida yordam
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden /> Kabinet ma’lumotlari faqat sizning roziligingiz bilan, ismlarsiz ishlatiladi
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden /> Suhbatlar tarixini o‘zingiz ko‘rasiz va o‘chirasiz
            </li>
          </ul>
          <div className="row" style={{ gap: 12 }}>
            <Link to="/app/assistant" className="btn btn-gold">
              <MessageCircleQuestion size={18} aria-hidden /> Ziyo bilan suhbat
            </Link>
            {enabled !== null && <span className={`status-pill ${enabled ? 'on' : ''}`}>{enabled ? 'Faol' : 'Tez orada ishga tushadi'}</span>}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------- Mobile ---------------- */
const apkMb = (bytes) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',');

function MobileSection() {
  const pwa = usePwaInstall();
  const toast = useToast();
  const [help, setHelp] = useState(false);
  // The Android app the administration put on this server (docs/ILOVA.md); 404 — none yet.
  const android = useQuery({ queryKey: ['public-app-android'], queryFn: () => api.get('/api/public/app/android'), retry: false, staleTime: 5 * 60_000 });
  const apk = android.data;
  const install = async () => {
    if (pwa.canPrompt) {
      const r = await pwa.prompt();
      if (r === 'accepted') toast('28-Global maktab telefoningizga o‘rnatildi');
    } else setHelp(true);
  };
  return (
    <section id="mobil" className="section" aria-labelledby="mobile-title">
      <div className="mobile-grid">
        <div className="mobile-copy reveal">
          <span className="eyebrow">Mobil</span>
          <h2 id="mobile-title">Telefoningizda ham — ilova kabi</h2>
          <p className="muted">Android uchun alohida ilova, iPhone uchun bosh ekranga o‘rnatiladigan versiya. Shaxsiy ma’lumotlar qurilmada saqlanmaydi — har safar serverdan xavfsiz olinadi.</p>
          <div className="app-tiles">
            <div className="app-tile" data-testid="app-tile-android">
              <span className="app-tile-icon" aria-hidden>
                <Smartphone size={22} />
              </span>
              <div className="app-tile-body">
                <strong>Android</strong>
                <span>
                  {apk
                    ? `Ilova (APK) · ${apk.versionName ?? apk.versionCode} · ${apkMb(apk.size)} MB. O‘zini o‘zi yangilaydi.`
                    : android.isPending
                      ? 'Tekshirilmoqda…'
                      : 'Ilova fayli tez orada shu yerda bo‘ladi. Hozircha — Chrome orqali o‘rnating.'}
                </span>
              </div>
              {apk && (
                <a className="btn btn-primary btn-sm" href={apk.url} download data-testid="app-android-download">
                  <Download size={16} aria-hidden /> Yuklab olish
                </a>
              )}
            </div>
            <div className="app-tile" data-testid="app-tile-iphone">
              <span className="app-tile-icon" aria-hidden>
                <Smartphone size={22} />
              </span>
              <div className="app-tile-body">
                <strong>iPhone</strong>
                <span>Safari’da oching → «Ruxsat berish» → Sozlamalar → «Profil yuklab olindi» → «O‘rnatish». Bosh ekranda belgisi paydo bo‘ladi.</span>
              </div>
              <a className="btn btn-ghost btn-sm" href="/api/public/app/iphone.mobileconfig" data-testid="app-iphone-profile">
                <Download size={16} aria-hidden /> O‘rnatish fayli
              </a>
            </div>
          </div>
          <ul className="check-list">
            <li>
              <CheckCircle2 size={18} aria-hidden /> Kunduzgi va tungi rejim, katta tugmalar
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden /> Kompyuter va planshetda — brauzerning o‘zida
            </li>
          </ul>
          {pwa.installed ? (
            <span className="status-pill on">
              <CheckCircle2 size={16} aria-hidden /> Ilova o‘rnatilgan
            </span>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => void install()}>
              <Download size={18} aria-hidden /> Brauzer orqali o‘rnatish
            </button>
          )}
        </div>
        <div className="mobile-visual reveal">
          <div className="mobile-glow" aria-hidden />
          <Phone>
            <PhoneScreen />
          </Phone>
          <span className="mock-caption">Interfeys namunasi</span>
        </div>
      </div>
      {help && (
        <Modal title="Telefonga o‘rnatish" onClose={() => setHelp(false)}>
          <div className="install-steps">
            <div>
              <strong>iPhone (Safari)</strong>
              <ol>
                <li>Saytni Safari’da oching.</li>
                <li>Pastdagi «Ulashish» tugmasini bosing.</li>
                <li>«Bosh ekranga qo‘shish» ni tanlang.</li>
              </ol>
              <p className="muted small">Yoki yuqoridagi «O‘rnatish fayli» — belgini bir marta o‘rnatadi.</p>
            </div>
            <div>
              <strong>Android (Chrome)</strong>
              <ol>
                <li>Saytni Chrome’da oching.</li>
                <li>Yuqoridagi ⋮ menyuni bosing.</li>
                <li>«Ilovani o‘rnatish» yoki «Bosh ekranga qo‘shish» ni tanlang.</li>
              </ol>
              {apk && <p className="muted small">Yoki alohida ilova — yuqoridagi «Yuklab olish» (APK).</p>}
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

/* ---------------- News (real public announcements only) ---------------- */
function NewsSection() {
  const news = useQuery({ queryKey: ['public-news'], queryFn: () => api.get('/api/public/news?limit=6').then((r) => r.items), staleTime: 60_000 });
  const [open, setOpen] = useState(null);
  return (
    <section id="yangiliklar" className="section" aria-labelledby="news-title">
      <div className="section-head reveal">
        <span className="eyebrow">Maktab hayoti</span>
        <h2 id="news-title">Yangiliklar va e’lonlar</h2>
        <p className="muted">Maktab ma’muriyati saytda e’lon qilgan yangiliklar.</p>
      </div>
      <Async
        q={news}
        skeleton={
          <div className="news-grid">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} h={180} />
            ))}
          </div>
        }
      >
        {(items) =>
          items.length === 0 ? (
            <div className="card">
              <Empty icon={<Newspaper size={26} />} title="Hozircha yangiliklar yo‘q" text="Maktab ma’muriyati yangilik e’lon qilganda u shu yerda paydo bo‘ladi." />
            </div>
          ) : (
            <div className="news-grid">
              {items.map((n) => (
                <article key={n.id} className="news-card card-lift">
                  <span className="news-date">
                    <Megaphone size={14} aria-hidden /> {fmtDate(n.createdAt)}
                  </span>
                  <h3>{n.title}</h3>
                  <p className="news-excerpt">{n.body}</p>
                  <button type="button" className="btn btn-ghost btn-sm news-more" onClick={() => setOpen(n)}>
                    Batafsil o‘qish <ArrowRight size={15} aria-hidden />
                  </button>
                </article>
              ))}
            </div>
          )
        }
      </Async>
      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <span className="tiny muted">{fmtDate(open.createdAt)}</span>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{open.body}</p>
        </Modal>
      )}
    </section>
  );
}

/* ---------------- Security ---------------- */
function SecuritySection() {
  const items = [
    { icon: <LockKeyhole size={20} />, t: 'Himoyalangan parollar', d: 'Parollar scrypt bilan xeshlanadi; vaqtinchalik parol birinchi kirishda almashtiriladi.' },
    { icon: <ShieldCheck size={20} />, t: 'Rolga asoslangan ruxsat', d: 'Har bir so‘rov serverda tekshiriladi: ota-ona faqat o‘z farzandini ko‘radi.' },
    { icon: <Link2 size={20} />, t: 'Xavfsiz bog‘lash', d: 'Farzand va Telegram bir martalik, muddati cheklangan kodlar orqali ulanadi.' },
    { icon: <Sparkles size={20} />, t: 'AI va maxfiylik', d: 'AI kaliti faqat serverda. Kabinet ma’lumotlari faqat rozilik bilan va ismlarsiz yuboriladi.' },
  ];
  return (
    <section id="xavfsizlik" className="section" aria-labelledby="sec-title">
      <div className="section-head reveal">
        <span className="eyebrow">Xavfsizlik va maxfiylik</span>
        <h2 id="sec-title">Bolalar ma’lumoti — eng yuqori darajada himoyada</h2>
      </div>
      <div className="sec-grid">
        {items.map((s) => (
          <div key={s.t} className="card sec-card reveal">
            <span className="sec-icon" aria-hidden>
              {s.icon}
            </span>
            <h3>{s.t}</h3>
            <p className="muted small">{s.d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------------- Footer (real contact data from the admin panel) ---------------- */
function Footer({ info }) {
  const s = info?.school;
  const contacts = [];
  if (s?.address) contacts.push({ icon: <MapPin size={16} />, label: s.address });
  if (s?.phone) contacts.push({ icon: <PhoneIcon size={16} />, label: s.phone, href: `tel:${s.phone.replace(/[^+0-9]/g, '')}` });
  if (s?.email) contacts.push({ icon: <Mail size={16} />, label: s.email, href: `mailto:${s.email}` });
  if (s?.workingHours) contacts.push({ icon: <Clock3 size={16} />, label: s.workingHours });
  if (s?.website) contacts.push({ icon: <Globe size={16} />, label: s.website.replace(/^https?:\/\//, ''), href: s.website });
  if (s?.telegramChannel) contacts.push({ icon: <Send size={16} />, label: `@${s.telegramChannel.replace(/^https:\/\/t\.me\//, '')}`, href: s.telegramChannel });
  const bots = info
    ? [
        ['O‘quvchi boti', info.bots.student],
        ['Ota-ona boti', info.bots.parent],
        ['O‘qituvchi boti', info.bots.teacher],
      ].filter(([, u]) => u)
    : [];

  return (
    <footer id="aloqa" className="home-footer stage">
      <div className="stage-grid" aria-hidden />
      <div className="footer-inner">
        <div className="footer-brand">
          <Logo platform />
          <h2 id="footer-title" className="sr-only">
            Aloqa
          </h2>
          {s?.officialName && <p className="footer-official">{s.officialName}</p>}
          {s?.about && <p className="footer-about">{s.about}</p>}
          <span className="status-pill">Beta versiya</span>
        </div>
        <nav className="footer-col" aria-label="Sayt bo‘limlari">
          <strong>Platforma</strong>
          {NAV.slice(0, 4).map((n) => (
            <a key={n.href} href={n.href}>
              {n.label}
            </a>
          ))}
          <Link to="/login">Kabinetga kirish</Link>
        </nav>
        <nav className="footer-col" aria-label="Ma’lumot sahifalari">
          <strong>Ma’lumot</strong>
          {PAGES.map((p) => (
            <Link key={p.to} to={p.to}>
              {p.label}
            </Link>
          ))}
        </nav>
        <div className="footer-col">
          <strong>Aloqa</strong>
          {contacts.length === 0 ? (
            <span className="footer-muted">Aloqa ma’lumotlari tez orada qo‘shiladi.</span>
          ) : (
            contacts.map((c) =>
              c.href ? (
                <a key={c.label} href={c.href} className="footer-contact" {...(c.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  {c.icon} {c.label}
                </a>
              ) : (
                <span key={c.label} className="footer-contact">
                  {c.icon} {c.label}
                </span>
              ),
            )
          )}
        </div>
        {bots.length > 0 && (
          <div className="footer-col">
            <strong>Telegram botlar</strong>
            {bots.map(([label, username]) => (
              <a key={label} href={`https://t.me/${username}`} target="_blank" rel="noopener noreferrer" className="footer-contact">
                <Send size={16} /> {label} <ExternalLink size={13} aria-hidden />
              </a>
            ))}
          </div>
        )}
      </div>
      <div className="footer-bottom">
        <span>
          © {new Date().getFullYear()} {s?.name ?? '28-Global maktab'}. Barcha huquqlar himoyalangan.
        </span>
        <SiteCredit />
        <ThemeToggle />
      </div>
    </footer>
  );
}
