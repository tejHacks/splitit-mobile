import { Link } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import type { TextInput } from 'react-native';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, Field, Notice, Screen, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

export default function SignIn() {
  const c = usePalette();
  const { signIn } = useSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pw = useRef<ComponentRef<typeof TextInput>>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api.login({ identifier, password });
      await signIn(token, user);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={<Button title="Sign in" onPress={submit} loading={busy} disabled={!identifier || !password} />}
    >
      <Txt v="title" style={{ marginTop: 8 }}>Welcome back</Txt>
      <Field
        label="Email, phone or @tag"
        value={identifier}
        onChangeText={setIdentifier}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => pw.current?.focus()}
        autoFocus
      />
      <Field
        ref={pw}
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {error ? <Notice>{error}</Notice> : null}
      <Txt v="small" style={{ marginTop: 28 }}>
        New here?{' '}
        <Link href="/sign-up" replace style={{ color: c.green, fontWeight: '600' }}>Create an account</Link>
      </Txt>
    </Screen>
  );
}
