import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { NotebookPen, Plus, Trash2 } from '../../../components/icons';
import { HomeworkItem, HomeworkList } from '../../../components/features';
import { ConfirmDialog, useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Async, Button, EmptyState, IconButton, Segmented } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { classLabel, daysUntil } from '../../../lib/format';
import { useMyOverview, useTeacherHomework } from '../../../lib/queries';
import { useAppTheme } from '../../../lib/theme';
import type { Homework } from '../../../lib/types';

type Tab = 'active' | 'past';
const TABS: { value: Tab; label: string }[] = [
  { value: 'active', label: 'Joriy' },
  { value: 'past', label: 'Muddati o‘tgan' },
];

function split(items: Homework[], tab: Tab) {
  return tab === 'active'
    ? items.filter((h) => daysUntil(h.dueDate) >= 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    : items.filter((h) => daysUntil(h.dueDate) < 0).sort((a, b) => b.dueDate.localeCompare(a.dueDate));
}

export default function HomeworkScreen() {
  const { user } = useAuth();
  return user?.role === 'teacher' ? <TeacherHomework /> : <StudentHomework />;
}

function StudentHomework() {
  const o = useMyOverview();
  const [tab, setTab] = useState<Tab>('active');
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      title="Uy vazifalari"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void o.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Segmented label="Vazifalar" value={tab} onChange={setTab} items={TABS} />
      <Async q={o}>{(d) => <HomeworkList items={split(d.homework, tab)} empty={tab === 'active' ? 'Joriy vazifa yo‘q' : 'Muddati o‘tgan vazifa yo‘q'} />}</Async>
    </Screen>
  );
}

function TeacherHomework() {
  const { c } = useAppTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const hw = useTeacherHomework();
  const [tab, setTab] = useState<Tab>('active');
  const [refreshing, setRefreshing] = useState(false);
  const [toDelete, setToDelete] = useState<Homework | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/api/teacher/homework/${id}`),
    onSuccess: () => {
      setToDelete(null);
      void qc.invalidateQueries({ queryKey: ['teacher-homework'] });
      toast('Vazifa o‘chirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  return (
    <Screen
      title="Uy vazifalari"
      right={<IconButton icon={Plus} label="Yangi uy vazifasi" color={c.primaryText} onPress={() => router.push('/new-homework')} />}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void hw.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Segmented label="Vazifalar" value={tab} onChange={setTab} items={TABS} />
      <Async q={hw}>
        {(items) => {
          const list = split(items, tab);
          if (list.length === 0) {
            return (
              <EmptyState
                icon={NotebookPen}
                title={tab === 'active' ? 'Faol vazifa yo‘q' : 'Muddati o‘tgan vazifa yo‘q'}
                text={tab === 'active' ? 'Vazifa berilganda o‘quvchilar va ota-onalarga bildirishnoma boradi.' : undefined}
                action={tab === 'active' ? <Button title="Vazifa berish" icon={Plus} onPress={() => router.push('/new-homework')} /> : undefined}
              />
            );
          }
          return (
            <View style={{ gap: 10 }}>
              {list.map((h) => (
                <HomeworkItem key={h.id} h={h} showClass right={<IconButton icon={Trash2} label={`«${h.title}» vazifasini o‘chirish`} color={c.ink3} size={18} onPress={() => setToDelete(h)} />} />
              ))}
            </View>
          );
        }}
      </Async>
      <ConfirmDialog
        visible={toDelete !== null}
        title="Vazifa o‘chirilsinmi?"
        text={toDelete ? `«${toDelete.title}» (${classLabel(toDelete)}, ${toDelete.subjectName}) o‘quvchilar ro‘yxatidan ham o‘chadi.` : undefined}
        confirmLabel="O‘chirish"
        icon={Trash2}
        busy={del.isPending}
        onConfirm={() => toDelete && del.mutate(toDelete.id)}
        onCancel={() => setToDelete(null)}
      />
    </Screen>
  );
}
