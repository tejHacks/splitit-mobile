import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, Field, Notice, Screen, SheetHeader, Txt } from '@/ui/kit';
import { biometricLabel, biometricsAvailable, clearBiometricPin, PIN_LENGTH, PinPad, saveBiometricPin } from '@/ui/pin';
import { usePalette } from '@/ui/theme';

type Step = 'password' | 'pin' | 'again' | 'bio' | 'done';

/** Set or change the transaction PIN. Needs the password, so a borrowed phone can't do it. */
export default function SetPin() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const { user, setUser } = useSession();
  const changing = !!user?.hasPin;
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState<string | null>(null);

  useEffect(() => {
    void biometricsAvailable().then(async (ok) => ok && setBio(await biometricLabel()));
  }, []);

  // First entry done: ask for it again.
  useEffect(() => {
    if (step === 'pin' && pin.length === PIN_LENGTH) setStep('again');
  }, [step, pin]);

  useEffect(() => {
    if (step !== 'again' || again.length !== PIN_LENGTH) return;
    if (again !== pin) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError('Those didn’t match. Choose your PIN again.');
      setPin('');
      setAgain('');
      setStep('pin');
      return;
    }
    void save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, again]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      setUser(await api.setPin(password, pin));
      // An old PIN saved behind Face ID is now wrong.
      await clearBiometricPin();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStep(bio ? 'bio' : 'done');
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      setPin('');
      setAgain('');
      setStep(err.code === 'password_wrong' || err.code === 'login_locked' ? 'password' : 'pin');
      if (err.code === 'password_wrong') setPassword('');
    } finally {
      setBusy(false);
    }
  }

  async function turnOnBiometrics() {
    try {
      await saveBiometricPin(pin);
      setStep('done');
    } catch {
      setError(`Couldn’t turn on ${bio}. You can still use your PIN.`);
      setStep('done');
    }
  }

  const close = () => router.back();

  if (step === 'password') {
    return (
      <Screen footer={<Button title="Continue" onPress={() => { setError(null); setStep('pin'); }} disabled={!password} />}>
        <SheetHeader title={changing ? 'Change PIN' : 'Transaction PIN'} onClose={close} />
        <Txt v="title" style={{ marginTop: 28 }}>{changing ? 'Change your PIN' : 'Protect your wallet'}</Txt>
        <Txt v="body" color={c.muted} style={{ marginTop: 8 }}>
          Your PIN is asked for every time money leaves your wallet. Even if someone opens SplitIt on your phone, they can’t send anything without it.
        </Txt>
        <Field
          label="Your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="next"
          onSubmitEditing={() => password && setStep('pin')}
          autoFocus
        />
        {error ? <Notice>{error}</Notice> : null}
      </Screen>
    );
  }

  if (step === 'bio' || step === 'done') {
    return (
      <Screen
        footer={
          step === 'bio' ? (
            <View style={{ gap: 10 }}>
              <Button title={`Use ${bio}`} kind="green" onPress={turnOnBiometrics} />
              <Button title="Not now" kind="plain" onPress={() => setStep('done')} />
            </View>
          ) : (
            <Button title="Done" onPress={close} />
          )
        }
      >
        <SheetHeader title="Transaction PIN" onClose={close} />
        <Txt v="label" color={c.green} style={{ marginTop: 40 }}>{changing ? 'PIN changed' : 'PIN set'}</Txt>
        <Txt v="title" style={{ marginTop: 6 }}>
          {step === 'bio' ? `Pay with ${bio} too?` : 'Your wallet is locked down'}
        </Txt>
        <Txt v="body" color={c.muted} style={{ marginTop: 8 }}>
          {step === 'bio'
            ? `Instead of typing your PIN, look at your phone. Your PIN stays in this phone’s secure chip and only comes out for your ${bio === 'Touch ID' ? 'finger' : 'face'}.`
            : 'You’ll be asked for it whenever you pay a share or withdraw.'}
        </Txt>
        {error ? <Notice>{error}</Notice> : null}
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingHorizontal: 22, paddingBottom: Math.max(insets.bottom, 16) + 8 }}>
      <SheetHeader title={changing ? 'Change PIN' : 'Transaction PIN'} onClose={close} />
      <Txt v="title" style={{ marginTop: 28 }}>{step === 'pin' ? 'Choose a 4-digit PIN' : 'Enter it again'}</Txt>
      <Txt v="body" color={c.muted} style={{ marginTop: 6 }}>
        {step === 'pin' ? 'Not your birthday, and not 1234.' : 'Just to be sure.'}
      </Txt>
      <View style={{ flex: 1 }} />
      <View style={{ minHeight: 44, justifyContent: 'center' }}>
        {error ? <Txt v="small" color={c.red} style={{ textAlign: 'center' }}>{error}</Txt> : null}
      </View>
      <PinPad value={step === 'pin' ? pin : again} onChange={step === 'pin' ? setPin : setAgain} disabled={busy} />
    </View>
  );
}
