import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, CheckCircle2, type LucideIcon } from './icons';
import { KeyboardRoom } from './KeyboardRoom';
import { T, useAppTheme } from '../lib/theme';
import { Button, Txt, useReduceMotion } from './ui';

/* ---------------- Toast ---------------- */
type ToastKind = 'success' | 'error';
type ToastItem = { id: number; text: string; kind: ToastKind };
type ShowToast = (text: string, kind?: ToastKind) => void;

const ToastCtx = createContext<ShowToast>(() => undefined);

/** Short, non-blocking confirmation above the tab bar. Also announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const show = useCallback<ShowToast>((text, kind = 'success') => {
    setToast({ id: Date.now(), text, kind });
    AccessibilityInfo.announceForAccessibility(text);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      <View style={{ flex: 1 }}>
        {children}
        {toast ? <ToastView key={toast.id} item={toast} onHide={() => setToast((t) => (t?.id === toast.id ? null : t))} /> : null}
      </View>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

function ToastView({ item, onHide }: { item: ToastItem; onHide: () => void }) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const anim = useRef(new Animated.Value(0)).current;
  const error = item.kind === 'error';

  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: reduce ? 0 : 220, useNativeDriver: true }).start();
    const t = setTimeout(() => Animated.timing(anim, { toValue: 0, duration: reduce ? 0 : 160, useNativeDriver: true }).start(() => onHide()), error ? 4200 : 2600);
    return () => clearTimeout(t);
  }, [anim, error, onHide, reduce]);

  const Icon: LucideIcon = error ? AlertTriangle : CheckCircle2;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.toastWrap, { bottom: insets.bottom + 76, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}
    >
      <Pressable onPress={onHide} accessibilityRole="alert" accessibilityLabel={item.text} style={[styles.toast, { backgroundColor: error ? '#4A0F18' : '#0A2045' }]}>
        <Icon size={18} color={error ? '#FF9AA6' : '#35D5FF'} />
        <Txt variant="bodySm" weight={600} color="#FFFFFF" style={{ flexShrink: 1 }}>
          {item.text}
        </Txt>
      </Pressable>
    </Animated.View>
  );
}

/* ---------------- Confirm dialog ---------------- */
export function ConfirmDialog({
  visible,
  title,
  text,
  confirmLabel,
  cancelLabel = 'Bekor qilish',
  tone = 'danger',
  busy,
  icon,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  text?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  icon?: LucideIcon;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={busy ? () => undefined : onCancel} center>
      <View style={{ gap: 10 }}>
        <Txt variant="titleMd" accessibilityRole="header">
          {title}
        </Txt>
        {text ? <Txt variant="body">{text}</Txt> : null}
      </View>
      <View style={styles.dialogActions}>
        <Button title={cancelLabel} variant="secondary" onPress={onCancel} disabled={busy} style={{ flexGrow: 1 }} />
        <Button title={confirmLabel} variant={tone === 'danger' ? 'danger' : 'primary'} icon={icon} loading={busy} onPress={onConfirm} style={{ flexGrow: 1 }} />
      </View>
    </Sheet>
  );
}

/** Bottom sheet (or centered dialog) on top of everything; closes on backdrop tap and Android back. */
export function Sheet({ visible, onClose, children, center = false, title }: { visible: boolean; onClose: () => void; children: ReactNode; center?: boolean; title?: string }) {
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  return (
    <Modal visible={visible} transparent animationType={reduce ? 'none' : center ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* A field in the sheet (the server address) stays above the keyboard: the modal starts at the top of the screen. */}
      <KeyboardRoom offset={0}>
        <View style={[styles.backdrop, center ? styles.backdropCenter : styles.backdropBottom]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Yopish" />
          <View
            accessibilityViewIsModal
            style={[center ? styles.dialog : styles.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: center ? 20 : Math.max(insets.bottom, 12) + 12 }]}
          >
            {!center ? <View style={[styles.grabber, { backgroundColor: c.line }]} /> : null}
            {title ? (
              <Txt variant="titleMd" accessibilityRole="header">
                {title}
              </Txt>
            ) : null}
            {children}
          </View>
        </View>
      </KeyboardRoom>
    </Modal>
  );
}

const styles = StyleSheet.create({
  toastWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 520,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: T.radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(53,213,255,0.25)',
    ...T.elevation.e2,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(6,21,46,0.6)' },
  backdropCenter: { justifyContent: 'center', alignItems: 'center', padding: 24 },
  backdropBottom: { justifyContent: 'flex-end' },
  dialog: { width: '100%', maxWidth: 420, borderRadius: T.radius.xl, padding: 20, gap: 20, borderWidth: StyleSheet.hairlineWidth },
  sheet: { borderTopLeftRadius: T.radius.xl, borderTopRightRadius: T.radius.xl, paddingHorizontal: 20, paddingTop: 10, gap: 14, maxHeight: '88%', borderWidth: StyleSheet.hairlineWidth },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 4 },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
