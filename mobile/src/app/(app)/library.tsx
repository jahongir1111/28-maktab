import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { BookOpen, ExternalLink, FileText, Library, Search } from '../../components/icons';
import { useToast } from '../../components/Feedback';
import { Screen } from '../../components/Screen';
import { Async, Badge, Button, Card, EmptyState, Field, ListSkeleton, Txt } from '../../components/ui';
import { api, errorText } from '../../lib/api';
import { API_URL } from '../../lib/config';
import { useLibrary } from '../../lib/queries';
import { T, useAppTheme } from '../../lib/theme';
import type { LibraryItem, LibraryKind } from '../../lib/types';

const PER_PAGE = 20;
const KIND: Record<LibraryKind, string> = { book: 'Kitob', textbook: 'Darslik', guide: 'Qo‘llanma', file: 'Fayl' };
const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

/** The school library: books, textbooks and files the person may see (the server decides). */
export default function LibraryScreen() {
  const { c } = useAppTheme();
  const toast = useToast();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const list = useLibrary(q, page, PER_PAGE);
  // A file opens in the phone's viewer through a 2-minute link (the viewer cannot send the app's token).
  const open = useMutation({
    mutationFn: async (it: LibraryItem) => {
      if (it.file) {
        const t = await api.post<{ path: string }>(`/api/library/${it.id}/ticket`);
        await Linking.openURL(`${API_URL}${t.path}`);
      } else if (it.url) await Linking.openURL(it.url);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const search = () => {
    setQ(text.trim());
    setPage(0);
  };
  return (
    <Screen header={false} keyboard>
      <View style={{ gap: 10 }}>
        <Field label="Qidirish" placeholder="Kitob nomi yoki muallif" value={text} onChangeText={setText} returnKeyType="search" onSubmitEditing={search} autoCapitalize="none" />
        <Button title="Qidirish" icon={Search} variant="secondary" full onPress={search} />
      </View>
      <Async q={list} skeleton={<ListSkeleton rows={4} />}>
        {(d) =>
          d.items.length === 0 ? (
            <Card>
              <EmptyState
                icon={Library}
                title={q ? 'Hech narsa topilmadi' : 'Kutubxona hozircha bo‘sh'}
                text={q ? 'Boshqa so‘z bilan qidirib ko‘ring.' : 'Maktab material qo‘shganda shu yerda ko‘rinadi.'}
              />
            </Card>
          ) : (
            <>
              <Txt variant="caption" color={c.ink3}>
                Topildi: {d.total}
              </Txt>
              {d.items.map((it) => (
                <Card key={it.id}>
                  <View style={styles.item}>
                    <View style={[styles.cover, { backgroundColor: it.kind === 'file' ? c.accentSoft : c.primarySoft }]}>
                      {it.kind === 'file' ? <FileText size={24} color={c.accent} /> : <BookOpen size={24} color={c.primaryText} />}
                    </View>
                    <View style={{ flex: 1, gap: 6 }}>
                      <View style={styles.badges}>
                        <Badge text={KIND[it.kind]} tone="blue" />
                        {it.subjectName ? <Badge text={it.subjectName} /> : null}
                        {it.gradeLevel ? <Badge text={`${it.gradeLevel}-sinf`} /> : null}
                      </View>
                      <Txt variant="body" weight={700}>
                        {it.title}
                      </Txt>
                      {it.author ? (
                        <Txt variant="caption" color={c.ink3}>
                          {it.author}
                        </Txt>
                      ) : null}
                      {it.file ? (
                        <Txt variant="caption" color={c.ink3}>
                          {it.file.mime === 'application/pdf' ? 'PDF' : 'Rasm'} · {size(it.file.size)}
                          {it.file.pageCount ? ` · ${it.file.pageCount} bet` : ''}
                        </Txt>
                      ) : null}
                      {it.file || it.url ? (
                        <Button
                          title={it.file ? 'O‘qish' : 'Havolani ochish'}
                          icon={it.file ? BookOpen : ExternalLink}
                          size="sm"
                          variant="secondary"
                          loading={open.isPending && open.variables?.id === it.id}
                          onPress={() => open.mutate(it)}
                        />
                      ) : null}
                    </View>
                  </View>
                </Card>
              ))}
              {d.total > PER_PAGE ? (
                <View style={styles.pager}>
                  <Button title="Oldingi" size="sm" variant="secondary" disabled={page === 0} onPress={() => setPage((p) => p - 1)} />
                  <Txt variant="caption" color={c.ink3}>
                    {page + 1} / {Math.ceil(d.total / PER_PAGE)}
                  </Txt>
                  <Button title="Keyingi" size="sm" variant="secondary" disabled={(page + 1) * PER_PAGE >= d.total} onPress={() => setPage((p) => p + 1)} />
                </View>
              ) : null}
            </>
          )
        }
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  cover: { width: 56, height: 72, borderRadius: T.radius.md, alignItems: 'center', justifyContent: 'center' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
