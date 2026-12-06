import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, TextInput, View } from 'react-native';
import { api } from '@/lib/api';
import { naira, NAIRA, parseNaira, transferFee } from '@/lib/money';
import { keys, refreshMoney, useWallet } from '@/lib/query';
import type { Bank } from '@/lib/types';
import { Amount, Button, Field, Leader, Notice, Rule, Screen, SheetHeader, Txt } from '@/ui/kit';
import { useConfirmWithPin } from '@/ui/pin';
import { usePalette } from '@/ui/theme';

export default function Withdraw() {
  const c = usePalette();
  const wallet = useWallet();
  const banks = useQuery({ queryKey: keys.banks, queryFn: api.banks, staleTime: 3_600_000 });
  const [text, setText] = useState('');
  const [bank, setBank] = useState<Bank | null>(null);
  const [account, setAccount] = useState('');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { status: string; amountKobo: number; accountName: string; bankName: string }>(null);
  const { confirm, sheet } = useConfirmWithPin();

  const amount = parseNaira(text);
  const fee = amount ? transferFee(amount) : 0;
  const balance = wallet.data?.balanceKobo ?? 0;
  const tooMuch = amount !== null && amount + fee > balance;

  const resolved = useQuery({
    queryKey: ['resolve', bank?.code, account],
    queryFn: () => api.resolveAccount(bank!.code, account),
    enabled: !!bank && /^\d{10}$/.test(account),
    retry: false,
    staleTime: Infinity,
  });

  async function send() {
    if (!amount || !bank || !resolved.data) return;
    setBusy(true);
    setError(null);
    try {
      const r = await confirm('Withdraw', `Send ${naira(amount)} to ${resolved.data.accountName}, ${bank.name}.`, (pin) =>
        api.withdraw({ amountKobo: amount, bankCode: bank.code, accountNumber: account, pin }),
      );
      if (!r) return; // backed out
      await refreshMoney();
      void Haptics.notificationAsync(r.status === 'failed' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
      setDone(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const failed = done.status === 'failed';
    return (
      <Screen footer={<Button title="Done" onPress={() => router.back()} />}>
        <SheetHeader title="Withdraw" onClose={() => router.back()} />
        <Txt v="label" color={failed ? c.red : c.green} style={{ marginTop: 40 }}>
          {failed ? 'Didn’t go through' : done.status === 'success' ? 'Sent' : 'On its way'}
        </Txt>
        <Amount kobo={done.amountKobo} size={56} style={{ marginTop: 6 }} color={failed ? c.muted : c.ink} />
        <Txt v="body" color={c.muted} style={{ marginTop: 10 }}>
          {failed
            ? 'The bank turned it down. The money and the fee are back in your wallet.'
            : `To ${done.accountName}, ${done.bankName}.${done.status === 'pending' ? ' Banks usually take a few minutes.' : ''}`}
        </Txt>
      </Screen>
    );
  }

  const ready = !!amount && amount >= 100 * NAIRA && !tooMuch && !!resolved.data;
  return (
    <Screen
      footer={
        <Button
          title={ready ? `Send ${naira(amount!)} to ${resolved.data!.accountName.split(' ')[0]}` : 'Send'}
          loading={busy}
          disabled={!ready}
          onPress={send}
        />
      }
    >
      <SheetHeader title="Withdraw" onClose={() => router.back()} />
      <Field
        label="How much?"
        big
        value={text}
        onChangeText={(t) => setText(t.replace(/[^\d.,]/g, ''))}
        keyboardType="decimal-pad"
        placeholder="₦0"
        error={tooMuch ? `You have ${naira(balance)}, and the transfer fee is ${naira(fee)}.` : null}
        hint={`You have ${naira(balance)}`}
      />

      <View style={{ marginTop: 22 }}>
        <Txt v="label">Bank</Txt>
        <Pressable onPress={() => setPicking(true)} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.rule }}>
          <Txt v="body" color={bank ? c.ink : c.faint} style={{ fontSize: 17 }}>{bank?.name ?? 'Choose your bank'}</Txt>
        </Pressable>
      </View>
      <Field
        label="Account number"
        value={account}
        onChangeText={(t) => setAccount(t.replace(/\D/g, '').slice(0, 10))}
        keyboardType="number-pad"
        placeholder="10 digits"
        error={resolved.error ? (resolved.error as Error).message : null}
      />
      {resolved.isFetching ? <Txt v="small" style={{ marginTop: 8 }}>Checking the name…</Txt> : null}
      {resolved.data ? <Txt v="body" color={c.green} style={{ marginTop: 10, fontWeight: '600' }}>{resolved.data.accountName}</Txt> : null}

      {amount ? (
        <View style={{ marginTop: 30 }}>
          <Leader left="To the bank" right={naira(amount)} />
          <Leader left="Transfer fee" right={naira(fee)} muted />
          <Rule style={{ marginVertical: 6 }} />
          <Leader left="From your wallet" right={naira(amount + fee)} strong />
        </View>
      ) : null}
      {error ? <Notice>{error}</Notice> : null}

      {sheet}
      <BankPicker visible={picking} banks={banks.data ?? []} onClose={() => setPicking(false)} onPick={(b) => { setBank(b); setPicking(false); }} />
    </Screen>
  );
}

function BankPicker({ visible, banks, onPick, onClose }: { visible: boolean; banks: Bank[]; onPick: (b: Bank) => void; onClose: () => void }) {
  const c = usePalette();
  const [q, setQ] = useState('');
  useEffect(() => { if (!visible) setQ(''); }, [visible]);
  const list = useMemo(() => banks.filter((b) => b.name.toLowerCase().includes(q.toLowerCase())), [banks, q]);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.paper, paddingHorizontal: 22 }}>
        <SheetHeader title="Choose your bank" onClose={onClose} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search"
          placeholderTextColor={c.faint}
          autoFocus
          style={{ fontSize: 17, color: c.ink, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.ink, marginTop: 10 }}
        />
        <FlatList
          data={list}
          keyExtractor={(b) => b.code}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={Rule}
          renderItem={({ item }) => (
            <Pressable onPress={() => onPick(item)} style={({ pressed }) => ({ paddingVertical: 15, opacity: pressed ? 0.5 : 1 })}>
              <Txt v="body">{item.name}</Txt>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}
