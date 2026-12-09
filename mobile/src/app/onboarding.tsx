import { useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookOpenCheck, GraduationCap, ShieldCheck, UserCog, Users } from '../components/icons';
import { Mascot } from '../components/Brand';
import { Button, Txt } from '../components/ui';
import { KEYS, setItem } from '../lib/storage';

const ICON = require('../../assets/icon.png');

type Slide = { key: string; title: string; text: string; art: 'logo' | 'roles' | 'ai' };
const SLIDES: Slide[] = [
  { key: 'welcome', title: '28-Global maktabga xush kelibsiz', text: 'Darslar, vazifalar, baholar va maktab bilan aloqa — bitta zamonaviy ilovada.', art: 'logo' },
  { key: 'roles', title: 'Har bir rol uchun o‘z kabineti', text: 'O‘quvchi, ota-ona, o‘qituvchi va ma’muriyat faqat o‘ziga ruxsat berilgan ma’lumotni ko‘radi.', art: 'roles' },
  { key: 'ai', title: 'Ziyo — AI yordamchi', text: 'Mavzuni tushuntiradi va reja tuzishga yordam beradi. Kabinet ma’lumotlari faqat sizning roziligingiz bilan ishlatiladi.', art: 'ai' },
];

export default function Onboarding() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Slide>>(null);

  const finish = async () => {
    await setItem(KEYS.onboarded, '1');
    router.replace('/login');
  };
  const next = () => {
    if (index < SLIDES.length - 1) list.current?.scrollToIndex({ index: index + 1, animated: true });
    else void finish();
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(width, 1)));

  return (
    <LinearGradient colors={['#0A2045', '#06152E', '#040D1F']} style={{ flex: 1 }}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => void finish()} accessibilityRole="button" accessibilityLabel="O‘tkazib yuborish" hitSlop={10} style={styles.skip}>
          <Txt variant="label" color="#C6D3EA">
            O‘tkazib yuborish
          </Txt>
        </Pressable>
      </View>
      <FlatList
        ref={list}
        data={SLIDES}
        keyExtractor={(s) => s.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScroll}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item }) => (
          <View style={[styles.slide, { width }]} accessible accessibilityLabel={`${item.title}. ${item.text}`}>
            <View style={styles.art}>
              {item.art === 'logo' && <Image source={ICON} style={styles.bigIcon} />}
              {item.art === 'ai' && <Mascot size={190} float />}
              {item.art === 'roles' && (
                <View style={styles.roles}>
                  {[
                    { Icon: GraduationCap, t: 'O‘quvchi' },
                    { Icon: Users, t: 'Ota-ona' },
                    { Icon: BookOpenCheck, t: 'O‘qituvchi' },
                    { Icon: UserCog, t: 'Ma’muriyat' },
                  ].map(({ Icon, t }) => (
                    <View key={t} style={styles.roleTile}>
                      <Icon size={26} color="#35D5FF" />
                      <Txt variant="label" color="#FFFFFF">
                        {t}
                      </Txt>
                    </View>
                  ))}
                </View>
              )}
            </View>
            <Txt variant="displayMd" color="#FFFFFF" align="center" style={{ fontSize: 30, lineHeight: 35 }}>
              {item.title}
            </Txt>
            <Txt variant="bodyLg" color="#C6D3EA" align="center" style={{ maxWidth: 380 }}>
              {item.text}
            </Txt>
            {item.art === 'roles' && (
              <View style={styles.note}>
                <ShieldCheck size={16} color="#3DDC97" />
                <Txt variant="caption" color="#C6D3EA">
                  Ruxsatlar har bir so‘rovda serverda tekshiriladi
                </Txt>
              </View>
            )}
          </View>
        )}
      />
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.dots} accessibilityLabel={`${index + 1}-sahifa, jami ${SLIDES.length}`}>
          {SLIDES.map((s, i) => (
            <View key={s.key} style={[styles.dot, i === index && styles.dotOn]} />
          ))}
        </View>
        <Button title={index === SLIDES.length - 1 ? 'Boshlash' : 'Keyingi'} variant="gold" full onPress={next} />
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'flex-end', paddingHorizontal: 16 },
  skip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  slide: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 16 },
  art: { height: 240, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  bigIcon: { width: 168, height: 168, borderRadius: 40 },
  roles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, width: 290, justifyContent: 'center' },
  roleTile: {
    width: 136,
    height: 96,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(53,213,255,0.25)',
  },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bottom: { paddingHorizontal: 24, gap: 18 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(157,177,208,0.4)' },
  dotOn: { width: 24, backgroundColor: '#35D5FF' },
});
