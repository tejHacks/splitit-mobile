import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Txt } from '@/ui/kit';
import { serif, usePalette } from '@/ui/theme';
import { useSession } from './session';

const KEY = 'splitit.applock';
/** Away this long and SplitIt asks for your face again. Quick app switches don't. */
const RELOCK_AFTER_MS = 60_000;

interface LockValue {
  enabled: boolean;
  /** Turning it on or off asks for the face first, so nobody else can switch it off. */
  setEnabled: (on: boolean) => Promise<boolean>;
}

const Ctx = createContext<LockValue | null>(null);

async function authenticate(promptMessage: string) {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: 'Cancel' });
  return r.success;
}

/**
 * Two layers over the whole app:
 *  - a plain cover whenever SplitIt isn't in front, so the app switcher
 *    snapshot never shows your balance or baskets;
 *  - with App lock on, a lock screen on launch and after a minute away,
 *    cleared by Face ID / Touch ID (or the phone's passcode).
 */
export function AppLockProvider({ children }: { children: ReactNode }) {
  const { user, signOut } = useSession();
  const [enabled, setEnabledState] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState(false);
  const [covered, setCovered] = useState(false);
  const leftAt = useRef<number | null>(null);

  // iOS blurs SplitIt in the app switcher natively, which also covers open sheets.
  useEffect(() => {
    if (Platform.OS === 'ios') void ScreenCapture.enableAppSwitcherProtectionAsync(0.9).catch(() => {});
  }, []);

  useEffect(() => {
    void SecureStore.getItemAsync(KEY).then((v) => {
      const on = v === '1';
      setEnabledState(on);
      setLocked(on); // cold start: locked until they prove it's them
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setCovered(false);
        if (enabled && leftAt.current !== null && Date.now() - leftAt.current >= RELOCK_AFTER_MS) {
          // Sheets (withdraw, PIN…) sit above everything, so close them before locking.
          if (router.canDismiss()) router.dismissAll();
          setLocked(true);
        }
        leftAt.current = null;
      } else {
        setCovered(true);
        if (state === 'background' && leftAt.current === null) leftAt.current = Date.now();
      }
    });
    return () => sub.remove();
  }, [enabled]);

  const setEnabled = useCallback(async (on: boolean) => {
    if (!(await authenticate(on ? 'Turn on App lock' : 'Turn off App lock'))) return false;
    await SecureStore.setItemAsync(KEY, on ? '1' : '0');
    setEnabledState(on);
    return true;
  }, []);

  const value = useMemo(() => ({ enabled, setEnabled }), [enabled, setEnabled]);
  const showLock = loaded && !!user && enabled && locked;

  return (
    <Ctx.Provider value={value}>
      {children}
      {showLock ? (
        <LockScreen onUnlock={() => setLocked(false)} onSignOut={() => { setLocked(false); void signOut(); }} />
      ) : (covered || !loaded) && user ? (
        <Cover />
      ) : null}
    </Ctx.Provider>
  );
}

export function useAppLock() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppLock outside AppLockProvider');
  return v;
}

function Cover() {
  const c = usePalette();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.paper, alignItems: 'center', justifyContent: 'center' }]}>
      <Txt v="body" style={{ fontFamily: serif, fontSize: 40, lineHeight: 46 }}>SplitIt</Txt>
    </View>
  );
}

function LockScreen({ onUnlock, onSignOut }: { onUnlock: () => void; onSignOut: () => void }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const asking = useRef(false);

  const unlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      if (await authenticate('Unlock SplitIt')) onUnlock();
      else setFailed(true);
    } finally {
      asking.current = false;
    }
  }, [onUnlock]);

  // Ask straight away, and again when they come back from another app. Not after
  // the Face ID prompt itself closes (that's inactive → active), or a cancel would loop.
  useEffect(() => {
    if (AppState.currentState === 'active') void unlock();
    let prev = AppState.currentState;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && prev === 'background') void unlock();
      prev = s;
    });
    return () => sub.remove();
  }, [unlock]);

  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: c.paper, paddingHorizontal: 22, paddingTop: insets.top + 80, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
      accessibilityViewIsModal
    >
      <Txt v="label">Locked</Txt>
      <Txt v="body" style={{ fontFamily: serif, fontSize: 52, lineHeight: 58, marginTop: 6 }}>SplitIt</Txt>
      <Txt v="body" color={c.muted} style={{ marginTop: 10, maxWidth: 300 }}>
        {failed ? 'That didn’t work. Try again, or use your phone’s passcode.' : 'Unlock to see your wallet and baskets.'}
      </Txt>
      <View style={{ flex: 1 }} />
      <Button title="Unlock" onPress={unlock} />
      <Button title="Sign out instead" kind="plain" onPress={onSignOut} style={{ marginTop: 8 }} />
    </View>
  );
}
