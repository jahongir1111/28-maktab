import { useLocalSearchParams } from 'expo-router';
import { AssistantChat } from '../../components/AssistantChat';

/** Ziyo. Opened from a button elsewhere it may carry a question: ?ask=…&data=1&child=<id>. */
export default function AssistantScreen() {
  const p = useLocalSearchParams<{ ask?: string; data?: string; child?: string }>();
  const ask = typeof p.ask === 'string' && p.ask ? { text: p.ask, useMyData: p.data === '1', childId: typeof p.child === 'string' ? p.child : null } : undefined;
  return <AssistantChat ask={ask} />;
}
