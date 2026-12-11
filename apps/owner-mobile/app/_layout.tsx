import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, useFonts } from '@expo-google-fonts/inter';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, T } from '../components/ui';
import { ApiError } from '../lib/api/errors';
import { AuthProvider, useAuth } from '../lib/auth';
import { registerForPush } from '../lib/push';
import { RealtimeProvider } from '../lib/realtime';
import { colors, fonts } from '../lib/theme';

void SplashScreen.preventAutoHideAsync();

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000, // lists feel instant when moving between tabs, still fresh enough for a counter
        retry: (n, err) => !(err instanceof ApiError && err.isClientError) && n < 2, // never retry a rejected request
      },
    },
  });
}

function LockScreen() {
  const { unlock, signOut } = useAuth();
  useEffect(() => { void unlock(); }, [unlock]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
      <T v="title">WholesaleOS</T>
      <T color={colors.muted} align="center">Locked. Confirm it is you to continue.</T>
      <Button label="Unlock" variant="primary" onPress={() => { void unlock(); }} style={{ alignSelf: 'stretch' }} />
      <Button label="Sign out" variant="ghost" onPress={() => { void signOut(); }} />
    </View>
  );
}

function OfflineScreen() {
  const { retryBoot } = useAuth();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
      <T v="title">Cannot reach the server</T>
      <T color={colors.muted} align="center">Check your connection. You are still signed in.</T>
      <Button label="Try again" variant="primary" onPress={() => { void retryBoot(); }} style={{ alignSelf: 'stretch' }} />
    </View>
  );
}

function Gate() {
  const { ready, isAuthenticated, locked, offline } = useAuth();
  // Register this phone for push once signed in and unlocked (no-op on web, simulators and without an EAS project id)
  useEffect(() => { if (isAuthenticated && !locked) void registerForPush(); }, [isAuthenticated, locked]);
  useEffect(() => { if (ready) void SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  if (offline) return <OfflineScreen />;
  if (isAuthenticated && locked) return <LockScreen />;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.accent,
        headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17, color: colors.text },
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={!isAuthenticated}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="customers/new" options={{ title: 'New customer' }} />
        <Stack.Screen name="customers/[id]/index" options={{ title: 'Customer' }} />
        <Stack.Screen name="customers/[id]/edit" options={{ title: 'Edit customer' }} />
        <Stack.Screen name="invoices/new" options={{ title: 'New bill' }} />
        <Stack.Screen name="invoices/[id]/index" options={{ title: 'Bill' }} />
        <Stack.Screen name="invoices/[id]/edit" options={{ title: 'Edit draft bill' }} />
        <Stack.Screen name="payments/index" options={{ title: 'Payments' }} />
        <Stack.Screen name="payments/new" options={{ title: 'Record payment' }} />
        <Stack.Screen name="payments/cheques" options={{ title: 'Cheques in hand' }} />
        <Stack.Screen name="payments/[id]" options={{ title: 'Payment' }} />
        <Stack.Screen name="products/new" options={{ title: 'New product' }} />
        <Stack.Screen name="products/[id]" options={{ title: 'Product' }} />
        <Stack.Screen name="reports/outstanding" options={{ title: 'Outstanding' }} />
        <Stack.Screen name="orders/index" options={{ title: 'Orders' }} />
        <Stack.Screen name="orders/new" options={{ title: 'New order' }} />
        <Stack.Screen name="orders/[id]" options={{ title: 'Order' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="stickers/index" options={{ title: 'Stickers' }} />
        <Stack.Screen name="stickers/[code]" options={{ title: 'Sticker' }} />
        <Stack.Screen name="stickers/label" options={{ title: 'Label stock' }} />
        <Stack.Screen name="stickers/reconciliation" options={{ title: 'Reconciliation' }} />
        <Stack.Screen name="units" options={{ title: 'Units' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold });
  const [client] = useState(makeClient);

  // Tell TanStack Query when the app returns to the foreground so stale screens refresh
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    return () => sub.remove();
  }, []);

  if (!fontsLoaded) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <StatusBar style="dark" />
          <RealtimeProvider><Gate /></RealtimeProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
