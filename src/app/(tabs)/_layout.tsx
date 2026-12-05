import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePalette } from '@/ui/theme';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const labels: Record<string, string> = { index: 'Home', baskets: 'Baskets', activity: 'Activity', you: 'You' };

/** Words, not icons: four tabs read faster as text, and a dot marks where you are. */
function TabBar({ state, navigateToTab }: TabBarProps) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: c.paper, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.rule, paddingBottom: Math.max(insets.bottom, 12), paddingTop: 10 }}>
      {state.routes.map((route, i) => {
        const active = state.index === i;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) navigateToTab(route.key);
            }}
            style={{ flex: 1, alignItems: 'center', paddingVertical: 6 }}
          >
            <Text style={{ fontSize: 15, fontWeight: active ? '600' : '400', color: active ? c.ink : c.faint }}>{labels[route.name] ?? route.name}</Text>
            <View style={{ width: 4, height: 4, borderRadius: 2, marginTop: 5, backgroundColor: active ? c.green : 'transparent' }} />
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const c = usePalette();
  return (
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.paper } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="baskets" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="you" />
    </Tabs>
  );
}
