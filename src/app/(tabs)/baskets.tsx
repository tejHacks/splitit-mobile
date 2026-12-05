import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useBaskets } from '@/lib/query';
import { BasketRow } from '@/ui/basket-row';
import { Button, Empty, Notice, Screen, Section, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

export default function Baskets() {
  const c = usePalette();
  const q = useBaskets();
  const all = q.data ?? [];
  const open = all.filter((b) => b.status === 'collecting' || b.status === 'funded');
  const closed = all.filter((b) => b.status === 'released' || b.status === 'cancelled');

  return (
    <Screen safeTop refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <Txt v="title">Baskets</Txt>
        <Pressable onPress={() => router.push('/join')} hitSlop={12} style={{ paddingBottom: 6 }}>
          <Txt v="small" color={c.green} style={{ fontWeight: '600' }}>Join with a code</Txt>
        </Pressable>
      </View>
      {q.error ? <Notice>{(q.error as Error).message}</Notice> : null}

      <Section label={`Open · ${open.length}`} style={{ marginTop: 24 }}>
        {open.length ? open.map((b, i) => <BasketRow key={b.id} b={b} last={i === open.length - 1} />) : (
          <Empty title="No open baskets" body="When you start or join one, it shows up here until the money is collected." />
        )}
      </Section>
      <Button title="Start a basket" onPress={() => router.push('/new-basket')} style={{ marginTop: 18 }} />

      {closed.length ? (
        <Section label={`Closed · ${closed.length}`}>
          {closed.map((b, i) => <BasketRow key={b.id} b={b} last={i === closed.length - 1} />)}
        </Section>
      ) : null}
    </Screen>
  );
}
