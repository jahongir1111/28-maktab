import { useEffect, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { CalendarClock, CheckCircle2, Copy, Crown, Gift, ReceiptText, Send, ShieldCheck, Sparkles, Star, Video } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Badge, Button, Card, EmptyState, SectionTitle, Skeleton, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, fmtDay, fmtSom, type Tone } from '../../lib/format';
import { usePaymentInfo, useSubscription } from '../../lib/queries';
import { PLAY_STORE } from '../../lib/store';
import { T, useAppTheme } from '../../lib/theme';
import type { ManualPaymentInfo, PaymentRequest, PaymentRequestCode, PremiumStatus } from '../../lib/types';

/** Order statuses exactly as in the bots and on the website (CREATED … EXPIRED). */
const STATUS_TONE: Record<PaymentRequestCode, Tone> = {
  CREATED: 'blue',
  WAITING_FOR_RECEIPT: 'orange',
  RECEIPT_SUBMITTED: 'blue',
  UNDER_REVIEW: 'blue',
  APPROVED: 'green',
  REJECTED: 'red',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
};
const OPEN_CODES: PaymentRequestCode[] = ['WAITING_FOR_RECEIPT', 'RECEIPT_SUBMITTED', 'UNDER_REVIEW'];

/**
 * Premium: what it opens, the status, the orders — and the purchase, which happens only in the
 * Premium bot (@super_adminuz_bot): a card transfer and an administrator's approval. The same data
 * and the same rules as the website's Premium page. In the Google Play build (lib/store.ts) there is no way to
 * buy and nothing that sends people to pay elsewhere: what Premium opens, the free trial and the status only.
 */
export default function PremiumScreen() {
  const { user } = useAuth();
  const buyer = user?.role === 'student' || user?.role === 'parent';
  const info = usePaymentInfo(buyer);
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  // Coming back from Telegram (order, receipt, approval): show the new state at once.
  useEffect(() => {
    if (!buyer) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void qc.invalidateQueries({ queryKey: ['payment-requests'] });
        void qc.invalidateQueries({ queryKey: ['subscription'] });
      }
    });
    return () => sub.remove();
  }, [buyer, qc]);

  return (
    <Screen
      header={false}
      refreshing={refreshing}
      onRefresh={
        buyer
          ? () => {
              setRefreshing(true);
              void Promise.all([info.refetch(), qc.invalidateQueries({ queryKey: ['subscription'] })]).finally(() => setRefreshing(false));
            }
          : undefined
      }
    >
      {!buyer ? (
        <Card>
          <View style={{ gap: 8 }}>
            <Txt variant="titleSm">Premium sizga bepul</Txt>
            <Txt variant="bodySm">
              {PLAY_STORE
                ? 'Ma’muriyat va o‘qituvchilar uchun obuna kerak emas — hamma imkoniyat ochiq.'
                : 'Ma’muriyat va o‘qituvchilar uchun obuna kerak emas — hamma imkoniyat ochiq. To‘lov cheklarini @super_adminuz_bot da yoki saytdagi «Karta to‘lovlari» bo‘limida tekshirasiz.'}
            </Txt>
          </View>
        </Card>
      ) : (
        <Async q={info} skeleton={<Skeleton height={320} radius={20} />}>
          {(d) => (
            <>
              <Benefits />
              <Trial />
              {PLAY_STORE ? null : <Buy d={d} />}
              <StatusCard premium={d.status} />
              {user && !PLAY_STORE ? <MyId id={user.id} /> : null}
              {PLAY_STORE ? null : <Orders items={d.requests} />}
            </>
          )}
        </Async>
      )}
    </Screen>
  );
}

function Benefits() {
  const { user } = useAuth();
  const parent = user?.role === 'parent';
  const items = [
    { icon: Star, title: parent ? 'Farzandingizning 3 oygacha bo‘lgan baholari va davomati' : '3 oygacha bo‘lgan baholar va davomat', text: 'Bepul — faqat oxirgi 3 kun.' },
    { icon: ReceiptText, title: '3 oylik hisobot', text: 'Fanlar bo‘yicha o‘rtacha, davomat, vazifalar.' },
    { icon: Sparkles, title: parent ? 'Ziyo 3 oylik natijalarni tushuntiradi' : 'Ziyo 3 oylik natijalaringizni tahlil qiladi', text: 'Faqat haqiqiy baholar asosida.' },
    {
      icon: Video,
      title: 'Jonli dars yozuvlari — yuqori sifatda va saqlab olish bilan',
      text: parent ? 'Bepul — standart sifatda, dars tugaganidan keyin 3 kun. Ota-onalar majlisi yozuvi hamma uchun bepul.' : 'Bepul — standart sifatda (360p), dars tugaganidan keyin 3 kun.',
    },
  ];
  return (
    <LinearGradient colors={['#0F2A57', '#06152E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.band}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={styles.crown}>
          <Crown size={22} color="#06152E" />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="caption" color="#FFC94D" weight={800}>
            28-Global maktab PREMIUM
          </Txt>
          <Txt variant="titleMd" color="#FFFFFF" accessibilityRole="header">
            Nima ochiladi
          </Txt>
        </View>
      </View>
      {items.map((b) => (
        <View key={b.title} style={styles.benefit}>
          <b.icon size={18} color="#FFC94D" />
          <View style={{ flex: 1 }}>
            <Txt variant="body" weight={700} color="#FFFFFF">
              {b.title}
            </Txt>
            <Txt variant="caption" color="#C6D3EA">
              {b.text}
            </Txt>
          </View>
        </View>
      ))}
    </LinearGradient>
  );
}

/** The once-only free 3-day trial: no card, ends by itself, never becomes a paid subscription. */
function Trial() {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const sub = useSubscription();
  const start = useMutation({
    mutationFn: () => api.post('/api/me/premium/trial'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['subscription'] });
      void qc.invalidateQueries({ queryKey: ['payment-requests'] });
      void qc.invalidateQueries({ queryKey: ['overview'] });
      toast('Bepul sinov boshlandi — 3 kun Premium');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const d = sub.data;
  if (!d) return null;
  const used = d.periods?.some((p) => p.trial);
  if (!d.trial?.available) {
    if (!used) return null;
    return (
      <Card>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Gift size={20} color={c.gold} />
          <Txt variant="bodySm" style={{ flex: 1 }}>
            {d.premium.source === 'trial' && d.premium.until
              ? `Bepul sinov davom etmoqda — ${fmtDay(d.premium.until)} gacha. Tugagach o‘zi to‘xtaydi, to‘lov olinmaydi.`
              : 'Bepul sinovdan foydalangansiz (bir marta beriladi).'}
          </Txt>
        </View>
      </Card>
    );
  }
  return (
    <Card>
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Gift size={22} color={c.gold} />
          <Txt variant="titleSm" style={{ flex: 1 }}>
            {d.trial.days} kun Premium — bepul
          </Txt>
        </View>
        <Txt variant="bodySm" color={c.ink2}>
          Bir martalik bepul sinov: hamma Premium imkoniyatlari {d.trial.days} kun ochiladi. Karta kerak emas, sinov tugagach o‘zi to‘xtaydi va pullik obunaga aylanmaydi — tugashidan bir kun oldin
          eslatma keladi.
        </Txt>
        <Button title="Bepul sinovni boshlash" icon={Gift} variant="gold" full loading={start.isPending} onPress={() => start.mutate()} />
      </View>
    </Card>
  );
}

const STEPS = ['Telegram bog‘langan', 'Botda buyurtma va karta', 'Chek yuborish', 'Administrator tasdig‘i'];

function Buy({ d }: { d: ManualPaymentInfo }) {
  const { c } = useAppTheme();
  const [planId, setPlanId] = useState(d.plans[0]?.id ?? '');
  const link = useMutation({
    mutationFn: () => api.post<{ deepLink: string; botUsername: string }>('/api/me/premium/bot-link', { planId: planId || null }),
    // The order, the card and the receipt are all in the bot — nothing about the payment is entered here.
    onSuccess: (r) => void Linking.openURL(r.deepLink),
  });
  const open = d.requests.find((r) => OPEN_CODES.includes(r.statusCode)) ?? null;
  const current = d.telegramLinked ? 1 : 0;
  const monthly = d.plans.find((x) => x.months === 1)?.priceSom ?? 0;
  return (
    <Card>
      <View style={{ gap: 14 }}>
        {/* Wraps on narrow phones: the bot's name never gets clipped. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, rowGap: 6 }}>
          <SectionTitle title={d.status.active ? 'Premiumni uzaytirish' : 'Tarifni tanlang'} />
          <Badge text={`@${d.premiumBot ?? 'super_adminuz_bot'}`} tone="blue" />
        </View>
        {d.status.active && d.status.until ? (
          <Txt variant="caption" color={c.ink3}>
            Yangi muddat joriy Premium tugagach ({fmtDay(d.status.until)}) boshlanadi.
          </Txt>
        ) : null}
        <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Tarif">
          {d.plans.map((x) => {
            const on = x.id === planId;
            const perMonth = Math.round(x.priceSom / x.months);
            const saving = monthly && perMonth < monthly ? Math.round((1 - perMonth / monthly) * 100) : 0;
            return (
              <Pressable
                key={x.id}
                onPress={() => setPlanId(x.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${x.title}, ${fmtSom(x.priceSom)}`}
                style={[styles.plan, { borderColor: on ? c.goldBright : c.line, backgroundColor: on ? c.goldSoft : c.surface }]}
              >
                <Txt variant="body" weight={700} color={c.ink2}>
                  {x.title}
                </Txt>
                <Txt variant="titleSm" style={{ fontFamily: T.fonts.display[700] }}>
                  {fmtSom(x.priceSom)}
                </Txt>
                <Txt variant="caption" color={c.ink3}>
                  {x.months > 1 ? `oyiga ≈ ${fmtSom(perMonth)}` : 'har oy'}
                </Txt>
                {saving > 0 ? <Badge text={`−${saving}%`} tone="green" /> : null}
              </Pressable>
            );
          })}
        </View>

        <View style={{ gap: 6 }} accessibilityLabel="Sotib olish bosqichlari">
          {STEPS.map((title, i) => {
            const done = i < current;
            const now = i === current;
            return (
              <View key={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={[styles.stepDot, { backgroundColor: done ? c.success : now ? c.primary : c.line }]}>
                  {done ? (
                    <CheckCircle2 size={14} color="#FFFFFF" />
                  ) : (
                    <Txt variant="caption" weight={800} color={now ? '#FFFFFF' : c.ink3}>
                      {i + 1}
                    </Txt>
                  )}
                </View>
                <Txt variant="bodySm" weight={now ? 700 : 400} color={done || now ? c.ink : c.ink3}>
                  {title}
                </Txt>
              </View>
            );
          })}
        </View>

        {open ? (
          <View style={[styles.notice, { backgroundColor: c.primarySoft }]} accessibilityLiveRegion="polite">
            <Txt variant="body" weight={700}>
              Ochiq buyurtma №{open.number}: {open.statusLabel}
            </Txt>
            <Txt variant="caption" color={c.ink2}>
              {open.statusCode === 'WAITING_FOR_RECEIPT' ? 'Chekni @super_adminuz_bot ga yuboring.' : 'Administrator chekni bank tushumi bilan solishtirib tekshirmoqda.'}
            </Txt>
          </View>
        ) : null}
        {!d.cardPaymentsOn ? (
          <Txt variant="bodySm" color={c.warning}>
            Karta orqali to‘lov hozircha yoqilmagan — maktab ma’muriyatiga murojaat qiling.
          </Txt>
        ) : null}

        {!d.telegramLinked ? (
          <View style={{ gap: 10 }}>
            <Txt variant="bodySm" color={c.ink2}>
              Avval Telegram akkauntingizni @{d.accountBot ?? 'user28_cod_bot'} orqali bog‘lang — Premium boti sizni shu orqali taniydi.
            </Txt>
            <Button title="Telegram akkauntini bog‘lash" icon={ShieldCheck} variant="gold" full onPress={() => router.push('/telegram')} />
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {link.error ? <Txt color={c.danger}>{errorText(link.error)}</Txt> : null}
            <Button title="Premium sotib olish" icon={Send} variant="gold" full loading={link.isPending} disabled={!planId || !d.premiumBot || !d.cardPaymentsOn} onPress={() => link.mutate()} />
            {!d.premiumBot ? (
              <Txt variant="caption" color={c.warning}>
                Premium boti hozircha ishga tushmagan. Birozdan so‘ng urinib ko‘ring.
              </Txt>
            ) : null}
            <Txt variant="caption" color={c.ink3}>
              Telegram ochiladi: bot buyurtma raqami va karta ma’lumotini beradi, chekni o‘sha yerga yuborasiz. Chek — hali to‘lov emas: administrator pul tushganini tekshirgach Premium yoqiladi.
            </Txt>
          </View>
        )}
      </View>
    </Card>
  );
}

/** The person's internal ID: what they tell the administration about Premium (never a username). */
function MyId({ id }: { id: string }) {
  const { c } = useAppTheme();
  const toast = useToast();
  return (
    <Card>
      <View style={{ gap: 8 }}>
        <Txt variant="titleSm" accessibilityRole="header">
          Sizning ID raqamingiz
        </Txt>
        <Txt variant="bodySm" selectable style={[styles.userId, { borderColor: c.line, backgroundColor: c.surface2 }]} accessibilityLabel={`ID raqamingiz: ${id}`}>
          {id}
        </Txt>
        <Button
          title="Nusxalash"
          icon={Copy}
          size="sm"
          variant="secondary"
          onPress={() =>
            void Clipboard.setStringAsync(id).then(
              () => toast('ID nusxalandi'),
              () => toast('Nusxa olib bo‘lmadi', 'error'),
            )
          }
        />
        <Txt variant="caption" color={c.ink3}>
          Premium bo‘yicha murojaat qilsangiz, shu raqamni ayting. Parolingizni hech kimga aytmang.
        </Txt>
      </View>
    </Card>
  );
}

function StatusCard({ premium: p }: { premium: PremiumStatus }) {
  const { c } = useAppTheme();
  return (
    <Card>
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Txt variant="titleSm" accessibilityRole="header">
            Obuna holati
          </Txt>
          <Badge text={p.active ? 'faol' : 'faol emas'} tone={p.active ? 'gold' : 'neutral'} />
        </View>
        {!p.active ? (
          <Txt variant="bodySm" color={c.ink3}>
            Hozir Premium yo‘q. Bepul: oxirgi 3 kunlik baholar va davomat.
          </Txt>
        ) : (
          <View style={styles.facts}>
            {[
              ['Tarif', p.plan?.title ?? '—'],
              ['To‘lov summasi', p.source === 'free' ? 'Bepul — administrator bergan' : p.amountSom !== null ? fmtSom(p.amountSom) : '—'],
              ['Boshlangan', p.startsAt ? fmtDay(p.startsAt) : '—'],
              ['Tugaydi', p.until ? fmtDay(p.until) : '—'],
              ['Qolgan kunlar', String(p.daysLeft)],
            ].map(([k, v]) => (
              <View key={k} style={[styles.fact, { borderColor: c.line }]}>
                <Txt variant="caption" color={c.ink3}>
                  {k}
                </Txt>
                <Txt variant="body" weight={800}>
                  {v}
                </Txt>
              </View>
            ))}
          </View>
        )}
        {p.active && p.daysLeft <= 3 ? (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <CalendarClock size={18} color={c.warning} />
            <Txt variant="bodySm" color={c.warning} style={{ flex: 1 }}>
              Premium {p.daysLeft <= 1 ? 'ertaga' : `${p.daysLeft} kundan so‘ng`} tugaydi. Uzaytirsangiz, yangi muddat joriy muddat tugagach boshlanadi.
            </Txt>
          </View>
        ) : null}
      </View>
    </Card>
  );
}

function Orders({ items }: { items: PaymentRequest[] }) {
  const { c } = useAppTheme();
  return (
    <Card>
      <SectionTitle title="To‘lovlar tarixi" />
      <View style={{ marginTop: 8 }}>
        {items.length === 0 ? (
          <EmptyState icon={ReceiptText} title="Hali buyurtma yo‘q" compact />
        ) : (
          items.map((r) => (
            <View key={r.id} style={[styles.historyRow, { borderColor: c.line }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="body" weight={700}>
                  №{r.number} · {r.planTitle} · {fmtSom(r.amountSom)}
                </Txt>
                <Txt variant="caption" color={c.ink3}>
                  {fmtDateTime(r.createdAt)}
                </Txt>
                {r.statusCode === 'REJECTED' && r.reviewNote ? (
                  <Txt variant="caption" color={c.danger}>
                    Sabab: {r.reviewNote}
                  </Txt>
                ) : null}
              </View>
              <Badge text={r.statusLabel} tone={r.refunded ? 'red' : (STATUS_TONE[r.statusCode] ?? 'neutral')} />
            </View>
          ))
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  userId: { fontFamily: 'monospace', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1 },
  band: { borderRadius: 24, padding: 18, gap: 12 },
  crown: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#FFC94D', alignItems: 'center', justifyContent: 'center' },
  benefit: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(157,177,208,0.18)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  plan: { flexBasis: '47%', flexGrow: 1, gap: 4, padding: 14, borderRadius: 16, borderWidth: 1.5, minHeight: 104 },
  stepDot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  notice: { borderRadius: T.radius.md, padding: 14, gap: 6 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fact: { flexBasis: '47%', flexGrow: 1, padding: 10, borderRadius: 12, borderWidth: 1, gap: 2 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
