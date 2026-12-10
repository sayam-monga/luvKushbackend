import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { devicesApi } from './api/endpoints';

let registeredToken: string | null = null;

// Show alerts while the app is open too; the in-app toast covers the rest
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

/**
 * Asks for permission, gets the Expo push token and registers it with POST /devices.
 * Returns a short reason when it cannot (simulator, permission denied, no EAS project id,
 * Expo Go on Android). Never throws: push is an extra, not a requirement.
 */
export async function registerForPush(): Promise<{ ok: boolean; reason?: string }> {
  try {
    if (Platform.OS === 'web') return { ok: false, reason: 'Push is only available on phones.' };
    if (!Device.isDevice) return { ok: false, reason: 'Push needs a real device.' };
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: 'General', importance: Notifications.AndroidImportance.DEFAULT });
      await Notifications.setNotificationChannelAsync('new-order', { name: 'New orders', importance: Notifications.AndroidImportance.HIGH });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return { ok: false, reason: 'Notifications are turned off for this app.' };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return { ok: false, reason: 'No EAS project id yet (run eas init). Push needs it.' };
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await devicesApi.register(data, Platform.OS === 'ios' ? 'ios' : 'android');
    registeredToken = data;
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'Could not register for push.' };
  }
}

/** Called before sign-out so this phone stops alerting the previous user. */
export async function unregisterPush(): Promise<void> {
  if (!registeredToken) return;
  try { await devicesApi.unregister(registeredToken); } catch { /* signing out matters more */ }
  registeredToken = null;
}
