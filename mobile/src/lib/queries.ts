import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api';
import type {
  AdminStats,
  AiStatus,
  Announcement,
  Assignment,
  Child,
  ClassStudent,
  Homework,
  Notification,
  Overview,
  Plans,
  PublicInfo,
  ScheduleItem,
  SubscriptionOverview,
  SystemStatus,
  UserRow,
  HistoryPeriod,
  LibraryItem,
  ManualPaymentInfo,
  NotificationSettings,
  LessonDetail,
  LessonFilterOptions,
  OnlineLesson,
  PlatformOverview,
  StudentExam,
  TeacherExam,
  LiveRecording,
  Meeting,
  MeetingDetail,
  ClassRow,
  Presence,
  TeacherHomeroom,
} from './types';

// Grades and attendance: the last 3 days; up to 3 months with Premium (the server decides and checks).
// period: null = the longest the viewer may see.
const periodQs = (period: HistoryPeriod | null) => (period ? `?period=${period}` : '');
export const useMyOverview = (enabled = true, period: HistoryPeriod | null = null) =>
  useQuery({ queryKey: ['overview', 'me', period], queryFn: () => api.get<Overview>(`/api/me/overview${periodQs(period)}`), enabled, placeholderData: keepPreviousData });
export const useStudentOverview = (id: string | undefined, period: HistoryPeriod | null = null) =>
  useQuery({ queryKey: ['overview', id, period], queryFn: () => api.get<Overview>(`/api/students/${id}/overview${periodQs(period)}`), enabled: Boolean(id), placeholderData: keepPreviousData });
export const usePlans = () => useQuery({ queryKey: ['plans'], queryFn: () => api.get<Plans>('/api/plans') });
export const useSubscription = (enabled = true) => useQuery({ queryKey: ['subscription'], queryFn: () => api.get<SubscriptionOverview>('/api/me/subscription'), enabled });
export const useChildren = (enabled = true) => useQuery({ queryKey: ['children'], queryFn: () => api.get<{ items: Child[] }>('/api/parent/children').then((r) => r.items), enabled });

export const useMyAssignments = (enabled = true) =>
  useQuery({ queryKey: ['my-assignments'], queryFn: () => api.get<{ items: Assignment[] }>('/api/teacher/assignments').then((r) => r.items), enabled });
export const useTeacherSchedule = (enabled = true) =>
  useQuery({ queryKey: ['teacher-schedule'], queryFn: () => api.get<{ items: ScheduleItem[] }>('/api/teacher/schedule').then((r) => r.items), enabled });
export const useTeacherHomework = (enabled = true) =>
  useQuery({ queryKey: ['teacher-homework'], queryFn: () => api.get<{ items: Homework[] }>('/api/teacher/homework').then((r) => r.items), enabled });
export const useAssignmentStudents = (assignmentId: string | undefined) =>
  useQuery({
    queryKey: ['assignment-students', assignmentId],
    queryFn: () => api.get<{ items: ClassStudent[] }>(`/api/teacher/assignments/${assignmentId}/students`).then((r) => r.items),
    enabled: Boolean(assignmentId),
  });

export const useAnnouncements = () => useQuery({ queryKey: ['announcements'], queryFn: () => api.get<{ items: Announcement[] }>('/api/announcements').then((r) => r.items) });
export const useNotifications = () => useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ items: Notification[]; unread: number }>('/api/notifications?limit=50') });
export const useUnreadCount = (enabled = true) =>
  useQuery({ queryKey: ['notifications', 'count'], queryFn: () => api.get<{ unread: number }>('/api/notifications?limit=1').then((r) => r.unread), enabled, refetchInterval: 60_000 });

export const useAdminStats = (enabled = true) => useQuery({ queryKey: ['admin-stats'], queryFn: () => api.get<AdminStats>('/api/admin/stats'), enabled });
export const useSystemStatus = (enabled = true) => useQuery({ queryKey: ['admin-system'], queryFn: () => api.get<SystemStatus>('/api/admin/system'), enabled });
export const useUsers = (params: { role?: string; q?: string }) =>
  useQuery({
    queryKey: ['users', params],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '50' });
      if (params.role) qs.set('role', params.role);
      if (params.q) qs.set('q', params.q);
      return api.get<{ items: UserRow[]; total: number }>(`/api/admin/users?${qs.toString()}`);
    },
  });

/** The school's classes with their homeroom teachers (administrator). */
export const useClasses = (enabled = true) => useQuery({ queryKey: ['classes'], queryFn: () => api.get<{ items: ClassRow[] }>('/api/admin/classes').then((r) => r.items), enabled });
/** A teacher's «Sinf rahbari» card: the classes they lead (administrator). */
export const useTeacherHomeroom = (teacherId: string | undefined) =>
  useQuery({ queryKey: ['teacher-homeroom', teacherId], queryFn: () => api.get<TeacherHomeroom>(`/api/admin/teachers/${teacherId}/homeroom`), enabled: Boolean(teacherId) });
/**
 * «Hozir onlayn»: loaded once, then kept current by the live «presence» events (lib/live.ts) while the app is
 * open; a slow refetch covers a dropped stream.
 */
export const usePresence = (enabled = true) => useQuery({ queryKey: ['presence'], queryFn: () => api.get<Presence>('/api/presence'), enabled, staleTime: 20_000, refetchInterval: 60_000 });

export const useAiStatus = () => useQuery({ queryKey: ['ai-status'], queryFn: () => api.get<AiStatus>('/api/ai/status') });
export const usePublicInfo = () => useQuery({ queryKey: ['public-info'], queryFn: () => api.get<PublicInfo>('/api/public/info'), staleTime: 10 * 60_000 });

// ---- Tests, online lessons, library, card payments, notification settings, platform owner ----
/** `now` is the server's clock: the screen refreshes itself when a test opens or closes. */
export const useMyExams = (enabled = true) => useQuery({ queryKey: ['exams', 'me'], queryFn: () => api.get<{ items: StudentExam[]; now: string }>('/api/me/exams'), enabled });
export const useStudentExams = (studentId: string | undefined) =>
  useQuery({ queryKey: ['exams', 'student', studentId], queryFn: () => api.get<{ items: StudentExam[] }>(`/api/students/${studentId}/exams`).then((r) => r.items), enabled: Boolean(studentId) });
export const useTeacherExams = (enabled = true) => useQuery({ queryKey: ['exams', 'teacher'], queryFn: () => api.get<{ items: TeacherExam[] }>('/api/exams').then((r) => r.items), enabled });
export type LessonQuery = { scope?: 'upcoming' | 'library'; q?: string; subjectId?: string; sort?: string; recording?: boolean };
const lessonQs = (f: LessonQuery) => {
  const qs = new URLSearchParams({ limit: '50' });
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '' && v !== false) qs.set(k, v === true ? '1' : String(v));
  return qs.toString();
};
/** Lessons the person may see (the server decides who sees what and each lesson's state). */
export const useLessons = (f: LessonQuery = { scope: 'upcoming' }, enabled = true) =>
  useQuery({
    queryKey: ['lessons', 'me', f],
    queryFn: () => api.get<{ items: OnlineLesson[]; total: number }>(`/api/lessons?${lessonQs(f)}`),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
export const useLesson = (id: string | undefined) =>
  useQuery({ queryKey: ['lesson', id], queryFn: () => api.get<{ item: LessonDetail }>(`/api/lessons/${id}`).then((r) => r.item), enabled: Boolean(id), refetchInterval: 30_000 });
export const useLessonFilters = () => useQuery({ queryKey: ['lessons', 'filters'], queryFn: () => api.get<LessonFilterOptions>('/api/lessons/filters') });
export const useStudentLessons = (studentId: string | undefined) =>
  useQuery({
    queryKey: ['lessons', 'student', studentId],
    queryFn: () => api.get<{ items: OnlineLesson[] }>(`/api/students/${studentId}/lessons?sort=date_desc&limit=50`).then((r) => r.items),
    enabled: Boolean(studentId),
  });
export const useLibrary = (q: string, page: number, perPage = 20) =>
  useQuery({
    queryKey: ['library', q, page],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: String(perPage), offset: String(page * perPage) });
      if (q) qs.set('q', q);
      return api.get<{ items: LibraryItem[]; total: number }>(`/api/library?${qs.toString()}`);
    },
    placeholderData: keepPreviousData,
  });
export const usePaymentInfo = (enabled = true) => useQuery({ queryKey: ['payment-requests'], queryFn: () => api.get<ManualPaymentInfo>('/api/me/payment-requests'), enabled });
export const useNotificationSettings = () => useQuery({ queryKey: ['notification-settings'], queryFn: () => api.get<NotificationSettings>('/api/me/notification-settings') });
export const usePlatformOverview = (enabled = true) => useQuery({ queryKey: ['platform-overview'], queryFn: () => api.get<PlatformOverview>('/api/platform/overview'), enabled });

/* Live recordings and parents' meetings (docs/LIVE.md) */
export const useLessonRecordings = (id: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ['lesson', id, 'recordings'],
    queryFn: () => api.get<{ items: LiveRecording[] }>(`/api/lessons/${id}/recordings`).then((r) => r.items),
    enabled: Boolean(id) && enabled,
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'processing') ? 15_000 : false),
  });
export const useMeetings = (scope: 'upcoming' | 'past') =>
  useQuery({ queryKey: ['meetings', scope], queryFn: () => api.get<{ items: Meeting[] }>(`/api/meetings?scope=${scope}`).then((r) => r.items) });
export const useMeeting = (id: string | undefined) =>
  useQuery({
    queryKey: ['meeting', id],
    queryFn: () => api.get<MeetingDetail>(`/api/meetings/${id}`),
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data?.status === 'live' || q.state.data?.recordings?.some((r) => r.status === 'processing') ? 15_000 : 60_000),
  });
export const useMeetingClasses = (enabled = true) =>
  useQuery({ queryKey: ['meeting-classes'], queryFn: () => api.get<{ items: { id: string; name: string; parents: number }[] }>('/api/meetings/classes').then((r) => r.items), enabled });
export const useLiveStatus = () => useQuery({ queryKey: ['live-status'], queryFn: () => api.get<{ configured: boolean; message: string | null }>('/api/live/status'), staleTime: 5 * 60_000 });
