import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qs } from './api';

/** `enabled: false` where the person may not ask (a teacher's form asks only for their own classes). */
export const useClasses = (enabled = true) => useQuery({ queryKey: ['classes'], queryFn: () => api.get('/api/admin/classes').then((r) => r.items), enabled });
export const useSubjects = () => useQuery({ queryKey: ['subjects'], queryFn: () => api.get('/api/admin/subjects').then((r) => r.items) });
export const useAssignments = (filter = {}) => useQuery({ queryKey: ['assignments', filter], queryFn: () => api.get(`/api/admin/assignments${qs(filter)}`).then((r) => r.items) });
export const useTeachers = () => useQuery({ queryKey: ['users', 'teachers'], queryFn: () => api.get('/api/admin/users?role=teacher&limit=100').then((r) => r.items.filter((u) => u.isActive)) });
export const useMyAssignments = (enabled = true) => useQuery({ queryKey: ['my-assignments'], queryFn: () => api.get('/api/teacher/assignments').then((r) => r.items), enabled });
export const useAnnouncements = () => useQuery({ queryKey: ['announcements'], queryFn: () => api.get('/api/announcements').then((r) => r.items) });
// Grades and attendance: the last 3 days; up to 3 months with Premium (the server decides and checks).
// period: null = the longest the viewer may see, or '3d' | '1m' | '2m' | '3m'.
const periodQs = (period) => (period ? `?period=${period}` : '');
export const useMyOverview = (period = null) => useQuery({ queryKey: ['overview', 'me', period], queryFn: () => api.get(`/api/me/overview${periodQs(period)}`), placeholderData: keepPreviousData });
export const useStudentOverview = (id, period = null) =>
  useQuery({ queryKey: ['overview', id, period], queryFn: () => api.get(`/api/students/${id}/overview${periodQs(period)}`), enabled: Boolean(id), placeholderData: keepPreviousData });
export const useSubscription = () => useQuery({ queryKey: ['subscription'], queryFn: () => api.get('/api/me/subscription') });
export const useChildren = () => useQuery({ queryKey: ['children'], queryFn: () => api.get('/api/parent/children').then((r) => r.items) });
