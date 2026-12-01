import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Copy, KeyRound, Lock, Search, ShieldCheck, Unlock, Users as UsersIcon } from '../../../components/icons';
import { Sheet, useToast } from '../../../components/Feedback';
import { Screen } from '../../../components/Screen';
import { Async, Badge, Button, EmptyState, Field, Segmented, Txt } from '../../../components/ui';
import { api, errorText } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { fmtDateTime, initials, ROLE_LABEL } from '../../../lib/format';
import { useUsers } from '../../../lib/queries';
import { T, useAppTheme } from '../../../lib/theme';
import type { Role, UserRow } from '../../../lib/types';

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

/** Admin: find users, block/unblock them and issue a one-time temporary password. */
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
  const sub = [u.login, ROLE_LABEL[u.role], u.className ? `${u.className} sinf` : null].filter(Boolean).join(' · ');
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

type Step = { kind: 'menu' } | { kind: 'confirm-reset' } | { kind: 'confirm-block' } | { kind: 'password'; value: string };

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

  const busy = reset.isPending || toggle.isPending;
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

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, Consolas, monospace' });

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
  avatar: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 10 },
  password: { padding: 16, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 4, alignItems: 'center' },
});
