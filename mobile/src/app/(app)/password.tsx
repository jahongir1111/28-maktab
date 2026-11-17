import { router } from 'expo-router';
import { useToast } from '../../components/Feedback';
import { PasswordForm } from '../../components/PasswordForm';
import { Screen } from '../../components/Screen';
import { Txt } from '../../components/ui';
import { useAppTheme } from '../../lib/theme';

export default function PasswordScreen() {
  const { c } = useAppTheme();
  const toast = useToast();
  return (
    <Screen header={false} keyboard>
      <Txt variant="bodySm" color={c.ink3}>
        Boshqa qurilmalardagi sessiyalaringiz yopiladi, shu qurilmada esa davom etasiz.
      </Txt>
      <PasswordForm
        onDone={() => {
          toast('Parol yangilandi');
          router.back();
        }}
      />
    </Screen>
  );
}
