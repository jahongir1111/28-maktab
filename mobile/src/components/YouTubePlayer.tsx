import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { apiUrl } from '../lib/config';

/**
 * A YouTube video inside the app (privacy-enhanced embed). The page around the player carries the
 * school's address as its origin — YouTube refuses embeds that have none.
 */
export function YouTubePlayer({ embedUrl, title }: { embedUrl: string; title: string }) {
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head><body><iframe src="${embedUrl}" title="YouTube" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`;
  return (
    <View style={styles.box} accessibilityLabel={`YouTube: ${title}`}>
      <WebView
        source={{ html, baseUrl: apiUrl() || 'https://28-globalmaktab.uz' }}
        allowsFullscreenVideo
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction
        originWhitelist={['https://*']}
        setSupportMultipleWindows={false}
        style={{ backgroundColor: '#000' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' },
});
