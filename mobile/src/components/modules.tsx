import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { BookOpen, CalendarClock, CheckCircle2, Clock3, FlaskConical, Hourglass, Play, Radio, Timer, UserRound, Users, Video } from './icons';
import { Badge, Button, Card, EmptyState, Txt } from './ui';
import { classLabel, fmtDateTime, type Tone } from '../lib/format';
import { useAppTheme } from '../lib/theme';
import type { OnlineLesson, StudentExam } from '../lib/types';

/* ---------------- Tests ---------------- */

const pct = (score: number, max: number) => (max > 0 ? Math.round((score / max) * 100) : 0);

const STATE: Record<StudentExam['state'], { text: string; tone: Tone }> = {
  scheduled: { text: 'Rejalashtirilgan', tone: 'blue' },
  available: { text: 'Ochiq', tone: 'green' },
  in_progress: { text: 'Davom etmoqda', tone: 'gold' },
  done: { text: 'Topshirilgan', tone: 'neutral' },
  missed: { text: 'Topshirilmagan', tone: 'orange' },
};

/** The card's badge: the state from the server — after the test, its result. */
function examBadge(e: StudentExam): { text: string; tone: Tone } {
  if (e.state === 'done' && e.waitingManual) return { text: 'Tekshirilmoqda', tone: 'blue' };
  if (e.state === 'done' && e.bestScore !== null && e.maxScore) {
    const p = pct(e.bestScore, e.maxScore);
    return { text: `${e.bestScore}/${e.maxScore} · ${p}%`, tone: p >= 60 ? 'green' : 'red' };
  }
  return STATE[e.state];
}

/**
 * A student's tests (their own, or a linked child's for a parent — `canTake` only for the student). The
 * card: subject, topic, teacher, class and group, day and start time, state. «Testni boshlash» appears
 * only when the server says the test is open; before that the questions are not shown anywhere.
 */
export function ExamList({ items, canTake, empty = 'Hozircha test yo‘q' }: { items: StudentExam[]; canTake: boolean; empty?: string }) {
  const { c } = useAppTheme();
  if (!items.length)
    return (
      <Card>
        <EmptyState icon={FlaskConical} title={empty} text="O‘qituvchi test rejalashtirsa, shu yerda ko‘rinadi, bildirishnoma va Telegram xabari keladi." />
      </Card>
    );
  return (
    <View style={{ gap: 12 }}>
      {items.map((e) => {
        const badge = examBadge(e);
        const finished = e.attempts.filter((a) => a.status !== 'in_progress');
        return (
          <Card key={e.id}>
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Txt variant="caption" weight={800} color={c.primaryText} style={{ flex: 1 }} numberOfLines={1}>
                  {e.subjectName.toUpperCase()}
                </Txt>
                <Badge text={badge.text} tone={badge.tone} />
              </View>
              <Txt variant="titleSm" accessibilityRole="header">
                {e.title}
              </Txt>
              <View style={{ gap: 6 }}>
                {e.topic ? <Fact icon={BookOpen} label="Mavzu" value={e.topic} /> : null}
                <Fact icon={UserRound} label="O‘qituvchi" value={e.teacherName} />
                <Fact icon={Users} label="Sinf" value={classLabel(e)} />
                <Fact icon={CalendarClock} label="Sana va vaqt" value={`${e.day}, ${e.time}`} />
              </View>
              <View style={styles.meta}>
                <Meta icon={FlaskConical} text={`${e.questions} ta savol`} />
                <Meta icon={Timer} text={e.timeLimitMin ? `${e.timeLimitMin} daqiqa` : 'Vaqt cheklanmagan'} />
                {e.maxAttempts > 1 ? <Meta icon={Hourglass} text={`Urinish: ${e.attemptsUsed}/${e.maxAttempts}`} /> : null}
                {e.phase === 'open' && e.closesAt ? <Meta icon={Clock3} text={`${fmtDateTime(e.closesAt)} gacha`} /> : null}
              </View>
              {e.state === 'scheduled' ? (
                <View style={[styles.note, { backgroundColor: c.primarySoft }]} accessibilityRole="text">
                  <CalendarClock size={16} color={c.primaryText} />
                  <Txt variant="bodySm" color={c.ink} style={{ flex: 1 }}>
                    Test {e.day} kuni soat {e.time} da o‘zi ochiladi — savollar shunda ko‘rinadi.
                  </Txt>
                </View>
              ) : null}
              {e.state === 'missed' ? (
                <Txt variant="bodySm" color={c.ink2}>
                  Test vaqti tugagan — topshirilmagan.
                </Txt>
              ) : null}
              {canTake && e.canStart ? (
                <Button title={e.inProgressId ? 'Davom ettirish' : 'Testni boshlash'} icon={Play} full onPress={() => router.push({ pathname: '/exam/[id]', params: { id: e.id } })} />
              ) : null}
              {finished.length ? (
                <View style={{ gap: 6 }}>
                  {finished.map((a) => (
                    <Button
                      key={a.id}
                      variant="secondary"
                      size="sm"
                      icon={CheckCircle2}
                      title={`${a.attemptNo}-urinish: ${a.status === 'graded' && a.score !== null ? `${a.score}/${a.maxScore}` : 'tekshirilmoqda'} — natijani ko‘rish`}
                      onPress={() => router.push({ pathname: '/attempt/[id]', params: { id: a.id } })}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Timer; label: string; value: string }) {
  const { c } = useAppTheme();
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <Icon size={14} color={c.ink3} />
      <Txt variant="caption" color={c.ink3} style={styles.factLabel}>
        {label}
      </Txt>
      <Txt variant="bodySm" color={c.ink} style={{ flex: 1 }}>
        {value}
      </Txt>
    </View>
  );
}

function Meta({ icon: Icon, text }: { icon: typeof Timer; text: string }) {
  const { c } = useAppTheme();
  return (
    <View style={styles.metaItem}>
      <Icon size={14} color={c.ink3} />
      <Txt variant="caption" color={c.ink2}>
        {text}
      </Txt>
    </View>
  );
}

/* ---------------- Online lessons ---------------- */

const PHASE_TONE: Record<OnlineLesson['phase'], Tone> = { scheduled: 'blue', open: 'green', live: 'red', ended: 'neutral', cancelled: 'orange' };
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
/** «13-noyabr» from the server's YYYY-MM-DD (the school's clock). */
export const lessonDay = (date: string) => {
  const [, m, d] = date.split('-').map(Number);
  return m && d ? `${d}-${MONTHS[m - 1]}` : date;
};
export const lessonClass = (l: Pick<OnlineLesson, 'className' | 'groupName'>) => (l.groupName ? `${l.className} · ${l.groupName}` : l.className);
const VIDEO_KIND: Record<string, string> = { file: 'Video', youtube: 'YouTube', link: 'Video havola' };

/** The lesson's button, as the server computed it: the live link from «Darsga kirish» on, otherwise the lesson screen. */
export function LessonButton({ l, full = true }: { l: OnlineLesson; full?: boolean }) {
  const a = l.action;
  if (!a.enabled) return <Button title={a.label} icon={Clock3} variant="secondary" full={full} disabled onPress={() => undefined} />;
  if (a.target === 'meeting' && l.meetingUrl)
    return <Button title={a.label} icon={Video} full={full} variant={l.phase === 'live' ? 'primary' : 'gold'} onPress={() => void Linking.openURL(l.meetingUrl!)} />;
  // A stream on the platform: its room (the lesson screen tells a parent that only its students watch).
  if (a.target === 'live' && l.liveMode === 'platform' && l.onAir && !l.childNames)
    return <Button title={a.label} icon={Radio} full={full} variant="primary" onPress={() => router.push(`/live/lesson/${l.id}${l.canManage ? '?speak=1' : ''}`)} />;
  return <Button title={a.label} icon={Play} full={full} variant={l.phase === 'live' ? 'primary' : 'gold'} onPress={() => router.push(`/lesson/${l.id}`)} />;
}

/** Online lessons: the state, subject, class (group), topic, teacher, time and the button. */
export function LessonList({ items, staff = false, empty }: { items: OnlineLesson[]; staff?: boolean; empty?: string }) {
  const { c } = useAppTheme();
  if (!items.length)
    return (
      <Card>
        <EmptyState icon={Video} title={empty ?? 'Onlayn dars yo‘q'} text="O‘qituvchi dars joylasa, shu yerda bo‘ladi va bildirishnoma keladi." />
      </Card>
    );
  return (
    <View style={{ gap: 12 }}>
      {items.map((l) => {
        const topic = [l.topic, l.chapter].filter(Boolean).join(', ');
        return (
          <Card key={l.id}>
            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <Txt variant="caption" weight={800} color={c.primaryText} style={{ flex: 1 }} numberOfLines={1}>
                  {l.subjectName.toUpperCase()} · {staff ? lessonClass(l) : l.teacherName}
                </Txt>
                <Badge text={l.statusLabel} tone={PHASE_TONE[l.phase]} />
              </View>
              <Pressable onPress={() => router.push(`/lesson/${l.id}`)} accessibilityRole="link" accessibilityLabel={`${l.title} — dars sahifasi`} hitSlop={4}>
                <Txt variant="titleSm" color={c.ink}>
                  {l.title}
                </Txt>
              </Pressable>
              {topic ? (
                <Txt variant="bodySm" color={c.ink2}>
                  {topic}
                </Txt>
              ) : null}
              <View style={styles.meta}>
                <View style={styles.metaItem}>
                  <Clock3 size={14} color={c.ink3} />
                  <Txt variant="caption" color={c.ink3}>
                    {lessonDay(l.date)}, {l.time} · {l.durationMin} daqiqa
                  </Txt>
                </View>
                {l.videoKind ? <Badge text={VIDEO_KIND[l.videoKind] ?? 'Video'} tone="blue" /> : null}
                {l.provider ? <Badge text={l.provider} tone="blue" /> : null}
                {l.liveMode === 'platform' ? <Badge text={l.onAir ? 'Jonli efirda' : l.liveRecording ? 'Efir yozuvi' : 'Jonli efir'} tone="red" /> : null}
                {l.childNames?.length ? <Badge text={l.childNames.join(', ')} tone="gold" /> : null}
              </View>
              <LessonButton l={l} />
            </View>
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  factLabel: { width: 92, paddingTop: 1 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 12 },
});
