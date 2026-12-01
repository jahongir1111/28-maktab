import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Screen } from '../../../components/Screen';
import { BellOff, MessageCircle, MessageSquarePlus } from '../../../components/icons';
import { Async, Button, Card, EmptyState, ListSkeleton, Txt } from '../../../components/ui';
import { chatListTime, useChatList } from '../../../lib/chat';
import { initials, ROLE_LABEL } from '../../../lib/format';
import { useAppTheme } from '../../../lib/theme';

/** «Chat»: the person's conversations, the latest first, with unread counts. */
export default function ChatListScreen() {
  const { c } = useAppTheme();
  const q = useChatList();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      header={false}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Button title="Yangi suhbat" icon={MessageSquarePlus} full onPress={() => router.push('/chat/new')} />
      <Async q={q} skeleton={<ListSkeleton />}>
        {(d) =>
          d.items.length === 0 ? (
            <Card>
              <EmptyState icon={MessageCircle} title="Hali suhbat yo‘q" text="Farzandingiz o‘qituvchisiga, ota-onaga yoki ma’muriyatga yozish uchun «Yangi suhbat» tugmasini bosing." />
            </Card>
          ) : (
            <Card padded={false}>
              {d.items.map((item, i) => (
                <Pressable
                  key={item.id}
                  onPress={() => router.push(`/chat/${item.id}`)}
                  accessibilityRole="link"
                  accessibilityLabel={`${item.other?.fullName ?? 'Suhbat'}${item.unread ? `, ${item.unread} ta o‘qilmagan` : ''}`}
                  style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }, pressed && { backgroundColor: c.surface2 }]}
                >
                  <View style={[styles.avatar, { backgroundColor: item.other?.role === 'teacher' ? '#0E9F6E' : item.other?.role === 'admin' ? '#C58A12' : c.primary }]}>
                    <Txt variant="caption" weight={800} color="#FFFFFF">
                      {initials(item.other?.fullName ?? '?')}
                    </Txt>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Txt variant="body" weight={700} numberOfLines={1}>
                      {item.other?.fullName ?? 'O‘chirilgan foydalanuvchi'}
                    </Txt>
                    <Txt variant="caption" color={item.unread ? c.ink : c.ink3} weight={item.unread ? 700 : 500} numberOfLines={1} raw={Boolean(item.lastMessage)}>
                      {item.lastMessage ? `${item.lastMessage.mine ? 'Siz: ' : ''}${item.lastMessage.text}` : `${ROLE_LABEL[item.other?.role ?? 'parent']} · yangi suhbat`}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Txt variant="caption" color={c.ink3}>
                      {chatListTime(item.lastMessageAt)}
                    </Txt>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {item.muted ? <BellOff size={13} color={c.ink3} /> : null}
                      {item.unread ? (
                        <View style={[styles.badge, { backgroundColor: item.muted ? c.ink3 : c.primary }]}>
                          <Txt variant="caption" weight={800} color="#FFFFFF">
                            {item.unread > 99 ? '99+' : String(item.unread)}
                          </Txt>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </Pressable>
              ))}
            </Card>
          )
        }
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  avatar: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
});
