import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { naira } from '@/lib/money';
import { useWallet } from '@/lib/query';
import type { Wallet } from '@/lib/types';
import { Empty, Notice, Rule, Screen, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

type Entry = Wallet['activity'][number];

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' });
}

export default function Activity() {
  const c = usePalette();
  const q = useWallet();
  const groups: [string, Entry[]][] = [];
  for (const e of q.data?.activity ?? []) {
    const day = dayLabel(e.at);
    const g = groups.at(-1);
    if (g && g[0] === day) g[1].push(e);
    else groups.push([day, [e]]);
  }

  return (
    <Screen safeTop refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Txt v="title">Activity</Txt>
      {q.error ? <Notice>{(q.error as Error).message}</Notice> : null}
      {!q.isLoading && !groups.length ? (
        <Empty title="Quiet so far" body="Money you add, pay into baskets, collect or withdraw is listed here, with your balance after each one." />
      ) : null}
      {groups.map(([day, entries]) => (
        <View key={day} style={{ marginTop: 26 }}>
          <Txt v="label" style={{ marginBottom: 4 }}>{day}</Txt>
          {entries.map((e, i) => (
            <Pressable key={e.id} disabled={!e.basketId} onPress={() => e.basketId && router.push(`/basket/${e.basketId}`)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 13, gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Txt v="body" numberOfLines={1}>{e.memo}</Txt>
                  <Txt v="small" style={{ marginTop: 2 }}>
                    {new Date(e.at).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' })} · balance {naira(e.balanceAfterKobo)}
                  </Txt>
                </View>
                <Txt v="body" color={e.amountKobo > 0 ? c.green : c.ink} style={{ fontVariant: ['tabular-nums'], fontWeight: '500' }}>
                  {e.amountKobo > 0 ? '+' : ''}{naira(e.amountKobo)}
                </Txt>
              </View>
              {i < entries.length - 1 ? <Rule /> : null}
            </Pressable>
          ))}
        </View>
      ))}
    </Screen>
  );
}
