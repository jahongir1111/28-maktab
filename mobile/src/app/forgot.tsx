import { Linking, View } from 'react-native';
import { Clock3, Mail, MapPin, Phone, Send } from '../components/icons';
import { Screen } from '../components/Screen';
import { Card, EmptyState, ListRow, Skeleton, Txt } from '../components/ui';
import { usePublicInfo } from '../lib/queries';
import { useAppTheme } from '../lib/theme';

/**
 * Account recovery. Accounts are issued by the school, so recovery is a staff action:
 * the admin resets the password and hands over a one-time temporary password.
 */
export default function Forgot() {
  const { c } = useAppTheme();
  const info = usePublicInfo();
  const s = info.data?.school;
  const steps = [
    'Maktab ma’muriyatiga murojaat qiling (pastdagi aloqa ma’lumotlari).',
    'Ma’muriyat shaxsingizni tasdiqlab, vaqtinchalik parol beradi.',
    'Shu parol bilan kiring — ilova darhol yangi parol o‘rnatishni so‘raydi.',
  ];
  return (
    <Screen header={false}>
      <Card>
        <View style={{ gap: 12 }}>
          {steps.map((t, i) => (
            <View key={t} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
              <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Txt variant="label" color={c.primaryText}>
                  {i + 1}
                </Txt>
              </View>
              <Txt variant="body" style={{ flex: 1 }}>
                {t}
              </Txt>
            </View>
          ))}
        </View>
      </Card>
      <Txt variant="titleSm" accessibilityRole="header">
        Maktab bilan bog‘lanish
      </Txt>
      <Card padded={false}>
        {info.isPending ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Skeleton height={44} />
            <Skeleton height={44} />
          </View>
        ) : s && (s.phone || s.email || s.address || s.telegramChannel) ? (
          <View style={{ padding: 4 }}>
            {s.phone ? <ListRow icon={Phone} title={s.phone} subtitle="Qo‘ng‘iroq qilish" onPress={() => void Linking.openURL(`tel:${s.phone!.replace(/[^+0-9]/g, '')}`)} /> : null}
            {s.email ? <ListRow icon={Mail} title={s.email} subtitle="Email yozish" onPress={() => void Linking.openURL(`mailto:${s.email}`)} /> : null}
            {s.telegramChannel ? (
              <ListRow icon={Send} iconTone="cyan" title="Telegram kanal" subtitle={s.telegramChannel.replace('https://', '')} onPress={() => void Linking.openURL(s.telegramChannel!)} />
            ) : null}
            {s.address ? <ListRow icon={MapPin} iconTone="gold" title={s.address} subtitle="Manzil" /> : null}
            {s.workingHours ? <ListRow icon={Clock3} iconTone="gold" title={s.workingHours} subtitle="Ish vaqti" /> : null}
          </View>
        ) : (
          <EmptyState title="Aloqa ma’lumotlari kiritilmagan" text="Sinf rahbaringiz yoki maktab qabulxonasiga bevosita murojaat qiling." />
        )}
      </Card>
    </Screen>
  );
}
