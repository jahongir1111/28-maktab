import { useContext, useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type StyleProp, type ViewStyle } from 'react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';

/**
 * Room for the on-screen keyboard, the same on Android and iOS.
 *
 * Since Expo SDK 54 the Android app is drawn edge to edge: the system no longer shrinks the window when the
 * keyboard opens, so a chat's reply box or a form's last field and its «Yuborish» button stayed under the
 * keyboard (the 2026-12-01 report: the message box disappeared as soon as the keyboard opened). Like on iOS,
 * the screen now makes the room itself: React Native's KeyboardAvoidingView adds bottom padding equal to
 * the part of it the keyboard covers. It measures itself relative to its parent, so it must be told how far
 * from the top of the window it starts — the screen's native header (0 on a screen without one; the
 * screen's own top padding is already in its measured position). If a phone does shrink the window, the
 * covered part is 0 and nothing is added twice.
 */
export function KeyboardRoom({ children, style, offset }: { children: ReactNode; style?: StyleProp<ViewStyle>; offset?: number }) {
  const header = useContext(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView style={[{ flex: 1 }, style]} behavior="padding" keyboardVerticalOffset={offset ?? header}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** Whether the on-screen keyboard is open: a reply box then drops the gesture-bar space under it. */
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(() => Keyboard.isVisible?.() ?? false);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}
