import { useState } from 'react';
import { router } from 'expo-router';
import { Plus } from './icons';
import { useAuth } from '../lib/auth';
import { useAnnouncements } from '../lib/queries';
import { useAppTheme } from '../lib/theme';
import { AnnouncementList } from './features';
import { Screen } from './Screen';
import { Async, Button, IconButton } from './ui';

/** School and class announcements; staff can compose a new one. Used as a tab and as a stack screen. */
export function AnnouncementsFeed({ inTab }: { inTab: boolean }) {
  const { user } = useAuth();
  const { c } = useAppTheme();
  const q = useAnnouncements();
  const [refreshing, setRefreshing] = useState(false);
  const canPost = user?.role === 'admin' || user?.role === 'teacher';
  const compose = () => router.push('/new-announcement');
  return (
    <Screen
      header={inTab}
      title={inTab ? 'E’lonlar' : undefined}
      subtitle={inTab ? 'Maktab va sinf yangiliklari' : undefined}
      right={inTab && canPost ? <IconButton icon={Plus} label="Yangi e’lon" color={c.primaryText} onPress={compose} /> : undefined}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void q.refetch().finally(() => setRefreshing(false));
      }}
    >
      {!inTab && canPost ? <Button title="Yangi e’lon" icon={Plus} variant="secondary" size="sm" onPress={compose} /> : null}
      <Async q={q}>{(items) => <AnnouncementList items={items} />}</Async>
    </Screen>
  );
}
