import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Crown,
  Database,
  ExternalLink,
  FlaskConical,
  GraduationCap,
  KeyRound,
  Library,
  Megaphone,
  NotebookPen,
  School,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Users,
  Video,
} from '../../../components/icons';
import { Logo, WelcomeCard, type HeroChip } from '../../../components/Brand';
import { HomeworkItem, TodayLessons } from '../../../components/features';
import { useToast } from '../../../components/Feedback';
import { OnlineCard, OnlinePill } from '../../../components/OnlineNow';
import { Screen } from '../../../components/Screen';
import { Async, Badge, Button, Card, EmptyState, Field, ListRow, SectionTitle, Skeleton, TextLink, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { apiUrl } from '../../../lib/config';
import { classLabel, daysUntil, fmtDate, gradeTone, ROLE_LABEL, schoolWeekday } from '../../../lib/format';
import {
  useAdminStats,
  useAiStatus,
  usePlatformOverview,
  useChildren,
  useMyAssignments,
  useMyOverview,
  useStudentOverview,
  useSystemStatus,
  useTeacherHomework,
  useTeacherSchedule,
  useUnreadCount,
} from '../../../lib/queries';
import { T, useAppTheme } from '../../../lib/theme';
import type { Child, Overview, SchoolRole } from '../../../lib/types';

export default function Home() {
  const { user } = useAuth();
  if (!user) return null;
  switch (user.role) {
    case 'teacher':
      return <TeacherHome />;
    case 'parent':
      return <ParentHome />;
    case 'admin':
      return <AdminHome />;
    case 'super_admin':
      return <PlatformHome />;
    default:
      return <StudentHome />;
  }
}

/* ---------- Shared bits ---------- */
function TopBar() {
  const { c } = useAppTheme();
  const unread = useUnreadCount().data ?? 0;
  return (
    <View style={styles.top}>
      <Logo size={36} />
      <View style={styles.topRight}>
        {/* «Hozir onlayn» — always in view on the home screen; the administrator opens the breakdown. */}
        <OnlinePill />
        <Pressable
          onPress={() => router.push('/notifications')}
          accessibilityRole="button"
          accessibilityLabel={unread > 0 ? `Bildirishnomalar, ${unread} ta o‘qilmagan` : 'Bildirishnomalar'}
          hitSlop={6}
          style={({ pressed }) => [styles.bell, { backgroundColor: pressed ? c.surface2 : c.surface, borderColor: c.line }]}
        >
          <Bell size={20} color={c.ink} />
          {unread > 0 ? (
            <View style={[styles.dot, { backgroundColor: c.danger, borderColor: c.surface }]}>
              <Txt variant="caption" weight={800} color="#FFFFFF" style={{ fontSize: 10, lineHeight: 13 }}>
                {unread > 99 ? '99+' : unread}
              </Txt>
            </View>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

function AiButton() {
  const ai = useAiStatus();
  if (!ai.data?.enabled) return null;
  return <Button title="Ziyo bilan gaplashish" icon={Sparkles} variant="glass" size="sm" onPress={() => router.push('/assistant')} />;
}

const average = (o: Overview) => {
  const n = o.averages.reduce((s, a) => s + a.count, 0);
  return n ? o.averages.reduce((s, a) => s + a.average * a.count, 0) / n : null;
};

function studentChips(o: Overview): HeroChip[] {
  const wd = schoolWeekday();
  const today = o.schedule.filter((l) => l.weekday === wd).length;
  const soon = o.homework.filter((h) => {
    const d = daysUntil(h.dueDate);
    return d >= 0 && d <= 3;
  }).length;
  const avg = average(o);
  const chips: HeroChip[] = [{ icon: CalendarDays, text: today ? `Bugun ${today} ta dars` : 'Bugun dars yo‘q' }];
  chips.push({ icon: NotebookPen, text: soon ? `${soon} ta vazifa muddati yaqin` : 'Yaqin muddatli vazifa yo‘q' });
  if (avg !== null) chips.push({ icon: Star, text: `O‘rtacha baho ${avg.toFixed(1)}` });
  return chips;
}

const usePullToRefresh = (refetchers: (() => Promise<unknown>)[]) => {
  const [refreshing, setRefreshing] = useState(false);
  return {
    refreshing,
    onRefresh: () => {
      setRefreshing(true);
      void Promise.allSettled(refetchers.map((r) => r())).finally(() => setRefreshing(false));
    },
  };
};

/* ---------- Student ---------- */
function StudentHome() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const o = useMyOverview();
  const pull = usePullToRefresh([o.refetch]);
  return (
    <Screen {...pull}>
      <TopBar />
      {o.data ? (
        <WelcomeCard name={user?.fullName} text={o.data.profile.className ? `${o.data.profile.className} sinf o‘quvchisi` : undefined} chips={studentChips(o.data)}>
          <AiButton />
        </WelcomeCard>
      ) : (
        <WelcomeCard name={user?.fullName} />
      )}
      <Async q={o} skeleton={<HomeSkeleton />}>
        {(d) => {
          const upcoming = d.homework.filter((h) => daysUntil(h.dueDate) >= 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
          return (
            <>
              <TodayLessons items={d.schedule} />
              <Card padded={false}>
                <View style={{ padding: 4 }}>
                  <ListRow icon={FlaskConical} title="Testlar" subtitle="Ochiq testlar va natijalar" onPress={() => router.push('/exams')} />
                  <ListRow icon={Video} iconTone="cyan" title="Onlayn darslar" subtitle="Video darslar va «Darsga kirish»" onPress={() => router.push('/online-lessons')} />
                  <ListRow icon={Library} iconTone="gold" title="Kutubxona" subtitle="Kitoblar, darsliklar, fayllar" onPress={() => router.push('/library')} />
                </View>
              </Card>
              <Card>
                <SectionTitle title="Yaqin vazifalar" action={upcoming.length > 3 ? <TextLink title="Barchasi" onPress={() => router.navigate('/homework')} /> : undefined} />
                <View style={{ gap: 10, marginTop: 12 }}>
                  {upcoming.length === 0 ? (
                    <EmptyState compact icon={NotebookPen} title="Yaqin muddatli vazifa yo‘q" text="Yangi vazifa berilganda shu yerda ko‘rinadi." />
                  ) : (
                    upcoming.slice(0, 3).map((h) => <HomeworkItem key={h.id} h={h} />)
                  )}
                </View>
              </Card>
              <Card>
                <SectionTitle title="Oxirgi baholar" action={d.grades.length > 0 ? <TextLink title="Barchasi" onPress={() => router.navigate('/grades')} /> : undefined} />
                <View style={{ marginTop: 8 }}>
                  {d.grades.length === 0 ? (
                    <Txt variant="bodySm" color={c.ink3} style={{ paddingVertical: 8 }}>
                      Hali baho qo‘yilmagan.
                    </Txt>
                  ) : (
                    d.grades
                      .slice(0, 4)
                      .map((g) => (
                        <ListRow
                          key={g.id}
                          title={g.subjectName}
                          subtitle={`${fmtDate(g.gradedOn)}${g.comment ? ` · ${g.comment}` : ''}`}
                          right={<Badge text={String(g.value)} tone={gradeTone(g.value)} />}
                        />
                      ))
                  )}
                </View>
              </Card>
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

/* ---------- Teacher ---------- */
function TeacherHome() {
  const { user } = useAuth();
  const mine = useMyAssignments();
  const schedule = useTeacherSchedule();
  const hw = useTeacherHomework();
  const pull = usePullToRefresh([mine.refetch, schedule.refetch, hw.refetch]);
  const wd = schoolWeekday();
  const classes = new Set((mine.data ?? []).map((a) => a.classId)).size;
  const subjects = new Set((mine.data ?? []).map((a) => a.subjectName)).size;
  const active = (hw.data ?? []).filter((h) => daysUntil(h.dueDate) >= 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const chips: HeroChip[] = [];
  if (schedule.data) {
    const n = schedule.data.filter((l) => l.weekday === wd).length;
    chips.push({ icon: CalendarDays, text: n ? `Bugun ${n} ta dars` : 'Bugun dars yo‘q' });
  }
  if (hw.data) chips.push({ icon: NotebookPen, text: `${active.length} ta faol vazifa` });

  return (
    <Screen {...pull}>
      <TopBar />
      <WelcomeCard name={user?.fullName} text={mine.data?.length ? `${classes} ta sinf · ${subjects} ta fan` : undefined} chips={chips}>
        <Button title="Jurnalni ochish" icon={ClipboardList} variant="gold" size="sm" onPress={() => router.navigate('/journal')} />
        <Button title="Vazifa berish" icon={NotebookPen} variant="glass" size="sm" onPress={() => router.push('/new-homework')} />
      </WelcomeCard>
      <Async q={schedule} skeleton={<Skeleton height={160} radius={20} />}>
        {(items) => <TodayLessons items={items} showClass />}
      </Async>
      <Card>
        <SectionTitle title="Sinflarim" />
        <View style={{ marginTop: 8 }}>
          <Async q={mine}>
            {(items) =>
              items.length === 0 ? (
                <EmptyState compact icon={ClipboardList} title="Sizga hali sinf biriktirilmagan" text="Ma’muriyat biriktirgach sinflaringiz shu yerda chiqadi." />
              ) : (
                items.map((a) => (
                  <ListRow
                    key={a.id}
                    icon={BookOpen}
                    title={`${classLabel(a)} · ${a.subjectName}`}
                    subtitle="Davomat va baholar"
                    onPress={() => router.navigate({ pathname: '/journal', params: { a: a.id } })}
                    accessibilityLabel={`${classLabel(a)}, ${a.subjectName}: jurnalni ochish`}
                  />
                ))
              )
            }
          </Async>
        </View>
      </Card>
      <Card>
        <SectionTitle title="Faol uy vazifalari" action={active.length > 3 ? <TextLink title="Barchasi" onPress={() => router.navigate('/homework')} /> : undefined} />
        <View style={{ gap: 10, marginTop: 12 }}>
          <Async q={hw}>
            {() =>
              active.length === 0 ? (
                <EmptyState compact icon={NotebookPen} title="Faol vazifa yo‘q" text="«Vazifa berish» orqali sinfga uy vazifasi yuboring." />
              ) : (
                active.slice(0, 3).map((h) => <HomeworkItem key={h.id} h={h} showClass />)
              )
            }
          </Async>
        </View>
      </Card>
    </Screen>
  );
}

/* ---------- Parent ---------- */
function ParentHome() {
  const { user } = useAuth();
  const kids = useChildren();
  const pull = usePullToRefresh([kids.refetch]);
  const n = kids.data?.length ?? 0;
  return (
    <Screen {...pull}>
      <TopBar />
      <WelcomeCard
        name={user?.fullName}
        text={kids.data ? (n ? 'Farzandlaringizning bugungi kuni bir qarashda.' : 'Farzandingizni bog‘lash uchun maktab bergan koddan foydalaning.') : undefined}
        chips={kids.data ? [{ icon: GraduationCap, text: n ? `${n} ta farzand bog‘langan` : 'Farzand bog‘lanmagan' }] : []}
      />
      <Async q={kids} skeleton={<HomeSkeleton />}>
        {(items) => (
          <>
            {items.length > 0 ? (
              <View style={{ gap: 12 }}>
                <Txt variant="titleSm" accessibilityRole="header">
                  Farzandlarim
                </Txt>
                {items.map((k) => (
                  <ChildCard key={k.id} child={k} />
                ))}
              </View>
            ) : null}
            <LinkChild first={items.length === 0} />
          </>
        )}
      </Async>
    </Screen>
  );
}

function ChildCard({ child }: { child: Child }) {
  const { c } = useAppTheme();
  const o = useStudentOverview(child.id);
  const wd = schoolWeekday();
  const d = o.data;
  const today = d ? d.schedule.filter((l) => l.weekday === wd).length : null;
  const soon = d ? d.homework.filter((h) => daysUntil(h.dueDate) >= 0 && daysUntil(h.dueDate) <= 3).length : null;
  const last = d?.grades[0];
  return (
    <Pressable
      onPress={() => router.push(`/child/${child.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${child.fullName}${child.className ? `, ${child.className} sinf` : ''}. Batafsil ko‘rish`}
      style={({ pressed }) => [styles.child, { backgroundColor: c.surface, borderColor: c.line, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={[styles.avatar, { backgroundColor: c.primarySoft }]}>
          <GraduationCap size={22} color={c.primaryText} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="titleSm" numberOfLines={1}>
            {child.fullName}
          </Txt>
          <Txt variant="caption" color={c.ink3}>
            {child.className ? `${child.className} sinf` : 'Sinf biriktirilmagan'}
          </Txt>
        </View>
      </View>
      {o.isPending ? (
        <Skeleton height={40} radius={12} />
      ) : o.error ? (
        <Txt variant="caption" color={c.danger}>
          {errorText(o.error)}
        </Txt>
      ) : (
        <View style={styles.childStats}>
          <MiniStat label="Bugungi darslar" value={String(today ?? 0)} />
          <MiniStat label="Yaqin vazifalar" value={String(soon ?? 0)} />
          <MiniStat label={last ? `Oxirgi baho · ${last.subjectName}` : 'Oxirgi baho'} value={last ? String(last.value) : '—'} tone={last ? gradeTone(last.value) : undefined} />
        </View>
      )}
    </Pressable>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: ReturnType<typeof gradeTone> }) {
  const { c } = useAppTheme();
  const color = tone === 'green' ? c.success : tone === 'red' ? c.danger : tone === 'orange' ? c.warning : tone === 'blue' ? c.primaryText : c.ink;
  return (
    <View style={[styles.mini, { backgroundColor: c.surface2 }]}>
      <Txt variant="titleMd" color={color} style={{ fontFamily: T.fonts.display[700] }}>
        {value}
      </Txt>
      <Txt variant="caption" color={c.ink3} numberOfLines={2}>
        {label}
      </Txt>
    </View>
  );
}

function LinkChild({ first }: { first: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState('');
  const m = useMutation({
    mutationFn: () => api.post<{ child: { id: string; fullName: string } }>('/api/parent/link', { code: code.trim() }),
    onSuccess: (d) => {
      setCode('');
      void qc.invalidateQueries({ queryKey: ['children'] });
      void qc.invalidateQueries({ queryKey: ['announcements'] });
      toast(`${d.child.fullName} bog‘landi`);
    },
  });
  const ready = code.trim().length >= 8;
  return (
    <Card>
      <View style={{ gap: 14 }}>
        <SectionTitle title={first ? 'Farzandingizni bog‘lang' : 'Yana farzand bog‘lash'} />
        <Field
          label="Bog‘lash kodi"
          value={code}
          onChangeText={(v) => setCode(v.toUpperCase())}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={30}
          placeholder="K7QM-2XRP-H4TN"
          hint="Kodni maktab ma’muriyati beradi. U bir martalik."
          error={m.error ? errorText(m.error) : null}
          onSubmitEditing={() => ready && !m.isPending && m.mutate()}
          returnKeyType="done"
          style={{ letterSpacing: 1.5 }}
        />
        <Button title="Bog‘lash" icon={KeyRound} variant="gold" loading={m.isPending} disabled={!ready} onPress={() => m.mutate()} full />
      </View>
    </Card>
  );
}

/* ---------- Admin ---------- */
const STAT_ROLES: { role: SchoolRole; label: string }[] = [
  { role: 'student', label: 'O‘quvchilar' },
  { role: 'teacher', label: 'O‘qituvchilar' },
  { role: 'parent', label: 'Ota-onalar' },
  { role: 'admin', label: ROLE_LABEL.admin },
];

function AdminHome() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const stats = useAdminStats();
  const sys = useSystemStatus();
  const pull = usePullToRefresh([stats.refetch, sys.refetch]);
  const s = stats.data;
  const totalUsers = s ? Object.values(s.users).reduce((a, b) => a + b, 0) : 0;
  return (
    <Screen {...pull}>
      <TopBar />
      <WelcomeCard
        name={user?.fullName}
        text="Maktab tizimining holati va asosiy ko‘rsatkichlari."
        chips={
          s
            ? [
                { icon: Users, text: `${totalUsers} ta foydalanuvchi` },
                { icon: BookOpen, text: `${s.classes} ta sinf` },
                { icon: Send, text: `${s.telegramLinks} ta Telegram ulanish` },
              ]
            : []
        }
      >
        <Button title="E’lon yuborish" icon={Megaphone} variant="gold" size="sm" onPress={() => router.push('/new-announcement')} />
        <Button title="Foydalanuvchilar" icon={Users} variant="glass" size="sm" onPress={() => router.navigate('/users')} />
      </WelcomeCard>

      <OnlineCard />

      <Async q={stats} skeleton={<Skeleton height={180} radius={20} />}>
        {(d) => (
          <View style={styles.grid}>
            {STAT_ROLES.map((r) => (
              <Stat key={r.role} label={r.label} value={d.users[r.role] ?? 0} />
            ))}
            <Stat label="Sinflar" value={d.classes} />
            <Stat label="Fanlar" value={d.subjects} />
            <Stat label="Uy vazifalari" value={d.homework} />
            <Stat label="Baholar" value={d.grades} />
            <Stat label="E’lonlar" value={d.announcements} />
            <Stat label="Telegram ulanishlar" value={d.telegramLinks} />
          </View>
        )}
      </Async>

      <Card>
        <SectionTitle title="Tizim holati" />
        <View style={{ marginTop: 8 }}>
          <Async q={sys}>
            {(d) => (
              <>
                <ListRow
                  icon={Database}
                  title="Ma’lumotlar bazasi"
                  subtitle={d.database.ok ? `Javob vaqti ${d.database.latencyMs} ms` : 'Ulanib bo‘lmadi'}
                  right={<Badge text={d.database.ok ? 'Ishlayapti' : 'Xato'} tone={d.database.ok ? 'green' : 'red'} />}
                />
                {d.bots.map((b) => (
                  <ListRow
                    key={b.role}
                    icon={Send}
                    iconTone="cyan"
                    title={`${ROLE_LABEL[b.role]} boti`}
                    subtitle={b.username ? `@${b.username}` : b.configured ? 'Token bor, ishga tushmagan' : 'Token o‘rnatilmagan'}
                    right={
                      <Badge
                        text={b.state === 'running' ? 'Ishlayapti' : b.state === 'error' ? 'Xato' : 'To‘xtagan'}
                        tone={b.state === 'running' ? 'green' : b.state === 'error' ? 'red' : 'neutral'}
                      />
                    }
                  />
                ))}
                <ListRow icon={Activity} iconTone="gold" title="Server ishlash vaqti" subtitle={uptime(d.uptimeSec)} />
              </>
            )}
          </Async>
        </View>
      </Card>

      <Card>
        <View style={{ gap: 10 }}>
          <SectionTitle title="To‘liq boshqaruv" />
          <Txt variant="bodySm" color={c.ink2}>
            Sinflar, fanlar, dars jadvali, yangi foydalanuvchilar va maktab profili veb-panelda boshqariladi. Ilovada — tezkor amallar: e’lonlar, foydalanuvchilarni bloklash, parolni tiklash va
            o‘qituvchini sinf rahbari qilish («Hisoblar» → o‘qituvchi).
          </Txt>
          {apiUrl() ? <Button title="Veb-panelni ochish" icon={ExternalLink} variant="secondary" size="sm" onPress={() => void Linking.openURL(`${apiUrl()}/app`)} /> : null}
        </View>
      </Card>
    </Screen>
  );
}

/* ---------- Platform owner (SUPER_ADMIN) ---------- */
/** The platform owner: real counts from the database; no school's private records. */
function PlatformHome() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const o = usePlatformOverview();
  const pull = usePullToRefresh([o.refetch]);
  const role = (r: string) => o.data?.users[r]?.active ?? 0;
  return (
    <Screen {...pull}>
      <TopBar />
      <WelcomeCard name={user?.fullName} text="Platforma holati: maktablar, foydalanuvchilar, obunalar va xavfsizlik." />
      <OnlineCard />
      <Async q={o} skeleton={<Skeleton height={260} radius={20} />}>
        {(d) => (
          <>
            <View style={styles.grid}>
              <Stat label="Faol maktablar" value={d.schools.active} />
              <Stat label="Yangi maktab arizalari" value={d.applications.pending ?? 0} />
              <Stat label="O‘quvchilar" value={role('student')} />
              <Stat label="O‘qituvchilar" value={role('teacher')} />
              <Stat label="Ota-onalar" value={role('parent')} />
              <Stat label="Faol sessiyalar" value={d.activeSessions} />
            </View>
            <Card padded={false}>
              <View style={{ padding: 4 }}>
                <ListRow
                  icon={Crown}
                  iconTone="gold"
                  title={`Premium: ${d.premium.activeSubscriptions} ta faol obuna`}
                  subtitle={`30 kunda ${d.premium.paid30Days.count} ta to‘lov · ${d.premium.paid30Days.som.toLocaleString('ru-RU')} so‘m · kutilayotgan chek: ${d.premium.openPaymentRequests}`}
                />
                <ListRow icon={School} title="Maktab arizalari" subtitle={`Yangi ${d.applications.pending ?? 0} · ko‘rib chiqilmoqda ${d.applications.under_review ?? 0}`} />
                <ListRow
                  icon={ShieldAlert}
                  iconTone="cyan"
                  title="Noto‘g‘ri kirishlar (24 soat)"
                  subtitle={d.failedSignIns24h ? `${d.failedSignIns24h} ta urinish` : 'Yo‘q'}
                  right={<Badge text={String(d.failedSignIns24h)} tone={d.failedSignIns24h > 20 ? 'red' : 'neutral'} />}
                />
                <ListRow icon={FlaskConical} title="Testlar va kutubxona" subtitle={`${d.exams} ta test · ${d.libraryItems} ta material`} />
              </View>
            </Card>
            <Txt variant="caption" color={c.ink3}>
              {d.schools.note}
            </Txt>
          </>
        )}
      </Async>
      <Card>
        <View style={{ gap: 10 }}>
          <SectionTitle title="Boshqaruv" />
          <Txt variant="bodySm" color={c.ink2}>
            Maktab arizalarini tasdiqlash, xavfsizlik va monitoring — veb-panelda va platforma Telegram botida (ikkinchi tasdiq bilan).
          </Txt>
          {apiUrl() ? <Button title="Veb-panelni ochish" icon={ExternalLink} variant="secondary" size="sm" onPress={() => void Linking.openURL(`${apiUrl()}/app`)} /> : null}
        </View>
      </Card>
    </Screen>
  );
}

function uptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d} kun ${h} soat` : h ? `${h} soat ${m} daqiqa` : `${m} daqiqa`;
}

function Stat({ label, value }: { label: string; value: number }) {
  const { c } = useAppTheme();
  return (
    <View style={[styles.stat, { backgroundColor: c.surface, borderColor: c.line }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Txt variant="displayMd" style={{ fontFamily: T.fonts.display[700] }}>
        {value.toLocaleString('ru-RU')}
      </Txt>
      <Txt variant="caption" color={c.ink3} weight={700}>
        {label}
      </Txt>
    </View>
  );
}

function HomeSkeleton() {
  return (
    <View style={{ gap: 16 }}>
      <Skeleton height={170} radius={20} />
      <Skeleton height={220} radius={20} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  bell: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  dot: { position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  child: { padding: 16, gap: 14, borderRadius: T.radius.lg, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  childStats: { flexDirection: 'row', gap: 8 },
  mini: { flex: 1, padding: 10, borderRadius: T.radius.md, gap: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexGrow: 1, flexBasis: '30%', minWidth: 96, padding: 14, borderRadius: T.radius.lg, borderWidth: StyleSheet.hairlineWidth, gap: 2 },
});
