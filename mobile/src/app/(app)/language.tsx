import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Languages } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Badge, Card, ListRow, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { type CatalogLanguage, coveragePct, directionPending, type LanguageCode, languageName, STATUS_TEXT } from '../../lib/language';
import { useAppTheme } from '../../lib/theme';

/**
 * Interface language: one of those the school's administrator turned on (any language of the world catalog).
 * The choice is saved in the profile on the server, so the website and the bots speak it too; the app switches
 * at once. Each language says how much of it is translated: in one «to‘liq emas», texts not translated yet are
 * shown in Uzbek (Latin).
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
  const tags = offered.filter((t) => t !== 'uz-Latn');
  const catalog = useQuery({
    queryKey: ['i18n-stats', tags.join(',')],
    queryFn: () => api.get<{ languages: CatalogLanguage[] }>(`/api/i18n/catalog?tags=${encodeURIComponent(tags.join(','))}`),
    enabled: tags.length > 0,
    staleTime: 5 * 60_000,
  });
  const info = new Map((catalog.data?.languages ?? []).map((l) => [l.tag, l]));
  const choose = async (code: LanguageCode) => {
    if (code === current || busy) return;
    setBusy(code);
    try {
      await api.put('/api/me/language', { language: code });
      await refresh();
      const l = info.get(code);
      const gap = l?.status === 'incomplete' ? ` — tarjima to‘liq emas (${coveragePct(l)} %), qolgan matnlar o‘zbekcha ko‘rsatiladi` : '';
      toast(`${languageName(code, l)}${gap}`);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Screen header={false}>
      <Card padded={false}>
        <View style={{ padding: 4 }}>
          {offered.map((code) => {
            const on = code === current;
            const l = info.get(code);
            const status = code === 'uz-Latn' ? null : l?.status;
            return (
              <ListRow
                key={code}
                icon={Languages}
                title={languageName(code, l)}
                rawTitle
                subtitle={on ? 'Tanlangan' : busy === code ? 'Saqlanmoqda…' : 'Tanlash uchun bosing'}
                right={
                  on ? (
                    <CheckCircle2 size={20} color={c.success} />
                  ) : status ? (
                    <Badge text={status === 'incomplete' ? `${STATUS_TEXT.incomplete} · ${coveragePct(l as CatalogLanguage)} %` : STATUS_TEXT[status]} />
                  ) : undefined
                }
                onPress={() => void choose(code)}
              />
            );
          })}
        </View>
      </Card>
      {directionPending ? (
        <Txt variant="caption" color={c.warning}>
          Yozuv yo‘nalishi (o‘ngdan chapga yoki chapdan o‘ngga) ilova qayta ochilganda o‘zgaradi.
        </Txt>
      ) : null}
      <Txt variant="caption" color={c.ink3}>
        {offered.length > 1
          ? 'Sayt, ilova va botlar tanlangan tilda ishlaydi. Tarjima qilinmagan matnlar o‘zbekcha (lotin) ko‘rsatiladi. Loginlar, parollar va kodlar o‘zgarmaydi.'
          : 'Hozircha maktabingizda faqat O‘zbekcha (lotin) yoqilgan — boshqa tilni maktab ma’muriyati yoqadi.'}
      </Txt>
    </Screen>
  );
}
