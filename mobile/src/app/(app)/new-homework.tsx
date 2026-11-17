import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Send } from '../../components/icons';
import { ChipPicker } from '../../components/features';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Button, EmptyState, ErrorView, Field, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { addDaysIso, classLabel, fmtDate, todayIso } from '../../lib/format';
import { useMyAssignments } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';

const QUICK = [
  { days: 1, label: 'Ertaga' },
  { days: 2, label: '2 kundan keyin' },
  { days: 7, label: '1 haftadan keyin' },
];

/** A real calendar date in YYYY-MM-DD form. */
function validIso(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Teacher: give homework to one of their classes (students and parents are notified). */
export default function NewHomework() {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const mine = useMyAssignments();
  const [assignmentId, setAssignmentId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [due, setDue] = useState(addDaysIso(todayIso(), 1));
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!assignmentId && mine.data?.[0]) setAssignmentId(mine.data[0].id);
  }, [assignmentId, mine.data]);

  const today = todayIso();
  const titleErr = title.trim().length < 2 ? 'Kamida 2 belgi' : null;
  const dueErr = !validIso(due) ? 'Sanani YYYY-MM-DD ko‘rinishida kiriting' : due < today ? 'Muddat bugundan oldin bo‘lmasin' : null;
  const valid = Boolean(assignmentId) && !titleErr && !dueErr;

  const save = useMutation({
    mutationFn: () => api.post('/api/teacher/homework', { assignmentId, title: title.trim(), description: description.trim(), dueDate: due }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-homework'] });
      toast('Vazifa yuborildi');
      router.back();
    },
  });
  const submit = () => {
    setTouched(true);
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <Async q={mine}>
      {(items) =>
        items.length === 0 ? (
          <Screen header={false}>
            <EmptyState icon={ClipboardList} title="Sizga hali sinf biriktirilmagan" text="Ma’muriyat sinf va fan biriktirgach vazifa bera olasiz." />
          </Screen>
        ) : (
          <Screen header={false} keyboard footer={<Button title="Vazifani yuborish" icon={Send} full loading={save.isPending} disabled={touched && !valid} onPress={submit} />}>
            {save.error ? <ErrorView error={save.error} /> : null}
            <View style={{ gap: 8 }}>
              <Txt variant="label" color={c.ink2}>
                Sinf va fan
              </Txt>
              <ChipPicker label="Sinf va fan" value={assignmentId} onChange={setAssignmentId} items={items.map((a) => ({ value: a.id, label: `${classLabel(a)} · ${a.subjectName}` }))} />
            </View>
            <Field label="Mavzu" value={title} onChangeText={setTitle} maxLength={160} placeholder="Masalan: 45-mashq, 112-bet" error={touched ? titleErr : null} />
            <Field
              label="Izoh (ixtiyoriy)"
              value={description}
              onChangeText={setDescription}
              maxLength={4000}
              multiline
              textAlignVertical="top"
              style={{ minHeight: 110 }}
              placeholder="Nimani bajarish kerak, qanday topshiriladi"
            />
            <View style={{ gap: 8 }}>
              <Txt variant="label" color={c.ink2}>
                Muddat
              </Txt>
              <ChipPicker
                label="Tezkor muddat"
                value={QUICK.find((q) => addDaysIso(today, q.days) === due)?.label ?? null}
                onChange={(label) => {
                  const q = QUICK.find((x) => x.label === label);
                  if (q) setDue(addDaysIso(today, q.days));
                }}
                items={QUICK.map((q) => ({ value: q.label, label: q.label }))}
              />
            </View>
            <Field
              label="Topshirish sanasi"
              value={due}
              onChangeText={setDue}
              maxLength={10}
              keyboardType="numbers-and-punctuation"
              autoCorrect={false}
              placeholder="YYYY-MM-DD"
              error={dueErr && (touched || due.length === 10) ? dueErr : null}
              hint={validIso(due) ? fmtDate(due) : 'YYYY-MM-DD'}
            />
            <Txt variant="caption" color={c.ink3}>
              Sinf o‘quvchilari va ularning ota-onalariga ilova hamda Telegram orqali xabar boradi.
            </Txt>
          </Screen>
        )
      }
    </Async>
  );
}
