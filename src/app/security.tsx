import { useQuery } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';
import { api } from '@/lib/api';
import { useAppLock } from '@/lib/lock';
import { useSession } from '@/lib/session';
import { Button, Field, Leader, Notice, Rule, Screen, Section, Txt } from '@/ui/kit';
import { biometricLabel, biometricsAvailable, clearBiometricPin, hasBiometricPin, saveBiometricPin, useConfirmWithPin } from '@/ui/pin';
import { usePalette } from '@/ui/theme';

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

export default function Security() {
  const c = usePalette();
  const { user, signOut } = useSession();
  const lock = useAppLock();
  const { confirm, sheet } = useConfirmWithPin();
  const [bio, setBio] = useState<string | null>(null);
  const [bioPay, setBioPay] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const devices = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        if (await biometricsAvailable()) setBio(await biometricLabel());
        setBioPay(await hasBiometricPin());
      })();
    }, []),
  );

  if (!user) return null;

  async function toggleBioPay(on: boolean) {
    setMessage(null);
    if (!on) {
      await clearBiometricPin();
      setBioPay(false);
      return;
    }
    if (!user!.hasPin) return router.push('/set-pin');
    try {
      const ok = await confirm(`Pay with ${bio}`, `Enter your PIN once to turn on ${bio} for payments.`, async (pin) => {
        await api.verifyPin(pin);
        await saveBiometricPin(pin);
        return true;
      });
      if (ok) setBioPay(true);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  function signOutOthers() {
    Alert.alert('Sign out your other phones?', 'Anywhere else you’re signed in will need your password again. This phone stays signed in.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign them out',
        style: 'destructive',
        onPress: async () => {
          try {
            const { signedOut } = await api.logoutOthers();
            setMessage(signedOut ? `Signed out ${signedOut} other ${signedOut === 1 ? 'phone' : 'phones'}.` : 'You weren’t signed in anywhere else.');
            void devices.refetch();
          } catch (e) {
            setMessage((e as Error).message);
          }
        },
      },
    ]);
  }

  const others = (devices.data ?? []).filter((d) => !d.current);

  return (
    <Screen>
      <Txt v="title" style={{ marginTop: 8 }}>Security</Txt>
      <Txt v="small" style={{ marginTop: 6, maxWidth: 320 }}>
        Your password gets you in. Your PIN is what lets money out.
      </Txt>

      <Section label="Transaction PIN">
        <Leader left="PIN" right={user.hasPin ? 'On' : 'Not set'} rightColor={user.hasPin ? c.green : c.amber} />
        <Txt v="small" style={{ marginTop: 6 }}>Asked for every withdrawal and every share you pay. Five wrong tries locks it for 30 minutes.</Txt>
        <Button title={user.hasPin ? 'Change PIN' : 'Set a PIN'} kind={user.hasPin ? 'outline' : 'green'} small style={{ marginTop: 14, alignSelf: 'flex-start' }} onPress={() => router.push('/set-pin')} />
      </Section>

      {bio ? (
        <Section label={bio}>
          <ToggleRow
            title="App lock"
            body={`Ask for ${bio} when SplitIt opens, and after a minute away.`}
            value={lock.enabled}
            onChange={async (on) => { if (!(await lock.setEnabled(on))) setMessage(`${bio} didn’t confirm, so nothing changed.`); }}
          />
          <Rule style={{ marginVertical: 4 }} />
          <ToggleRow title={`Pay with ${bio}`} body="Use your face or finger instead of typing your PIN." value={bioPay} onChange={toggleBioPay} />
        </Section>
      ) : null}

      <Section label="Where you’re signed in">
        {devices.data?.filter((d) => d.current).map((d) => (
          <Leader key={d.id} left={d.device} right="This phone" rightColor={c.green} />
        ))}
        {others.map((d) => (
          <Leader key={d.id} left={d.device} right={ago(d.lastSeenAt)} muted />
        ))}
        {devices.isLoading ? <Txt v="small">Loading…</Txt> : null}
        {others.length ? (
          <Button title="Sign out other phones" kind="outline" small style={{ marginTop: 14, alignSelf: 'flex-start' }} onPress={signOutOthers} />
        ) : devices.data ? (
          <Txt v="small" style={{ marginTop: 6 }}>Only this phone. If you ever see one you don’t know, sign it out and change your password.</Txt>
        ) : null}
      </Section>

      {message ? <Notice tone="info">{message}</Notice> : null}

      <DeleteAccount onDeleted={() => void signOut()} />
      {sheet}
    </Screen>
  );
}

function ToggleRow({ title, body, value, onChange }: { title: string; body: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 16 }}>
      <View style={{ flex: 1 }}>
        <Txt v="body" style={{ fontWeight: '600' }}>{title}</Txt>
        <Txt v="small" style={{ marginTop: 2 }}>{body}</Txt>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.green, false: c.rule }} accessibilityLabel={title} />
    </View>
  );
}

function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const c = usePalette();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(password);
      await clearBiometricPin();
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} hitSlop={8} style={{ marginTop: 44, alignSelf: 'flex-start' }} accessibilityRole="button">
        <Txt v="body" color={c.red}>Delete my account</Txt>
      </Pressable>
    );
  }
  return (
    <Section label="Delete my account">
      <Txt v="small">
        Your name, email, phone and tag are wiped and you can’t sign in again. Records of money that moved are kept, as the law requires. Your wallet must be empty and none of your baskets still open.
      </Txt>
      <Field label="Password to confirm" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" />
      {error ? <Notice>{error}</Notice> : null}
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <Button title="Delete for good" kind="danger" small loading={busy} disabled={!password} onPress={remove} />
        <Button title="Keep it" kind="plain" small onPress={() => { setOpen(false); setPassword(''); setError(null); }} />
      </View>
    </Section>
  );
}
