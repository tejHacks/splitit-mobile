import { Link } from 'expo-router';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, Field, Notice, Screen, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

export default function SignUp() {
  const c = usePalette();
  const { signIn } = useSession();
  const [f, setF] = useState({ fullName: '', email: '', phone: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api.signup(f);
      await signIn(token, user);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const ready = f.fullName.trim().length > 1 && f.email.includes('@') && f.phone.length >= 10 && f.password.length >= 8;

  return (
    <Screen footer={<Button title="Create account" onPress={submit} loading={busy} disabled={!ready} />}>
      <Txt v="title" style={{ marginTop: 8 }}>Make an account</Txt>
      <Txt v="small" style={{ marginTop: 6 }}>You'll get an @tag that friends can add to their baskets.</Txt>
      <Field label="Full name" value={f.fullName} onChangeText={set('fullName')} autoComplete="name" textContentType="name" autoFocus />
      <Field label="Email" value={f.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
      <Field label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="0803 123 4567" />
      <Field label="Password" value={f.password} onChangeText={set('password')} secureTextEntry autoComplete="new-password" textContentType="newPassword" hint="At least 8 characters." />
      {error ? <Notice>{error}</Notice> : null}
      <Txt v="small" style={{ marginTop: 28 }}>
        Already have one?{' '}
        <Link href="/sign-in" replace style={{ color: c.green, fontWeight: '600' }}>Sign in</Link>
      </Txt>
    </Screen>
  );
}
