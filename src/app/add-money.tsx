import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { api } from '@/lib/api';
import { naira, NAIRA, parseNaira, topupQuote } from '@/lib/money';
import { refreshMoney } from '@/lib/query';
import { Amount, Button, Field, Leader, Notice, Rule, Screen, SheetHeader, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

const QUICK = [5_000, 10_000, 20_000, 50_000];
const MIN = 100 * NAIRA;

type Phase = { kind: 'form' } | { kind: 'checking'; reference: string } | { kind: 'done'; amountKobo: number; balanceKobo: number } | { kind: 'waiting'; reference: string };

export default function AddMoney() {
  const c = usePalette();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });

  const amount = parseNaira(text);
  const quote = amount && amount >= MIN ? topupQuote(amount) : null;

  async function check(reference: string) {
    setPhase({ kind: 'checking', reference });
    try {
      const r = await api.confirmTopup(reference);
      await refreshMoney();
      if (r.status === 'success') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setPhase({ kind: 'done', amountKobo: r.amountKobo, balanceKobo: r.balanceKobo });
      } else if (r.status === 'failed') {
        setError('The payment didn’t go through. Nothing was taken from your wallet.');
        setPhase({ kind: 'form' });
      } else setPhase({ kind: 'waiting', reference });
    } catch (e) {
      setError((e as Error).message);
      setPhase({ kind: 'waiting', reference });
    }
  }

  async function pay() {
    if (!quote) return;
    setBusy(true);
    setError(null);
    try {
      const t = await api.startTopup(quote.amountKobo);
      // Paystack's page opens in an in-app browser. When it finishes it redirects
      // to splitit://wallet, which closes the browser and lands us back here.
      await WebBrowser.openAuthSessionAsync(t.authorizationUrl, 'splitit://wallet');
      // Paid, cancelled or closed: either way, ask the server what really happened.
      await check(t.reference);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (phase.kind === 'done') {
    return (
      <Screen footer={<Button title="Done" onPress={() => router.back()} />}>
        <SheetHeader title="Add money" onClose={() => router.back()} />
        <Txt v="label" color={c.green} style={{ marginTop: 40 }}>Added</Txt>
        <Amount kobo={phase.amountKobo} size={56} color={c.green} style={{ marginTop: 6 }} />
        <Txt v="body" color={c.muted} style={{ marginTop: 10 }}>Your wallet now has {naira(phase.balanceKobo)}.</Txt>
      </Screen>
    );
  }

  if (phase.kind === 'waiting' || phase.kind === 'checking') {
    return (
      <Screen footer={<Button title="Check again" loading={phase.kind === 'checking'} onPress={() => void check(phase.reference)} />}>
        <SheetHeader title="Add money" onClose={() => router.back()} />
        <Txt v="title" style={{ marginTop: 40 }}>Waiting for the payment</Txt>
        <Txt v="body" color={c.muted} style={{ marginTop: 10 }}>
          We haven’t seen it land yet. Bank transfers can take a minute or two. Your wallet updates by itself once it arrives, so you can close this.
        </Txt>
        {error ? <Notice>{error}</Notice> : null}
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title={quote ? `Pay ${naira(quote.chargeKobo)}` : 'Pay'} kind="green" loading={busy} disabled={!quote} onPress={pay} />}>
      <SheetHeader title="Add money" onClose={() => router.back()} />
      <Field
        label="How much?"
        big
        value={text}
        onChangeText={(t) => setText(t.replace(/[^\d.,]/g, ''))}
        keyboardType="decimal-pad"
        placeholder="₦0"
        autoFocus
        error={amount !== null && amount > 0 && amount < MIN ? 'The smallest top-up is ₦100.' : null}
      />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        {QUICK.map((n) => (
          <Pressable
            key={n}
            onPress={() => setText(n.toLocaleString('en-NG'))}
            style={({ pressed }) => ({ borderWidth: 1, borderColor: c.rule, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, opacity: pressed ? 0.6 : 1 })}
          >
            <Txt v="small" color={c.ink}>₦{n.toLocaleString('en-NG')}</Txt>
          </Pressable>
        ))}
      </View>

      {quote ? (
        <View style={{ marginTop: 34 }}>
          <Leader left="Into your wallet" right={naira(quote.amountKobo)} />
          <Leader left="Paystack’s fee" right={naira(quote.feeKobo)} muted />
          <Rule style={{ marginVertical: 6 }} />
          <Leader left="You pay" right={naira(quote.chargeKobo)} strong />
          <Txt v="small" style={{ marginTop: 14 }}>
            Pay by card, bank transfer or USSD on Paystack’s secure page. SplitIt adds no fee of its own.
          </Txt>
        </View>
      ) : null}
      {error ? <Notice>{error}</Notice> : null}
    </Screen>
  );
}
