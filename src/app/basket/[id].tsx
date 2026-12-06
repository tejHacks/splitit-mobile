import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Share, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { api } from '@/lib/api';
import { naira } from '@/lib/money';
import { queryClient, keys, refreshMoney, useBasket, useWallet } from '@/lib/query';
import type { Basket, Share as ShareT } from '@/lib/types';
import { Amount, Button, Leader, Notice, Progress, Rule, Screen, Section, Status, Txt } from '@/ui/kit';
import { useConfirmWithPin } from '@/ui/pin';
import { usePalette } from '@/ui/theme';

export default function BasketScreen() {
  const c = usePalette();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useBasket(id);
  const wallet = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const { confirm, sheet } = useConfirmWithPin();

  const b = q.data;
  if (!b) {
    return (
      <Screen>
        {q.error ? <Notice>{(q.error as Error).message}</Notice> : <Txt v="small" style={{ marginTop: 20 }}>Loading…</Txt>}
      </Screen>
    );
  }

  async function act(key: string, fn: () => Promise<Basket | undefined>, success = false) {
    setBusy(key);
    setError(null);
    try {
      const next = await fn();
      if (!next) return; // backed out of the PIN sheet
      queryClient.setQueryData(keys.basket(id), next);
      if (success) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refreshMoney();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const collecting = b.status === 'collecting';
  const mine = b.shares.find((s) => s.isMe);
  const balance = wallet.data?.balanceKobo ?? 0;
  const open = b.shares.filter((s) => !s.person && s.status === 'unpaid');

  function confirmCash(s: ShareT) {
    Alert.alert(`Did ${s.label} pay you ${naira(s.amountKobo)} by hand?`, 'Their share will show as paid. No wallet money moves.', [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Yes, they paid', onPress: () => void act(`cash-${s.id}`, () => api.markCash(b!.id, s.id)) },
    ]);
  }

  function confirmCancel() {
    Alert.alert('Cancel this basket?', `Everyone who paid from their wallet gets it back${b!.heldKobo ? ` (${naira(b!.heldKobo)} in total)` : ''}. This can’t be undone.`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel and refund', style: 'destructive', onPress: () => void act('cancel', () => api.cancel(b!.id)) },
    ]);
  }

  const shareMessage =
    `Join my SplitIt basket “${b.title}”: ${naira(b.totalKobo)} between ${b.shares.length}.\n\n` +
    b.shares.map((s) => `${s.label}: ${naira(s.amountKobo)}`).join('\n') +
    `\n\nOpen SplitIt, tap “Have a code?” and enter ${b.code}.`;

  return (
    <Screen
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      footer={
        b.isOrganizer && b.status === 'funded' ? (
          <Button title={`Collect ${naira(b.heldKobo)} into my wallet`} kind="green" loading={busy === 'release'} onPress={() => void act('release', () => api.release(b.id), true)} />
        ) : mine && mine.status === 'unpaid' && collecting ? (
          balance >= mine.amountKobo ? (
            <Button title={`Pay my ${naira(mine.amountKobo)}`} kind="green" loading={busy === 'pay'} onPress={() => void act('pay', () => confirm('Pay my share', `Pay ${naira(mine.amountKobo)} into “${b.title}”. It’s held there until ${b.organizer.fullName.split(' ')[0]} collects.`, (pin) => api.payShare(b.id, mine.id, pin)), true)} />
          ) : (
            <Button title={`Add money to pay ${naira(mine.amountKobo)}`} onPress={() => router.push('/add-money')} />
          )
        ) : undefined
      }
    >
      <Status basket={b.status} />
      <Txt v="title" style={{ marginTop: 8 }}>{b.title}</Txt>
      <Txt v="small" style={{ marginTop: 4 }}>
        {b.isOrganizer ? 'You’re organizing' : `Organized by ${b.organizer.fullName} · ${b.organizer.tag}`}
      </Txt>

      <View style={{ marginTop: 26 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Amount kobo={b.collectedKobo} size={44} />
          <Txt v="body" color={c.muted}>of {naira(b.totalKobo)}</Txt>
        </View>
        <View style={{ marginTop: 12 }}>
          <Progress value={b.collectedKobo / b.totalKobo} color={b.status === 'funded' || b.status === 'released' ? c.green : c.ink} />
        </View>
        {b.heldKobo > 0 && b.status !== 'released' ? (
          <Txt v="small" style={{ marginTop: 8 }}>
            {naira(b.heldKobo)} held in the basket{b.status === 'funded' && b.isOrganizer ? ', ready for you to collect' : ' until everyone has paid'}
          </Txt>
        ) : null}
        {b.status === 'released' ? <Txt v="small" style={{ marginTop: 8 }}>Collected by {b.isOrganizer ? 'you' : b.organizer.fullName.split(' ')[0]}. Happy shopping.</Txt> : null}
        {b.status === 'cancelled' ? <Txt v="small" style={{ marginTop: 8 }}>Cancelled. Wallet payments were refunded.</Txt> : null}
      </View>

      {collecting ? (
        <View style={{ marginTop: 26, borderWidth: 1, borderColor: c.rule, borderRadius: 16, padding: 18, backgroundColor: c.card }}>
          <Txt v="label">Code to share</Txt>
          <Pressable
            onPress={async () => { await Clipboard.setStringAsync(b.code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
            accessibilityHint="Copies the code"
          >
            <Txt v="title" style={{ letterSpacing: 3, marginTop: 6, fontVariant: ['tabular-nums'] }} selectable>{b.code}</Txt>
          </Pressable>
          <Txt v="small" color={copied ? c.green : c.muted}>{copied ? 'Copied' : 'Tap the code to copy it'}</Txt>
          {showQr ? (
            <View style={{ alignItems: 'center', paddingVertical: 20 }}>
              <View style={{ padding: 14, backgroundColor: '#FFFFFF', borderRadius: 12 }}>
                <QRCode value={`splitit://join?code=${b.code}`} size={180} color="#191916" backgroundColor="#FFFFFF" />
              </View>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <Button title="Send to the group" small style={{ flex: 1 }} onPress={() => void Share.share({ message: shareMessage })} />
            <Button title={showQr ? 'Hide QR' : 'Show QR'} kind="outline" small onPress={() => setShowQr((x) => !x)} />
          </View>
        </View>
      ) : null}

      {error ? <Notice>{error}</Notice> : null}
      {mine && mine.status === 'unpaid' && collecting && balance < mine.amountKobo ? (
        <Notice tone="info">You have {naira(balance)} in your wallet. Add {naira(mine.amountKobo - balance)} or more to pay your share.</Notice>
      ) : null}

      <Section label={`People · ${b.shares.filter((s) => s.status !== 'unpaid').length} of ${b.shares.length} paid`}>
        {b.shares.map((s, i) => (
          <View key={s.id}>
            <View style={{ flexDirection: 'row', paddingVertical: 13, gap: 12, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Txt v="body" style={{ fontWeight: s.isMe ? '600' : '400' }}>{s.label}{s.isMe ? ' (you)' : ''}</Txt>
                <Txt v="small" style={{ marginTop: 2 }}>{s.person ? s.person.tag : 'Not taken yet'}</Txt>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Txt v="body" style={{ fontVariant: ['tabular-nums'] }}>{naira(s.amountKobo)}</Txt>
                <Status share={s.status} />
              </View>
            </View>
            {collecting && s.status === 'unpaid' && (b.isOrganizer || (!s.person && !mine)) ? (
              <View style={{ flexDirection: 'row', gap: 16, paddingBottom: 12, marginTop: -4 }}>
                {!s.person && !mine ? (
                  <Pressable onPress={() => void act(`claim-${s.id}`, () => api.claimShare(b.id, s.id))} hitSlop={8}>
                    <Txt v="small" color={c.green} style={{ fontWeight: '600' }}>{busy === `claim-${s.id}` ? 'Taking…' : 'This is me'}</Txt>
                  </Pressable>
                ) : null}
                {b.isOrganizer ? (
                  <Pressable onPress={() => confirmCash(s)} hitSlop={8}>
                    <Txt v="small" color={c.muted} style={{ fontWeight: '500' }}>{busy === `cash-${s.id}` ? 'Saving…' : 'Paid me in cash'}</Txt>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {i < b.shares.length - 1 ? <Rule /> : null}
          </View>
        ))}
        {!mine && open.length && collecting ? (
          <Txt v="small" style={{ marginTop: 10 }}>Find your name and tap “This is me” to take that share.</Txt>
        ) : null}
      </Section>

      {b.items.length ? (
        <Section label="What’s in it">
          {b.items.map((it, i) => <Leader key={i} left={it.name} right={naira(it.amountKobo)} />)}
          <Rule style={{ marginVertical: 4 }} />
          <Leader left="Total" right={naira(b.totalKobo)} strong />
        </Section>
      ) : null}

      {b.isOrganizer && (collecting || b.status === 'funded') ? (
        <Button title="Cancel basket and refund everyone" kind="danger" loading={busy === 'cancel'} onPress={confirmCancel} style={{ marginTop: 36 }} />
      ) : null}
      {sheet}
    </Screen>
  );
}
