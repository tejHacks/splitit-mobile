import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic, useFonts } from '@expo-google-fonts/instrument-serif';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/lib/query';
import { AppLockProvider } from '@/lib/lock';
import { SessionProvider, useSession } from '@/lib/session';
import { usePalette } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();

export default function Root() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <AppLockProvider>
            <Navigation />
          </AppLockProvider>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function Navigation() {
  const c = usePalette();
  const scheme = useColorScheme();
  const { ready, user } = useSession();
  const [fonts] = useFonts({ InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic });

  useEffect(() => {
    if (ready && fonts) void SplashScreen.hideAsync();
  }, [ready, fonts]);
  if (!ready || !fonts) return null;

  const modal = { presentation: 'modal' as const, headerShown: false };
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerStyle: { backgroundColor: c.paper },
          headerTintColor: c.ink,
          headerTitle: '',
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: c.paper },
        }}
      >
        <Stack.Protected guard={!user}>
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="sign-up" />
        </Stack.Protected>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="basket/[id]" />
          <Stack.Screen name="new-basket" options={modal} />
          <Stack.Screen name="add-money" options={modal} />
          <Stack.Screen name="withdraw" options={modal} />
          <Stack.Screen name="join" options={modal} />
          <Stack.Screen name="wallet" options={{ headerShown: false }} />
          <Stack.Screen name="set-pin" options={modal} />
          <Stack.Screen name="security" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
