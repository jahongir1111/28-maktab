import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from './Feedback';
import { CheckCircle2, XCircle } from './icons';
import { Button } from './ui';
import { api, errorText } from '../lib/api';
import type { Tone } from '../lib/format';
import type { Meeting, Rsvp } from '../lib/types';

export const MEETING_TONE: Record<Meeting['status'], Tone> = { scheduled: 'blue', live: 'red', ended: 'neutral', cancelled: 'orange' };
export const RSVP_TEXT: Record<Rsvp, string> = { pending: 'Javob bermagan', going: 'Qatnashaman', busy: 'Bandman' };
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
export const meetingDay = (date: string) => {
  const [, m, d] = date.split('-').map(Number);
  return m && d ? `${d}-${MONTHS[m - 1]}` : date;
};

/** «Qatnashaman» / «Bandman» — the last answer counts (the server checks the parent belongs to the class). */
export function RsvpButtons({ m }: { m: Pick<Meeting, 'id' | 'status' | 'myRsvp'> }) {
  const qc = useQueryClient();
  const toast = useToast();
  const rsvp = useMutation({
    mutationFn: (v: 'going' | 'busy') => api.post<{ label: string }>(`/api/meetings/${m.id}/rsvp`, { rsvp: v }),
    onSuccess: (r) => {
      toast(`Javobingiz qayd etildi: ${r.label}`);
      void qc.invalidateQueries({ queryKey: ['meetings'] });
      void qc.invalidateQueries({ queryKey: ['meeting', m.id] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (m.status === 'ended' || m.status === 'cancelled') return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Button
        title={`Qatnashaman${m.myRsvp === 'going' ? ' ✓' : ''}`}
        icon={CheckCircle2}
        size="sm"
        variant={m.myRsvp === 'going' ? 'primary' : 'secondary'}
        loading={rsvp.isPending && rsvp.variables === 'going'}
        onPress={() => rsvp.mutate('going')}
        style={{ flex: 1 }}
      />
      <Button
        title={`Bandman${m.myRsvp === 'busy' ? ' ✓' : ''}`}
        icon={XCircle}
        size="sm"
        variant={m.myRsvp === 'busy' ? 'primary' : 'secondary'}
        loading={rsvp.isPending && rsvp.variables === 'busy'}
        onPress={() => rsvp.mutate('busy')}
        style={{ flex: 1 }}
      />
    </View>
  );
}
