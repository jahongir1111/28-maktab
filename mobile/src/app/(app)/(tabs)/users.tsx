import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { ChevronRight, Copy, KeyRound, Lock, School, Search, ShieldCheck, Unlock, UserCheck, UserMinus, Users as UsersIcon } from '../../../components/icons';
import { Sheet, useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Async, Badge, Button, EmptyState, Field, Segmented, Txt } from '../../../components/ui';
import { api, ApiError, errorText } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { fmtDateTime, initials, ROLE_LABEL } from '../../../lib/format';
import { useClasses, useTeacherHomeroom, useUsers } from '../../../lib/queries';
import { T, useAppTheme } from '../../../lib/theme';
import type { ClassRow, Role, UserRow } from '../../../lib/types';

type Filter = 'all' | Role;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Hammasi' },
  { value: 'student', label: 'O‘quvchilar' },
  { value: 'teacher', label: 'O‘qituvchilar' },
  { value: 'parent', label: 'Ota-onalar' },
  { value: 'admin', label: 'Ma’muriyat' },
];

function useDebounced<V>(value: V, ms: number): V {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Admin: find users, block/unblock them, issue a one-time temporary password — and make a teacher the
 * homeroom teacher («sinf rahbari») of a class: tap the teacher, then the class (services/homeroom.ts).
 */
export default function UsersScreen() {
  const { c } = useAppTheme();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const q = useDebounced(query.trim(), 300);
  const users = useUsers({ role: filter === 'all' ? undefined : filter, q: q || undefined });
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  return (
    <Screen
      title="Foydalanuvchilar"
      subtitle="Yangi hisoblar veb-panelda yaratiladi."
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void users.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Field
        label="Qidirish"
        value={query}
        onChangeText={setQuery}
        placeholder="Ism yoki login"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={60}
        clearButtonMode="while-editing"
      />
      <Segmented label="Rol bo‘yicha" value={filter} onChange={setFilter} items={FILTERS} />
      <Async q={users}>
        {(d) =>
          d.items.length === 0 ? (
            <EmptyState icon={q ? Search : UsersIcon} title={q ? 'Hech kim topilmadi' : 'Foydalanuvchilar yo‘q'} text={q ? 'Boshqa ism yoki login bilan qidirib ko‘ring.' : undefined} />
          ) : (
            <View style={{ gap: 8 }}>
              <Txt variant="caption" color={c.ink3}>
                {d.total > d.items.length ? `Jami ${d.total} ta · birinchi ${d.items.length} tasi ko‘rsatilgan` : `Jami ${d.total} ta`}
              </Txt>
              {d.items.map((u) => (
                <UserItem key={u.id} u={u} onPress={() => setSelected(u)} />
              ))}
            </View>
          )
        }
      </Async>
      <UserSheet user={selected} onClose={() => setSelected(null)} onChanged={(u) => setSelected(u)} />
    </Screen>
  );
}

function UserItem({ u, onPress }: { u: UserRow; onPress: () => void }) {
  const { c } = useAppTheme();
  const led = u.role === 'teacher' && u.homeroomClasses?.length ? `${u.homeroomClasses.join(', ')} sinf rahbari` : null;
  const sub = [u.login, ROLE_LABEL[u.role], u.className ? `${u.className} sinf` : null, led].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${u.fullName}, ${sub}, ${u.isActive ? 'faol' : 'bloklangan'}`}
      style={({ pressed }) => [styles.item, { backgroundColor: pressed ? c.surface2 : c.surface, borderColor: c.line }]}
    >
      <View style={[styles.avatar, { backgroundColor: u.isActive ? c.primarySoft : c.surface3 }]}>
        <Txt variant="label" color={u.isActive ? c.primaryText : c.ink3}>
          {initials(u.fullName)}
        </Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="body" weight={700} numberOfLines={1}>
          {u.fullName}
        </Txt>
        <Txt variant="caption" color={c.ink3} numberOfLines={1}>
          {sub}
        </Txt>
      </View>
      {!u.isActive ? <Badge text="Bloklangan" tone="red" /> : null}
    </Pressable>
  );
}

type Step =
  | { kind: 'menu' }
  | { kind: 'confirm-reset' }
  | { kind: 'confirm-block' }
  | { kind: 'password'; value: string }
  // «Sinf rahbari»: choose a class; confirm taking over a class that has one; confirm releasing.
  | { kind: 'homeroom' }
  | { kind: 'confirm-replace'; cls: ClassRow }
  | { kind: 'confirm-release'; classId: string; name: string };

function UserSheet({ user, onClose, onChanged }: { user: UserRow | null; onClose: () => void; onChanged: (u: UserRow) => void }) {
  const { c } = useAppTheme();
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [step, setStep] = useState<Step>({ kind: 'menu' });

  // biome-ignore lint/correctness/useExhaustiveDependencies: start from the menu again when another user is opened
  useEffect(() => setStep({ kind: 'menu' }), [user?.id]);

  const reset = useMutation({
    mutationFn: (id: string) => api.post<{ temporaryPassword: string }>(`/api/admin/users/${id}/reset-password`),
    onSuccess: (d) => setStep({ kind: 'password', value: d.temporaryPassword }),
    onError: (e) => toast(errorText(e), 'error'),
  });
  const toggle = useMutation({
    mutationFn: (u: UserRow) => api.patch<{ user: UserRow }>(`/api/admin/users/${u.id}`, { isActive: !u.isActive }),
    onSuccess: (_d, u) => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['admin-stats'] });
      onChanged({ ...u, isActive: !u.isActive });
      setStep({ kind: 'menu' });
      toast(u.isActive ? 'Hisob bloklandi' : 'Hisob faollashtirildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  // «Sinf rahbari» (teachers only): the server checks the role, the account and the class again.
  const refreshHomeroom = (teacherId: string) => {
    void qc.invalidateQueries({ queryKey: ['teacher-homeroom', teacherId] });
    void qc.invalidateQueries({ queryKey: ['classes'] });
    void qc.invalidateQueries({ queryKey: ['users'] });
  };
  const assign = useMutation({
    mutationFn: (v: { teacherId: string; classId: string; replace: boolean }) =>
      api.post<{ changed: boolean; class: { id: string; name: string } }>(`/api/admin/teachers/${v.teacherId}/homeroom`, { classId: v.classId, replace: v.replace }),
    onSuccess: (d, v) => {
      refreshHomeroom(v.teacherId);
      setStep({ kind: 'homeroom' });
      toast(d.changed ? `Endi ${d.class.name} sinf rahbari` : `Allaqachon ${d.class.name} sinf rahbari`);
    },
    onError: (e) => {
      toast(errorText(e), 'error');
      // Someone chose a homeroom teacher for this class meanwhile: the list shows who, a tap asks to confirm.
      if (e instanceof ApiError && e.code === 'homeroom_taken') {
        void qc.invalidateQueries({ queryKey: ['classes'] });
        setStep({ kind: 'homeroom' });
      }
    },
  });
  const release = useMutation({
    mutationFn: (v: { teacherId: string; classId: string }) => api.del<{ class: { id: string; name: string } }>(`/api/admin/teachers/${v.teacherId}/homeroom/${v.classId}`),
    onSuccess: (d, v) => {
      refreshHomeroom(v.teacherId);
      setStep({ kind: 'homeroom' });
      toast(`${d.class.name} sinfi rahbarligidan ozod qilindi`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const busy = reset.isPending || toggle.isPending || assign.isPending || release.isPending;
  const close = () => {
    if (busy) return;
    onClose();
  };
  if (!user)
    return (
      <Sheet visible={false} onClose={onClose}>
        {null}
      </Sheet>
    );
  const self = me?.id === user.id;

  return (
    <Sheet visible onClose={close} title={step.kind === 'menu' ? user.fullName : undefined}>
      {step.kind === 'menu' ? (
        <>
          <View style={{ gap: 4 }}>
            <Txt variant="bodySm" color={c.ink2}>
              {ROLE_LABEL[user.role]}
              {user.className ? ` · ${user.className} sinf` : ''} · login:{' '}
              <Txt raw variant="bodySm" color={c.ink2}>
                {user.login}
              </Txt>
            </Txt>
            <Txt variant="caption" color={c.ink3}>
              {user.lastLoginAt ? `Oxirgi kirish: ${fmtDateTime(user.lastLoginAt)}` : 'Hali tizimga kirmagan'}
            </Txt>
          </View>
          {user.role === 'teacher' ? <HomeroomSummary teacherId={user.id} onOpen={() => setStep({ kind: 'homeroom' })} /> : null}
          {self ? (
            <Txt variant="bodySm" color={c.ink3}>
              Bu sizning hisobingiz. Parolni «Ko‘proq → Parolni o‘zgartirish» orqali yangilang.
            </Txt>
          ) : (
            <View style={{ gap: 10 }}>
              <Button title="Vaqtinchalik parol berish" icon={KeyRound} variant="secondary" full onPress={() => setStep({ kind: 'confirm-reset' })} />
              {user.isActive ? (
                <Button title="Hisobni bloklash" icon={Lock} variant="danger" full onPress={() => setStep({ kind: 'confirm-block' })} />
              ) : (
                <Button title="Hisobni faollashtirish" icon={Unlock} full loading={toggle.isPending} onPress={() => toggle.mutate(user)} />
              )}
            </View>
          )}
        </>
      ) : step.kind === 'homeroom' ? (
        <HomeroomPicker
          teacher={user}
          busyClassId={assign.isPending ? assign.variables?.classId : release.isPending ? release.variables?.classId : undefined}
          onPick={(cls) =>
            cls.homeroomTeacherId && cls.homeroomTeacherId !== user.id ? setStep({ kind: 'confirm-replace', cls }) : assign.mutate({ teacherId: user.id, classId: cls.id, replace: false })
          }
          onRelease={(cls) => setStep({ kind: 'confirm-release', classId: cls.id, name: cls.name })}
          onBack={() => setStep({ kind: 'menu' })}
        />
      ) : step.kind === 'confirm-replace' ? (
        <>
          <Txt variant="titleMd" accessibilityRole="header">
            Sinf rahbari almashtirilsinmi?
          </Txt>
          <Txt variant="body">{`${step.cls.name} sinfining sinf rahbari hozir — ${step.cls.homeroomTeacherName ?? 'boshqa o‘qituvchi'}. Almashtirsangiz, ${user.fullName} sinf rahbari bo‘ladi, avvalgisi bu vazifadan ozod qilinadi va ikkalasiga xabar boradi.`}</Txt>
          <View style={styles.actions}>
            <Button title="Bekor qilish" variant="secondary" onPress={() => setStep({ kind: 'homeroom' })} disabled={busy} style={{ flex: 1 }} />
            <Button title="Almashtirish" icon={UserCheck} loading={assign.isPending} onPress={() => assign.mutate({ teacherId: user.id, classId: step.cls.id, replace: true })} style={{ flex: 1 }} />
          </View>
        </>
      ) : step.kind === 'confirm-release' ? (
        <>
          <Txt variant="titleMd" accessibilityRole="header">
            Sinf rahbarligidan ozod qilinsinmi?
          </Txt>
          <Txt variant="body">{`${user.fullName} ${step.name} sinfining sinf rahbari bo‘lmaydi. Sinf rahbarsiz qoladi — keyin boshqa o‘qituvchini tayinlang.`}</Txt>
          <View style={styles.actions}>
            <Button title="Bekor qilish" variant="secondary" onPress={() => setStep({ kind: 'homeroom' })} disabled={busy} style={{ flex: 1 }} />
            <Button
              title="Ozod qilish"
              icon={UserMinus}
              variant="danger"
              loading={release.isPending}
              onPress={() => release.mutate({ teacherId: user.id, classId: step.classId })}
              style={{ flex: 1 }}
            />
          </View>
        </>
      ) : step.kind === 'confirm-reset' ? (
        <>
          <Txt variant="titleMd" accessibilityRole="header">
            Vaqtinchalik parol berilsinmi?
          </Txt>
          <Txt variant="body">{`${user.fullName} uchun yangi bir martalik parol yaratiladi. Eski parol ishlamay qoladi va uning barcha qurilmalardagi sessiyalari yopiladi.`}</Txt>
          <View style={styles.actions}>
            <Button title="Bekor qilish" variant="secondary" onPress={() => setStep({ kind: 'menu' })} disabled={busy} style={{ flex: 1 }} />
            <Button title="Parol berish" icon={KeyRound} loading={reset.isPending} onPress={() => reset.mutate(user.id)} style={{ flex: 1 }} />
          </View>
        </>
      ) : step.kind === 'confirm-block' ? (
        <>
          <Txt variant="titleMd" accessibilityRole="header">
            Hisob bloklansinmi?
          </Txt>
          <Txt variant="body">{`${user.fullName} tizimga, ilovaga va Telegram botga kira olmaydi. Keyin qayta faollashtirish mumkin.`}</Txt>
          <View style={styles.actions}>
            <Button title="Bekor qilish" variant="secondary" onPress={() => setStep({ kind: 'menu' })} disabled={busy} style={{ flex: 1 }} />
            <Button title="Bloklash" icon={Lock} variant="danger" loading={toggle.isPending} onPress={() => toggle.mutate(user)} style={{ flex: 1 }} />
          </View>
        </>
      ) : (
        <>
          <Txt variant="titleMd" accessibilityRole="header">
            Vaqtinchalik parol tayyor
          </Txt>
          <View style={[styles.password, { backgroundColor: c.surface2, borderColor: c.line }]}>
            <Txt raw variant="caption" color={c.ink3}>
              {user.login}
            </Txt>
            <Txt raw selectable variant="titleLg" style={{ fontFamily: MONO, letterSpacing: 1 }}>
              {step.value}
            </Txt>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <ShieldCheck size={16} color={c.gold} style={{ marginTop: 2 }} />
            <Txt variant="bodySm" color={c.ink2} style={{ flex: 1 }}>
              Parol faqat hozir ko‘rsatiladi. Uni foydalanuvchiga shaxsan bering — birinchi kirishda u yangi parol o‘rnatadi.
            </Txt>
          </View>
          <View style={styles.actions}>
            <Button
              title="Nusxa olish"
              icon={Copy}
              variant="secondary"
              onPress={() =>
                void Clipboard.setStringAsync(step.value).then(
                  () => toast('Parol nusxalandi'),
                  () => toast('Nusxa olib bo‘lmadi', 'error'),
                )
              }
              style={{ flex: 1 }}
            />
            <Button title="Tayyor" onPress={onClose} style={{ flex: 1 }} />
          </View>
        </>
      )}
    </Sheet>
  );
}

/** In the teacher's menu: the classes they lead now, and the way to bind them to a class. */
function HomeroomSummary({ teacherId, onOpen }: { teacherId: string; onOpen: () => void }) {
  const { c } = useAppTheme();
  const card = useTeacherHomeroom(teacherId);
  const names = card.data?.classes.map((x) => x.name) ?? [];
  return (
    <View style={[styles.homeroom, { backgroundColor: c.surface2, borderColor: c.line }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <School size={18} color={c.gold} />
        <Txt variant="label" style={{ flex: 1 }}>
          {card.isLoading ? 'Sinf rahbari: …' : names.length ? `${names.join(', ')} sinf rahbari` : 'Hali sinf rahbari emas'}
        </Txt>
      </View>
      <Button title="Sinf rahbari qilish" icon={School} variant="gold" size="sm" full onPress={onOpen} accessibilityLabel="Sinf rahbari qilish — sinfni tanlash" />
    </View>
  );
}

/** «Sinf rahbari»: the classes the teacher leads (release) and every other class (tap to bind). */
function HomeroomPicker({
  teacher,
  busyClassId,
  onPick,
  onRelease,
  onBack,
}: {
  teacher: UserRow;
  busyClassId?: string;
  onPick: (cls: ClassRow) => void;
  onRelease: (cls: { id: string; name: string }) => void;
  onBack: () => void;
}) {
  const { c } = useAppTheme();
  const card = useTeacherHomeroom(teacher.id);
  const classes = useClasses();
  const led = new Set(card.data?.classes.map((x) => x.id) ?? []);
  const active = card.data?.teacher.isActive ?? teacher.isActive;
  return (
    <>
      <Txt variant="titleMd" accessibilityRole="header">
        Sinf rahbari
      </Txt>
      <Txt variant="bodySm" color={c.ink2}>
        {`${teacher.fullName} — qaysi sinfga sinf rahbari bo‘lsin? Sinfni bosing. O‘qituvchiga sayt, ilova va Telegram orqali xabar boradi.`}
      </Txt>
      {!active ? (
        <Txt variant="bodySm" color={c.danger}>
          Bu hisob bloklangan. Avval «Hisobni faollashtirish»ni bosing.
        </Txt>
      ) : null}
      <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
        {card.data?.classes.map((x) => (
          <View key={x.id} style={[styles.classRow, { backgroundColor: c.successSoft, borderColor: c.line }]}>
            <UserCheck size={18} color={c.success} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="body" weight={700}>{`${x.name} sinfi`}</Txt>
              <Txt variant="caption" color={c.ink3}>{`Sinf rahbari · ${x.studentCount} ta o‘quvchi`}</Txt>
            </View>
            <Button
              title="Ozod qilish"
              icon={UserMinus}
              variant="ghost"
              size="sm"
              loading={busyClassId === x.id}
              onPress={() => onRelease(x)}
              accessibilityLabel={`${x.name} sinfi rahbarligidan ozod qilish`}
            />
          </View>
        ))}
        {classes.isLoading || card.isLoading ? (
          <Txt variant="bodySm" color={c.ink3}>
            Yuklanmoqda…
          </Txt>
        ) : classes.error ? (
          <Txt variant="bodySm" color={c.danger}>
            {errorText(classes.error)}
          </Txt>
        ) : (classes.data ?? []).length === 0 ? (
          <Txt variant="bodySm" color={c.ink3}>
            Hali sinflar yo‘q — sinflarni veb-paneldagi «Sinflar» bo‘limida yarating.
          </Txt>
        ) : (
          (classes.data ?? [])
            .filter((x) => !led.has(x.id))
            .map((x) => (
              <Pressable
                key={x.id}
                disabled={!active || Boolean(busyClassId)}
                onPress={() => onPick(x)}
                accessibilityRole="button"
                accessibilityLabel={`${x.name} sinfi, ${x.homeroomTeacherName ? `sinf rahbari ${x.homeroomTeacherName}` : 'sinf rahbari yo‘q'}`}
                style={({ pressed }) => [styles.classRow, { backgroundColor: pressed ? c.surface2 : c.surface, borderColor: c.line, opacity: active ? 1 : 0.5 }]}
              >
                <School size={18} color={c.primaryText} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="body" weight={700}>{`${x.name} sinfi`}</Txt>
                  <Txt variant="caption" color={x.homeroomTeacherName ? c.ink3 : c.warning} numberOfLines={1}>
                    {x.homeroomTeacherName ? `Sinf rahbari: ${x.homeroomTeacherName}` : 'Sinf rahbari yo‘q'}
                  </Txt>
                </View>
                {busyClassId === x.id ? <Badge text="Saqlanmoqda…" tone="blue" /> : <ChevronRight size={18} color={c.ink3} />}
              </Pressable>
            ))
        )}
      </ScrollView>
      <Button title="Orqaga" variant="secondary" onPress={onBack} disabled={Boolean(busyClassId)} full />
    </>
  );
}

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, Consolas, monospace' });

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
  avatar: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 10 },
  password: { padding: 16, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 4, alignItems: 'center' },
  homeroom: { padding: 12, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 10 },
  classRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, minHeight: 56 },
});
