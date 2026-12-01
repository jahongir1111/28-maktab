import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../lib/theme';
import { KeyboardRoom, useKeyboardShown } from './KeyboardRoom';
import { Txt } from './ui';

/**
 * Standard screen: large title header (tab screens) or none (stack screens that use the
 * native header), pull-to-refresh, comfortable gutters and room above the tab bar. Every screen makes room
 * for the keyboard (Android included — components/KeyboardRoom.tsx): a field near the bottom and the pinned
 * «Yuborish» bar move above it; `keyboard={false}` only for a screen that must not move.
 */
export function Screen({
  title,
  eyebrow,
  subtitle,
  right,
  children,
  refreshing,
  onRefresh,
  header = true,
  keyboard = true,
  contentStyle,
  footer,
}: {
  title?: string;
  eyebrow?: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  header?: boolean;
  keyboard?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Pinned action bar under the scrolling content (e.g. "Save"). */
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const { c } = useAppTheme();
  const scroll = (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={[styles.content, { paddingTop: header ? insets.top + 10 : 16 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={onRefresh ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={c.primary} colors={[c.primary]} progressBackgroundColor={c.surface} /> : undefined}
    >
      {header && title ? (
        <View style={styles.header}>
          <View style={{ flex: 1, gap: 4 }}>
            {eyebrow ? (
              <Txt variant="overline" color={c.gold}>
                {eyebrow}
              </Txt>
            ) : null}
            <Txt variant="titleLg" accessibilityRole="header">
              {title}
            </Txt>
            {subtitle ? (
              <Txt variant="bodySm" color={c.ink3}>
                {subtitle}
              </Txt>
            ) : null}
          </View>
          {right ? <View style={styles.right}>{right}</View> : null}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
  const body = footer ? (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {scroll}
      <View style={[styles.footer, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: header || keyboardShown ? 12 : Math.max(insets.bottom, 12) }]}>{footer}</View>
    </View>
  ) : (
    scroll
  );
  if (!keyboard) return body;
  return <KeyboardRoom style={{ backgroundColor: c.bg }}>{body}</KeyboardRoom>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 40, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginBottom: 2 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 12, gap: 8 },
});
