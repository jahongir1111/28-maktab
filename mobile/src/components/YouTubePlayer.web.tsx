import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';

/** The web version of the app: the same privacy-enhanced YouTube embed as the website. */
export function YouTubePlayer({ embedUrl, title }: { embedUrl: string; title: string }) {
  return (
    <View style={styles.box}>
      {createElement('iframe', {
        src: embedUrl,
        title: `YouTube: ${title}`,
        allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
        allowFullScreen: true,
        referrerPolicy: 'strict-origin-when-cross-origin',
        style: { border: 0, width: '100%', height: '100%' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' },
});
