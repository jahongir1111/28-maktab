import { lazy, Suspense, useEffect, useState } from 'react';
import { useReportLink } from './SiteCredit';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardList,
  Cpu,
  CreditCard,
  Crown,
  FileQuestion,
  FileUp,
  Gift,
  GraduationCap,
  Headset,
  History,
  Home as HomeIcon,
  Languages,
  LayoutGrid,
  Library,
  LifeBuoy,
  Link2,
  LogIn,
  LogOut,
  MapPinned,
  Megaphone,
  Menu,
  MessageCircle,
  NotebookPen,
  Palette,
  Radio,
  School,
  ShieldAlert,
  Sparkles,
  Star,
  Tv,
  UserCircle2,
  Users,
  UsersRound,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { Logo } from './Crest';
import { LocationBanner } from './Location';
import { OnlinePill } from './OnlineNow';
import { Mascot } from './Mascot';
import { Button, ListSkeleton, ThemeToggle, errorText } from './ui';
import { useToast } from '../lib/toast';
import { useLiveEvents, useOnline } from '../lib/live';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { initials, ROLE_LABEL } from '../lib/format';
import { LanguageSwitcher, useI18n } from '../lib/i18n';

import AdminDashboard from '../pages/admin/Dashboard';
import AdminUsers from '../pages/admin/Users';
import AdminClasses from '../pages/admin/Classes';
import AdminCurriculum from '../pages/admin/Curriculum';
import AdminSchedule from '../pages/admin/Schedule';
import AdminAudit from '../pages/admin/Audit';
import TeacherDashboard from '../pages/teacher/Dashboard';
import TeacherJournal from '../pages/teacher/Journal';
import TeacherHomework from '../pages/teacher/Homework';
import TeacherSchedule from '../pages/teacher/Schedule';
import StudentHome, { StudentSection } from '../pages/student/StudentPages';
import ParentHome from '../pages/parent/ParentHome';
import ParentChild from '../pages/parent/ParentChild';
import Announcements from '../pages/Announcements';
import Notifications from '../pages/Notifications';
import Profile from '../pages/Profile';
import AdminSchool from '../pages/admin/School';
import AdminImport from '../pages/admin/Import';
import AdminCertificates from '../pages/admin/Certificates';
import AdminReports from '../pages/admin/Reports';
import AdminAiSettings, { SchoolAiRules } from '../pages/admin/AiSettings';
import AdminPayments from '../pages/admin/Payments';
import PremiumManage from '../pages/admin/PremiumManage';
import AdminMonitoring from '../pages/admin/Monitoring';
import Premium from '../pages/Premium';
import TeacherReview from '../pages/teacher/Review';
import TeacherReports from '../pages/teacher/Reports';
import TeacherZoneExits from '../pages/teacher/ZoneExits';
import { StudentHomeworkPage } from '../pages/student/StudentPages';
import { TopicsBrowser } from './Topics';
import { CertificateList } from './Certificates';
import { PageHeader } from './ui';
import { AttemptResult, ExamResults, ExamTake, StudentExamPage, StudentExams, TeacherExams } from '../pages/Exams';
import LibraryPage from '../pages/Library';
import LessonsPage, { LessonPage } from '../pages/Lessons';
import MeetingsPage, { MeetingPage } from '../pages/Meetings';
import BroadcastsPage, { BroadcastBanner, BroadcastPage } from '../pages/Broadcasts';
import { AdminLinkRequests, AdminPaymentRequests } from '../pages/Requests';
// The owner's pages are downloaded only by the owner: school users never load them.
const platformPage = (name) => lazy(() => import('../pages/platform/Platform').then((m) => ({ default: m[name] })));
const PlatformApplications = platformPage('PlatformApplications');
const PlatformBrandPage = platformPage('PlatformBrandPage');
const PlatformHealth = platformPage('PlatformHealth');
const PlatformSchools = platformPage('PlatformSchools');
const PlatformSecurity = platformPage('PlatformSecurity');
const CommandPalette = lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })));
const NotificationsPopover = lazy(() => import('./CommandPalette').then((m) => ({ default: m.NotificationsPopover })));
import { useBrand } from '../lib/brand';
const PlatformSignIns = lazy(() => import('../pages/platform/SignIns').then((m) => ({ default: m.PlatformSignIns })));
const PlatformAi = lazy(() => import('../pages/platform/PlatformAi').then((m) => ({ default: m.PlatformAi })));
// «Eng katta administrator bilan aloqa» (any school role) and the owner's Global Support Center: downloaded when opened.
const Support = lazy(() => import('../pages/Support').then((m) => ({ default: m.Support })));
const SupportCenter = lazy(() => import('../pages/platform/SupportCenter').then((m) => ({ default: m.SupportCenter })));
const ControlCenter = lazy(() => import('../pages/platform/ControlCenter').then((m) => ({ default: m.ControlCenter })));
const SchoolDetail = lazy(() => import('../pages/platform/SchoolDetail').then((m) => ({ default: m.SchoolDetail })));
const PlatformTranslations = lazy(() => import('../pages/platform/Translations').then((m) => ({ default: m.PlatformTranslations })));

// The assistant (chat UI + Markdown renderer) is only downloaded when opened.
const Assistant = lazy(() => import('../pages/Assistant'));
const Chat = lazy(() => import('../pages/Chat'));
const ChatReports = lazy(() => import('../pages/ChatReports'));

const AI_ITEM = { to: '/app/assistant', key: 'nav.ai', icon: <Sparkles size={20} />, ai: true };

/** Menu per role; labels come from the translation dictionary (lib/i18n.jsx). */
const NAV = {
  admin: [
    { to: '/app', key: 'nav.dashboard', icon: <LayoutGrid size={20} />, primary: true },
    { to: '/app/users', key: 'nav.users', icon: <Users size={20} />, primary: true },
    { to: '/app/import', key: 'nav.import', icon: <FileUp size={20} />, primary: true },
    { to: '/app/classes', key: 'nav.classes', icon: <School size={20} /> },
    { to: '/app/curriculum', key: 'nav.curriculum', icon: <BookOpen size={20} /> },
    { to: '/app/topics', key: 'nav.topics', icon: <BookMarked size={20} /> },
    { to: '/app/schedule', key: 'nav.schedule', icon: <CalendarDays size={20} />, primary: true },
    { to: '/app/exams', key: 'nav.exams', icon: <FileQuestion size={20} /> },
    { to: '/app/library', key: 'nav.library', icon: <Library size={20} /> },
    { to: '/app/lessons', key: 'nav.lessons', icon: <Video size={20} /> },
    { to: '/app/live', key: 'nav.live', icon: <Radio size={20} /> },
    { to: '/app/broadcasts', key: 'nav.broadcasts', icon: <Tv size={20} /> },
    { to: '/app/meetings', key: 'nav.meetings', icon: <UsersRound size={20} /> },
    { to: '/app/certificates', key: 'nav.certificates', icon: <Award size={20} /> },
    { to: '/app/reports', key: 'nav.reports', icon: <BarChart3 size={20} /> },
    { to: '/app/announcements', key: 'nav.announcements', icon: <Megaphone size={20} /> },
    { to: '/app/chat', key: 'nav.chat', icon: <MessageCircle size={20} />, chat: true },
    { to: '/app/chat-reports', key: 'nav.chatReports', icon: <ShieldAlert size={20} /> },
    { to: '/app/link-requests', key: 'nav.linkRequests', icon: <Link2 size={20} /> },
    { to: '/app/school', key: 'nav.school', icon: <Building2 size={20} /> },
    { to: '/app/ai-settings', key: 'nav.aiRules', icon: <Cpu size={20} /> },
    { to: '/app/audit', key: 'nav.audit', icon: <History size={20} /> },
    { to: '/app/monitoring', key: 'nav.monitoring', icon: <Activity size={20} /> },
    { to: '/app/support', key: 'nav.support', icon: <LifeBuoy size={20} />, support: true },
    AI_ITEM,
  ],
  teacher: [
    { to: '/app', key: 'nav.home', icon: <HomeIcon size={20} />, primary: true },
    { to: '/app/journal', key: 'nav.journal', icon: <ClipboardList size={20} />, primary: true },
    { to: '/app/homework', key: 'nav.homework', icon: <NotebookPen size={20} />, primary: true },
    { to: '/app/schedule', key: 'nav.schedule', icon: <CalendarDays size={20} />, primary: true },
    { to: '/app/exams', key: 'nav.exams', icon: <FileQuestion size={20} /> },
    { to: '/app/lessons', key: 'nav.lessons', icon: <Video size={20} /> },
    { to: '/app/live', key: 'nav.live', icon: <Radio size={20} /> },
    { to: '/app/broadcasts', key: 'nav.broadcasts', icon: <Tv size={20} /> },
    { to: '/app/meetings', key: 'nav.meetings', icon: <UsersRound size={20} /> },
    { to: '/app/zone-exits', key: 'nav.zoneExits', icon: <MapPinned size={20} /> },
    { to: '/app/chat', key: 'nav.chat', icon: <MessageCircle size={20} />, chat: true },
    { to: '/app/topics', key: 'nav.topics', icon: <BookMarked size={20} /> },
    { to: '/app/library', key: 'nav.library', icon: <Library size={20} /> },
    { to: '/app/reports', key: 'nav.reports', icon: <BarChart3 size={20} /> },
    { to: '/app/certificates', key: 'nav.myCertificates', icon: <Award size={20} /> },
    { to: '/app/announcements', key: 'nav.announcements', icon: <Megaphone size={20} /> },
    { to: '/app/support', key: 'nav.support', icon: <LifeBuoy size={20} />, support: true },
    AI_ITEM,
  ],
  student: [
    { to: '/app', key: 'nav.home', icon: <HomeIcon size={20} />, primary: true },
    { to: '/app/schedule', key: 'nav.schedule', icon: <CalendarDays size={20} />, primary: true },
    { to: '/app/homework', key: 'nav.homework', icon: <NotebookPen size={20} />, primary: true },
    { to: '/app/grades', key: 'nav.grades', icon: <Star size={20} />, primary: true },
    { to: '/app/chat', key: 'nav.chat', icon: <MessageCircle size={20} />, chat: true },
    { to: '/app/exams', key: 'nav.exams', icon: <FileQuestion size={20} /> },
    { to: '/app/attendance', key: 'nav.attendance', icon: <ClipboardList size={20} /> },
    { to: '/app/lessons', key: 'nav.lessons', icon: <Video size={20} /> },
    { to: '/app/live', key: 'nav.live', icon: <Radio size={20} /> },
    { to: '/app/broadcasts', key: 'nav.broadcasts', icon: <Tv size={20} /> },
    { to: '/app/library', key: 'nav.library', icon: <Library size={20} /> },
    { to: '/app/topics', key: 'nav.topics', icon: <BookMarked size={20} /> },
    { to: '/app/certificates', key: 'nav.certificates', icon: <Award size={20} /> },
    { to: '/app/announcements', key: 'nav.announcements', icon: <Megaphone size={20} /> },
    { to: '/app/premium', key: 'nav.premium', icon: <Crown size={20} /> },
    { to: '/app/support', key: 'nav.support', icon: <LifeBuoy size={20} />, support: true },
    AI_ITEM,
  ],
  parent: [
    { to: '/app', key: 'nav.children', icon: <GraduationCap size={20} />, primary: true },
    { to: '/app/announcements', key: 'nav.announcements', icon: <Megaphone size={20} />, primary: true },
    { to: '/app/premium', key: 'nav.premium', icon: <Crown size={20} />, primary: true },
    { to: '/app/meetings', key: 'nav.meetings', icon: <UsersRound size={20} />, primary: true },
    { to: '/app/chat', key: 'nav.chat', icon: <MessageCircle size={20} />, chat: true },
    { to: '/app/lessons', key: 'nav.lessons', icon: <Video size={20} /> },
    { to: '/app/broadcasts', key: 'nav.broadcasts', icon: <Tv size={20} /> },
    { to: '/app/library', key: 'nav.library', icon: <Library size={20} /> },
    { to: '/app/support', key: 'nav.support', icon: <LifeBuoy size={20} />, support: true },
    AI_ITEM,
  ],
  super_admin: [
    { to: '/app', key: 'nav.platform', icon: <LayoutGrid size={20} />, primary: true },
    { to: '/app/schools', key: 'nav.schools', icon: <School size={20} />, primary: true },
    { to: '/app/applications', key: 'nav.applications', icon: <Building2 size={20} />, primary: true },
    { to: '/app/sign-ins', key: 'nav.signIns', icon: <LogIn size={20} /> },
    { to: '/app/platform-brand', key: 'nav.platformBrand', icon: <Palette size={20} /> },
    { to: '/app/platform-ai', key: 'nav.platformAi', icon: <Sparkles size={20} />, primary: true },
    { to: '/app/support-center', key: 'nav.supportCenter', icon: <Headset size={20} />, support: true },
    { to: '/app/payment-requests', key: 'nav.paymentRequests', icon: <CreditCard size={20} /> },
    { to: '/app/premium-manage', key: 'nav.premiumManage', icon: <Gift size={20} /> },
    { to: '/app/payments', key: 'nav.payments', icon: <Crown size={20} /> },
    { to: '/app/ai-providers', key: 'nav.aiProviders', icon: <Cpu size={20} /> },
    { to: '/app/health', key: 'nav.health', icon: <Activity size={20} />, primary: true },
    { to: '/app/security', key: 'nav.security', icon: <ShieldAlert size={20} /> },
    { to: '/app/chat-moderation', key: 'nav.chatModeration', icon: <MessageCircle size={20} /> },
    { to: '/app/translations', key: 'nav.translations', icon: <Languages size={20} /> },
  ],
};

function TopicsPage({ eyebrow }) {
  return (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title="Mavzular va materiallar"
        subtitle="Fan va sinf bo‘yicha tematik reja. Mavzuga PDF material yuklang — u shu mavzudagi vazifalar bilan birga o‘quvchilarga ko‘rinadi."
      />
      <div className="enter enter-1">
        <TopicsBrowser />
      </div>
    </>
  );
}

function OwnCertificates() {
  return (
    <>
      <PageHeader eyebrow="Shaxsiy" title="Sertifikatlarim" subtitle="Malaka oshirish, diplom va boshqa sertifikatlaringiz. Ma’muriyat tekshirgach tasdiqlanadi." />
      <div className="enter enter-1">
        <CertificateList />
      </div>
    </>
  );
}

/** The bell in the top bar: a link to the notifications page with the unread count. */
function BellLink({ unread }) {
  return (
    <NavLink to="/app/notifications" className="btn btn-ghost btn-icon bell" aria-label={`Bildirishnomalar${unread ? `: ${unread} ta o‘qilmagan` : ''}`}>
      <Bell size={20} />
      {unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
    </NavLink>
  );
}

/** Roles with chat (services/chat.ts): pupils and the platform owner have none. */
const CHAT_ROLES = new Set(['admin', 'teacher', 'parent', 'student']);

function RoleRoutes({ role }) {
  const chat = (
    <Suspense fallback={<ListSkeleton rows={4} />}>
      <Chat />
    </Suspense>
  );
  const common = (
    <>
      {CHAT_ROLES.has(role) && (
        <>
          <Route path="chat" element={chat} />
          <Route path="chat/:id" element={chat} />
        </>
      )}
      <Route
        path="support"
        element={
          <Suspense fallback={<ListSkeleton rows={4} />}>
            <Support />
          </Suspense>
        }
      />
      <Route path="announcements" element={<Announcements />} />
      <Route path="broadcasts" element={<BroadcastsPage />} />
      <Route path="broadcasts/:id" element={<BroadcastPage />} />
      <Route path="notifications" element={<Notifications />} />
      <Route path="profile" element={<Profile />} />
      <Route
        path="assistant"
        element={
          <Suspense fallback={<ListSkeleton rows={3} />}>
            <Assistant />
          </Suspense>
        }
      />
      <Route path="*" element={<Navigate to="/app" replace />} />
    </>
  );
  if (role === 'admin')
    return (
      <Routes>
        <Route index element={<AdminDashboard />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="classes" element={<AdminClasses />} />
        <Route path="curriculum" element={<AdminCurriculum />} />
        <Route path="schedule" element={<AdminSchedule />} />
        <Route path="audit" element={<AdminAudit />} />
        <Route
          path="chat-reports"
          element={
            <Suspense fallback={<ListSkeleton rows={4} />}>
              <ChatReports />
            </Suspense>
          }
        />
        <Route path="school" element={<AdminSchool />} />
        <Route path="import" element={<AdminImport />} />
        <Route path="certificates" element={<AdminCertificates />} />
        <Route path="reports" element={<AdminReports />} />
        <Route path="ai-settings" element={<SchoolAiRules />} />
        <Route path="monitoring" element={<AdminMonitoring />} />
        <Route path="topics" element={<TopicsPage eyebrow="Ma’muriyat" />} />
        <Route path="exams" element={<TeacherExams />} />
        <Route path="exams/:id" element={<ExamResults />} />
        <Route path="exam-attempts/:id" element={<AttemptResult />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="lessons" element={<LessonsPage />} />
        <Route path="live" element={<LessonsPage key="live" initialTab="live" />} />
        <Route path="lessons/:id" element={<LessonPage />} />
        <Route path="meetings" element={<MeetingsPage />} />
        <Route path="meetings/:id" element={<MeetingPage />} />
        <Route path="link-requests" element={<AdminLinkRequests />} />
        {common}
      </Routes>
    );
  if (role === 'teacher')
    return (
      <Routes>
        <Route index element={<TeacherDashboard />} />
        <Route path="journal" element={<TeacherJournal />} />
        <Route path="homework" element={<TeacherHomework />} />
        <Route path="homework/:id" element={<TeacherReview />} />
        <Route path="schedule" element={<TeacherSchedule />} />
        <Route path="topics" element={<TopicsPage eyebrow="O‘qituvchi" />} />
        <Route path="reports" element={<TeacherReports />} />
        <Route path="certificates" element={<OwnCertificates />} />
        <Route path="exams" element={<TeacherExams />} />
        <Route path="exams/:id" element={<ExamResults />} />
        <Route path="exam-attempts/:id" element={<AttemptResult />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="lessons" element={<LessonsPage />} />
        <Route path="live" element={<LessonsPage key="live" initialTab="live" />} />
        <Route path="lessons/:id" element={<LessonPage />} />
        <Route path="meetings" element={<MeetingsPage />} />
        <Route path="meetings/:id" element={<MeetingPage />} />
        <Route path="zone-exits" element={<TeacherZoneExits />} />
        {common}
      </Routes>
    );
  if (role === 'student')
    return (
      <Routes>
        <Route index element={<StudentHome />} />
        <Route path="schedule" element={<StudentSection section="schedule" />} />
        <Route path="homework" element={<StudentSection section="homework" />} />
        <Route path="homework/:id" element={<StudentHomeworkPage />} />
        <Route path="topics" element={<StudentSection section="topics" />} />
        <Route path="certificates" element={<StudentSection section="certificates" />} />
        <Route path="grades" element={<StudentSection section="grades" />} />
        <Route path="attendance" element={<StudentSection section="attendance" />} />
        <Route path="premium" element={<Premium />} />
        <Route path="exams" element={<StudentExams />} />
        <Route path="exams/:id" element={<StudentExamPage />} />
        <Route path="exams/:id/take" element={<ExamTake />} />
        <Route path="exam-attempts/:id" element={<AttemptResult />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="lessons" element={<LessonsPage />} />
        <Route path="live" element={<LessonsPage key="live" initialTab="live" />} />
        <Route path="lessons/:id" element={<LessonPage />} />
        {common}
      </Routes>
    );
  if (role === 'super_admin')
    return (
      <Routes>
        <Route index element={<ControlCenter />} />
        <Route path="schools" element={<PlatformSchools />} />
        <Route path="schools/:id" element={<SchoolDetail />} />
        <Route path="applications" element={<PlatformApplications />} />
        <Route path="sign-ins" element={<PlatformSignIns />} />
        <Route path="platform-brand" element={<PlatformBrandPage />} />
        <Route path="platform-ai" element={<PlatformAi />} />
        <Route
          path="support-center"
          element={
            <Suspense fallback={<ListSkeleton rows={6} />}>
              <SupportCenter />
            </Suspense>
          }
        />
        <Route path="support" element={<Navigate to="/app/support-center" replace />} />
        <Route path="premium-manage" element={<PremiumManage />} />
        <Route path="payment-requests" element={<AdminPaymentRequests />} />
        <Route path="payments" element={<AdminPayments />} />
        <Route path="ai-providers" element={<AdminAiSettings />} />
        <Route path="security" element={<PlatformSecurity />} />
        <Route
          path="chat-moderation"
          element={
            <Suspense fallback={<ListSkeleton rows={4} />}>
              <ChatReports platform />
            </Suspense>
          }
        />
        <Route path="translations" element={<PlatformTranslations />} />
        <Route path="health" element={<PlatformHealth />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    );
  return (
    <Routes>
      <Route index element={<ParentHome />} />
      <Route path="child/:id" element={<ParentChild />} />
      <Route path="premium" element={<Premium />} />
      <Route path="exam-attempts/:id" element={<AttemptResult />} />
      <Route path="library" element={<LibraryPage />} />
      <Route path="lessons" element={<LessonsPage />} />
      <Route path="lessons/:id" element={<LessonPage />} />
      <Route path="meetings" element={<MeetingsPage />} />
      <Route path="meetings/:id" element={<MeetingPage />} />
      {common}
    </Routes>
  );
}

/** Shown while the API cannot be reached: what happened, and a retry (also tried by itself every 15 s). */
function ServerUnavailable({ error, onRetry, busy }) {
  useEffect(() => {
    const t = setInterval(() => void onRetry(), 15_000);
    return () => clearInterval(t);
  }, [onRetry]);
  return (
    <main className="auth-main" style={{ minHeight: '100dvh', padding: 16 }}>
      <section className="card stack" style={{ maxWidth: 460, width: '100%' }} role="alert" aria-live="assertive">
        <span className="stat-icon" aria-hidden style={{ alignSelf: 'flex-start' }}>
          <WifiOff size={22} />
        </span>
        <h1 style={{ fontSize: 22 }}>Server bilan aloqa yo‘q</h1>
        <p className="muted">{errorText(error)}</p>
        <p className="small muted">Sahifa har 15 soniyada o‘zi qayta urinadi. Hisobingiz va ma’lumotlaringiz joyida — server javob berishi bilan davom etasiz.</p>
        <div className="row">
          <Button variant="primary" loading={busy} onClick={() => void onRetry()}>
            Qayta urinish
          </Button>
        </div>
      </section>
    </main>
  );
}

export default function AppShell() {
  const { user, loading, loggingOut, logout, unavailable, recheck, rechecking } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const nav = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const notif = useQuery({
    queryKey: ['notifications', 'count'],
    queryFn: () => api.get('/api/notifications?limit=1'),
    enabled: Boolean(user && !user.mustChangePassword),
    refetchInterval: 60_000,
  });

  const chatUnread = useQuery({
    queryKey: ['chat', 'unread'],
    queryFn: () => api.get('/api/chat/unread'),
    enabled: Boolean(user && !user.mustChangePassword && CHAT_ROLES.has(user.role)),
    refetchInterval: 60_000,
  });

  // «Eng katta administrator bilan aloqa»: the owner's answers not read yet; for the owner — tickets waiting and unread.
  const isOwner = user?.role === 'super_admin';
  const supportUnread = useQuery({
    queryKey: ['support', 'unread', isOwner ? 'owner' : 'me'],
    queryFn: () => api.get(isOwner ? '/api/platform/support/unread' : '/api/support/unread'),
    enabled: Boolean(user && !user.mustChangePassword),
    refetchInterval: 60_000,
  });

  // New notifications, a child's moving point, a confirmed payment: the page updates by itself.
  useLiveEvents(Boolean(user && !user.mustChangePassword));
  const online = useOnline();
  // The browser tab says whose cabinet this is: the person's school (the platform owner: the main site).
  const brand = useBrand();
  useEffect(() => {
    document.title = brand.name;
  }, [brand.name]);

  const aiStatus = useQuery({
    queryKey: ['ai-status'],
    queryFn: () => api.get('/api/ai/status'),
    // Ziyo is for the school's people; the platform owner has no school data to ask about.
    enabled: Boolean(user && !user.mustChangePassword && user.role !== 'super_admin'),
    staleTime: 5 * 60_000,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: close the mobile menu whenever the route changes
  useEffect(() => setOpen(false), [location.pathname]);
  // The director's menu is longer than a laptop screen: keep the current page's item in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the route changes
  useEffect(() => {
    const menu = document.querySelector('.sidebar .nav');
    const active = menu?.querySelector('a.active');
    if (!menu || !active) return;
    const m = menu.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    if (a.top < m.top || a.bottom > m.bottom) menu.scrollTop += a.top - m.top - (m.height - a.height) / 2;
  }, [location.pathname]);
  useEffect(() => {
    document.documentElement.classList.add('app-has-bottomnav');
    return () => document.documentElement.classList.remove('app-has-bottomnav');
  }, []);

  if (loading || loggingOut)
    return (
      <div className="auth-main" style={{ minHeight: '100dvh' }}>
        <span className="spinner" role="status" aria-label={loggingOut ? 'Chiqilmoqda' : 'Yuklanmoqda'} />
      </div>
    );
  // The server did not answer: say so (and keep trying) instead of sending a signed-in person to the login page.
  if (!user && unavailable) return <ServerUnavailable error={unavailable} onRetry={recheck} busy={rechecking} />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;

  const items = (NAV[user.role] ?? []).map((i) => ({ ...i, label: t(i.key) }));
  const unread = notif.data?.unread ?? 0;
  const chatCount = chatUnread.data?.unread ?? 0;
  const supportCount = isOwner ? (supportUnread.data?.waiting ?? 0) + (supportUnread.data?.unread ?? 0) : (supportUnread.data?.unread ?? 0);
  const current = [...items].reverse().find((i) => (i.to === '/app' ? location.pathname === '/app' : location.pathname.startsWith(i.to)));
  const title = current?.label ?? (location.pathname.includes('notifications') ? 'Bildirishnomalar' : location.pathname.includes('profile') ? 'Profil' : '');
  const onAssistant = location.pathname.startsWith('/app/assistant');
  // The floating Ziyo button would cover the reply box's «Yuborish» on the support conversations.
  const onSupport = /^\/app\/support(-center)?(\/|$)/.test(location.pathname);

  const doLogout = async () => {
    try {
      await logout();
      nav('/login', { replace: true });
    } catch (e) {
      toast(`Chiqib bo‘lmadi: ${errorText(e)}`, 'error');
    }
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Asosiy mazmunga o‘tish
      </a>
      {open && <div className="sidebar-scrim" onClick={() => setOpen(false)} aria-hidden />}
      <aside className="sidebar" data-open={open} aria-label="Asosiy menyu">
        <div className="sidebar-top">
          <NavLink to="/app" className="home-brand" aria-label="Bosh panel">
            <Logo size={30} />
          </NavLink>
          <button type="button" className="btn btn-ghost btn-sm btn-icon sidebar-close" onClick={() => setOpen(false)} aria-label="Menyuni yopish">
            <X size={18} />
          </button>
        </div>
        <nav className="nav">
          <span className="nav-label">{ROLE_LABEL[user.role]}</span>
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/app'}>
              {i.icon}
              <span>{i.label}</span>
              {i.ai && <span className="nav-ai">AI</span>}
              {i.chat && chatCount > 0 && <span className="nav-count">{chatCount > 99 ? '99+' : chatCount}</span>}
              {i.support && supportCount > 0 && <span className="nav-count">{supportCount > 99 ? '99+' : supportCount}</span>}
            </NavLink>
          ))}
          <span className="nav-label">{t('nav.personal')}</span>
          <NavLink to="/app/notifications">
            <Bell size={20} />
            <span>{t('nav.notifications')}</span>
            {unread > 0 && <span className="nav-count">{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
          <NavLink to="/app/profile">
            <UserCircle2 size={20} />
            <span>{t('nav.profile')}</span>
          </NavLink>
        </nav>
        <div className="sidebar-user">
          <span className="avatar" aria-hidden>
            {initials(user.fullName)}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="name">{user.fullName}</div>
            <div className="tiny muted">
              {ROLE_LABEL[user.role]}
              {user.schoolName ? ` · ${user.schoolName}` : ''}
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={doLogout} aria-label="Chiqish" title="Chiqish">
            <LogOut size={18} />
          </button>
        </div>
        <ReportProblem />
      </aside>

      <div className="main">
        <header className="topbar">
          <button type="button" className="btn btn-ghost btn-icon topbar-menu" onClick={() => setOpen(true)} aria-label="Menyuni ochish" aria-expanded={open}>
            <Menu size={20} />
          </button>
          <span className="topbar-title">
            <strong>{title}</strong>
            <span>{ROLE_LABEL[user.role]}</span>
          </span>
          <span className="topbar-spacer" />
          {/* The owner's global search (Ctrl/⌘ K) across schools, applications and accounts. */}
          {user.role === 'super_admin' && (
            <Suspense fallback={null}>
              <CommandPalette />
            </Suspense>
          )}
          {/* «Hozir onlayn» — always in view; the school's administrator opens the breakdown. */}
          <OnlinePill role={user.role} />
          <LanguageSwitcher compact />
          <ThemeToggle compact />
          {CHAT_ROLES.has(user.role) && (
            <NavLink to="/app/chat" className="btn btn-ghost btn-icon bell" aria-label={`Chat${chatCount ? `: ${chatCount} ta o‘qilmagan xabar` : ''}`}>
              <MessageCircle size={20} />
              {chatCount > 0 && <span className="bell-dot">{chatCount > 9 ? '9+' : chatCount}</span>}
            </NavLink>
          )}
          {user.role === 'super_admin' ? (
            <Suspense fallback={<BellLink unread={unread} />}>
              <NotificationsPopover unread={unread} />
            </Suspense>
          ) : (
            <BellLink unread={unread} />
          )}
          <NavLink to="/app/profile" className="topbar-user" aria-label="Profil">
            <span>{user.fullName.split(' ')[1] ?? user.fullName}</span>
            <span className="avatar" aria-hidden>
              {initials(user.fullName)}
            </span>
          </NavLink>
        </header>
        {!online && (
          <div className="offline-banner" role="status">
            <WifiOff size={16} aria-hidden /> Internet yo‘q — ko‘rinib turgan ma’lumotlar oxirgi yuklangani. Aloqa tiklanganda o‘zi yangilanadi.
          </div>
        )}
        {/* Outside the per-page key: a sharing session started here keeps sending while the student moves between pages. */}
        {user.role === 'student' && (
          <div className="content content-banner">
            <LocationBanner />
          </div>
        )}
        {/* The administration's broadcast on air now (pages/Broadcasts.jsx): on every page of its audience. */}
        {user.role !== 'super_admin' && <BroadcastBanner pathname={location.pathname} />}
        <main id="content" className="content" key={location.pathname}>
          {/* Pages downloaded on demand show a skeleton here; the menu and the top bar stay. */}
          <Suspense fallback={<ListSkeleton rows={4} />}>
            <RoleRoutes role={user.role} />
          </Suspense>
        </main>
      </div>

      {aiStatus.data?.enabled && !onAssistant && !onSupport && (
        <NavLink to="/app/assistant" className="ai-fab" aria-label="AI yordamchi Ziyo bilan suhbat">
          <Mascot size={42} />
          <span className="ai-fab-label">Ziyo’dan so‘rang</span>
        </NavLink>
      )}

      <nav className="bottomnav" aria-label="Tezkor menyu">
        {items
          .filter((i) => i.primary)
          .slice(0, 4)
          .map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/app'}>
              {i.icon}
              <span>{i.label.split(' ')[0]}</span>
            </NavLink>
          ))}
        {Array.from({ length: Math.max(0, 4 - items.filter((i) => i.primary).length) }, (_, k) => (
          <NavLink key={`fill-${k}`} to={k === 0 ? '/app/notifications' : '/app/profile'}>
            {k === 0 ? <Bell size={20} /> : <UserCircle2 size={20} />}
            <span>{k === 0 ? 'Xabarlar' : 'Profil'}</span>
          </NavLink>
        ))}
        <button type="button" onClick={() => setOpen(true)} aria-label="Barcha bo‘limlar">
          <Menu size={20} />
          <span>Menyu</span>
        </button>
      </nav>
    </div>
  );
}

/** «Xato yoki kamchilik?» — opens the platform maker's Telegram with the page in the first message. */
function ReportProblem() {
  const href = useReportLink();
  if (!href) return null;
  return (
    <a className="sidebar-report tiny" href={href} target="_blank" rel="noopener noreferrer" data-testid="report-problem-app">
      Xato yoki kamchilik? Dasturchiga yozing
    </a>
  );
}
