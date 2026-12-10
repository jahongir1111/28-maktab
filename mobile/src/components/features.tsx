import { type ReactNode, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardCheck, Crown, Lock, Megaphone, NotebookPen, Star } from './icons';
import { addDaysIso, classLabel, dueLabel, fmtDate, fmtDateTime, gradeTone, schoolWeekday, STATUS_LABEL, STATUS_TONE, todayIso, WEEKDAYS, WEEKDAYS_SHORT } from '../lib/format';
import { T, useAppTheme } from '../lib/theme';
import type { Announcement, AttendanceStatus, HistoryPeriod as Period, Homework, Overview, ScheduleItem } from '../lib/types';
import { Badge, Button, Card, EmptyState, SectionTitle, Segmented, Txt } from './ui';
import { PLAY_STORE } from '../lib/store';

/* ---------- Lessons ---------- */
export function LessonRow({ l, showClass }: { l: ScheduleItem; showClass?: boolean }) {
  const { c } = useAppTheme();
  return (
    <View
      style={[styles.lesson, { backgroundColor: c.surface2 }]}
      accessible
      accessibilityLabel={`${l.lessonNumber}-dars, ${l.subjectName}${showClass && l.className ? `, ${classLabel(l)}` : ''}${!showClass && l.groupName ? `, ${l.groupName}` : ''}${l.room ? `, ${l.room}-xona` : ''}`}
    >
      <View style={[styles.num, { backgroundColor: c.surface }]}>
        <Txt variant="label" color={c.primaryText} style={{ fontFamily: T.fonts.display[700] }}>
          {l.lessonNumber}
        </Txt>
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="body" weight={700}>
          {l.subjectName}
          {showClass && l.className ? ` · ${classLabel(l)}` : ''}
        </Txt>
        <Txt variant="caption" color={c.ink3}>
          {[showClass ? null : l.teacherName, showClass ? null : l.groupName, l.room ? `${l.room}-xona` : null].filter(Boolean).join(' · ') || ' '}
        </Txt>
      </View>
    </View>
  );
}

export function TodayLessons({ items, showClass }: { items: ScheduleItem[]; showClass?: boolean }) {
  const wd = schoolWeekday();
  const today = items.filter((l) => l.weekday === wd);
  return (
    <Card>
      <SectionTitle title={`Bugun · ${WEEKDAYS[wd]}`} />
      <View style={{ gap: 8, marginTop: 12 }}>
        {today.length === 0 ? (
          <EmptyState compact icon={CalendarDays} title="Bugun dars yo‘q" text={wd === 7 ? 'Yakshanba — dam olish kuni.' : 'Jadvalda bugun uchun dars belgilanmagan.'} />
        ) : (
          today.map((l) => <LessonRow key={l.id} l={l} showClass={showClass} />)
        )}
      </View>
    </Card>
  );
}

/** Week view with a day switcher (defaults to today, Mon–Sat). */
export function WeekLessons({ items, showClass }: { items: ScheduleItem[]; showClass?: boolean }) {
  const today = schoolWeekday();
  const [day, setDay] = useState(String(today >= 1 && today <= 6 ? today : 1));
  const list = items.filter((l) => l.weekday === Number(day));
  return (
    <View style={{ gap: 14 }}>
      <Segmented
        label="Hafta kuni"
        value={day}
        onChange={setDay}
        items={[1, 2, 3, 4, 5, 6].map((d) => ({ value: String(d), label: d === today ? `${WEEKDAYS_SHORT[d]} •` : (WEEKDAYS_SHORT[d] ?? '') }))}
      />
      <Card>
        <SectionTitle title={WEEKDAYS[Number(day)] ?? ''} action={Number(day) === today ? <Badge text="Bugun" tone="blue" /> : undefined} />
        <View style={{ gap: 8, marginTop: 12 }}>
          {list.length === 0 ? <EmptyState icon={CalendarDays} title="Bu kunda dars yo‘q" /> : list.map((l) => <LessonRow key={l.id} l={l} showClass={showClass} />)}
        </View>
      </Card>
    </View>
  );
}

/* ---------- Homework ---------- */
export function HomeworkItem({ h, showClass, right }: { h: Homework; showClass?: boolean; right?: React.ReactNode }) {
  const { c } = useAppTheme();
  const [open, setOpen] = useState(false);
  const due = dueLabel(h.dueDate);
  return (
    <Pressable
      onPress={() => h.description && setOpen((o) => !o)}
      accessibilityRole={h.description ? 'button' : undefined}
      accessibilityState={h.description ? { expanded: open } : undefined}
      accessibilityLabel={`${h.subjectName}: ${h.title}. ${due.text}. Muddat ${fmtDate(h.dueDate)}`}
      style={({ pressed }) => [styles.hw, { borderColor: c.line, backgroundColor: pressed ? c.surface2 : 'transparent' }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="caption" color={c.primaryText} weight={700}>
            {showClass ? `${classLabel(h)} · ` : ''}
            {h.subjectName}
            {!showClass && h.groupName ? ` · ${h.groupName}` : ''}
          </Txt>
          <Txt variant="body" weight={700}>
            {h.title}
          </Txt>
          <Txt variant="caption" color={c.ink3}>
            Muddat: {fmtDate(h.dueDate)}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 8 }}>
          <Badge text={due.text} tone={due.tone} />
          {right}
        </View>
      </View>
      {open && h.description ? (
        <Txt variant="bodySm" color={c.ink2} style={{ marginTop: 8 }}>
          {h.description}
        </Txt>
      ) : null}
    </Pressable>
  );
}

export function HomeworkList({ items, showClass, empty = 'Uy vazifasi yo‘q' }: { items: Homework[]; showClass?: boolean; empty?: string }) {
  if (items.length === 0) return <EmptyState icon={NotebookPen} title={empty} text="O‘qituvchi vazifa berganda shu yerda va bildirishnomada ko‘rinadi." />;
  return (
    <View style={{ gap: 10 }}>
      {items.map((h) => (
        <HomeworkItem key={h.id} h={h} showClass={showClass} />
      ))}
    </View>
  );
}

/* ---------- Grades & attendance ---------- */
export function Averages({ o }: { o: Overview }) {
  const { c } = useAppTheme();
  if (o.averages.length === 0) {
    if (o.history && !o.history.premium) {
      return <EmptyState icon={Star} title={`Oxirgi ${o.history.label}da baho yo‘q`} text="Oldingi baholar o‘chirilmagan — ular Premium obunada ko‘rinadi (3 oygacha)." />;
    }
    return <EmptyState icon={Star} title="Hali baho yo‘q" text="Birinchi baho qo‘yilgach, fanlar bo‘yicha o‘rtacha shu yerda chiqadi." />;
  }
  return (
    <View style={{ gap: 14 }}>
      {o.averages.map((a) => (
        <View key={a.subject} style={{ gap: 6 }} accessible accessibilityLabel={`${a.subject}: o‘rtacha ${a.average.toFixed(2)}, ${a.count} ta baho`}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Txt variant="body" weight={700} style={{ flex: 1 }}>
              {a.subject}
            </Txt>
            <Txt variant="body" weight={800}>
              {a.average.toFixed(2)}
              <Txt variant="caption" color={c.ink3}>
                {' '}
                · {a.count} ta
              </Txt>
            </Txt>
          </View>
          <View style={[styles.bar, { backgroundColor: c.surface3 }]}>
            <View style={[styles.barFill, { width: `${Math.max(4, (a.average / 5) * 100)}%`, backgroundColor: c.primary }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * 3 days / 1 / 2 / 3 months of grades and attendance (the options and locks come from the server).
 * Without Premium the longer periods are locked: choosing one explains how to open them instead of
 * asking the server for data it would refuse.
 */
export function HistoryPeriod({ o, onChange }: { o: Overview; onChange: (p: Period) => void }) {
  const { c } = useAppTheme();
  const [nudge, setNudge] = useState(false);
  const h = o.history;
  if (!h?.options) return null;
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.periodRow} accessibilityRole="radiogroup" accessibilityLabel="Davr">
        {h.options.map((p) => {
          const on = h.key === p.key;
          return (
            <Pressable
              key={p.key}
              onPress={() => {
                setNudge(p.locked);
                if (!p.locked) onChange(p.key);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={p.locked ? `${p.label} — Premium` : p.label}
              style={[styles.periodChip, { borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primary : c.surface }]}
            >
              <Txt variant="label" color={on ? '#FFFFFF' : c.ink}>
                {p.label}
              </Txt>
              {p.locked ? <Lock size={13} color={c.ink3} /> : null}
            </Pressable>
          );
        })}
      </View>
      {nudge ? (
        <Card>
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Crown size={18} color={c.gold} />
              <Txt variant="body" weight={700}>
                Premium imkoniyati
              </Txt>
            </View>
            <Txt variant="bodySm" color={c.ink3}>
              3 oygacha bo‘lgan baholar, davomat va hisobot Premium obunada ochiladi. Bepul — oxirgi {h.freeDays} kun.
            </Txt>
            <Button title={PLAY_STORE ? 'Premium haqida' : 'Tariflarni ko‘rish'} icon={Crown} variant="secondary" onPress={() => router.push('/premium')} />
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const periodLabel = (o: Overview) => (o.history ? `Oxirgi ${o.history.label}` : null);

export function GradesView({ o, period }: { o: Overview; period?: ReactNode }) {
  const { c } = useAppTheme();
  return (
    <View style={{ gap: 16 }}>
      {period}
      <Card>
        <SectionTitle title={periodLabel(o) ? `O‘rtacha baholar · ${periodLabel(o)?.toLowerCase()}` : 'O‘rtacha baholar'} />
        <View style={{ marginTop: 14 }}>
          <Averages o={o} />
        </View>
      </Card>
      <Card>
        <SectionTitle title="Oxirgi baholar" />
        <View style={{ gap: 4, marginTop: 8 }}>
          {o.grades.length === 0 ? (
            <Txt variant="bodySm" color={c.ink3}>
              Hali baho qo‘yilmagan.
            </Txt>
          ) : (
            o.grades.slice(0, 30).map((g) => (
              <View
                key={g.id}
                style={[styles.gradeRow, { borderColor: c.line }]}
                accessible
                accessibilityLabel={`${g.subjectName}: ${g.value} baho, ${fmtDate(g.gradedOn)}${g.comment ? `. ${g.comment}` : ''}`}
              >
                <View style={[styles.gradeValue, { backgroundColor: c.surface2 }]}>
                  <Txt variant="titleMd" color={gradeTone(g.value) === 'green' ? c.success : gradeTone(g.value) === 'red' ? c.danger : gradeTone(g.value) === 'orange' ? c.warning : c.primaryText}>
                    {g.value}
                  </Txt>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="body" weight={700}>
                    {g.subjectName}
                  </Txt>
                  <Txt variant="caption" color={c.ink3}>
                    {fmtDate(g.gradedOn)}
                    {g.comment ? ` · ${g.comment}` : ''}
                  </Txt>
                </View>
              </View>
            ))
          )}
        </View>
      </Card>
    </View>
  );
}

export function AttendanceView({ o, period }: { o: Overview; period?: ReactNode }) {
  const { c } = useAppTheme();
  const s = o.attendance.summary;
  const tiles: { k: AttendanceStatus; n: number }[] = [
    { k: 'present', n: s.present },
    { k: 'absent', n: s.absent },
    { k: 'late', n: s.late },
    { k: 'excused', n: s.excused },
  ];
  const toneColor = { green: c.success, red: c.danger, orange: c.warning, blue: c.primaryText } as const;
  return (
    <View style={{ gap: 16 }}>
      {period}
      <Txt variant="caption" color={c.ink3}>
        {fmtDate(o.attendance.from)} — {fmtDate(o.attendance.to)}
      </Txt>
      <View style={styles.tiles}>
        {tiles.map((t) => (
          <View key={t.k} style={[styles.tile, { backgroundColor: c.surface, borderColor: c.line }]} accessible accessibilityLabel={`${STATUS_LABEL[t.k]}: ${t.n}`}>
            <Txt variant="displayMd" color={toneColor[STATUS_TONE[t.k] as 'green' | 'red' | 'orange' | 'blue']}>
              {t.n}
            </Txt>
            <Txt variant="caption" color={c.ink3} weight={700}>
              {STATUS_LABEL[t.k]}
            </Txt>
          </View>
        ))}
      </View>
      <Card>
        <SectionTitle title="So‘nggi yozuvlar" />
        <View style={{ marginTop: 8 }}>
          {o.attendance.items.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Davomat yozilmagan"
              text={o.history && !o.history.premium ? 'Bepul rejimda oxirgi 3 kun ko‘rinadi; oldingi yozuvlar Premium obunada.' : undefined}
            />
          ) : (
            o.attendance.items.slice(0, 40).map((a) => (
              <View key={a.id} style={[styles.gradeRow, { borderColor: c.line }]}>
                <View style={{ flex: 1 }}>
                  <Txt variant="body" weight={700}>
                    {a.subjectName}
                  </Txt>
                  <Txt variant="caption" color={c.ink3}>
                    {fmtDate(a.date)}
                  </Txt>
                </View>
                <Badge text={STATUS_LABEL[a.status]} tone={STATUS_TONE[a.status]} />
              </View>
            ))
          )}
        </View>
      </Card>
    </View>
  );
}

/** Schedule / homework / grades / attendance of one student (student's own or a linked child). */
export type OverviewTab = 'schedule' | 'homework' | 'grades' | 'attendance' | 'location' | 'exams' | 'lessons';

export function StudentOverviewTabs({
  o,
  onPeriod,
  tab,
  onTab,
  location,
  exams,
  lessons,
}: {
  o: Overview;
  onPeriod: (p: Period) => void;
  tab: OverviewTab;
  onTab: (t: OverviewTab) => void;
  /** Parent only: the child's live location section. */
  location?: ReactNode;
  /** Parent only: the child's tests and online lessons. */
  exams?: ReactNode;
  lessons?: ReactNode;
}) {
  const setTab = onTab;
  const period = <HistoryPeriod o={o} onChange={onPeriod} />;
  return (
    <View style={{ gap: 16 }}>
      <Segmented
        label="Bo‘lim"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'schedule', label: 'Jadval' },
          { value: 'homework', label: 'Vazifalar' },
          { value: 'grades', label: 'Baholar' },
          { value: 'attendance', label: 'Davomat' },
          ...(exams ? [{ value: 'exams' as const, label: 'Testlar' }] : []),
          ...(lessons ? [{ value: 'lessons' as const, label: 'Onlayn darslar' }] : []),
          ...(location ? [{ value: 'location' as const, label: 'Joylashuv' }] : []),
        ]}
      />
      {tab === 'location' && location}
      {tab === 'exams' && exams}
      {tab === 'lessons' && lessons}
      {tab === 'schedule' && <WeekLessons items={o.schedule} />}
      {tab === 'homework' && <HomeworkList items={o.homework} />}
      {tab === 'grades' && <GradesView o={o} period={period} />}
      {tab === 'attendance' && <AttendanceView o={o} period={period} />}
    </View>
  );
}

/* ---------- Pickers ---------- */
/** Day stepper ‹ date › for school records; never goes past `max` (default: today). */
export function DateStepper({ value, onChange, max = todayIso(), label = 'Sana' }: { value: string; onChange: (iso: string) => void; max?: string; label?: string }) {
  const { c } = useAppTheme();
  const atMax = value >= max;
  const rel = value === todayIso() ? 'Bugun' : value === addDaysIso(todayIso(), -1) ? 'Kecha' : WEEKDAYS[weekdayOf(value)];
  return (
    <View style={[styles.stepper, { backgroundColor: c.surface2, borderColor: c.line }]} accessibilityLabel={label}>
      <Pressable
        onPress={() => onChange(addDaysIso(value, -1))}
        accessibilityRole="button"
        accessibilityLabel="Oldingi kun"
        hitSlop={4}
        style={({ pressed }) => [styles.stepBtn, pressed && { backgroundColor: c.surface3 }]}
      >
        <ChevronLeft size={20} color={c.ink} />
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${label}: ${fmtDate(value)}, ${rel}`}>
        <Txt variant="body" weight={800}>
          {fmtDate(value)}
        </Txt>
        <Txt variant="caption" color={c.ink3}>
          {rel}
        </Txt>
      </View>
      <Pressable
        onPress={() => !atMax && onChange(addDaysIso(value, 1))}
        disabled={atMax}
        accessibilityRole="button"
        accessibilityLabel="Keyingi kun"
        accessibilityState={{ disabled: atMax }}
        hitSlop={4}
        style={({ pressed }) => [styles.stepBtn, { opacity: atMax ? 0.35 : 1 }, pressed && { backgroundColor: c.surface3 }]}
      >
        <ChevronRight size={20} color={c.ink} />
      </Pressable>
    </View>
  );
}

function weekdayOf(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return d === 0 ? 7 : d;
}

/** Horizontally scrolling single-choice chips (classes, subjects, quick dates). */
export function ChipPicker<V extends string>({ items, value, onChange, label }: { items: { value: V; label: string }[]; value: V | null; onChange: (v: V) => void; label: string }) {
  const { c } = useAppTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }} accessibilityLabel={label} accessibilityRole="radiogroup">
      {items.map((it) => {
        const on = it.value === value;
        return (
          <Pressable
            key={it.value}
            onPress={() => onChange(it.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={({ pressed }) => [styles.chip, { backgroundColor: on ? c.primary : pressed ? c.surface2 : c.surface, borderColor: on ? c.primary : c.lineInput }]}
          >
            <Txt variant="label" color={on ? c.primaryInk : c.ink}>
              {it.label}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/* ---------- Announcements ---------- */
const AUD: Record<string, string> = { all: 'Hammaga', students: 'O‘quvchilarga', parents: 'Ota-onalarga', teachers: 'O‘qituvchilarga', class: 'Sinfga' };

export function AnnouncementList({ items }: { items: Announcement[] }) {
  const { c } = useAppTheme();
  if (items.length === 0) return <EmptyState icon={Megaphone} title="E’lonlar yo‘q" text="Maktab yoki sinf e’lonlari shu yerda paydo bo‘ladi." />;
  return (
    <View style={{ gap: 12 }}>
      {items.map((a) => (
        <Card key={a.id}>
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Badge text={a.audience === 'class' ? `${a.className ?? ''} sinf` : (AUD[a.audience] ?? a.audience)} tone="gold" />
              {a.isPublic ? <Badge text="Saytda" tone="cyan" /> : null}
            </View>
            <Txt variant="titleSm">{a.title}</Txt>
            <Txt variant="bodySm" color={c.ink2}>
              {a.body}
            </Txt>
            <Txt variant="caption" color={c.ink3}>
              {a.authorName ?? 'Ma’muriyat'} · {fmtDateTime(a.createdAt)}
            </Txt>
          </View>
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  periodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  periodChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1.5 },
  lesson: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: T.radius.md },
  num: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  hw: { padding: 14, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth },
  bar: { height: 8, borderRadius: 99, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 99 },
  gradeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  gradeValue: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', padding: 14, borderRadius: T.radius.lg, borderWidth: StyleSheet.hairlineWidth, gap: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, padding: 4 },
  stepBtn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: T.radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
