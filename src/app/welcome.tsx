import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Leader, Rule, Txt } from '@/ui/kit';
import { serifItalic, usePalette } from '@/ui/theme';

export default function Welcome() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 16, paddingHorizontal: 24 }}>
      <Txt v="label" color={c.green}>SplitIt</Txt>

      <Txt v="display" style={{ marginTop: 18, fontSize: 52, lineHeight: 54 }}>
        Buy in bulk.{'\n'}
        <Txt v="display" style={{ fontFamily: serifItalic, fontSize: 52, lineHeight: 54 }} color={c.green}>Split it</Txt> fairly.
      </Txt>
      <Txt v="body" color={c.muted} style={{ marginTop: 14, maxWidth: 320 }}>
        One person buys the bag of rice. Everyone pays their part into the basket, and the money is held until the whole lot is paid for.
      </Txt>

      {/* A sample receipt, so the idea is clear before anyone signs up. */}
      <View style={{ marginTop: 34, backgroundColor: c.card, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: c.rule }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt v="heading">December rice + oil</Txt>
          <Txt v="small" style={{ fontVariant: ['tabular-nums'] }}>SP-7K3QHM</Txt>
        </View>
        <Rule style={{ marginVertical: 10 }} />
        <Leader left="Chioma" right="₦30,000" rightColor={c.green} />
        <Leader left="Ada" right="₦30,000" rightColor={c.green} />
        <Leader left="Bayo" right="₦30,000" muted />
        <Rule style={{ marginVertical: 10 }} />
        <Leader left="Collected" right="₦60,000 of ₦90,000" strong />
      </View>

      <View style={{ flex: 1 }} />
      <Button title="Create an account" onPress={() => router.push('/sign-up')} />
      <Button title="I already have one" kind="plain" onPress={() => router.push('/sign-in')} style={{ marginTop: 6 }} />
    </View>
  );
}
