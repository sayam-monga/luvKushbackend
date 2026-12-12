import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AlertModal } from '../components/alert-modal';
import { Button, Centered, T } from '../components/ui';
import { ApiError } from '../lib/api/errors';
import { AlertsProvider } from '../lib/alerts';
import { AuthProvider, useAuth } from '../lib/auth';
import { PushProvider } from '../lib/push-context';
import { RealtimeProvider } from '../lib/realtime';
import { useT } from '../lib/settings';
import { colors, fonts } from '../lib/theme';
import { WifiOff } from 'lucide-react-native';

void SplashScreen.preventAutoHideAsync();

function Gate() {
  const { ready, isAuthenticated, offline, retryBoot } = useAuth();
  const t = useT();
  useEffect(() => { if (ready) void SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  if (offline) {
    return (
      <Centered>
        <WifiOff size={96} color={colors.danger} />
        <T v="title" align="center">{t('misc.noServer')}</T>
        <T v="h2" weight="regular" color={colors.muted} align="center">{t('misc.noServerBody')}</T>
        <Button label={t('misc.retry')} variant="primary" size="xl" onPress={() => { void retryBoot(); }} style={{ alignSelf: 'stretch' }} />
      </Centered>
    );
  }
  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: colors.bg }, headerShadowVisible: false, headerTintColor: colors.accent,
      headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 18, color: colors.text }, headerBackButtonDisplayMode: 'minimal',
      contentStyle: { backgroundColor: colors.bg },
    }}>
      <Stack.Protected guard={!isAuthenticated}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="orders" options={{ headerShown: false }} />
        <Stack.Screen name="receive" options={{ headerShown: false }} />
        <Stack.Screen name="history" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ headerShown: false }} />
        <Stack.Screen name="order/[id]" options={{ title: '' }} />
        <Stack.Screen name="pack/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="pack/done" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 10_000, retry: (n, err) => !(err instanceof ApiError && err.isClientError) && n < 2 } },
  }));
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    return () => sub.remove();
  }, []);
  if (!loaded) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <RealtimeProvider>
            <PushProvider>
              <AlertsProvider>
                <StatusBar style="dark" />
                <Gate />
                <AlertModal />
              </AlertsProvider>
            </PushProvider>
          </RealtimeProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
