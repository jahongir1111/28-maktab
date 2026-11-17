import { useEffect, useMemo, useState } from 'react';
import { Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Megaphone, Send } from '../../components/icons';
import { ChipPicker } from '../../components/features';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Button, Card, EmptyState, ErrorView, Field, Segmented, Skeleton, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useMyAssignments } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';
import type { Audience } from '../../lib/types';

const AUDIENCES: { value: Audience; label: string }[] = [
  { value: 'all', label: 'Hammaga' },
  { value: 'students', label: 'O‘quvchilar' },
  { value: 'parents', label: 'Ota-onalar' },
  { value: 'teachers', label: 'O‘qituvchilar' },
  { value: 'class', label: 'Bitta sinf' },
];

/** Compose an announcement. Admins: any audience (+ website); teachers: only their classes. */
export default function NewAnnouncement() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';

  const adminClasses = useQuery({
    queryKey: ['admin-classes'],
    queryFn: () => api.get<{ items: { id: string; name: string }[] }>('/api/admin/classes').then((r) => r.items),
    enabled: isAdmin,
  });
  const mine = useMyAssignments(!isAdmin);
  const classesQ = isAdmin ? adminClasses : mine;
  const classes = useMemo(
    () =>
      isAdmin ? (adminClasses.data ?? []).map((k) => ({ value: k.id, label: k.name })) : [...new Map((mine.data ?? []).map((a) => [a.classId, { value: a.classId, label: a.className }])).values()],
    [isAdmin, adminClasses.data, mine.data],
  );

  const [audience, setAudience] = useState<Audience>(isAdmin ? 'all' : 'class');
  const [classId, setClassId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!classId && classes.length === 1) setClassId(classes[0]!.value);
  }, [classes, classId]);

  const titleErr = title.trim().length < 3 ? 'Kamida 3 belgi' : null;
  const bodyErr = body.trim().length < 3 ? 'Kamida 3 belgi' : null;
  const classErr = audience === 'class' && !classId ? 'Sinfni tanlang' : null;
  const valid = !titleErr && !bodyErr && !classErr;

  const send = useMutation({
    mutationFn: () =>
      api.post('/api/announcements', {
        title: title.trim(),
        body: body.trim(),
        audience,
        classId: audience === 'class' ? classId : null,
        isPublic: isAdmin && audience !== 'class' ? isPublic : false,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['announcements'] });
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      toast('E’lon yuborildi');
      router.back();
    },
  });

  const submit = () => {
    setTouched(true);
    if (valid && !send.isPending) send.mutate();
  };

  if (classesQ.isPending) {
    return (
      <Screen header={false}>
        <Skeleton height={44} />
        <Skeleton height={220} radius={20} />
      </Screen>
    );
  }
  if (classesQ.error) {
    return (
      <Screen header={false}>
        <ErrorView error={classesQ.error} onRetry={() => void classesQ.refetch()} />
      </Screen>
    );
  }
  if (!isAdmin && classes.length === 0) {
    return (
      <Screen header={false}>
        <EmptyState icon={Megaphone} title="Sinf biriktirilmagan" text="O‘qituvchi faqat o‘zi dars beradigan sinflarga e’lon yubora oladi." />
      </Screen>
    );
  }

  return (
    <Screen header={false} keyboard footer={<Button title="E’lonni yuborish" icon={Send} full loading={send.isPending} disabled={touched && !valid} onPress={submit} />}>
      {send.error ? <ErrorView error={send.error} /> : null}
      {isAdmin ? (
        <View style={{ gap: 8 }}>
          <Txt variant="label" color={c.ink2}>
            Kimga
          </Txt>
          <Segmented label="Kimga" value={audience} onChange={setAudience} items={AUDIENCES} />
        </View>
      ) : null}
      {audience === 'class' ? (
        <View style={{ gap: 8 }}>
          <Txt variant="label" color={c.ink2}>
            Sinf
          </Txt>
          <ChipPicker label="Sinf" value={classId} onChange={setClassId} items={classes} />
          {touched && classErr ? (
            <Txt variant="caption" color={c.danger}>
              {classErr}
            </Txt>
          ) : null}
        </View>
      ) : null}
      <Field label="Sarlavha" value={title} onChangeText={setTitle} maxLength={160} placeholder="Masalan: Ota-onalar majlisi" error={touched ? titleErr : null} />
      <Field
        label="Matn"
        value={body}
        onChangeText={setBody}
        maxLength={4000}
        multiline
        textAlignVertical="top"
        style={{ minHeight: 140 }}
        placeholder="Qachon, qayerda va nima uchun — qisqa va aniq yozing."
        error={touched ? bodyErr : null}
        hint={`${body.length}/4000`}
      />
      {isAdmin && audience !== 'class' ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Globe size={20} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Txt variant="body" weight={700}>
                Saytda ham chiqarish
              </Txt>
              <Txt variant="caption" color={c.ink3}>
                Bosh sahifadagi «Yangiliklar» bo‘limida hamma ko‘radi.
              </Txt>
            </View>
            <Switch value={isPublic} onValueChange={setIsPublic} trackColor={{ false: c.surface3, true: c.primary }} thumbColor="#FFFFFF" accessibilityLabel="Saytda ham chiqarish" />
          </View>
        </Card>
      ) : null}
      <Txt variant="caption" color={c.ink3}>
        E’lon tanlangan foydalanuvchilarga ilova va Telegram bildirishnomasi bo‘lib boradi.
      </Txt>
    </Screen>
  );
}
