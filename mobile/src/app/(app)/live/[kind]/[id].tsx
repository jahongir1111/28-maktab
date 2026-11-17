import { View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiveRoomView } from '../../../../components/LiveRoomView';

/** Full-screen live room (a lesson's stream or a parents' meeting). */
export default function LiveScreen() {
  const { kind, id, speak } = useLocalSearchParams<{ kind: string; id: string; speak?: string }>();
  const insets = useSafeAreaInsets();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const k = kind === 'meeting' ? 'meeting' : 'lesson';
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: '#020a18' }}>
        {typeof id === 'string' ? <LiveRoomView kind={k} id={id} speak={speak === '1'} onClose={close} /> : null}
      </View>
    </>
  );
}
