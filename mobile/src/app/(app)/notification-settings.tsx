import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Button, Card, Divider, Skeleton, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useNotificationSettings } from '../../lib/queries';
import { useAppTheme } from '../../lib/theme';
import type { NotificationSettings } from '../../lib/types';

/**
 * Which notifications also come to Telegram. In the app and on the website every notification stays
 * in the list — switching a kind off here only stops its Telegram message.
 */
export default function NotificationSettingsScreen() {
  const q = useNotificationSettings();
  return (
    <Screen header={false}>
      <Async q={q} skeleton={<Skeleton height={320} radius={20} />}>
        {(d) => <Editor initial={d} />}
      </Async>
    </Screen>
  );
}

function Editor({ initial }: { initial: NotificationSettings }) {
  const { c } = useAppTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [telegram, setTelegram] = useState(initial.telegram);
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(initial.categories.map((k) => [k.key, k.telegram])));
  useEffect(() => {
    setTelegram(initial.telegram);
    setOn(Object.fromEntries(initial.categories.map((k) => [k.key, k.telegram])));
  }, [initial]);
  const save = useMutation({
    mutationFn: () =>
      api.put<NotificationSettings>('/api/me/notification-settings', {
        telegram,
        muted: initial.categories.filter((k) => !on[k.key]).map((k) => k.key),
      }),
    onSuccess: (d) => {
      qc.setQueryData(['notification-settings'], d);
      toast('Sozlamalar saqlandi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <>
      <Card>
        <View style={styles.row}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="body" weight={700}>
              Telegramga yuborish
            </Txt>
            <Txt variant="caption" color={c.ink3}>
              O‘chirilsa, bildirishnomalar faqat ilova va saytda ko‘rinadi.
            </Txt>
          </View>
          <Switch value={telegram} onValueChange={setTelegram} accessibilityLabel="Telegramga yuborish" trackColor={{ true: c.primary, false: c.lineInput }} />
        </View>
      </Card>
      <Card>
        <View style={{ gap: 4, opacity: telegram ? 1 : 0.5 }}>
          <Txt variant="titleSm" accessibilityRole="header">
            Telegramda qaysilari kelsin
          </Txt>
          {initial.categories.map((k, i) => (
            <View key={k.key}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.row}>
                <Txt variant="body" style={{ flex: 1 }}>
                  {k.label}
                </Txt>
                <Switch
                  value={Boolean(on[k.key])}
                  disabled={!telegram}
                  onValueChange={(v) => setOn((m) => ({ ...m, [k.key]: v }))}
                  accessibilityLabel={k.label}
                  trackColor={{ true: c.primary, false: c.lineInput }}
                />
              </View>
            </View>
          ))}
        </View>
      </Card>
      <Button title="Saqlash" icon={Save} full loading={save.isPending} onPress={() => save.mutate()} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
});
