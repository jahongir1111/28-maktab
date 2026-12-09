import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { downloadAndInstall, installedVersionName, newerRelease, type AppRelease } from '../lib/selfUpdate';
import { refindIfMoved } from '../lib/discover';
import { T, useAppTheme } from '../lib/theme';
import { Sheet, useToast } from './Feedback';
import { Download } from './icons';
import { Button, Txt } from './ui';

const EVERY_MS = 3 * 60 * 60 * 1000;

/**
 * When the app opens (and when it comes back after a few hours): a moved Wi-Fi computer is found again, and a
 * newer app on the server is offered — «Yangilash» downloads it and opens Android's installer (one tap).
 * «Keyinroq» asks again next time the app opens.
 */
export function UpdatePrompt() {
  const { c } = useAppTheme();
  const toast = useToast();
  const [release, setRelease] = useState<AppRelease | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const last = useRef(0);
  const later = useRef<number | null>(null);

  const check = useCallback(async () => {
    if (Date.now() - last.current < EVERY_MS) return;
    last.current = Date.now();
    const moved = await refindIfMoved().catch(() => null);
    if (moved) toast(`Server yangi manzilda topildi: ${moved.replace(/^https?:\/\//, '')}`);
    const r = await newerRelease();
    if (r && r.versionCode !== later.current) setRelease(r);
  }, [toast]);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void check());
    return () => sub.remove();
  }, [check]);

  async function update() {
    if (!release) return;
    setProblem(null);
    setShare(0);
    try {
      await downloadAndInstall(release, setShare);
      setShare(null);
    } catch (e) {
      setShare(null);
      setProblem(e instanceof Error ? e.message : 'Yangilab bo‘lmadi.');
    }
  }

  if (!release) return null;
  const mb = (release.size / 1024 / 1024).toFixed(1);
  return (
    <Sheet
      visible
      onClose={() => {
        later.current = release.versionCode;
        setRelease(null);
      }}
      title="Ilovaning yangi versiyasi"
    >
      <View style={{ gap: 12 }}>
        <Txt variant="body">
          {release.versionName ?? release.versionCode} versiyasi tayyor ({mb} MB). Sizda: {installedVersionName() || 'eski versiya'}.
        </Txt>
        {release.notes ? (
          <Txt variant="bodySm" color={c.ink2}>
            Yangiliklar: {release.notes}
          </Txt>
        ) : null}
        <Txt variant="caption" color={c.ink3}>
          Yuklangach telefon o‘rnatishni so‘raydi — «O‘rnatish» (yoki «Yangilash»)ni bosing. Birinchi marta telefon «Shu manbadan ruxsat berish»ni so‘rashi mumkin — yoqing. Ma’lumotlaringiz o‘chmaydi.
        </Txt>
        {share !== null ? (
          <View style={{ gap: 6 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
            <View style={{ height: 8, borderRadius: 99, backgroundColor: c.line, overflow: 'hidden' }}>
              <View style={{ height: 8, width: `${Math.round(share * 100)}%`, backgroundColor: c.primary, borderRadius: T.radius.md }} />
            </View>
            <Txt variant="caption" color={c.ink3}>
              Yuklanmoqda… {Math.round(share * 100)} %
            </Txt>
          </View>
        ) : null}
        {problem ? (
          <Txt variant="bodySm" color={c.danger} accessibilityRole="alert">
            {problem}
          </Txt>
        ) : null}
        <Button title="Yangilash" icon={Download} full loading={share !== null} onPress={() => void update()} />
        <Button
          title="Keyinroq"
          variant="secondary"
          full
          disabled={share !== null}
          onPress={() => {
            later.current = release.versionCode;
            setRelease(null);
          }}
        />
      </View>
    </Sheet>
  );
}
