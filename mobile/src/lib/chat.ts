import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { SchoolRole } from './types';

/** Chat (server: core services/chat.ts) — parents ↔ teachers ↔ the administration; pupils have none. */
export const CHAT_ROLES: readonly string[] = ['admin', 'teacher', 'parent'];
export const CHAT_MAX = 2000;

export type ChatPerson = { id: string; fullName: string; role: SchoolRole; isActive: boolean };
export type ChatListItem = {
  id: string;
  other: ChatPerson | null;
  lastMessage: { mine: boolean; text: string; at: string } | null;
  lastMessageAt: string;
  unread: number;
  muted: boolean;
};
export type ChatMessage = {
  id: string;
  mine: boolean;
  text: string | null;
  deleted: boolean;
  createdAt: string;
  canDelete: boolean;
  canReport: boolean;
  reported: boolean;
  pending?: boolean;
};
export type ChatThread = {
  id: string;
  other: ChatPerson | null;
  about: string | null;
  canWrite: boolean;
  muted: boolean;
  otherReadAt: string | null;
  hasMore: boolean;
  messages: ChatMessage[];
};
export type ChatContact = { id: string; fullName: string; role: SchoolRole; about: string | null; conversationId: string | null };

export const useChatList = () => useQuery({ queryKey: ['chat', 'list'], queryFn: () => api.get<{ items: ChatListItem[]; unread: number }>('/api/chat/conversations'), refetchInterval: 30_000 });
export const useChatUnread = (enabled: boolean) =>
  useQuery({ queryKey: ['chat', 'unread'], queryFn: () => api.get<{ unread: number }>('/api/chat/unread').then((r) => r.unread), enabled, refetchInterval: 60_000 });
export const useChatThread = (id: string | undefined) =>
  useQuery({
    queryKey: ['chat', 'conversation', id],
    queryFn: () => api.get<ChatThread>(`/api/chat/conversations/${id}?limit=80`),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  });
export const useChatContacts = (q: string) =>
  useQuery({
    queryKey: ['chat', 'contacts', q],
    queryFn: () => api.get<{ items: ChatContact[] }>(`/api/chat/contacts${q ? `?q=${encodeURIComponent(q)}` : ''}`).then((r) => r.items),
    placeholderData: (prev) => prev,
  });

const TZ = 'Asia/Tashkent';
export const chatTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
/** «Bugun», «Kecha», «14-noyabr». */
export function chatDay(iso: string): string {
  const d = day(new Date(iso));
  if (d === day(new Date())) return 'Bugun';
  if (d === day(new Date(Date.now() - 86_400_000))) return 'Kecha';
  const [y, m, dd] = d.split('-').map(Number);
  return `${dd}-${MONTHS[(m ?? 1) - 1]}${String(y) !== day(new Date()).slice(0, 4) ? `, ${y}` : ''}`;
}
export const chatListTime = (iso: string) => (day(new Date(iso)) === day(new Date()) ? chatTime(iso) : chatDay(iso));
