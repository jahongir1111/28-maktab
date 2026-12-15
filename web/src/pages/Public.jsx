import { useEffect, useState } from 'react';
import { CountryPicker, COUNTRY_BY_CODE, DEFAULT_COUNTRY, fullPhone, PhoneInput } from '../components/CountryPicker';
import { SiteCredit } from '../components/SiteCredit';
import { PublicOnline } from '../components/OnlineNow';
import { Link, NavLink, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Building2, CheckCircle2, Crown, Mail, MapPin, Phone, Send, XCircle } from 'lucide-react';
import { Logo } from '../components/Crest';
import { usePlatformBrand } from '../lib/brand';
import { Button, Field, ThemeToggle, errorText } from '../components/ui';
import { api } from '../lib/api';
import { fmtDate, fmtDateTime, fmtSom } from '../lib/format';
import { LanguageSwitcher } from '../lib/i18n';

const LINKS = [
  { to: '/about', label: 'Biz haqimizda' },
  { to: '/features', label: 'Imkoniyatlar' },
  { to: '/pricing', label: 'Narxlar' },
  { to: '/faq', label: 'Savollar' },
  { to: '/contact', label: 'Aloqa' },
];

/** Header, footer and page title shared by every public page. */
function PublicLayout({ title, description, children, noindex = false }) {
  const { name: siteName } = usePlatformBrand();
  useEffect(() => {
    document.title = `${title} — ${siteName}`;
    const meta = document.querySelector('meta[name="description"]');
    const prev = meta?.getAttribute('content');
    if (meta && description) meta.setAttribute('content', description);
    // Pages about one person (certificate verification) are never indexed by search engines.
    let robots = null;
    if (noindex) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      robots.content = 'noindex, nofollow';
      document.head.appendChild(robots);
    }
    return () => {
      document.title = `${siteName} — raqamli maktab`;
      if (meta && prev) meta.setAttribute('content', prev);
      robots?.remove();
    };
  }, [title, description, noindex, siteName]);
  return (
    <div className="public-page">
      <a className="skip-link" href="#public-main">
        Asosiy mazmunga o‘tish
      </a>
      <header className="public-nav">
        <Link to="/" aria-label="28-Global maktab bosh sahifa" className="home-brand">
          <Logo platform />
        </Link>
        <nav aria-label="Sayt bo‘limlari" className="public-links">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="row" style={{ gap: 8 }}>
          <LanguageSwitcher compact />
          <ThemeToggle compact />
          <Link to="/login" className="btn btn-primary btn-sm">
            Kirish
          </Link>
        </div>
      </header>
      <main id="public-main" className="public-main">
        <h1 className="public-title">{title}</h1>
        {children}
      </main>
      <footer className="public-footer">
        <nav aria-label="Huquqiy sahifalar" className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
          <Link to="/register">Ro‘yxatdan o‘tish</Link>
          <Link to="/apply">Maktabni ulash</Link>
          <Link to="/privacy">Maxfiylik siyosati</Link>
          <Link to="/terms">Foydalanish shartlari</Link>
          <Link to="/contact">Aloqa</Link>
        </nav>
        <span className="small muted">
          © {new Date().getFullYear()} {siteName} · Beta versiya
        </span>
        <PublicOnline />
        <SiteCredit />
      </footer>
    </div>
  );
}

const usePublicInfo = () => useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000 });

export function AboutPage() {
  const info = usePublicInfo();
  const s = info.data?.school;
  return (
    <PublicLayout title="Biz haqimizda" description="28-Global maktab — o‘quvchi, ota-ona, o‘qituvchi va ma’muriyat uchun yagona raqamli maktab platformasi.">
      <section className="glass-panel public-card stack">
        <h2>{s?.officialName ?? s?.name ?? '28-Global maktab'}</h2>
        {s?.about ? <p>{s.about}</p> : <p className="muted">Maktab haqida ma’lumot ma’muriyat tomonidan to‘ldiriladi.</p>}
        {s?.address && (
          <p className="row small" style={{ gap: 6 }}>
            <MapPin size={16} aria-hidden /> {s.address}
          </p>
        )}
      </section>
      <section className="public-grid">
        {[
          ['Yagona tizim', 'Sayt, mobil ilova va Telegram botlar bitta server va bitta bazadan ishlaydi: o‘qituvchi saytda qo‘ygan baho ilovada ham, botda ham ko‘rinadi.'],
          ['Har kim faqat o‘zinikini ko‘radi', 'Ota-ona faqat tasdiqlangan farzandini, o‘qituvchi faqat o‘ziga biriktirilgan sinflarni ko‘radi. Har bir so‘rov serverda tekshiriladi.'],
          ['Soxta ma’lumot yo‘q', 'Statistika va hisobotlar faqat haqiqatan kiritilgan baho, davomat va vazifalardan tuziladi.'],
          ['Ziyo — AI yordamchi', 'Mavzuni tushuntiradi, test savollari tayyorlaydi. Baho yoki davomatni o‘zi o‘zgartirmaydi.'],
        ].map(([t, d]) => (
          <article key={t} className="glass-panel public-card">
            <h3>{t}</h3>
            <p className="small">{d}</p>
          </article>
        ))}
      </section>
    </PublicLayout>
  );
}

export function FeaturesPage() {
  const rows = [
    [
      'O‘quvchi',
      ['Dars jadvali, baholar, davomat tarixi', 'Uy vazifalari va javob yuborish', 'Imtihon va testlar — server baholaydi', 'Elektron kutubxona, sertifikatlar', 'Ziyo AI bilan mavzuni tushunish'],
    ],
    [
      'Ota-ona',
      [
        'Farzandning baho, davomat va vazifalari',
        'Test natijalari va onlayn darslar',
        'Telegram va ilovada bildirishnomalar',
        'Rozilik bilan farzand joylashuvi (Premium)',
        'Bog‘lanish — kod yoki ariza orqali',
      ],
    ],
    [
      'O‘qituvchi',
      [
        'Sinf jurnali: davomat (erta ketdi ham) va baholar',
        'Chorak, semestr va yillik baholar, o‘zgarish sababi bilan',
        'Test tuzish, qo‘lda baholash',
        'Mavzular, PDF materiallar, kutubxona',
        'Onlayn dars havolasini e’lon qilish',
      ],
    ],
    [
      'Ma’muriyat',
      [
        'O‘quvchi, o‘qituvchi, ota-ona hisoblari',
        'Excel/CSV import: oldindan ko‘rish, xatolar, orqaga qaytarish',
        'Dars jadvali — o‘qituvchi va xona ziddiyati tekshiriladi',
        'Karta orqali to‘lovlarni tasdiqlash, tariflar',
        'Audit jurnali, monitoring, zaxira',
      ],
    ],
  ];
  return (
    <PublicLayout title="Imkoniyatlar" description="28-Global maktab imkoniyatlari: jurnal, davomat, baholar, testlar, kutubxona, Telegram botlar va mobil ilova.">
      <section className="public-grid">
        {rows.map(([role, items]) => (
          <article key={role} className="glass-panel public-card">
            <h2>{role}</h2>
            <ul className="check-list">
              {items.map((i) => (
                <li key={i}>
                  <CheckCircle2 size={16} aria-hidden /> {i}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </section>
      <p className="center">
        <Link className="btn btn-primary btn-lg" to="/login">
          Kabinetga kirish <ArrowRight size={18} aria-hidden />
        </Link>
      </p>
    </PublicLayout>
  );
}

export function PricingPage() {
  const q = useQuery({ queryKey: ['public-plans'], queryFn: () => api.get('/api/public/plans') });
  return (
    <PublicLayout title="Narxlar" description="28-Global maktab Premium: 1 oy 25 000 so‘m, 2 oy 45 000 so‘m, 1 yil 240 000 so‘m, 3 yil 600 000 so‘m.">
      <p className="muted center">Bitta Premium darajasi. Ma’muriyat va o‘qituvchilar uchun bepul. Narxlar maktab ma’muriyati tomonidan boshqariladi.</p>
      <div className="pricing-grid">
        {(q.data?.items ?? []).map((p) => (
          <article key={p.id} className="glass-panel public-card price-card">
            <Crown size={22} aria-hidden />
            <h2>{p.title}</h2>
            <strong className="price">{fmtSom(p.priceSom)}</strong>
            <span className="small muted">{p.months >= 12 ? `oyiga ≈ ${fmtSom(Math.round(p.priceSom / p.months))}` : `${p.months} oy`}</span>
            {p.features?.length ? (
              <ul className="check-list small">
                {p.features.map((f) => (
                  <li key={f}>
                    <CheckCircle2 size={14} aria-hidden /> {f}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
        {q.isPending && <p className="muted">Yuklanmoqda…</p>}
        {q.error && <p className="muted">{errorText(q.error)}</p>}
      </div>
      <section className="glass-panel public-card stack">
        <h2>Nima farq qiladi</h2>
        <ul className="check-list">
          <li>
            <CheckCircle2 size={16} aria-hidden /> Bepul: baho, davomat va vazifalar tarixi oxirgi 3 kun bo‘yicha ko‘rinadi.
          </li>
          <li>
            <CheckCircle2 size={16} aria-hidden /> Premium: tarix 3 oy, farzand joylashuvi (rozilik bilan), kengaytirilgan hisobotlar.
          </li>
          <li>
            <CheckCircle2 size={16} aria-hidden /> Yozuvlar Premium tugagani uchun o‘chirilmaydi — faqat ko‘rinish muddati o‘zgaradi.
          </li>
        </ul>
        <p className="small muted">
          Sotib olish: kabinetdagi «Premium» bo‘limidan @super_adminuz_bot ga o‘tasiz, tarifni tanlab karta orqali o‘tkazasiz va chekni botga yuborasiz.{' '}
          {q.data && !q.data.purchase?.cardPaymentsOn ? 'Hozircha karta orqali qabul qilish yoqilmagan. ' : ''}Premium faqat ma’muriyat chekni bank tushumi bilan solishtirib tasdiqlaganda ochiladi.
        </p>
      </section>
    </PublicLayout>
  );
}

const FAQ = [
  ['Hisobni qanday olaman?', 'Hisoblarni maktab ma’muriyati ochadi va login hamda vaqtinchalik parolni beradi. Birinchi kirishda o‘z parolingizni o‘rnatasiz.'],
  [
    'Ota-ona farzandini qanday ko‘radi?',
    'Maktab bergan bir martalik kod bilan yoki «Farzandni bog‘lash arizasi» orqali. Ariza faqat ma’muriyat tekshirib tasdiqlagandan keyin ishlaydi — ism bo‘yicha avtomatik bog‘lanmaydi.',
  ],
  ['Telegram botni qanday ulayman?', 'Kabinetdagi «Profil va Telegram» bo‘limida bir martalik kod oling va botga yuboring. Username yoki ism bo‘yicha bog‘lanmaydi.'],
  ['Ziyo AI javobi har doim to‘g‘rimi?', 'Yo‘q. AI xato qilishi mumkin — muhim ma’lumotni o‘qituvchidan aniqlang. Ziyo baho, davomat yoki boshqa rasmiy qarorlarni o‘zgartirmaydi.'],
  [
    'Farzandimning joylashuvini kim ko‘radi?',
    'Faqat siz — tasdiqlangan ota-ona, farzand rozi bo‘lsa va Premium faol bo‘lsa. O‘qituvchi, ma’muriyat va platforma egasi ko‘rmaydi. Eski joylashuvlar bir kunda o‘chiriladi.',
  ],
  [
    'Mobil ilova bormi?',
    'Ha — Expo’da yozilgan Android/iOS ilova (hozircha Expo Go orqali sinov). Sayt ham telefonda ishlaydi va uni ilova kabi o‘rnatish mumkin (PWA) — bu ikkisi boshqa-boshqa narsa.',
  ],
  ['Boshqa maktab ham ulana oladimi?', '«Maktabni ulash» sahifasidan ariza yuboring. Platforma egasi tekshiradi; har bir maktab uchun alohida ma’lumotlar bo‘limi hozir ishlab chiqilmoqda.'],
];

export function FaqPage() {
  return (
    <PublicLayout title="Ko‘p beriladigan savollar" description="28-Global maktab haqida savol-javoblar: hisob, ota-ona bog‘lash, Telegram, AI, joylashuv, mobil ilova.">
      <section className="glass-panel public-card faq">
        {FAQ.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </PublicLayout>
  );
}

export function ContactPage() {
  const info = usePublicInfo();
  const s = info.data?.school;
  const bots = info.data?.bots ?? {};
  return (
    <PublicLayout title="Aloqa" description="28-Global maktab bilan bog‘lanish: telefon, email, manzil va Telegram botlar.">
      <section className="glass-panel public-card stack">
        {!s?.phone && !s?.email && !s?.address && <p className="muted">Aloqa ma’lumotlari ma’muriyat tomonidan to‘ldiriladi.</p>}
        {s?.phone && (
          <a className="row" style={{ gap: 8 }} href={`tel:${s.phone.replace(/\s+/g, '')}`}>
            <Phone size={18} aria-hidden /> {s.phone}
          </a>
        )}
        {s?.email && (
          <a className="row" style={{ gap: 8 }} href={`mailto:${s.email}`}>
            <Mail size={18} aria-hidden /> {s.email}
          </a>
        )}
        {s?.address && (
          <span className="row" style={{ gap: 8 }}>
            <MapPin size={18} aria-hidden /> {s.address}
          </span>
        )}
        {s?.workingHours && <span className="small muted">Ish vaqti: {s.workingHours}</span>}
        {Object.entries(bots)
          .filter(([, u]) => u)
          .map(([role, u]) => (
            <a key={role} className="row" style={{ gap: 8 }} href={`https://t.me/${u}`} target="_blank" rel="noopener noreferrer">
              <Send size={18} aria-hidden /> @{u}
            </a>
          ))}
      </section>
    </PublicLayout>
  );
}

export function PrivacyPage() {
  return (
    <PublicLayout title="Maxfiylik siyosati" description="28-Global maktab qanday ma’lumot yig‘adi, qayerda saqlaydi va kim ko‘radi.">
      <article className="glass-panel public-card legal">
        <p className="small muted">Loyiha matni (beta). Maktab rahbariyati va yurist tomonidan tasdiqlanishi kerak.</p>
        <h2>Qanday ma’lumot saqlanadi</h2>
        <p>
          Maktab ochgan hisob (F.I.Sh., login, rol, sinf, ixtiyoriy telefon), ta’lim yozuvlari (baho, davomat, uy vazifasi va javoblar, test natijalari), yuklangan fayllar, bildirishnomalar va
          xavfsizlik jurnali (kim, qachon, qaysi amal). Parollar faqat xesh ko‘rinishida saqlanadi.
        </p>
        <h2>Kim ko‘radi</h2>
        <p>
          O‘quvchi — o‘z ma’lumotlarini; ota-ona — faqat tasdiqlangan farzandini; o‘qituvchi — o‘ziga biriktirilgan sinf va fanlarni; ma’muriyat — o‘z maktabini. Platforma egasi platformani
          boshqaradi, lekin maktabning ichki yozuvlari, yozishmalar va joylashuvni ko‘rmaydi. Har bir ruxsat serverda tekshiriladi.
        </p>
        <h2>Joylashuv</h2>
        <p>
          Faqat ota-ona so‘rasa, farzand rozi bo‘lsa va Premium faol bo‘lsa yig‘iladi; faqat o‘sha ota-onaga ko‘rinadi; eski nuqtalar bir kunda o‘chiriladi. Rozilikni istalgan vaqtda bekor qilish
          mumkin.
        </p>
        <h2>Ziyo AI</h2>
        <p>Savol matni javob olish uchun tanlangan AI provayderga (Anthropic, OpenAI, Google yoki Groq) yuboriladi. Kalitlar faqat serverda. Parol va boshqa maxfiy ma’lumotni AI’ga yozmang.</p>
        <h2>Saqlash muddati</h2>
        <p>
          Bepul foydalanuvchiga tarix 3 kun, Premium’da 3 oy ko‘rinadi; yozuvlar shu sabab bilan o‘chirilmaydi. Xavfsizlik, to‘lov va audit yozuvlari qonunda belgilangan muddat saqlanadi. Joylashuv —
          bir kun.
        </p>
        <h2>Biometrik ma’lumot</h2>
        <p>Platforma yuz yoki barmoq izi kabi biometrik ma’lumot yig‘maydi.</p>
        <h2 id="hisobni-ochirish">Hisobni va ma’lumotni o‘chirish</h2>
        <p>
          Hisobni maktab ochadi va o‘chiradi. O‘chirishni so‘rash uchun maktabingiz ma’muriyatiga murojaat qiling yoki <Link to="/contact">Aloqa</Link> sahifasi orqali yozing. Hech ishlatilmagan hisob
          butunlay o‘chiriladi. Ishlatilgan hisob (baho, davomat, to‘lov yozuvlari bor) faolsizlantiriladi: kirish darhol yopiladi, ta’lim yozuvlari esa maktab tarixida qonunda belgilangan muddat
          saqlanadi. Joylashuvni ulashish roziligini istalgan vaqtda bekor qilish mumkin; joylashuv nuqtalari bir kunda o‘chiriladi.
        </p>
        <h2>Murojaat</h2>
        <p>
          Ma’lumotingizni ko‘rish, tuzatish yoki savollar bo‘yicha maktab ma’muriyatiga murojaat qiling (<Link to="/contact">Aloqa</Link>).
        </p>
      </article>
    </PublicLayout>
  );
}

export function TermsPage() {
  return (
    <PublicLayout title="Foydalanish shartlari" description="28-Global maktab platformasidan foydalanish qoidalari.">
      <article className="glass-panel public-card legal">
        <p className="small muted">Loyiha matni (beta). Maktab rahbariyati va yurist tomonidan tasdiqlanishi kerak.</p>
        <h2>Hisob</h2>
        <p>Hisobni maktab beradi. Login va parolingizni boshqalarga bermang; birovning hisobidan foydalanmang. Shubha bo‘lsa, parolni almashtiring va ma’muriyatga xabar bering.</p>
        <h2>Joylashtiriladigan materiallar</h2>
        <p>Yuklangan fayl va xabarlar ta’lim maqsadida bo‘lishi, mualliflik huquqi va boshqalarning shaxsiy hayotini buzmasligi kerak. Ma’muriyat qoidaga zid materialni o‘chirishi mumkin.</p>
        <h2>Premium va to‘lov</h2>
        <p>Premium to‘lov tizimi tasdiqlagandan yoki ma’muriyat karta o‘tkazmasini haqiqiy tushum bo‘yicha tekshirgandan keyin ochiladi. Chek yuklash — to‘lov tasdig‘i emas.</p>
        <h2>AI</h2>
        <p>Ziyo javoblari ma’lumot uchun; xato bo‘lishi mumkin. Rasmiy baho va qarorlar faqat o‘qituvchi va ma’muriyat tomonidan qilinadi.</p>
        <h2>Xizmat</h2>
        <p>Platforma beta holatida. Texnik ishlar vaqtida qisqa uzilishlar bo‘lishi mumkin; ma’lumotlar har kuni zaxiralanadi.</p>
      </article>
    </PublicLayout>
  );
}

const REGIONS = [
  'Toshkent shahri',
  'Toshkent viloyati',
  'Andijon',
  'Buxoro',
  'Farg‘ona',
  'Jizzax',
  'Xorazm',
  'Namangan',
  'Navoiy',
  'Qashqadaryo',
  'Qoraqalpog‘iston Respublikasi',
  'Samarqand',
  'Sirdaryo',
  'Surxondaryo',
];

/** A school asks to join the platform; the platform owner reviews it (never automatic). */
/**
 * «Ro‘yxatdan o‘tish»: accounts of a school's students, teachers and parents are created by its
 * administration (nobody can sign up and attach themselves to someone else's child), so this page
 * says how to get one and leads to the real steps — signing in, linking a child, a school's application.
 */
export function RegisterPage() {
  return (
    <PublicLayout title="Ro‘yxatdan o‘tish" description="28-Global maktabda hisob olish: o‘quvchi, o‘qituvchi va ota-ona hisobini maktab yaratadi; maktab platformaga ariza bilan ulanadi.">
      <section className="glass-panel public-card">
        <h2>O‘quvchi, o‘qituvchi yoki ota-ona</h2>
        <p>
          Hisobni <strong>maktab ma’muriyati</strong> yaratadi — bu xavfsizlik uchun: hech kim o‘zi ro‘yxatdan o‘tib, boshqa birovning farzandi yoki sinfi ma’lumotini ko‘ra olmaydi. Maktabdan login va
          vaqtinchalik parolni oling; birinchi kirishda parolni o‘zingiz almashtirasiz.
        </p>
        <p>
          <Link to="/login" className="btn btn-primary">
            Kirish
          </Link>
        </p>
      </section>
      <section className="glass-panel public-card">
        <h2>Ota-ona: farzandni ulash</h2>
        <p>
          Kirganingizdan keyin «Farzandlarim» bo‘limida maktab bergan bog‘lash kodini kiriting yoki ariza yuboring — ma’muriyat tasdiqlagach farzandingizning baholari, davomati va vazifalari
          ko‘rinadi. Ism bo‘yicha avtomatik ulanmaydi.
        </p>
      </section>
      <section className="glass-panel public-card">
        <h2>Maktab: platformaga ulanish</h2>
        <p>Maktabingizni 28-Global maktabga ulamoqchi bo‘lsangiz, ariza yuboring. Ariza ko‘rib chiqiladi, siz bilan bog‘lanishadi; tasdiqlanmaguncha maktab ochilmaydi.</p>
        <p className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Link to="/apply" className="btn btn-primary">
            Maktabni ulash arizasi
          </Link>
          <Link to="/contact" className="btn">
            Aloqa
          </Link>
          <Link to="/faq" className="btn">
            Savollar
          </Link>
        </p>
      </section>
    </PublicLayout>
  );
}

export function ApplyPage() {
  const [form, setForm] = useState({
    schoolName: '',
    schoolNumber: '',
    countryCode: DEFAULT_COUNTRY,
    region: '',
    district: '',
    address: '',
    contactName: '',
    contactPhone: '',
    contactEmail: '',
    directorName: '',
    directorPhone: '',
    studentsCount: '',
    teachersCount: '',
    message: '',
    website: '',
  });
  const set = (p) => setForm((f) => ({ ...f, ...p }));
  const uz = form.countryCode === 'UZ';
  const send = useMutation({
    mutationFn: () =>
      api.post('/api/public/school-applications', {
        ...form,
        schoolNumber: form.schoolNumber || null,
        // The country from the list: its code (the server stores its name and checks the phones by its calling code).
        countryCode: form.countryCode,
        country: COUNTRY_BY_CODE.get(form.countryCode)?.uz ?? null,
        contactPhone: fullPhone(form.countryCode, form.contactPhone),
        directorPhone: fullPhone(form.countryCode, form.directorPhone) || null,
        district: form.district || null,
        address: form.address || null,
        contactEmail: form.contactEmail || null,
        directorName: form.directorName || null,
        studentsCount: form.studentsCount ? Number(form.studentsCount) : null,
        teachersCount: form.teachersCount ? Number(form.teachersCount) : null,
        message: form.message || null,
        website: form.website || undefined,
      }),
  });
  const track = send.data ? `${window.location.origin}/ariza/${send.data.trackToken}` : '';
  return (
    <PublicLayout title="Maktabni ulash" description="Maktabingizni 28-Global Maktab platformasiga ulash uchun ariza.">
      {send.isSuccess ? (
        <section className="glass-panel public-card stack center" role="status" data-testid="apply-done">
          <CheckCircle2 size={36} aria-hidden />
          <h2>Ariza №{send.data.number} qabul qilindi</h2>
          <p>Platforma egasi arizani ko‘rib chiqadi. Holatini, savollarni va javobni shu havoladan kuzatasiz — uni saqlab qo‘ying (faqat hozir ko‘rsatiladi):</p>
          <a className="track-link" href={track} data-testid="apply-track-link">
            {track}
          </a>
          <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Button onClick={() => navigator.clipboard?.writeText(track)}>Havoladan nusxa olish</Button>
            <Link className="btn" to={`/ariza/${send.data.trackToken}`}>
              Holatni ko‘rish
            </Link>
          </div>
        </section>
      ) : (
        <form
          className="glass-panel public-card stack"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <p className="small muted">
            <Building2 size={14} aria-hidden /> Har bir maktab platformada alohida bo‘lim (o‘z direktori, o‘qituvchilari, o‘quvchilari va sozlamalari) oladi. Ariza tasdiqlangach, direktorga bir
            martalik ro‘yxatdan o‘tish havolasi beriladi.
          </p>
          <div className="form-grid cols-2">
            <Field label="Maktabning to‘liq nomi" htmlFor="ap-name">
              <input id="ap-name" className="input" required minLength={3} maxLength={200} value={form.schoolName} onChange={(e) => set({ schoolName: e.target.value })} />
            </Field>
            <Field label="Maktab raqami" htmlFor="ap-number">
              <input id="ap-number" className="input" maxLength={20} value={form.schoolNumber} onChange={(e) => set({ schoolNumber: e.target.value })} placeholder="28" />
            </Field>
            <Field label="Davlat" htmlFor="ap-country">
              <CountryPicker
                id="ap-country"
                value={form.countryCode}
                // Another country: its own regions (typed), not Uzbekistan's list.
                onChange={(code) => set({ countryCode: code, region: code === form.countryCode ? form.region : '' })}
              />
            </Field>
            {uz ? (
              <Field label="Viloyat" htmlFor="ap-region">
                <select id="ap-region" className="select" required value={form.region} onChange={(e) => set({ region: e.target.value })}>
                  <option value="">Tanlang</option>
                  {REGIONS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label="Viloyat / shtat / hudud" htmlFor="ap-region">
                <input id="ap-region" className="input" required minLength={2} maxLength={100} value={form.region} onChange={(e) => set({ region: e.target.value })} />
              </Field>
            )}
            <Field label="Tuman / shahar" htmlFor="ap-district">
              <input id="ap-district" className="input" maxLength={120} value={form.district} onChange={(e) => set({ district: e.target.value })} />
            </Field>
            <Field label="Manzil" htmlFor="ap-address">
              <input id="ap-address" className="input" maxLength={300} value={form.address} onChange={(e) => set({ address: e.target.value })} />
            </Field>
            <Field label="Maktab telefoni / mas’ul telefoni" htmlFor="ap-phone">
              <PhoneInput id="ap-phone" required country={form.countryCode} value={form.contactPhone} onChange={(v) => set({ contactPhone: v })} testId="apply-phone" />
            </Field>
            <Field label="Elektron pochta (ixtiyoriy)" htmlFor="ap-email">
              <input id="ap-email" className="input" type="email" maxLength={160} value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
            </Field>
            <Field label="Arizani to‘ldiruvchi (F.I.Sh.)" htmlFor="ap-contact">
              <input id="ap-contact" className="input" required minLength={3} maxLength={120} value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} />
            </Field>
            <Field label="Direktorning F.I.Sh." htmlFor="ap-director">
              <input id="ap-director" className="input" maxLength={120} value={form.directorName} onChange={(e) => set({ directorName: e.target.value })} />
            </Field>
            <Field label="Direktor telefon raqami" htmlFor="ap-dphone">
              <PhoneInput id="ap-dphone" country={form.countryCode} value={form.directorPhone} onChange={(v) => set({ directorPhone: v })} />
            </Field>
            <Field label="O‘quvchilar soni (taxminan)" htmlFor="ap-count">
              <input id="ap-count" className="input" type="number" min={1} max={20000} value={form.studentsCount} onChange={(e) => set({ studentsCount: e.target.value })} />
            </Field>
            <Field label="O‘qituvchilar soni" htmlFor="ap-tcount">
              <input id="ap-tcount" className="input" type="number" min={1} max={2000} value={form.teachersCount} onChange={(e) => set({ teachersCount: e.target.value })} />
            </Field>
          </div>
          <Field label="Maktab haqida qisqacha (ixtiyoriy)" htmlFor="ap-msg">
            <textarea id="ap-msg" className="input" rows={3} maxLength={1000} value={form.message} onChange={(e) => set({ message: e.target.value })} />
          </Field>
          {/* Bots fill every field; people never see this one. */}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp-field" aria-hidden value={form.website} onChange={(e) => set({ website: e.target.value })} />
          {send.error && (
            <div className="alert alert-error" role="alert">
              {errorText(send.error)}
            </div>
          )}
          <div>
            <Button type="submit" variant="primary" loading={send.isPending} icon={<Send size={16} />}>
              Ariza yuborish
            </Button>
          </div>
        </form>
      )}
    </PublicLayout>
  );
}

const TRACK_STEPS = [
  ['pending', 'Ariza qabul qilindi'],
  ['under_review', 'Ko‘rib chiqilmoqda'],
  ['approved', 'Tasdiqlandi — maktab yaratildi'],
];

/** The applicant's tracking page (/ariza/<token>): the state, the owner's question and the answer to it. */
export function ApplicationTrackPage() {
  const { token } = useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['track', token],
    queryFn: () => api.get(`/api/public/applications/track/${encodeURIComponent(token ?? '')}`).then((r) => r.item),
    retry: false,
    refetchInterval: 60_000,
  });
  const [reply, setReply] = useState('');
  const send = useMutation({
    mutationFn: () => api.post(`/api/public/applications/track/${encodeURIComponent(token ?? '')}/reply`, { reply: reply.trim() }),
    onSuccess: (r) => {
      qc.setQueryData(['track', token], r.item);
      setReply('');
    },
  });
  const a = q.data;
  const reached = (k) => {
    if (!a) return false;
    const order = ['pending', 'under_review', 'approved'];
    const at = a.status === 'needs_info' ? 1 : a.status === 'rejected' ? 1 : order.indexOf(a.status);
    return order.indexOf(k) <= at;
  };
  return (
    <PublicLayout title="Ariza holati" description="Maktab arizasining holati." noindex>
      <section className="glass-panel public-card stack" aria-live="polite" data-testid="track-page">
        {q.isPending && <p className="muted">Yuklanmoqda…</p>}
        {q.error && (
          <>
            <h2 className="row" style={{ gap: 8 }}>
              <XCircle size={22} aria-hidden /> Ariza topilmadi
            </h2>
            <p className="muted">Havolani to‘liq ochganingizni tekshiring.</p>
          </>
        )}
        {a && (
          <>
            <span className="tiny muted">Ariza №{a.number}</span>
            <h2>{a.schoolName}</h2>
            <p className="small muted">{a.region}</p>
            <p>
              Holat: <strong data-testid="track-status">{a.statusLabel}</strong>
            </p>
            <ol className="track-steps" aria-label="Ariza bosqichlari">
              {TRACK_STEPS.map(([k, label], i) => (
                <li key={k} data-state={reached(k) ? 'done' : 'wait'}>
                  <span>{reached(k) ? '✓' : i + 1}</span>
                  <div>{label}</div>
                </li>
              ))}
            </ol>
            {a.status === 'needs_info' && (
              <div className="alert alert-gold stack" style={{ gap: 8 }} data-testid="track-question">
                <strong>Platforma ma’muriyati qo‘shimcha ma’lumot so‘radi:</strong>
                <p style={{ margin: 0 }}>{a.infoRequest}</p>
                <form
                  className="stack"
                  style={{ gap: 6 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    send.mutate();
                  }}
                >
                  <textarea className="input" rows={3} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Javobingiz" data-testid="track-reply" />
                  {send.error && <div className="alert alert-error small">{errorText(send.error)}</div>}
                  <div>
                    <Button type="submit" variant="primary" icon={<Send size={16} />} loading={send.isPending} disabled={reply.trim().length < 5} data-testid="track-send">
                      Javob yuborish
                    </Button>
                  </div>
                </form>
              </div>
            )}
            {a.infoReply && a.status !== 'needs_info' && (
              <p className="small">
                <strong>Siz yuborgan javob:</strong> {a.infoReply}
              </p>
            )}
            {a.status === 'rejected' && a.decisionNote && (
              <div className="alert alert-error small">
                <strong>Rad etish sababi:</strong> {a.decisionNote}
              </div>
            )}
            {a.status === 'approved' && (
              <div className="alert alert-info stack" style={{ gap: 6 }}>
                <span>Maktabingiz platformada yaratildi.{a.decisionNote ? ` ${a.decisionNote}` : ''}</span>
                {a.invite ? (
                  <>
                    <span>
                      Direktor ({a.invite.fullName}) uchun bir martalik ro‘yxatdan o‘tish havolasi ({new Date(a.invite.expiresAt).toLocaleDateString('uz-UZ')} gacha):
                    </span>
                    <Link className="btn btn-primary" to={a.invite.url} data-testid="track-invite">
                      Direktor hisobini ochish
                    </Link>
                  </>
                ) : (
                  <span>Direktor uchun ro‘yxatdan o‘tish havolasini platforma ma’muriyati yuboradi.</span>
                )}
              </div>
            )}
            <p className="tiny muted">Yangilangan: {new Date(a.updatedAt).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}</p>
          </>
        )}
      </section>
    </PublicLayout>
  );
}

/** The director's one-time invite (/taklif/<token>): choose a login and password — the account is ready at once. */
export function InviteAcceptPage() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ['invite', token], queryFn: () => api.get(`/api/public/invites/${encodeURIComponent(token ?? '')}`).then((r) => r.item), retry: false });
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const accept = useMutation({ mutationFn: () => api.post(`/api/public/invites/${encodeURIComponent(token ?? '')}/accept`, { login: login.trim().toLowerCase() || null, password }) });
  const inv = q.data;
  const mismatch = again.length > 0 && again !== password;
  return (
    <PublicLayout title="Direktor taklifi" description="Maktab direktori hisobini ochish." noindex>
      <section className="glass-panel public-card stack" data-testid="invite-page">
        {q.isPending && <p className="muted">Yuklanmoqda…</p>}
        {q.error && (
          <>
            <h2 className="row" style={{ gap: 8 }}>
              <XCircle size={22} aria-hidden /> Taklif topilmadi
            </h2>
            <p className="muted">Havolani to‘liq ochganingizni tekshiring yoki platforma ma’muriyatidan yangisini so‘rang.</p>
          </>
        )}
        {accept.isSuccess ? (
          <div className="stack center" role="status" data-testid="invite-done">
            <CheckCircle2 size={36} aria-hidden />
            <h2>Hisobingiz tayyor</h2>
            <p>
              «{accept.data.schoolName}» — login: <code>{accept.data.login}</code>
            </p>
            <Link className="btn btn-primary" to="/login" state={{ login: accept.data.login }}>
              Kirish
            </Link>
          </div>
        ) : (
          inv && (
            <>
              <span className="tiny muted">Maktab kodi: {inv.schoolCode}</span>
              <h2>{inv.schoolName}</h2>
              <p>
                {inv.fullName}, sizni maktabingizning {inv.director ? 'direktori' : 'ma’muriyat vakili'} sifatida 28-Global Maktab platformasiga taklif qilishdi.
              </p>
              {inv.state !== 'open' ? (
                <div className="alert alert-gold" data-testid="invite-state">
                  {inv.stateLabel}
                </div>
              ) : (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!mismatch) accept.mutate();
                  }}
                >
                  <Field label="Login (ixtiyoriy)" hint="Lotin harf, raqam, «.», «_» yoki «-»; bo‘sh qolsa, ismingizdan tuziladi." htmlFor="inv-login">
                    <input id="inv-login" className="input" autoComplete="username" maxLength={40} value={login} onChange={(e) => setLogin(e.target.value)} data-testid="invite-login" />
                  </Field>
                  <Field label="Parol" hint="Kamida 8 belgi, harf va raqam bilan." htmlFor="inv-pass">
                    <input
                      id="inv-pass"
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      data-testid="invite-password"
                    />
                  </Field>
                  <Field label="Parolni takrorlang" error={mismatch ? 'Parollar mos emas' : undefined} htmlFor="inv-pass2">
                    <input
                      id="inv-pass2"
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      required
                      maxLength={128}
                      value={again}
                      onChange={(e) => setAgain(e.target.value)}
                      data-testid="invite-password2"
                    />
                  </Field>
                  {accept.error && (
                    <div className="alert alert-error" role="alert">
                      {errorText(accept.error)}
                    </div>
                  )}
                  <div>
                    <Button type="submit" variant="primary" loading={accept.isPending} disabled={!password || mismatch} data-testid="invite-accept">
                      Hisobni ochish
                    </Button>
                  </div>
                  <p className="tiny muted">Havola bir martalik: hisob ochilgach, keyingi safar login va parolingiz bilan kirasiz.</p>
                </form>
              )}
            </>
          )
        )}
      </section>
    </PublicLayout>
  );
}

/** Certificate verification (QR): what the school confirmed, or a plain «not found». */
export function VerifyPage() {
  const { code } = useParams();
  const q = useQuery({ queryKey: ['verify', code], queryFn: () => api.get(`/api/public/certificates/${encodeURIComponent(code ?? '')}`), retry: false });
  const c = q.data?.certificate;
  return (
    <PublicLayout title="Sertifikatni tekshirish" description="28-Global maktab tasdiqlagan sertifikatni tekshirish." noindex>
      <section className="glass-panel public-card stack verify-card" aria-live="polite">
        {q.isPending && <p className="muted">Tekshirilmoqda…</p>}
        {q.error && (
          <>
            <h2 className="row" style={{ gap: 8 }}>
              <XCircle size={22} aria-hidden /> Topilmadi
            </h2>
            <p className="muted">Bunday sertifikat yo‘q yoki egasi ulashishni to‘xtatgan. Havolani to‘liq ochganingizni tekshiring.</p>
          </>
        )}
        {c && (
          <>
            <span className="badge badge-green verify-badge">
              <CheckCircle2 size={16} aria-hidden /> {q.data.school} tomonidan tasdiqlangan
            </span>
            <h2>{c.title}</h2>
            <dl className="dl-grid">
              <dt>Raqami</dt>
              <dd>№{c.number}</dd>
              <dt>Egasi</dt>
              <dd>{c.holder}</dd>
              {c.issuer ? (
                <>
                  <dt>Bergan tashkilot</dt>
                  <dd>{c.issuer}</dd>
                </>
              ) : null}
              {c.issuedOn ? (
                <>
                  <dt>Berilgan sana</dt>
                  <dd>{fmtDate(c.issuedOn)}</dd>
                </>
              ) : null}
              {c.verifiedAt ? (
                <>
                  <dt>Maktab tasdiqlagan</dt>
                  <dd>{fmtDateTime(c.verifiedAt)}</dd>
                </>
              ) : null}
            </dl>
          </>
        )}
      </section>
    </PublicLayout>
  );
}
