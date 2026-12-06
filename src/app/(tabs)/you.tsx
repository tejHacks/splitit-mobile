import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { router } from 'expo-router';
import { Alert, Pressable } from 'react-native';
import { API_URL } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, Leader, Screen, Section, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

export default function You() {
  const c = usePalette();
  const { user, signOut } = useSession();
  const [copied, setCopied] = useState(false);
  if (!user) return null;

  return (
    <Screen safeTop>
      <Txt v="title">{user.fullName}</Txt>
      <Pressable
        onPress={async () => {
          await Clipboard.setStringAsync(user.tag);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        hitSlop={8}
      >
        <Txt v="body" color={c.green} style={{ marginTop: 4 }}>{user.tag}{copied ? '  · copied' : ''}</Txt>
      </Pressable>
      <Txt v="small" style={{ marginTop: 8, maxWidth: 320 }}>
        Share your tag so organizers can put you straight into their baskets.
      </Txt>

      <Section label="Security">
        <Pressable onPress={() => router.push('/security')} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
          <Leader left="Transaction PIN" right={user.hasPin ? 'On' : 'Set one now'} rightColor={user.hasPin ? c.green : c.amber} />
          <Leader left="App lock, devices, account" right="Open" muted />
        </Pressable>
      </Section>

      <Section label="Account">
        <Leader left="Email" right={user.email} />
        <Leader left="Phone" right={user.phone} />
      </Section>

      <Section label="How your money is kept">
        <Txt v="small">
          Money you pay into a basket is held there, not sent to the organizer. They can only collect it once everyone has paid. If they cancel, it comes back to your wallet.
        </Txt>
      </Section>

      <Button
        title="Sign out"
        kind="outline"
        style={{ marginTop: 40 }}
        onPress={() => Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => void signOut() }])}
      />
      {__DEV__ ? <Txt v="small" color={c.faint} style={{ marginTop: 16 }}>API {API_URL}</Txt> : null}
    </Screen>
  );
}
