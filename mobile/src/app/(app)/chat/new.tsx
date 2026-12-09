import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Search, UsersRound } from '../../../components/icons';
import { Async, Card, EmptyState, ListSkeleton, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { useChatContacts } from '../../../lib/chat';
import { initials, ROLE_LABEL } from '../../../lib/format';
import { useTr } from '../../../lib/language';
import { T, useAppTheme } from '../../../lib/theme';

/** «Yangi suhbat»: the people this person may write to (the server decides who). */
export default function NewChatScreen() {
  const { c } = useAppTheme();
  const tr = useTr();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const contacts = useChatContacts(debounced);
  const open = useMutation({
    mutationFn: (userId: string) => api.post<{ id: string }>('/api/chat/conversations', { userId }),
    onSuccess: (r) => router.replace(`/chat/${r.id}`),
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Screen header={false}>
      <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.lineInput }]}>
        <Search size={18} color={c.ink3} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={tr('Ism bo‘yicha qidirish')}
          placeholderTextColor={c.ink3}
          accessibilityLabel={tr('Kimga yozasiz: ism bo‘yicha qidirish')}
          style={[styles.input, { color: c.ink, fontFamily: T.fonts.sans[500] }]}
          autoCorrect={false}
        />
      </View>
      <Async q={contacts} skeleton={<ListSkeleton />}>
        {(items) =>
          items.length === 0 ? (
            <Card>
              <EmptyState
                icon={UsersRound}
                title={debounced ? 'Topilmadi' : 'Yozish mumkin bo‘lgan odam yo‘q'}
                text={debounced ? 'Boshqa ism bilan qidirib ko‘ring.' : 'Ota-ona farzandiga bog‘langach, uning o‘qituvchilari shu yerda ko‘rinadi.'}
              />
            </Card>
          ) : (
            <Card padded={false}>
              {items.map((p, i) => (
                <Pressable
                  key={p.id}
                  disabled={open.isPending}
                  onPress={() => open.mutate(p.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.fullName}, ${ROLE_LABEL[p.role]}`}
                  style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }, pressed && { backgroundColor: c.surface2 }]}
                >
                  <View style={[styles.avatar, { backgroundColor: p.role === 'teacher' ? '#0E9F6E' : p.role === 'admin' ? '#C58A12' : c.primary }]}>
                    <Txt variant="caption" weight={800} color="#FFFFFF">
                      {initials(p.fullName)}
                    </Txt>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Txt variant="body" weight={700} numberOfLines={1}>
                      {p.fullName}
                    </Txt>
                    <Txt variant="caption" color={c.ink3} numberOfLines={2}>
                      {ROLE_LABEL[p.role]}
                      {p.about ? ` · ${p.about}` : ''}
                    </Txt>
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
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, minHeight: 48 },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  avatar: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
