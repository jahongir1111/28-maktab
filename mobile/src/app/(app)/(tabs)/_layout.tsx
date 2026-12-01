import type { ReactNode } from 'react';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router/js-tabs';
import { CalendarDays, ClipboardList, GraduationCap, LayoutGrid, Megaphone, NotebookPen, Sparkles, Star, UserCog, Users, Menu, type LucideIcon } from '../../../components/icons';
import { useAuth } from '../../../lib/auth';
import { useTr } from '../../../lib/language';
import { useUnreadCount } from '../../../lib/queries';
import { T, useAppTheme } from '../../../lib/theme';
import type { Role } from '../../../lib/types';

/** Which bottom tabs each role sees (≤5, most important destinations first). */
const TABS: Record<string, Role[]> = {
  home: ['student', 'teacher', 'parent', 'admin', 'super_admin'],
  journal: ['teacher'],
  lessons: ['student', 'teacher'],
  homework: ['student', 'teacher'],
  grades: ['student'],
  users: ['admin'],
  news: ['parent', 'admin'],
  ai: ['parent', 'admin'],
  more: ['student', 'teacher', 'parent', 'admin', 'super_admin'],
};

const icon =
  (Icon: LucideIcon) =>
  ({ color, size }: { color: ColorValue; size: number }): ReactNode => <Icon color={String(color)} size={size - 2} strokeWidth={2.1} />;

export default function TabsLayout() {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const tr = useTr();
  const role = user?.role ?? 'student';
  const unread = useUnreadCount(Boolean(user)).data ?? 0;
  const visible = (name: string) => (TABS[name]?.includes(role) ? undefined : null);
  const homeTitle = tr(role === 'parent' ? 'Farzandlar' : role === 'admin' ? 'Panel' : role === 'super_admin' ? 'Platforma' : 'Bosh sahifa');
  const HomeIcon = role === 'parent' ? GraduationCap : role === 'admin' || role === 'super_admin' ? UserCog : LayoutGrid;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.primaryText,
        tabBarInactiveTintColor: c.ink3,
        // Taller than the 49pt default so the Manrope labels (incl. descenders) are never clipped.
        // Item = 28pt icon + 15pt label + the item's own 5pt padding top/bottom (+1 spare).
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line, height: 66 + insets.bottom, paddingTop: 6, paddingBottom: insets.bottom + 6 },
        tabBarItemStyle: { height: 54 },
        tabBarLabelStyle: { fontFamily: T.fonts.sans[700], fontSize: 11, lineHeight: 15 },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen name="home" options={{ title: homeTitle, tabBarIcon: icon(HomeIcon) }} />
      <Tabs.Screen name="journal" options={{ title: tr('Jurnal'), href: visible('journal'), tabBarIcon: icon(ClipboardList) }} />
      <Tabs.Screen name="lessons" options={{ title: tr('Jadval'), href: visible('lessons'), tabBarIcon: icon(CalendarDays) }} />
      <Tabs.Screen name="homework" options={{ title: tr('Vazifalar'), href: visible('homework'), tabBarIcon: icon(NotebookPen) }} />
      <Tabs.Screen name="grades" options={{ title: tr('Baholar'), href: visible('grades'), tabBarIcon: icon(Star) }} />
      <Tabs.Screen
        name="users"
        options={{ title: tr('Foydalanuvchilar'), tabBarLabel: tr('Hisoblar'), tabBarAccessibilityLabel: 'Foydalanuvchilar', href: visible('users'), tabBarIcon: icon(Users) }}
      />
      <Tabs.Screen name="news" options={{ title: tr('E’lonlar'), href: visible('news'), tabBarIcon: icon(Megaphone) }} />
      <Tabs.Screen name="ai" options={{ title: tr('Ziyo'), href: visible('ai'), tabBarIcon: icon(Sparkles) }} />
      <Tabs.Screen
        name="more"
        options={{
          title: tr('Ko‘proq'),
          tabBarIcon: icon(Menu),
          tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: c.danger, fontFamily: T.fonts.sans[700], fontSize: 10 },
          tabBarAccessibilityLabel: unread > 0 ? `Ko‘proq, ${unread} ta o‘qilmagan bildirishnoma` : 'Ko‘proq',
        }}
      />
    </Tabs>
  );
}
