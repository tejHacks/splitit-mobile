import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { naira } from '@/lib/money';
import type { Basket } from '@/lib/types';
import { Progress, Rule, Status, Txt } from './kit';
import { usePalette } from './theme';

export function BasketRow({ b, last }: { b: Basket; last?: boolean }) {
  const c = usePalette();
  const people = b.shares.length;
  const closed = b.status === 'released' || b.status === 'cancelled';
  return (
    <Pressable onPress={() => router.push(`/basket/${b.id}`)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <View style={{ paddingVertical: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
          <Txt v="heading" numberOfLines={1} style={{ flex: 1 }} color={closed ? c.muted : c.ink}>{b.title}</Txt>
          <Txt v="body" style={{ fontVariant: ['tabular-nums'] }} color={closed ? c.muted : c.ink}>{naira(b.totalKobo)}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: closed ? 0 : 10 }}>
          <Txt v="small">{b.code} · {people} {people === 1 ? 'person' : 'people'}{b.isOrganizer ? ' · yours' : ''}</Txt>
          <Status basket={b.status} />
        </View>
        {closed ? null : <Progress value={b.collectedKobo / b.totalKobo} color={b.status === 'funded' ? c.green : c.ink} />}
      </View>
      {last ? null : <Rule />}
    </Pressable>
  );
}
