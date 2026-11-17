import { View } from 'react-native';
import { CheckCircle2, Languages } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Badge, Card, ListRow, Txt } from '../../components/ui';
import { useAppTheme } from '../../lib/theme';

/**
 * Interface language. Only O‘zbek (lotin) is complete; the others are not offered half-translated —
 * they say «Tez orada qo‘shiladi», as on the website.
 */
const LANGUAGES = [
  { code: 'uz-Latn', label: 'O‘zbekcha (lotin)', ready: true },
  { code: 'uz-Cyrl', label: 'Ўзбекча (кирилл)', ready: false },
  { code: 'ru', label: 'Русский', ready: false },
  { code: 'en', label: 'English', ready: false },
] as const;

export default function LanguageScreen() {
  const { c } = useAppTheme();
  const toast = useToast();
  return (
    <Screen header={false}>
      <Card padded={false}>
        <View style={{ padding: 4 }}>
          {LANGUAGES.map((l) => (
            <ListRow
              key={l.code}
              icon={Languages}
              title={l.label}
              subtitle={l.ready ? 'Tanlangan' : 'Tez orada qo‘shiladi'}
              right={l.ready ? <CheckCircle2 size={20} color={c.success} /> : <Badge text="tez orada" />}
              onPress={l.ready ? undefined : () => toast(`${l.label}: Tez orada qo‘shiladi`)}
            />
          ))}
        </View>
      </Card>
      <Txt variant="caption" color={c.ink3}>
        Tarjima tayyor bo‘lgach, til shu yerda yoqiladi. Sayt va ilova bir xil tilda ishlaydi.
      </Txt>
    </Screen>
  );
}
