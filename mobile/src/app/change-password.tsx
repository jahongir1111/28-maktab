import { Alert, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { ShieldCheck } from '../components/icons';
import { Screen } from '../components/Screen';
import { PasswordForm } from '../components/PasswordForm';
import { Button, Card, Txt } from '../components/ui';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAppTheme } from '../lib/theme';

/** First sign-in with a temporary password: the server blocks everything until it is changed. */
export default function ChangePassword() {
  const { status, user, logout } = useAuth();
  const { c } = useAppTheme();
  if (status !== 'signedIn' || !user) return <Redirect href="/login" />;
  return (
    <Screen title="Yangi parol o‘rnating" eyebrow="Xavfsizlik" keyboard subtitle="Siz vaqtinchalik parol bilan kirdingiz. Davom etish uchun faqat o‘zingiz biladigan parol o‘rnating.">
      <Card>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 14 }}>
          <ShieldCheck size={20} color={c.success} />
          <Txt variant="bodySm" color={c.ink2} style={{ flex: 1 }}>
            Parol boshqa qurilmalardagi sessiyalarni ham yopadi.
          </Txt>
        </View>
        <Txt variant="bodySm" color={c.ink2} style={{ marginBottom: 14 }} testID="own-login">
          Loginingiz:{' '}
          <Txt raw variant="bodySm" weight={700}>
            {user.login}
          </Txt>
        </Txt>
        <PasswordForm currentLabel="Vaqtinchalik parol" onDone={() => router.replace('/home')} />
      </Card>
      <Button
        title="Chiqish"
        variant="ghost"
        onPress={() =>
          void logout().then(
            () => router.replace('/login'),
            (e: unknown) => Alert.alert('Chiqib bo‘lmadi', errorText(e)),
          )
        }
      />
    </Screen>
  );
}
