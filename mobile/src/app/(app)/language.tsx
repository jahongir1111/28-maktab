import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { CheckCircle2, Languages } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Badge, Card, ListRow, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { LANGUAGES, type LanguageCode } from '../../lib/language';
import { useAppTheme } from '../../lib/theme';

/**
 * Interface language: one of those the school's administrator turned on. The choice is saved in the
 * profile on the server, so the website and the bots speak it too; the app switches at once. Languages that
 * are not translated yet say «Tez orada qo‘shiladi» and change nothing.
 */
export default function LanguageScreen() {
  const { c } = useAppTheme();
  const toast = useToast();
  const { user, refresh } = useAuth();
  const [busy, setBusy] = useState<LanguageCode | null>(null);
  // The school may have turned a language on since sign-in: the list is the server's current one.
  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);
  const current = user?.language ?? 'uz-Latn';
  const offered = user?.languages ?? ['uz-Latn'];
  const choose = async (code: LanguageCode) => {
    if (code === current || busy) return;
    setBusy(code);
    try {
      await api.put('/api/me/language', { language: code });
      await refresh();
      toast(code === 'uz-Cyrl' ? 'Тил: Ўзбекча (кирилл)' : 'Til: O‘zbekcha (lotin)');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  const shown = LANGUAGES.filter((l) => offered.includes(l.code) || !l.ready);
  return (
    <Screen header={false}>
      <Card padded={false}>
        <View style={{ padding: 4 }}>
          {shown.map((l) => {
            const on = l.code === current;
            return (
              <ListRow
                key={l.code}
                icon={Languages}
                title={l.label}
                rawTitle
                subtitle={!l.ready ? 'Tez orada qo‘shiladi' : on ? 'Tanlangan' : busy === l.code ? 'Saqlanmoqda…' : 'Tanlash uchun bosing'}
                right={!l.ready ? <Badge text="tez orada" /> : on ? <CheckCircle2 size={20} color={c.success} /> : undefined}
                onPress={l.ready ? () => void choose(l.code) : () => toast(`${l.label}: Tez orada qo‘shiladi`)}
              />
            );
          })}
        </View>
      </Card>
      <Txt variant="caption" color={c.ink3}>
        {offered.length > 1
          ? 'Sayt, ilova va botlar tanlangan tilda ishlaydi. Loginlar, parollar va kodlar o‘zgarmaydi.'
          : 'Hozircha maktabingizda faqat O‘zbekcha (lotin) yoqilgan — boshqa tilni maktab ma’muriyati yoqadi.'}
      </Txt>
    </Screen>
  );
}
