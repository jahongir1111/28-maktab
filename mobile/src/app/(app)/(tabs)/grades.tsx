import { useState } from 'react';
import { AttendanceView, GradesView, HistoryPeriod } from '../../../components/features';
import { Screen } from '../../../components/Screen';
import { Async, Segmented } from '../../../components/ui';
import { useMyOverview } from '../../../lib/queries';
import type { HistoryPeriod as Period } from '../../../lib/types';

/** Student: grades by subject and the attendance record. */
export default function Grades() {
  const [period, setPeriod] = useState<Period | null>(null);
  const o = useMyOverview(true, period);
  const [tab, setTab] = useState<'grades' | 'attendance'>('grades');
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      title={tab === 'grades' ? 'Baholar' : 'Davomat'}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void o.refetch().finally(() => setRefreshing(false));
      }}
    >
      <Segmented
        label="Bo‘lim"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'grades', label: 'Baholar' },
          { value: 'attendance', label: 'Davomat' },
        ]}
      />
      <Async q={o}>
        {(d) => {
          const periodPicker = <HistoryPeriod o={d} onChange={setPeriod} />;
          return tab === 'grades' ? <GradesView o={d} period={periodPicker} /> : <AttendanceView o={d} period={periodPicker} />;
        }}
      </Async>
    </Screen>
  );
}
