import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, ClipboardList, Pencil, Save, Trash2, Users } from '../../../components/icons';
import { ChipPicker, DateStepper } from '../../../components/features';
import { Sheet, useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Async, Badge, Button, Card, EmptyState, ErrorView, ListSkeleton, SectionTitle, Segmented, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { classLabel, fmtDate, gradeTone, STATUS_LABEL, STATUS_TONE, todayIso } from '../../../lib/format';
import { useAssignmentStudents, useMyAssignments } from '../../../lib/queries';
import { T, useAppTheme } from '../../../lib/theme';
import type { AttendanceRecord, AttendanceStatus, ClassStudent, GradeRow } from '../../../lib/types';
import { useTr } from '../../../lib/language';

type Tab = 'attendance' | 'grades';

/** Teacher's class journal: attendance and grades for one class + subject. */
export default function Journal() {
  const params = useLocalSearchParams<{ a?: string }>();
  const mine = useMyAssignments();
  const [assignmentId, setAssignmentId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('attendance');

  // Pick the assignment from the link (home screen) or default to the first one.
  useEffect(() => {
    const items = mine.data;
    if (!items?.length) return;
    if (params.a && items.some((x) => x.id === params.a)) setAssignmentId(params.a);
    else setAssignmentId((cur) => (cur && items.some((x) => x.id === cur) ? cur : items[0]!.id));
  }, [mine.data, params.a]);

  const students = useAssignmentStudents(assignmentId ?? undefined);
  const current = mine.data?.find((x) => x.id === assignmentId);

  return (
    <Screen title="Sinf jurnali" eyebrow="O‘qituvchi" subtitle="Davomat va baholar o‘quvchi hamda ota-onalarga bildirishnoma bo‘lib boradi." keyboard>
      <Async q={mine}>
        {(items) =>
          items.length === 0 ? (
            <Card>
              <EmptyState icon={ClipboardList} title="Sizga hali sinf biriktirilmagan" text="Ma’muriyat biriktirgach jurnal ochiladi." />
            </Card>
          ) : (
            <>
              <ChipPicker label="Sinf va fan" value={assignmentId} onChange={setAssignmentId} items={items.map((x) => ({ value: x.id, label: `${classLabel(x)} · ${x.subjectName}` }))} />
              <Segmented
                label="Jurnal bo‘limi"
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'attendance', label: 'Davomat' },
                  { value: 'grades', label: 'Baholar' },
                ]}
              />
              {assignmentId && current ? (
                <Async q={students}>
                  {(list) =>
                    list.length === 0 ? (
                      <Card>
                        <EmptyState icon={Users} title="Sinfda o‘quvchilar yo‘q" text="O‘quvchilar ma’muriyat tomonidan sinfga qo‘shiladi." />
                      </Card>
                    ) : tab === 'attendance' ? (
                      <Attendance key={assignmentId} assignmentId={assignmentId} students={list} />
                    ) : (
                      <Grades key={assignmentId} assignmentId={assignmentId} students={list} />
                    )
                  }
                </Async>
              ) : null}
            </>
          )
        }
      </Async>
    </Screen>
  );
}

const STATUSES: AttendanceStatus[] = ['present', 'absent', 'late', 'excused', 'left_early'];

function Attendance({ assignmentId, students }: { assignmentId: string; students: ClassStudent[] }) {
  const tr = useTr();
  const { c } = useAppTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  // A short note for any mark other than «Keldi» (e.g. «3-darsdan keyin ketdi»); parents see it.
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const existing = useQuery({
    queryKey: ['attendance', assignmentId, date],
    queryFn: () => api.get<{ items: AttendanceRecord[] }>(`/api/teacher/attendance?assignmentId=${assignmentId}&date=${date}`).then((r) => r.items),
  });

  useEffect(() => {
    if (!existing.data) return;
    const m: Record<string, AttendanceStatus> = {};
    const n: Record<string, string> = {};
    for (const s of students) {
      const row = existing.data.find((e) => e.studentId === s.id);
      m[s.id] = row?.status ?? 'present';
      if (row?.note) n[s.id] = row.note;
    }
    setMarks(m);
    setNotes(n);
    setDirty(false);
  }, [existing.data, students]);

  const save = useMutation({
    mutationFn: () =>
      api.put('/api/teacher/attendance', {
        assignmentId,
        date,
        entries: students.map((s) => {
          const status = marks[s.id] ?? 'present';
          return { studentId: s.id, status, note: status === 'present' ? null : notes[s.id]?.trim() || null };
        }),
      }),
    onSuccess: () => {
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ['attendance', assignmentId, date] });
      toast('Davomat saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const counts = useMemo(() => {
    const n = { present: 0, absent: 0, late: 0, excused: 0, left_early: 0 };
    for (const s of students) n[marks[s.id] ?? 'present']++;
    return n;
  }, [marks, students]);
  const recorded = (existing.data?.length ?? 0) > 0;
  const tone = { green: [c.successSoft, c.success], red: [c.dangerSoft, c.danger], orange: [c.warningSoft, c.warning], blue: [c.primarySoft, c.primaryText], gold: [c.goldSoft, c.gold] } as const;

  return (
    <View style={{ gap: 14 }}>
      <DateStepper value={date} onChange={setDate} />
      <View style={styles.rowBetween}>
        <View>
          <Badge text={recorded ? 'Yozilgan' : 'Hali yozilmagan'} tone={recorded ? 'green' : 'orange'} />
        </View>
        <Button
          title="Hammasi keldi"
          icon={CheckCheck}
          variant="secondary"
          size="sm"
          onPress={() => {
            setMarks(Object.fromEntries(students.map((s) => [s.id, 'present' as const])));
            setDirty(true);
          }}
        />
      </View>
      {existing.isPending ? (
        <ListSkeleton rows={5} />
      ) : existing.error ? (
        <ErrorView error={existing.error} onRetry={() => void existing.refetch()} />
      ) : (
        <Card padded={false}>
          {students.map((s, i) => (
            <View key={s.id} style={[styles.studentRow, { borderColor: c.line }, i === students.length - 1 && { borderBottomWidth: 0 }]}>
              <Txt variant="body" weight={700} numberOfLines={1}>
                <Txt variant="body" color={c.ink3}>
                  {i + 1}.{' '}
                </Txt>
                {s.fullName}
              </Txt>
              <View style={styles.statusRow} accessibilityRole="radiogroup" accessibilityLabel={`${s.fullName} davomati`}>
                {STATUSES.map((st) => {
                  const on = marks[s.id] === st;
                  const [bg, fg] = tone[STATUS_TONE[st] as keyof typeof tone];
                  return (
                    <Pressable
                      key={st}
                      onPress={() => {
                        setMarks((m) => ({ ...m, [s.id]: st }));
                        setDirty(true);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={STATUS_LABEL[st]}
                      style={[styles.statusChip, { backgroundColor: on ? bg : 'transparent', borderColor: on ? fg : c.lineInput }]}
                    >
                      <Txt variant="caption" weight={on ? 800 : 600} color={on ? fg : c.ink2}>
                        {STATUS_LABEL[st]}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
              {(marks[s.id] ?? 'present') !== 'present' ? (
                <TextInput
                  value={notes[s.id] ?? ''}
                  onChangeText={(t) => {
                    setNotes((n) => ({ ...n, [s.id]: t.slice(0, 200) }));
                    setDirty(true);
                  }}
                  placeholder={tr('Izoh (ixtiyoriy), masalan: 3-darsdan keyin ketdi')}
                  placeholderTextColor={c.ink3}
                  accessibilityLabel={`${s.fullName} uchun davomat izohi`}
                  maxLength={200}
                  style={[styles.noteInput, { borderColor: c.lineInput, color: c.ink, backgroundColor: c.surface2 }]}
                />
              ) : null}
            </View>
          ))}
        </Card>
      )}
      <Card>
        <View style={{ gap: 12 }}>
          <Txt variant="bodySm" color={c.ink2}>
            Keldi {counts.present} · Kelmadi {counts.absent} · Kechikdi {counts.late} · Sababli {counts.excused} · Erta ketdi {counts.left_early}
          </Txt>
          <Button title="Davomatni saqlash" icon={Save} full loading={save.isPending} disabled={(!dirty && recorded) || existing.isPending} onPress={() => save.mutate()} />
        </View>
      </Card>
    </View>
  );
}

function Grades({ assignmentId, students }: { assignmentId: string; students: ClassStudent[] }) {
  const tr = useTr();
  const { c } = useAppTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [draft, setDraft] = useState<Record<string, { value?: number; comment: string }>>({});
  const [editing, setEditing] = useState<(GradeRow & { studentName: string }) | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const history = useQuery({
    queryKey: ['grades', assignmentId],
    queryFn: () => api.get<{ items: (GradeRow & { studentName: string })[] }>(`/api/teacher/grades?assignmentId=${assignmentId}`).then((r) => r.items),
  });
  const entries = students.filter((s) => draft[s.id]?.value).map((s) => ({ studentId: s.id, value: draft[s.id]!.value!, comment: draft[s.id]!.comment.trim() || null }));

  const save = useMutation({
    mutationFn: () => api.post('/api/teacher/grades', { assignmentId, gradedOn: date, entries }),
    onSuccess: () => {
      setDraft({});
      void qc.invalidateQueries({ queryKey: ['grades', assignmentId] });
      toast(`${entries.length} ta baho saqlandi`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const fix = useMutation({
    mutationFn: (v: { id: string; value: number }) => api.patch(`/api/teacher/grades/${v.id}`, { value: v.value }),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['grades', assignmentId] });
      toast('Baho tuzatildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/api/teacher/grades/${id}`),
    onSuccess: () => {
      setEditing(null);
      setConfirmDelete(false);
      void qc.invalidateQueries({ queryKey: ['grades', assignmentId] });
      toast('Baho o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <View style={{ gap: 14 }}>
      <DateStepper value={date} onChange={setDate} />
      <Card padded={false}>
        {students.map((s, i) => {
          const d = draft[s.id] ?? { comment: '' };
          return (
            <View key={s.id} style={[styles.studentRow, { borderColor: c.line }, i === students.length - 1 && { borderBottomWidth: 0 }]}>
              <Txt variant="body" weight={700} numberOfLines={1}>
                <Txt variant="body" color={c.ink3}>
                  {i + 1}.{' '}
                </Txt>
                {s.fullName}
              </Txt>
              <View style={styles.statusRow} accessibilityRole="radiogroup" accessibilityLabel={`${s.fullName} bahosi`}>
                {[5, 4, 3, 2].map((v) => {
                  const on = d.value === v;
                  const t = gradeTone(v);
                  const fg = t === 'green' ? c.success : t === 'red' ? c.danger : t === 'orange' ? c.warning : c.primaryText;
                  return (
                    <Pressable
                      key={v}
                      onPress={() => setDraft((m) => ({ ...m, [s.id]: { ...d, value: d.value === v ? undefined : v } }))}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${v} baho`}
                      style={[styles.gradeChip, { backgroundColor: on ? fg : 'transparent', borderColor: on ? fg : c.lineInput }]}
                    >
                      <Txt variant="titleSm" color={on ? '#FFFFFF' : c.ink2} style={{ fontFamily: T.fonts.display[700] }}>
                        {v}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
              {d.value ? (
                <TextInput
                  value={d.comment}
                  onChangeText={(t) => setDraft((m) => ({ ...m, [s.id]: { ...d, comment: t } }))}
                  placeholder={tr('Izoh (ixtiyoriy)')}
                  placeholderTextColor={c.ink3}
                  maxLength={300}
                  accessibilityLabel={`${s.fullName} uchun izoh`}
                  style={[styles.comment, { color: c.ink, borderColor: c.lineInput, backgroundColor: c.bg, fontFamily: T.fonts.sans[500] }]}
                />
              ) : null}
            </View>
          );
        })}
      </Card>
      <Card>
        <View style={{ gap: 12 }}>
          <Txt variant="bodySm" color={c.ink2}>
            {entries.length ? `${entries.length} ta baho tanlandi · ${fmtDate(date)}` : 'Baho qo‘yish uchun raqamni bosing'}
          </Txt>
          <Button title="Baholarni saqlash" icon={Save} full disabled={entries.length === 0} loading={save.isPending} onPress={() => save.mutate()} />
        </View>
      </Card>

      <Card>
        <SectionTitle title="Qo‘yilgan baholar" />
        <View style={{ marginTop: 8 }}>
          <Async q={history}>
            {(rows) =>
              rows.length === 0 ? (
                <Txt variant="bodySm" color={c.ink3} style={{ paddingVertical: 8 }}>
                  Bu fan bo‘yicha hali baho qo‘yilmagan.
                </Txt>
              ) : (
                rows.slice(0, 60).map((g) => (
                  <Pressable
                    key={g.id}
                    onPress={() => {
                      setConfirmDelete(false);
                      setEditing(g);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${g.studentName}: ${g.value} baho, ${fmtDate(g.gradedOn)}. Tahrirlash`}
                    style={({ pressed }) => [styles.histRow, { borderColor: c.line, backgroundColor: pressed ? c.surface2 : 'transparent' }]}
                  >
                    <Badge text={String(g.value)} tone={gradeTone(g.value)} />
                    <View style={{ flex: 1 }}>
                      <Txt variant="body" weight={700} numberOfLines={1}>
                        {g.studentName}
                      </Txt>
                      <Txt variant="caption" color={c.ink3} numberOfLines={1}>
                        {fmtDate(g.gradedOn)}
                        {g.comment ? ` · ${g.comment}` : ''}
                      </Txt>
                    </View>
                    <Pencil size={16} color={c.ink3} />
                  </Pressable>
                ))
              )
            }
          </Async>
        </View>
      </Card>

      <Sheet
        visible={editing !== null}
        onClose={() => (fix.isPending || del.isPending ? undefined : setEditing(null))}
        title={editing ? `${editing.studentName} · ${fmtDate(editing.gradedOn)}` : undefined}
      >
        {editing && !confirmDelete ? (
          <>
            <Txt variant="bodySm" color={c.ink3}>
              Bahoni tuzatish uchun yangi qiymatni tanlang.
            </Txt>
            <View style={styles.statusRow}>
              {[5, 4, 3, 2, 1].map((v) => (
                <Pressable
                  key={v}
                  onPress={() => v !== editing.value && fix.mutate({ id: editing.id, value: v })}
                  disabled={fix.isPending}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: v === editing.value, disabled: fix.isPending }}
                  accessibilityLabel={`${v} baho`}
                  style={[styles.gradeChip, { width: 52, height: 52, backgroundColor: v === editing.value ? c.primary : 'transparent', borderColor: v === editing.value ? c.primary : c.lineInput }]}
                >
                  <Txt variant="titleMd" color={v === editing.value ? '#FFFFFF' : c.ink}>
                    {v}
                  </Txt>
                </Pressable>
              ))}
            </View>
            <Button title="Bahoni o‘chirish" icon={Trash2} variant="danger" full onPress={() => setConfirmDelete(true)} />
          </>
        ) : editing ? (
          <>
            <Txt variant="titleMd" accessibilityRole="header">
              {`${editing.studentName}: ${editing.value} bahosi o‘chirilsinmi?`}
            </Txt>
            <Txt variant="body">O‘quvchi va ota-onasi kabinetidan ham o‘chadi.</Txt>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Bekor qilish" variant="secondary" onPress={() => setConfirmDelete(false)} disabled={del.isPending} style={{ flex: 1 }} />
              <Button title="O‘chirish" variant="danger" icon={Trash2} loading={del.isPending} onPress={() => del.mutate(editing.id)} style={{ flex: 1 }} />
            </View>
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  studentRow: { paddingHorizontal: 14, paddingVertical: 12, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  noteInput: { minHeight: 44, borderWidth: 1, borderRadius: T.radius.md, paddingHorizontal: 12, fontSize: 15 },
  statusChip: { minHeight: 40, paddingHorizontal: 12, borderRadius: T.radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  gradeChip: { width: 46, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  comment: { minHeight: 44, borderWidth: 1, borderRadius: T.radius.sm, paddingHorizontal: 12, fontSize: 15 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 6, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 56, borderRadius: 8 },
});
