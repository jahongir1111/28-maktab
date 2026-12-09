import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog, Sheet, useToast } from '../../../components/Feedback';
import { KeyboardRoom, useKeyboardShown } from '../../../components/KeyboardRoom';
import { ArrowUp, Bell, BellOff, Check, CheckCheck, Flag, Trash2 } from '../../../components/icons';
import { Button, ErrorView, IconButton, ListSkeleton, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { CHAT_MAX, type ChatMessage, chatDay, chatTime, useChatThread } from '../../../lib/chat';
import { ROLE_LABEL } from '../../../lib/format';
import { useTr } from '../../../lib/language';
import { T, useAppTheme } from '../../../lib/theme';

/** One conversation: messages (newest at the bottom), read ticks, reply box; long-press a message for actions. */
export default function ChatThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useAppTheme();
  const tr = useTr();
  const toast = useToast();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const scrollRef = useRef<ScrollView>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<ChatMessage[]>([]);
  const [action, setAction] = useState<ChatMessage | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'report'; message: ChatMessage } | null>(null);
  const q = useChatThread(id);
  const thread = q.data;
  const lastFromOther = useMemo(() => [...(thread?.messages ?? [])].reverse().find((m) => !m.mine)?.id ?? 'none', [thread]);

  const markRead = useMutation({
    mutationFn: () => api.post(`/api/chat/conversations/${id}/read`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['chat', 'list'] });
      void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
    },
  });
  // Seen when opened, and whenever the other person's new message arrives while the app is in front.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for each new message from the other person
  useEffect(() => {
    if (!thread) return;
    if (AppState.currentState === 'active') markRead.mutate();
  }, [lastFromOther, Boolean(thread)]);

  const send = useMutation({
    mutationFn: (text: string) => api.post(`/api/chat/conversations/${id}/messages`, { text }),
    onMutate: (text) => {
      const temp: ChatMessage = { id: `tmp-${Date.now()}`, mine: true, text, deleted: false, createdAt: new Date().toISOString(), canDelete: false, canReport: false, reported: false, pending: true };
      setPending((p) => [...p, temp]);
      return temp;
    },
    onSuccess: async (_r, _t, temp) => {
      await qc.invalidateQueries({ queryKey: ['chat', 'conversation', id] });
      setPending((p) => p.filter((m) => m.id !== temp?.id));
      void qc.invalidateQueries({ queryKey: ['chat', 'list'] });
    },
    onError: (e, text, temp) => {
      setPending((p) => p.filter((m) => m.id !== temp?.id));
      setDraft((d) => d || text);
      toast(errorText(e), 'error');
    },
  });
  const mute = useMutation({
    mutationFn: (muted: boolean) => api.put(`/api/chat/conversations/${id}/mute`, { muted }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['chat'] }),
    onError: (e) => toast(errorText(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (messageId: string) => api.del(`/api/chat/messages/${messageId}`),
    onSuccess: () => {
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ['chat'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const report = useMutation({
    mutationFn: (messageId: string) => api.post(`/api/chat/messages/${messageId}/report`, {}),
    onSuccess: () => {
      setConfirm(null);
      toast('Shikoyat maktab ma’muriyatiga yuborildi');
      void qc.invalidateQueries({ queryKey: ['chat', 'conversation', id] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const submit = () => {
    const text = draft.trim();
    if (!text || text.length > CHAT_MAX || send.isPending) return;
    setDraft('');
    send.mutate(text);
  };

  const title = thread?.other?.fullName ?? tr('Chat');
  const header = (
    <Stack.Screen
      options={{
        title,
        headerRight: thread
          ? () => <IconButton icon={thread.muted ? BellOff : Bell} label={thread.muted ? 'Bildirishnomalarni yoqish' : 'Ovozsiz qilish'} onPress={() => mute.mutate(!thread.muted)} />
          : undefined,
      }}
    />
  );
  if (q.isPending)
    return (
      <View style={{ padding: 16 }}>
        {header}
        <ListSkeleton />
      </View>
    );
  if (q.error || !thread)
    return (
      <View style={{ padding: 16 }}>
        {header}
        <ErrorView error={q.error} onRetry={() => void q.refetch()} />
      </View>
    );

  const all = [...thread.messages, ...pending];
  let lastDay = '';
  return (
    // The reply box stays right above the keyboard on Android too (components/KeyboardRoom.tsx).
    <KeyboardRoom>
      {header}
      <View style={[styles.about, { borderColor: c.line }]}>
        <Txt variant="caption" color={c.ink3} numberOfLines={2}>
          {ROLE_LABEL[thread.other?.role ?? 'parent']}
          {thread.about ? ` · ${thread.about}` : ''}
        </Txt>
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.messages}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
        // The keyboard opened or closed (the list got shorter or taller): the newest messages stay in view.
        onLayout={() => scrollRef.current?.scrollToEnd({ animated: false })}
        accessibilityLabel={tr('Xabarlar')}
      >
        {all.length === 0 ? (
          <Txt variant="body" color={c.ink3} align="center" style={{ marginTop: 24 }}>
            Bu suhbat hozircha bo‘sh. Birinchi xabarni yozing.
          </Txt>
        ) : null}
        {all.map((m) => {
          const d = chatDay(m.createdAt);
          const sep = d !== lastDay;
          lastDay = d;
          const read = m.mine && !m.pending && thread.otherReadAt !== null && m.createdAt <= thread.otherReadAt;
          return (
            <View key={m.id} style={{ gap: 6 }}>
              {sep ? (
                <View style={[styles.day, { backgroundColor: c.surface2, borderColor: c.line }]}>
                  <Txt variant="caption" weight={700} color={c.ink3}>
                    {d}
                  </Txt>
                </View>
              ) : null}
              <Pressable
                onLongPress={() => (m.canDelete || m.canReport ? setAction(m) : undefined)}
                delayLongPress={350}
                accessibilityHint={m.canDelete || m.canReport ? tr('Amallar uchun bosib turing') : undefined}
                style={[
                  styles.bubble,
                  m.mine ? [styles.mine, { backgroundColor: c.primary }] : [styles.theirs, { backgroundColor: c.surface, borderColor: c.line }],
                  m.deleted && { backgroundColor: 'transparent', borderStyle: 'dashed', borderWidth: 1, borderColor: c.line },
                  m.pending && { opacity: 0.7 },
                ]}
              >
                <Txt variant="body" color={m.deleted ? c.ink3 : m.mine ? '#FFFFFF' : c.ink} raw={!m.deleted} style={m.deleted ? { fontStyle: 'italic' } : undefined}>
                  {m.deleted ? 'Xabar o‘chirildi' : (m.text ?? '')}
                </Txt>
                <View style={styles.meta}>
                  {m.reported ? (
                    <Txt variant="caption" weight={700} color={m.mine ? '#DBE9FF' : c.warning}>
                      Shikoyat yuborilgan ·
                    </Txt>
                  ) : null}
                  <Txt variant="caption" color={m.mine ? '#DBE9FF' : c.ink3}>
                    {chatTime(m.createdAt)}
                  </Txt>
                  {m.mine && !m.deleted ? (
                    m.pending ? (
                      <Txt variant="caption" color="#DBE9FF">
                        …
                      </Txt>
                    ) : read ? (
                      <CheckCheck size={14} color="#DBE9FF" accessibilityLabel={tr('O‘qildi')} />
                    ) : (
                      <Check size={14} color="#DBE9FF" accessibilityLabel={tr('Yuborildi')} />
                    )
                  ) : null}
                </View>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>

      {thread.canWrite ? (
        <View style={[styles.composer, { borderColor: c.line, backgroundColor: c.surface, paddingBottom: keyboardShown ? 10 : Math.max(insets.bottom, 10) }]}>
          <View style={[styles.inputWrap, { backgroundColor: c.bg, borderColor: c.lineInput }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={tr('Xabar yozing…')}
              placeholderTextColor={c.ink3}
              multiline
              maxLength={CHAT_MAX + 100}
              accessibilityLabel={tr('Xabar matni')}
              style={[styles.input, { color: c.ink, fontFamily: T.fonts.sans[500] }]}
            />
            <Pressable
              onPress={submit}
              disabled={!draft.trim() || draft.trim().length > CHAT_MAX}
              accessibilityRole="button"
              accessibilityLabel={tr('Yuborish')}
              style={({ pressed }) => [styles.send, { backgroundColor: c.primary, opacity: !draft.trim() ? 0.4 : pressed ? 0.85 : 1 }]}
            >
              <ArrowUp size={20} color="#FFFFFF" />
            </Pressable>
          </View>
          {draft.length > CHAT_MAX - 200 ? (
            <Txt variant="caption" color={draft.length > CHAT_MAX ? c.danger : c.ink3} align="right">
              {`${draft.length} / ${CHAT_MAX}`}
            </Txt>
          ) : null}
        </View>
      ) : (
        <View style={[styles.closed, { borderColor: c.line, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Txt variant="caption" color={c.ink3}>
            Bu suhbatga endi yozib bo‘lmaydi: farzand bilan bog‘lanish yoki hisob holati o‘zgargan. Yozishmalar tarixi saqlanib qoladi.
          </Txt>
        </View>
      )}

      <Sheet visible={Boolean(action)} onClose={() => setAction(null)} title={tr('Xabar')}>
        <View style={{ gap: 10 }}>
          {action?.canDelete ? (
            <Button
              title="O‘chirish"
              icon={Trash2}
              variant="danger"
              full
              onPress={() => {
                setConfirm({ kind: 'delete', message: action });
                setAction(null);
              }}
            />
          ) : null}
          {action?.canReport ? (
            <Button
              title="Shikoyat qilish"
              icon={Flag}
              variant="secondary"
              full
              onPress={() => {
                setConfirm({ kind: 'report', message: action });
                setAction(null);
              }}
            />
          ) : null}
        </View>
      </Sheet>
      <ConfirmDialog
        visible={confirm?.kind === 'delete'}
        title="Xabarni o‘chirasizmi?"
        text="Ikkala tomonda ham «Xabar o‘chirildi» deb ko‘rinadi. Yuborilgandan keyin 15 daqiqa ichida o‘chirish mumkin."
        confirmLabel="O‘chirish"
        busy={remove.isPending}
        onConfirm={() => confirm && remove.mutate(confirm.message.id)}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        visible={confirm?.kind === 'report'}
        title="Shikoyat qilish"
        text="Maktab ma’muriyati faqat shu xabarni, uni kim yozganini va kim shikoyat qilganini ko‘radi — suhbatning qolgan qismini emas."
        confirmLabel="Shikoyat yuborish"
        busy={report.isPending}
        onConfirm={() => confirm && report.mutate(confirm.message.id)}
        onCancel={() => setConfirm(null)}
      />
    </KeyboardRoom>
  );
}

const styles = StyleSheet.create({
  about: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  messages: { padding: 14, gap: 8, flexGrow: 1 },
  day: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 3, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, marginVertical: 6 },
  bubble: { maxWidth: '84%', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, borderRadius: 18 },
  mine: { alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', borderTopLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 2 },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingTop: 10, gap: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderWidth: 1, borderRadius: 22, paddingLeft: 14, paddingRight: 5, paddingVertical: 5 },
  input: { flex: 1, fontSize: 16, maxHeight: 140, minHeight: 38, paddingTop: 9, paddingBottom: 9 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  closed: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12 },
});
