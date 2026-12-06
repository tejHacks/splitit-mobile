import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { queryClient } from './query';
import { api, setOnUnauthorized, setToken } from './api';
import type { User } from './types';

const KEY = 'splitit.session';
const storeOpts = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

interface SessionValue {
  ready: boolean;
  user: User | null;
  signIn: (token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  /** After the server changes the user (e.g. a PIN was set). */
  setUser: (u: User) => void;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  /** Forget the session on this phone only (the server already said it's dead). */
  const forget = useCallback(async () => {
    setToken(null);
    setUser(null);
    queryClient.clear();
    await SecureStore.deleteItemAsync(KEY);
  }, []);

  const signOut = useCallback(async () => {
    // End the session on the server too, so a copied token stops working.
    // Best effort: if we're offline, the local sign-out still happens.
    await api.logout().catch(() => {});
    await forget();
  }, [forget]);

  const signIn = useCallback(async (token: string, u: User) => {
    setToken(token);
    await SecureStore.setItemAsync(KEY, token, storeOpts);
    setUser(u);
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => void forget());
    (async () => {
      const saved = await SecureStore.getItemAsync(KEY);
      if (saved) {
        setToken(saved);
        try {
          setUser(await api.me());
        } catch {
          setToken(null); // offline or expired: show sign-in
        }
      }
      setReady(true);
    })();
  }, [forget]);

  const value = useMemo(() => ({ ready, user, signIn, signOut, setUser }), [ready, user, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}
