import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Phone, ShieldCheck } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Badge, Button, Card, Field, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { VerificationStatus } from '../../lib/types';
import { useAppTheme } from '../../lib/theme';

/** Seconds until `at`, refreshed every second while positive. */
function useCountdown(at: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  const target = at ? new Date(at).getTime() : 0;
  useEffect(() => {
    if (!target || target <= Date.now()) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [target]);
  return Math.max(0, Math.ceil((target - now) / 1000));
}

/** Account verification by SMS code — the same flow as on the website. */
export default function VerifyScreen() {
  const q = useQuery({ queryKey: ['verification'], queryFn: () => api.get<VerificationStatus>('/api/me/verification') });
  return (
    <Screen header={false} keyboard>
      <Async q={q}>{(s) => <Body s={s} />}</Async>
    </Screen>
  );
}

function Body({ s }: { s: VerificationStatus }) {
  const { c } = useAppTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const { refresh } = useAuth();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const resendIn = useCountdown(s.pending?.resendAt);
  const send = useMutation({
    mutationFn: () => api.post<{ sentTo: string; status: VerificationStatus }>('/api/me/verification/send', s.phoneOnFile || !phone.trim() ? {} : { phone }),
    onSuccess: (d) => {
      qc.setQueryData(['verification'], d.status);
      setCode('');
      toast(`Kod yuborildi: ${d.sentTo}`);
    },
  });
  const confirm = useMutation({
    mutationFn: () => api.post<VerificationStatus>('/api/me/verification/confirm', { code }),
    onSuccess: (d) => {
      qc.setQueryData(['verification'], d);
      void refresh();
      toast('Akkaunt tasdiqlandi');
    },
    onError: () => void qc.invalidateQueries({ queryKey: ['verification'] }),
  });

  if (s.verified) {
    return (
      <Card>
        <View style={{ gap: 10 }}>
          <Badge text="Tasdiqlangan" tone="green" />
          <Txt>Akkauntingiz SMS kod bilan tasdiqlangan ({s.phone}). Raqam o‘zgarsa, maktabga murojaat qiling — keyin qayta tasdiqlaysiz.</Txt>
        </View>
      </Card>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      <Txt variant="bodySm" color={c.ink3}>
        Premium obuna, jonli lokatsiya va farzandni ulash uchun akkaunt tasdiqlangan bo‘lishi kerak. Telefoningizga 6 xonali kod keladi — u 5 daqiqa amal qiladi.
      </Txt>
      {!s.smsAvailable ? (
        <Card>
          <Txt color={c.warning}>SMS orqali tasdiqlash o‘chiq. Akkauntni «Telegram» bo‘limida «Telegram akkauntini bog‘lash» orqali tasdiqlang.</Txt>
        </Card>
      ) : !s.pending ? (
        <Card>
          <View style={{ gap: 12 }}>
            {s.phoneOnFile ? (
              <Txt>
                Kod maktab bazasidagi raqamingizga yuboriladi: <Txt weight={700}>{s.phone}</Txt>
              </Txt>
            ) : (
              <Field label="Telefon raqamingiz" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="+998 __ ___ __ __" hint="Masalan: +998 90 123 45 67" />
            )}
            {send.error ? <Txt color={c.danger}>{errorText(send.error)}</Txt> : null}
            <Button title="SMS kod olish" icon={Phone} loading={send.isPending} onPress={() => send.mutate()} />
          </View>
        </Card>
      ) : (
        <Card>
          <View style={{ gap: 12 }}>
            <Txt>
              Kod {s.pending.sentTo} raqamiga yuborildi. Urinishlar: {s.pending.attemptsLeft} ta.
            </Txt>
            <Field
              label="SMS kod"
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              placeholder="______"
            />
            {confirm.error ? <Txt color={c.danger}>{errorText(confirm.error)}</Txt> : null}
            {send.error ? <Txt color={c.danger}>{errorText(send.error)}</Txt> : null}
            <Button title="Tasdiqlash" icon={ShieldCheck} loading={confirm.isPending} disabled={code.length !== 6} onPress={() => confirm.mutate()} />
            <Button
              title={resendIn > 0 ? `Qayta yuborish (${resendIn} s)` : 'Kodni qayta yuborish'}
              variant="ghost"
              disabled={resendIn > 0}
              loading={send.isPending}
              onPress={() => send.mutate()}
              icon={CheckCircle2}
            />
          </View>
        </Card>
      )}
    </View>
  );
}
