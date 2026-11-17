import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Txt } from './ui';

/** The web version of the app runs on the website's own address: the room opens as the website's page. */
export function LiveRoomView({ kind, id, onClose }: { kind: 'lesson' | 'meeting'; id: string; speak: boolean; onClose: () => void }) {
  useEffect(() => {
    window.location.assign(`/live/${kind}/${id}`);
  }, [kind, id]);
  return (
    <View style={styles.center}>
      <Txt variant="bodySm" color="#FFFFFF">
        Jonli efir sahifasi ochilmoqda…
      </Txt>
      <Button title="Orqaga" size="sm" variant="ghost" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: '#020a18' },
});
