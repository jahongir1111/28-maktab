import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { AlertTriangle, ArrowUp, ChevronRight, Copy, History, MessageSquarePlus, RotateCcw, ShieldCheck, Sparkles, Square, Trash2 } from './icons';
import { api, ApiError, errorText } from '../lib/api';
import { streamAssistant } from '../lib/aiStream';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/format';
import { useAiStatus } from '../lib/queries';
import { T, useAppTheme } from '../lib/theme';
import type { AiConversation, AiMessage, AiStatus, SchoolRole } from '../lib/types';
import { Mascot } from './Brand';
import { Sheet, useToast } from './Feedback';
import { KeyboardRoom, useKeyboardShown } from './KeyboardRoom';
import { Markdown } from './Markdown';
import { Badge, Button, EmptyState, ErrorView, IconButton, Skeleton, Txt, useReduceMotion } from './ui';
import { useTr } from '../lib/language';

type Suggestion = { text: string; useMyData?: boolean };

/** Same starter prompts as the website, per role. */
const SUGGESTIONS: Record<SchoolRole, Suggestion[]> = {
  student: [
    { text: 'Bu haftadagi uy vazifalarimni rejalashtirishga yordam ber', useMyData: true },
    { text: 'Kasrlarni qo‘shishni oddiy misol bilan tushuntir' },
    { text: 'Insho yozish uchun qisqa reja tuzishni o‘rgat' },
    { text: 'Ingliz tilida 10 ta kundalik so‘z va misol gaplar' },
  ],
  parent: [
    { text: 'Farzandimning baholari va vazifalari bo‘yicha qisqa xulosa ber', useMyData: true },
    { text: 'Bolani uy vazifasiga qanday rag‘batlantirsam bo‘ladi?' },
    { text: 'Sinf rahbariga xushmuomala xabar yozishga yordam ber' },
  ],
  teacher: [
    { text: '7-sinf uchun kasrlar mavzusida 45 daqiqalik dars rejasi' },
    { text: 'Mavzu bo‘yicha 5 ta test savoli va to‘g‘ri javoblari' },
    { text: 'Ota-onalar majlisi haqida qisqa e’lon matni' },
    { text: 'Bugungi darslarim uchun tayyorgarlik ro‘yxati', useMyData: true },
  ],
  admin: [{ text: 'Ota-onalar majlisi haqida rasmiy e’lon matni' }, { text: 'Maktab tadbiri uchun tayyorgarlik rejasi' }, { text: 'Platformadan foydalanish bo‘yicha ota-onalarga qisqa yo‘riqnoma' }],
};

type Live = {
  pendingUser: string | null;
  userMessageId: string | null;
  doneMessageId: string | null;
  text: string;
  phase: 'waiting' | 'streaming';
  replacing: boolean;
};

/**
 * "Ziyo" chat. Replies stream from the school server (`/api/ai/*`), which holds the
 * provider key, enforces quotas and stores the history — nothing is simulated here.
 * `inTab`: rendered as a tab (own safe-area top inset) instead of a stack screen.
 */
/** A question to ask right away (from a button elsewhere): optionally with records, and for one child. */
export type AssistantAsk = { text: string; useMyData?: boolean; childId?: string | null };

export function AssistantChat({ inTab = false, ask }: { inTab?: boolean; ask?: AssistantAsk }) {
  const status = useAiStatus();
  const insets = useSafeAreaInsets();
  const { c } = useAppTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inTab ? insets.top : 0 }}>
      {status.isPending ? (
        <View style={{ padding: 20, gap: 12 }}>
          <Skeleton height={44} />
          <Skeleton height={140} radius={18} />
          <Skeleton height={60} width="70%" radius={18} style={{ alignSelf: 'flex-end' }} />
        </View>
      ) : status.error || !status.data ? (
        <View style={{ padding: 20 }}>
          <ErrorView error={status.error} onRetry={() => void status.refetch()} />
        </View>
      ) : status.data.enabled && status.data.access && !status.data.access.ok ? (
        <NoAccess message={status.data.access.message} refreshing={status.isRefetching} onRefresh={() => void status.refetch()} />
      ) : status.data.enabled ? (
        <Chat status={status.data} inTab={inTab} ask={ask} />
      ) : (
        <Disabled refreshing={status.isRefetching} onRefresh={() => void status.refetch()} />
      )}
    </View>
  );
}

/** The school's AI rules do not open it for this person now (role, trial, Premium) — said plainly; no payment here. */
function NoAccess({ message, refreshing, onRefresh }: { message: string; refreshing: boolean; onRefresh: () => void }) {
  const { c } = useAppTheme();
  return (
    <ScrollView contentContainerStyle={styles.disabled} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} colors={[c.primary]} />}>
      <Mascot size={120} float />
      <Txt variant="titleMd" align="center" accessibilityRole="header">
        AI yordamchi hozircha yopiq
      </Txt>
      <Txt variant="body" color={c.ink3} align="center" style={{ maxWidth: 360 }}>
        {message}
      </Txt>
    </ScrollView>
  );
}

function Disabled({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) {
  const { user } = useAuth();
  const { c } = useAppTheme();
  return (
    <ScrollView contentContainerStyle={styles.disabled} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} colors={[c.primary]} />}>
      <Mascot size={120} float />
      <Txt variant="titleMd" align="center" accessibilityRole="header">
        AI yordamchi hali yoqilmagan
      </Txt>
      <Txt variant="body" color={c.ink3} align="center" style={{ maxWidth: 360 }}>
        {user?.role === 'admin'
          ? 'Yordamchini yoqish uchun serverdagi .env fayliga AI kalitlaridan kamida bittasini yozing (ANTHROPIC_API_KEY, OPENAI_API_KEY yoki GEMINI_API_KEY) va saytni qayta ishga tushiring. Kalitlar faqat serverda saqlanadi — ilovaga hech qachon yuborilmaydi. Holat va tekshiruv: saytda «AI sozlamalari».'
          : 'Maktab ma’muriyati yordamchini yoqqanidan so‘ng u shu yerda ishlaydi: darslarni tushuntiradi, reja tuzishga va matn yozishga yordam beradi.'}
      </Txt>
    </ScrollView>
  );
}

function Chat({ status, inTab, ask }: { status: AiStatus; inTab: boolean; ask?: AssistantAsk }) {
  const tr = useTr();
  const { user } = useAuth();
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const reduce = useReduceMotion();

  const [convId, setConvId] = useState<string | null>(null);
  const convs = useQuery({ queryKey: ['ai-convs'], queryFn: () => api.get<{ items: AiConversation[] }>('/api/ai/conversations').then((r) => r.items) });
  const conv = useQuery({
    queryKey: ['ai-conv', convId],
    queryFn: () => api.get<{ conversation: AiConversation; messages: AiMessage[] }>(`/api/ai/conversations/${convId}`),
    enabled: Boolean(convId),
    retry: false,
  });

  const [draft, setDraft] = useState('');
  const [useMyData, setUseMyData] = useState(false);
  // A parent's question about one child keeps using only that child's records in this chat.
  const [childId, setChildId] = useState<string | null>(null);
  const asked = useRef(false);
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'one'; id: string; title: string } | { kind: 'all' } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const nearBottom = useRef(true);
  const mounted = useRef(true);
  // Deltas arrive many times per second: batch them so the reply re-renders ~20×/s at most.
  const pendingText = useRef('');
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abortRef.current?.abort();
      if (flushTimer.current) clearTimeout(flushTimer.current);
    };
  }, []);

  const busy = live !== null;
  const messages = conv.data?.messages ?? [];

  const flush = useCallback(() => {
    flushTimer.current = null;
    const t = pendingText.current;
    pendingText.current = '';
    if (t && mounted.current) setLive((l) => (l ? { ...l, phase: 'streaming', text: l.text + t } : l));
  }, []);

  async function run(path: string, body: unknown, opts: { pendingUser: string | null; replacing: boolean }) {
    setError(null);
    nearBottom.current = true;
    pendingText.current = '';
    setLive({ pendingUser: opts.pendingUser, userMessageId: null, doneMessageId: null, text: '', phase: 'waiting', replacing: opts.replacing });
    AccessibilityInfo.announceForAccessibility('Ziyo javob yozmoqda');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let activeId = convId;
    try {
      await streamAssistant(
        path,
        body,
        {
          onStart: (d) => {
            activeId = d.conversation.id;
            setLive((l) => (l ? { ...l, userMessageId: d.userMessage?.id ?? null } : l));
            setConvId(d.conversation.id);
          },
          onDelta: (t) => {
            pendingText.current += t;
            if (!flushTimer.current) flushTimer.current = setTimeout(flush, 50);
          },
          onDone: (d) => {
            flush();
            setLive((l) => (l ? { ...l, doneMessageId: d.message.id } : l));
            AccessibilityInfo.announceForAccessibility('Javob tayyor');
          },
          onError: (e) => {
            flush();
            setError(e.message);
            AccessibilityInfo.announceForAccessibility(e.message);
          },
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) {
        const msg = e instanceof ApiError ? e.message : 'Javob olishda xatolik yuz berdi.';
        setError(msg);
        AccessibilityInfo.announceForAccessibility(msg);
        if (e instanceof ApiError && opts.pendingUser) setDraft(opts.pendingUser); // nothing was saved: give the text back
      }
    } finally {
      if (flushTimer.current) clearTimeout(flushTimer.current);
      flushTimer.current = null;
      pendingText.current = '';
      abortRef.current = null;
      if (mounted.current) {
        // A new conversation's first load starts as soon as the server names it — before the answer is
        // saved. If it is still on its way (short answer, slow mobile network), the refresh below would
        // just wait for it and show the question without the answer: drop it so the server is asked again.
        if (activeId) await qc.cancelQueries({ queryKey: ['ai-conv', activeId] });
        await Promise.all([
          activeId ? qc.invalidateQueries({ queryKey: ['ai-conv', activeId] }) : Promise.resolve(),
          qc.invalidateQueries({ queryKey: ['ai-convs'] }),
          qc.invalidateQueries({ queryKey: ['ai-status'] }),
        ]);
        if (mounted.current) setLive(null);
      }
    }
  }

  function send(text: string, withData = useMyData, child: string | null = childId, conversationId: string | null = convId) {
    const content = text.trim();
    if (!content || busy) return;
    setDraft('');
    void run('/api/ai/chat', { conversationId, content, useMyData: withData, ...(child ? { childId: child } : {}) }, { pendingUser: content, replacing: false });
  }

  function retry() {
    if (!convId || busy) return;
    void run(`/api/ai/conversations/${convId}/retry`, { useMyData, ...(childId ? { childId } : {}) }, { pendingUser: null, replacing: true });
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: asks once per opened screen
  useEffect(() => {
    if (!ask?.text || asked.current) return;
    asked.current = true;
    if (ask.useMyData) setUseMyData(true);
    if (ask.childId) setChildId(ask.childId);
    send(ask.text, Boolean(ask.useMyData), ask.childId ?? null, null);
  }, [ask?.text]);

  function newChat() {
    if (busy) return;
    setChildId(null);
    setConvId(null);
    setError(null);
    setHistoryOpen(false);
  }

  async function copy(text: string) {
    try {
      await Clipboard.setStringAsync(text);
      toast('Javob nusxalandi');
    } catch {
      toast('Nusxa olib bo‘lmadi', 'error');
    }
  }

  async function doDelete() {
    if (!confirm || deleting) return;
    setDeleting(true);
    try {
      if (confirm.kind === 'one') {
        await api.del(`/api/ai/conversations/${confirm.id}`);
        if (confirm.id === convId) setConvId(null);
        toast('Suhbat o‘chirildi');
      } else {
        await api.del('/api/ai/conversations');
        setConvId(null);
        setHistoryOpen(false);
        toast('Barcha suhbatlar o‘chirildi');
      }
      qc.removeQueries({ queryKey: ['ai-conv'] });
      await qc.invalidateQueries({ queryKey: ['ai-convs'] });
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setDeleting(false);
      setConfirm(null);
    }
  }

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    nearBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 160;
  };

  // Hide the reply that is being regenerated during a retry.
  let shown = messages;
  if (live?.replacing) {
    let cut = shown.length;
    while (cut > 0 && shown[cut - 1]!.role === 'assistant' && shown[cut - 1]!.id !== live.doneMessageId) cut--;
    shown = shown.slice(0, cut);
  }
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const empty = !convId && !live;
  const showPendingUser = Boolean(live?.pendingUser && !(live.userMessageId && messages.some((m) => m.id === live.userMessageId)));
  const showLive = Boolean(live && !(live.doneMessageId && messages.some((m) => m.id === live.doneMessageId)));

  return (
    // The question box stays right above the keyboard on Android too (components/KeyboardRoom.tsx).
    <KeyboardRoom>
      {/* Toolbar */}
      <View style={[styles.toolbar, { borderColor: c.line }]}>
        <IconButton icon={History} label="Suhbatlar tarixi" onPress={() => setHistoryOpen(true)} />
        <Mascot size={34} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="titleSm" style={{ fontFamily: T.fonts.display[700] }}>
            Ziyo
          </Txt>
          <Txt variant="caption" color={c.ink3} numberOfLines={1}>
            {conv.data?.conversation.title ?? 'AI yordamchi'}
          </Txt>
        </View>
        <IconButton icon={MessageSquarePlus} label="Yangi suhbat" onPress={newChat} disabled={busy || empty} />
      </View>

      {/* Messages */}
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.messages}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScroll={onScroll}
        scrollEventThrottle={64}
        onContentSizeChange={() => {
          if (nearBottom.current && !empty) scrollRef.current?.scrollToEnd({ animated: !reduce });
        }}
        // The keyboard opened or closed: the conversation stays at its newest reply if it was there.
        onLayout={() => {
          if (nearBottom.current && !empty) scrollRef.current?.scrollToEnd({ animated: false });
        }}
        accessibilityLabel="Xabarlar"
      >
        {empty ? (
          <View style={styles.empty}>
            <Mascot size={104} float />
            <Txt variant="titleMd" align="center" accessibilityRole="header">
              Salom! Men Ziyo — 28-Global maktab AI yordamchisiman.
            </Txt>
            <Txt variant="bodySm" color={c.ink3} align="center" style={{ maxWidth: 360 }}>
              Mavzuni tushuntirish, reja tuzish yoki matn yozishda yordam beraman. Quyidagilardan birini tanlang yoki o‘z savolingizni yozing.
            </Txt>
            <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 6 }}>
              {(user && user.role !== 'super_admin' ? SUGGESTIONS[user.role] : []).map((s) => (
                <Pressable
                  key={s.text}
                  onPress={() => {
                    if (s.useMyData) setUseMyData(true);
                    send(s.text, s.useMyData ?? useMyData);
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.text}${s.useMyData ? ', kabinet ma’lumoti bilan' : ''}`}
                  style={({ pressed }) => [styles.suggestion, { backgroundColor: pressed ? c.surface2 : c.surface, borderColor: c.line }]}
                >
                  <Sparkles size={16} color={c.gold} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Txt variant="bodySm" weight={600}>
                      {s.text}
                    </Txt>
                    {s.useMyData ? <Badge text="kabinet ma’lumoti bilan" tone="blue" /> : null}
                  </View>
                  <ChevronRight size={16} color={c.ink3} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : conv.isPending && convId && !live ? (
          <View style={{ gap: 12 }}>
            <Skeleton height={56} width="70%" radius={18} style={{ alignSelf: 'flex-end' }} />
            <Skeleton height={140} width="88%" radius={18} />
          </View>
        ) : conv.error && !live ? (
          <EmptyState title="Suhbat topilmadi" text="U o‘chirilgan bo‘lishi mumkin. Yangi suhbat boshlang." action={<Button title="Yangi suhbat" onPress={newChat} />} />
        ) : (
          <>
            {shown.map((m) => (
              <Bubble key={m.id} m={m} onCopy={copy} onRetry={m.id === lastAssistant?.id && !busy ? retry : undefined} />
            ))}
            {showPendingUser && live?.pendingUser ? <UserBubble text={live.pendingUser} /> : null}
            {showLive && live ? (
              <View style={styles.botRow} accessibilityLiveRegion="polite">
                <Mascot size={28} />
                <View style={[styles.botBubble, { backgroundColor: c.surface, borderColor: c.line }]}>{live.phase === 'waiting' ? <Typing /> : <Markdown text={live.text} />}</View>
              </View>
            ) : null}
          </>
        )}
        {error ? (
          <View style={[styles.error, { backgroundColor: c.dangerSoft, borderColor: c.danger }]} accessibilityRole="alert">
            <AlertTriangle size={18} color={c.danger} />
            <View style={{ flex: 1, gap: 10 }}>
              <Txt variant="bodySm" color={c.danger}>
                {error}
              </Txt>
              {convId && !busy ? <Button title="Qayta urinish" icon={RotateCcw} size="sm" variant="secondary" onPress={retry} /> : null}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Composer */}
      <View style={[styles.composer, { borderColor: c.line, backgroundColor: c.surface, paddingBottom: inTab || keyboardShown ? 10 : Math.max(insets.bottom, 10) }]}>
        <View style={[styles.inputWrap, { backgroundColor: c.bg, borderColor: c.lineInput }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={tr('Savolingizni yozing…')}
            placeholderTextColor={c.ink3}
            multiline
            maxLength={4000}
            accessibilityLabel="Savolingiz"
            style={[styles.input, { color: c.ink, fontFamily: T.fonts.sans[500] }]}
          />
          {busy ? (
            <Pressable onPress={() => abortRef.current?.abort()} accessibilityRole="button" accessibilityLabel="Javobni to‘xtatish" style={[styles.send, { backgroundColor: c.ink }]}>
              <Square size={15} color={c.bg} fill={c.bg} />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => send(draft)}
              disabled={!draft.trim()}
              accessibilityRole="button"
              accessibilityLabel="Yuborish"
              accessibilityState={{ disabled: !draft.trim() }}
              style={({ pressed }) => [styles.send, { backgroundColor: c.primary, opacity: !draft.trim() ? 0.4 : pressed ? 0.85 : 1 }]}
            >
              <ArrowUp size={20} color="#FFFFFF" strokeWidth={2.4} />
            </Pressable>
          )}
        </View>
        <View style={styles.toggleRow}>
          <Switch value={useMyData} onValueChange={setUseMyData} trackColor={{ false: c.surface3, true: c.primary }} thumbColor="#FFFFFF" accessibilityLabel="Kabinet ma’lumotlarimdan foydalanish" />
          <View style={{ flex: 1 }}>
            <Txt variant="caption" weight={700} color={c.ink2}>
              Kabinet ma’lumotlarimdan foydalanish
            </Txt>
            <Txt variant="caption" color={c.ink3}>
              {useMyData ? 'Jadval, vazifa va baholaringiz (ismsiz) AI xizmatiga yuboriladi.' : 'Savollar AI xizmatiga yuboriladi. Shaxsiy ma’lumot yozmang.'}
            </Txt>
          </View>
          {draft.length > 3500 ? (
            <Txt variant="caption" color={c.ink3}>
              {draft.length}/4000
            </Txt>
          ) : null}
        </View>
      </View>

      {/* History */}
      <Sheet
        visible={historyOpen}
        onClose={() => {
          if (deleting) return;
          setHistoryOpen(false);
          setConfirm(null);
        }}
        title={confirm ? undefined : 'Suhbatlar'}
      >
        {confirm ? (
          <View style={{ gap: 16 }}>
            <Txt variant="titleMd" accessibilityRole="header">
              {confirm.kind === 'all' ? 'Barcha suhbatlar o‘chirilsinmi?' : 'Suhbat o‘chirilsinmi?'}
            </Txt>
            <Txt variant="body">
              {confirm.kind === 'all'
                ? 'Barcha suhbatlaringiz va javoblar butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi.'
                : `«${confirm.title}» suhbati butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi.`}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Bekor qilish" variant="secondary" onPress={() => setConfirm(null)} disabled={deleting} style={{ flex: 1 }} />
              <Button title="O‘chirish" variant="danger" icon={Trash2} loading={deleting} onPress={() => void doDelete()} style={{ flex: 1 }} />
            </View>
          </View>
        ) : (
          <>
            <Button title="Yangi suhbat" icon={MessageSquarePlus} full onPress={newChat} disabled={busy} />
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 4 }}>
              {convs.isPending ? (
                <Skeleton height={120} />
              ) : convs.error ? (
                <ErrorView error={convs.error} onRetry={() => void convs.refetch()} />
              ) : (convs.data ?? []).length === 0 ? (
                <Txt variant="bodySm" color={c.ink3} style={{ paddingVertical: 12 }}>
                  Hali suhbat yo‘q. Birinchi savolingizni yozing.
                </Txt>
              ) : (
                (convs.data ?? []).map((item) => {
                  const active = item.id === convId;
                  return (
                    <View key={item.id} style={[styles.convRow, { backgroundColor: active ? c.primarySoft : 'transparent' }]}>
                      <Pressable
                        style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 12, minHeight: 52 }}
                        disabled={busy}
                        onPress={() => {
                          setConvId(item.id);
                          setError(null);
                          setHistoryOpen(false);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${item.title}, ${fmtDateTime(item.updatedAt)}`}
                      >
                        <Txt variant="body" weight={700} numberOfLines={1}>
                          {item.title}
                        </Txt>
                        <Txt variant="caption" color={c.ink3}>
                          {fmtDateTime(item.updatedAt)}
                        </Txt>
                      </Pressable>
                      <IconButton
                        icon={Trash2}
                        label={`«${item.title}» suhbatini o‘chirish`}
                        color={c.ink3}
                        size={18}
                        disabled={busy}
                        onPress={() => setConfirm({ kind: 'one', id: item.id, title: item.title })}
                      />
                    </View>
                  );
                })
              )}
            </ScrollView>
            <View style={styles.historyFoot}>
              <Txt variant="caption" color={c.ink3}>
                Bugun: {status.usedToday}/{status.dailyLimit} javob
              </Txt>
              {(convs.data?.length ?? 0) > 0 ? <Button title="Hammasini o‘chirish" icon={Trash2} variant="ghost" size="sm" onPress={() => setConfirm({ kind: 'all' })} disabled={busy} /> : null}
            </View>
          </>
        )}
      </Sheet>
    </KeyboardRoom>
  );
}

function UserBubble({ text, usedContext }: { text: string; usedContext?: boolean }) {
  const { c } = useAppTheme();
  return (
    <View style={[styles.userBubble, { backgroundColor: c.primary }]}>
      <Txt variant="body" color="#FFFFFF" selectable>
        {text}
      </Txt>
      {usedContext ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
          <ShieldCheck size={12} color="#CFE3FF" />
          <Txt variant="caption" color="#CFE3FF">
            kabinet ma’lumoti bilan
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

function Bubble({ m, onCopy, onRetry }: { m: AiMessage; onCopy: (t: string) => void; onRetry?: () => void }) {
  const { c } = useAppTheme();
  if (m.role === 'user') return <UserBubble text={m.content} usedContext={m.usedContext} />;
  return (
    <View style={styles.botRow}>
      <Mascot size={28} />
      <View style={[styles.botBubble, { backgroundColor: c.surface, borderColor: c.line }]}>
        {m.content ? (
          <Markdown text={m.content} />
        ) : (
          <Txt variant="bodySm" color={c.ink3}>
            Javob olinmadi.
          </Txt>
        )}
        {m.status !== 'complete' ? (
          <View style={{ marginTop: 8 }}>
            <Badge text={m.status === 'interrupted' ? 'To‘xtatildi' : 'Xatolik'} tone={m.status === 'interrupted' ? 'orange' : 'red'} />
          </View>
        ) : null}
        <View style={styles.actions}>
          {m.content ? <Button title="Nusxa" icon={Copy} variant="ghost" size="sm" onPress={() => onCopy(m.content)} accessibilityLabel="Javobni nusxalash" /> : null}
          {onRetry ? <Button title="Qayta yozish" icon={RotateCcw} variant="ghost" size="sm" onPress={onRetry} accessibilityLabel="Javobni qayta yozdirish" /> : null}
        </View>
      </View>
    </View>
  );
}

function Typing() {
  const { c } = useAppTheme();
  const reduce = useReduceMotion();
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(
      Animated.stagger(
        160,
        dots.map((d) => Animated.sequence([Animated.timing(d, { toValue: 1, duration: 280, useNativeDriver: true }), Animated.timing(d, { toValue: 0.3, duration: 280, useNativeDriver: true })])),
      ),
    );
    loop.start();
    return () => loop.stop();
  }, [dots, reduce]);
  if (reduce) {
    return (
      <Txt variant="bodySm" color={c.ink3}>
        Ziyo o‘ylamoqda…
      </Txt>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 6, paddingVertical: 6 }} accessible accessibilityLabel="Ziyo o‘ylamoqda">
      {dots.map((d, i) => (
        <Animated.View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.primaryText, opacity: d }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  disabled: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  messages: { padding: 16, gap: 14, flexGrow: 1 },
  empty: { alignItems: 'center', gap: 10, paddingTop: 12 },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, minHeight: 52 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderBottomRightRadius: 6 },
  botRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  botBubble: { flex: 1, padding: 14, borderRadius: 18, borderTopLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 8, marginLeft: -10 },
  error: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  inputWrap: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderWidth: 1, borderRadius: 22, paddingLeft: 14, paddingRight: 5, paddingVertical: 5 },
  input: { flex: 1, fontSize: 16, maxHeight: 140, minHeight: 38, paddingTop: 9, paddingBottom: 9 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  convRow: { flexDirection: 'row', alignItems: 'center', borderRadius: T.radius.md },
  historyFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
});
