import * as Haptics from 'expo-haptics';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { SheetHeader, Txt } from './kit';
import { serif, usePalette } from './theme';

export const PIN_LENGTH = 4;

// ---------------------------------------------------------------- Face ID for payments
//
// The PIN is kept in the Keychain behind Face ID / Touch ID (requireAuthentication),
// so the phone itself won't hand it over without the owner's face or finger. There's
// no "biometrics passed: true" flag anyone could flip: no face, no PIN.

const BIO_KEY = 'splitit.pin.bio';
const bioOpts: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: 'Confirm it’s you',
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
};

export async function biometricsAvailable() {
  return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
}

export async function biometricLabel() {
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
  if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'Face ID';
  if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'Touch ID';
  return 'biometrics';
}

export const hasBiometricPin = async () => (await SecureStore.getItemAsync(`${BIO_KEY}.on`)) === '1';

export async function saveBiometricPin(pin: string) {
  await SecureStore.setItemAsync(BIO_KEY, pin, bioOpts);
  await SecureStore.setItemAsync(`${BIO_KEY}.on`, '1');
}

export async function clearBiometricPin() {
  await SecureStore.deleteItemAsync(BIO_KEY, bioOpts).catch(() => {});
  await SecureStore.deleteItemAsync(`${BIO_KEY}.on`);
}

/** Asks for the face/finger; resolves to the PIN, or null if they cancel. */
async function readBiometricPin(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(BIO_KEY, bioOpts);
  } catch {
    return null; // cancelled, or the biometrics changed (the Keychain item is then gone)
  }
}

// ---------------------------------------------------------------- the pad

export function PinPad({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const c = usePalette();
  const press = (d: string) => {
    if (disabled) return;
    void Haptics.selectionAsync();
    if (d === 'back') onChange(value.slice(0, -1));
    else if (value.length < PIN_LENGTH) onChange(value + d);
  };
  const rows = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', 'back']];
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18, marginVertical: 26 }} accessibilityLabel={`${value.length} of ${PIN_LENGTH} digits entered`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View
            key={i}
            style={{
              width: 14,
              height: 14,
              borderRadius: 7,
              borderWidth: 1.5,
              borderColor: c.ink,
              backgroundColor: i < value.length ? c.ink : 'transparent',
            }}
          />
        ))}
      </View>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {row.map((d, i) =>
            d === '' ? (
              <View key={i} style={{ flex: 1 }} />
            ) : (
              <Pressable
                key={i}
                onPress={() => press(d)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={d === 'back' ? 'Delete' : d}
                style={({ pressed }) => ({ flex: 1, height: 64, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.4 : 1 })}
              >
                {d === 'back' ? (
                  <Txt v="body" color={c.muted}>Delete</Txt>
                ) : (
                  <Txt v="body" style={{ fontFamily: serif, fontSize: 34, lineHeight: 40 }}>{d}</Txt>
                )}
              </Pressable>
            ),
          )}
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- confirm-with-PIN sheet

interface Ask<T> {
  title: string;
  detail: string;
  run: (pin: string) => Promise<T>;
  resolve: (v: T | undefined) => void;
  reject: (e: unknown) => void;
}

/**
 * Money leaving the wallet goes through here:
 *   const { confirm, sheet } = useConfirmWithPin();
 *   const result = await confirm('Withdraw', 'Send ₦5,000 to Ada', (pin) => api.withdraw({ ..., pin }));
 * Resolves undefined if they back out. Wrong PINs stay in the sheet; other errors throw.
 */
export function useConfirmWithPin() {
  const [ask, setAsk] = useState<Ask<any> | null>(null);

  const confirm = useCallback(
    <T,>(title: string, detail: string, run: (pin: string) => Promise<T>) =>
      new Promise<T | undefined>((resolve, reject) => setAsk({ title, detail, run, resolve, reject })),
    [],
  );

  const sheet = ask ? <PinSheet ask={ask} onDone={() => setAsk(null)} /> : null;
  return { confirm, sheet };
}

function PinSheet({ ask, onDone }: { ask: Ask<any>; onDone: () => void }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [bio, setBio] = useState<string | null>(null);
  const tried = useRef(false);

  const submit = useCallback(
    async (p: string, fromBiometrics = false) => {
      setBusy(true);
      setError(null);
      try {
        const result = await ask.run(p);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onDone();
        ask.resolve(result);
      } catch (e) {
        const code = e instanceof ApiError ? e.code : undefined;
        if (code === 'pin_wrong' || code === 'pin_locked' || code === 'pin_required') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          // A saved PIN that's now wrong was changed elsewhere: stop offering it.
          if (fromBiometrics && code === 'pin_wrong') {
            await clearBiometricPin();
            setBio(null);
          }
          setError((e as Error).message);
          setLocked(code === 'pin_locked');
          setPin('');
        } else if (code === 'pin_not_set') {
          onDone();
          ask.resolve(undefined);
          router.push('/set-pin');
        } else {
          onDone();
          ask.reject(e);
        }
      } finally {
        setBusy(false);
      }
    },
    [ask, onDone],
  );

  const tryBiometrics = useCallback(async () => {
    const saved = await readBiometricPin();
    if (saved) void submit(saved, true);
  }, [submit]);

  // Offer Face ID straight away if they turned it on.
  useEffect(() => {
    void (async () => {
      if (!(await hasBiometricPin()) || !(await biometricsAvailable())) return;
      setBio(await biometricLabel());
      if (!tried.current) {
        tried.current = true;
        void tryBiometrics();
      }
    })();
  }, [tryBiometrics]);

  useEffect(() => {
    if (pin.length === PIN_LENGTH && !busy) void submit(pin);
  }, [pin, busy, submit]);

  const cancel = () => {
    if (busy) return;
    onDone();
    ask.resolve(undefined);
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={cancel}>
      <View style={{ flex: 1, backgroundColor: c.paper, paddingHorizontal: 22, paddingBottom: Math.max(insets.bottom, 16) + 8 }}>
        <SheetHeader title={ask.title} onClose={cancel} />
        <Txt v="title" style={{ marginTop: 28 }}>Enter your PIN</Txt>
        <Txt v="body" color={c.muted} style={{ marginTop: 6 }}>{ask.detail}</Txt>
        <View style={{ flex: 1 }} />
        <View style={{ minHeight: 44, justifyContent: 'center' }}>
          {busy ? (
            <ActivityIndicator color={c.muted} />
          ) : error ? (
            <Txt v="small" color={c.red} style={{ textAlign: 'center' }}>{error}</Txt>
          ) : bio ? (
            <Pressable onPress={tryBiometrics} hitSlop={10} style={{ alignSelf: 'center' }} accessibilityRole="button">
              <Txt v="body" color={c.green} style={{ fontWeight: '600' }}>Use {bio}</Txt>
            </Pressable>
          ) : null}
        </View>
        <PinPad value={pin} onChange={setPin} disabled={busy || locked} />
        <Pressable onPress={() => { onDone(); ask.resolve(undefined); router.push('/set-pin'); }} hitSlop={10} style={{ alignSelf: 'center', marginTop: 10 }}>
          <Txt v="small">Forgot your PIN? Reset it with your password</Txt>
        </Pressable>
      </View>
    </Modal>
  );
}
