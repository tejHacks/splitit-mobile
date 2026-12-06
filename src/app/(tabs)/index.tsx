import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { api } from '@/lib/api';
import { naira } from '@/lib/money';
import { useBaskets, useWallet } from '@/lib/query';
import { useSession } from '@/lib/session';
import { BasketRow } from '@/ui/basket-row';
import { Amount, Button, Empty, Leader, Notice, Screen, Section, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const c = usePalette();
  const { user } = useSession();
  const wallet = useWallet();
  const baskets = useBaskets();
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, staleTime: Infinity });

  const active = (baskets.data ?? []).filter((b) => b.status === 'collecting' || b.status === 'funded');
  const owed = active.flatMap((b) => b.shares.filter((s) => s.isMe && s.status === 'unpaid').map((s) => ({ b, s })));
  const pendingOut = wallet.data?.pendingWithdrawals.reduce((n, w) => n + w.amountKobo, 0) ?? 0;

  return (
    <Screen
      safeTop
      refreshing={wallet.isRefetching || baskets.isRefetching}
      onRefresh={() => { void wallet.refetch(); void baskets.refetch(); }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt v="small">{greeting()}, {user?.fullName.split(' ')[0]}</Txt>
        <Pressable onPress={() => router.push('/join')} hitSlop={12}>
          <Txt v="small" color={c.green} style={{ fontWeight: '600' }}>Have a code?</Txt>
        </Pressable>
      </View>

      <Txt v="label" style={{ marginTop: 30 }}>Wallet</Txt>
      <Amount kobo={wallet.data?.balanceKobo ?? user?.balanceKobo ?? 0} size={56} style={{ marginTop: 6 }} />
      {pendingOut > 0 ? <Txt v="small" style={{ marginTop: 4 }}>{naira(pendingOut)} on its way to your bank</Txt> : null}
      {health.data?.payments === 'mock' ? (
        <Txt v="small" color={c.amber} style={{ marginTop: 4 }}>Test mode · no real money moves</Txt>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 22 }}>
        <Button title="Add money" onPress={() => router.push('/add-money')} style={{ flex: 1 }} />
        <Button title="Withdraw" kind="outline" onPress={() => router.push('/withdraw')} style={{ flex: 1 }} />
      </View>

      {wallet.error ? <Notice>{(wallet.error as Error).message}</Notice> : null}

      {user && !user.hasPin ? (
        <Pressable onPress={() => router.push('/set-pin')} accessibilityRole="button" style={{ marginTop: 18 }}>
          <Notice tone="info">Set a transaction PIN so only you can move your money. It takes a minute.</Notice>
        </Pressable>
      ) : null}

      {owed.length ? (
        <Section label="Waiting on you">
          {owed.map(({ b, s }) => (
            <Pressable key={s.id} onPress={() => router.push(`/basket/${b.id}`)}>
              <Leader left={b.title} right={naira(s.amountKobo)} rightColor={c.amber} />
            </Pressable>
          ))}
        </Section>
      ) : null}

      <Section
        label="Baskets"
        right={
          <Pressable onPress={() => router.push('/new-basket')} hitSlop={12}>
            <Txt v="small" color={c.green} style={{ fontWeight: '600' }}>+ New basket</Txt>
          </Pressable>
        }
      >
        {baskets.isLoading ? <Txt v="small">Loading…</Txt> : active.length ? (
          active.slice(0, 6).map((b, i, all) => <BasketRow key={b.id} b={b} last={i === all.length - 1} />)
        ) : (
          <Empty
            title="Nothing on the go"
            body="Start a basket for the next market run, or join a friend's with the code they sent you."
            action={<Button title="Start a basket" kind="outline" small onPress={() => router.push('/new-basket')} />}
          />
        )}
      </Section>
    </Screen>
  );
}
