import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { Bell, CheckCheck, ChevronRight, ClipboardCheck, Crown, FlaskConical, MapPin, Megaphone, MessageCircle, NotebookPen, Star, UsersRound, Video, type LucideIcon } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Button, EmptyState, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useNotifications } from '../../lib/queries';
import { T, useAppTheme } from '../../lib/theme';
import type { Notification } from '../../lib/types';

function iconFor(kind: string): LucideIcon {
  if (kind.startsWith('homework')) return NotebookPen;
  if (kind.startsWith('grade')) return Star;
  if (kind.startsWith('attendance')) return ClipboardCheck;
  if (kind.startsWith('announcement')) return Megaphone;
  if (kind.startsWith('lesson')) return Video;
  if (kind.startsWith('exam')) return FlaskConical;
  if (kind.startsWith('premium')) return Crown;
  if (kind.startsWith('meeting')) return UsersRound;
  if (kind.startsWith('location')) return MapPin;
  if (kind.startsWith('chat')) return MessageCircle;
  return Bell;
}

const LESSON_LINK = /^\/app\/lessons\/([0-9a-f-]{36})$/;
const EXAM_LINK = /^\/app\/exams(?:\/[0-9a-f-]{36})?$/;
const ATTEMPT_LINK = /^\/app\/exam-attempts\/([0-9a-f-]{36})$/;
const MEETING_LINK = /^\/app\/meetings\/([0-9a-f-]{36})$/;
const CHAT_LINK = /^\/app\/chat\/([0-9a-f-]{36})$/;
const ZONE_TEACHER_LINK = /^\/app\/zone-exits(?:\?exit=([0-9a-f-]{36}))?$/;
const CHILD_LINK = /^\/app\/child\/([0-9a-f-]{36})(?:\?.*)?$/;

/** The server stores website paths (`/app/...`); map the ones the app has a screen for. */
function appRoute(link: string | null | undefined, kind = ''): Href | null {
  // A parent's location request: the child answers on the app's «Joylashuv» screen (the website's profile).
  if (kind === 'location.request') return '/location';
  // Made a class's homeroom teacher: the app's homeroom screen («Hududdan chiqishlar» shows the class).
  if (kind === 'homeroom.assigned') return '/zone-exits';
  if (!link) return null;
  // Parents' meeting: invitation, change, start, recording and its daily reminder — the meeting screen.
  const meeting = MEETING_LINK.exec(link);
  if (meeting) return { pathname: '/meeting/[id]', params: { id: meeting[1]! } };
  if (link === '/app/meetings') return '/meetings';
  const lesson = LESSON_LINK.exec(link);
  if (lesson) return { pathname: '/lesson/[id]', params: { id: lesson[1]! } };
  // A scheduled test: its card (and «Testni boshlash» once it opens) is on the tests screen.
  if (EXAM_LINK.test(link)) return '/exams';
  const attempt = ATTEMPT_LINK.exec(link);
  if (attempt) return { pathname: '/attempt/[id]', params: { id: attempt[1]! } };
  // A chat message: the conversation.
  const chat = CHAT_LINK.exec(link);
  if (chat) return { pathname: '/chat/[id]', params: { id: chat[1]! } };
  // Premium given, extended, changed or cancelled by the administration: the Premium screen.
  if (link === '/app/premium') return '/premium';
  // The homeroom teacher: a child left the school's area — answer HA / YO‘Q.
  const zone = ZONE_TEACHER_LINK.exec(link);
  if (zone) return zone[1] ? { pathname: '/zone-exits', params: { exit: zone[1] } } : '/zone-exits';
  // A parent: their child's page (location, the teacher's answer, the battery).
  const child = CHILD_LINK.exec(link);
  if (child) return { pathname: '/child/[id]', params: { id: child[1]! } };
  // The student: sharing started, paused or resumed by a parent; leaving the school's area.
  if (kind.startsWith('location.') && link === '/app/profile') return '/location';
  return null;
}

export default function Notifications() {
  const q = useNotifications();
  const qc = useQueryClient();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const read = useMutation({
    mutationFn: (ids: 'all' | string[]) => api.post('/api/notifications/read', { ids }),
    onSuccess: (_d, ids) => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      if (ids === 'all') toast('Hammasi o‘qilgan deb belgilandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const unread = q.data?.unread ?? 0;

  return (
    <Screen
      header={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      {unread > 0 ? (
        <Button
          title={`Hammasini o‘qilgan deb belgilash (${unread})`}
          icon={CheckCheck}
          variant="secondary"
          size="sm"
          loading={read.isPending && read.variables === 'all'}
          onPress={() => read.mutate('all')}
        />
      ) : null}
      <Async q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <EmptyState icon={Bell} title="Bildirishnomalar yo‘q" text="Yangi baho, vazifa, davomat va e’lonlar haqida shu yerda xabar beramiz." />
          ) : (
            <View style={{ gap: 10 }}>
              {d.items.map((n) => (
                <Item
                  key={n.id}
                  n={n}
                  onOpen={() => {
                    if (!n.readAt) read.mutate([n.id]);
                    const to = appRoute(n.link, n.kind);
                    if (to) router.push(to);
                  }}
                />
              ))}
            </View>
          )
        }
      </Async>
    </Screen>
  );
}

function Item({ n, onOpen }: { n: Notification; onOpen: () => void }) {
  const { c } = useAppTheme();
  const Icon = iconFor(n.kind);
  const unread = !n.readAt;
  const opens = appRoute(n.link, n.kind) !== null;
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole={opens ? 'link' : unread ? 'button' : undefined}
      accessibilityLabel={`${unread ? 'O‘qilmagan. ' : ''}${n.title}. ${n.body}. ${fmtDateTime(n.createdAt)}`}
      accessibilityHint={opens ? 'Sahifasini ochish' : unread ? 'O‘qilgan deb belgilash' : undefined}
      style={({ pressed }) => [styles.item, { backgroundColor: pressed ? c.surface2 : unread ? c.surface : c.bg, borderColor: unread ? c.primary : c.line }]}
    >
      <View style={[styles.icon, { backgroundColor: unread ? c.primarySoft : c.surface2 }]}>
        <Icon size={18} color={unread ? c.primaryText : c.ink3} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt variant="body" weight={unread ? 800 : 600} style={{ flex: 1 }}>
            {n.title}
          </Txt>
          {unread ? <View style={[styles.dot, { backgroundColor: c.primary }]} /> : null}
        </View>
        <Txt variant="bodySm" color={c.ink2}>
          {n.body}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Txt variant="caption" color={c.ink3}>
            {fmtDateTime(n.createdAt)}
          </Txt>
          {opens ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Txt variant="caption" weight={700} color={c.primaryText}>
                Ochish
              </Txt>
              <ChevronRight size={14} color={c.primaryText} />
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: T.radius.lg, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
});
