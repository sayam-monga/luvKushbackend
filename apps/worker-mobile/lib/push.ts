import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { devicesApi } from './api/endpoints';
import { sessionStore } from './api/session';

/** Must match CHANNEL_NEW_ORDER in apps/api notifications.service.ts */
export const CHANNEL_NEW_ORDERS = 'new-orders';

export const PUSH_UNAVAILABLE_NOTICE = 'Closed-app alerts need the installed app (development build). In-app alerts work now.';

export type PushStatus =
  | { state: 'registered'; token: string }
  | { state: 'unavailable'; reason: 'expo-go' | 'no-project-id' | 'simulator' | 'web' | 'denied' | 'error'; detail?: string };

export const isExpoGo = () => Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
export const easProjectId = (): string | undefined =>
  (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;

/**
 * Foreground behaviour: the in-app full-screen alert replaces the system banner, so the OS banner and
 * sound are suppressed while the app is open.
 */
export function configureForegroundHandler() {
  if (Platform.OS === 'web') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

/**
 * Android channel for new orders. Caveat: a channel's sound/importance is fixed once created and the user can
 * silence it in system settings; the app cannot override that. Bypass-DnD also needs the user's approval in
 * system settings ("Do Not Disturb access" / per-channel override).
 */
export async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_NEW_ORDERS, {
    name: 'New orders',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'new_order.wav',
    vibrationPattern: [0, 700, 300, 700, 300, 700],
    enableVibrate: true,
    bypassDnd: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM, contentType: Notifications.AndroidAudioContentType.SONIFICATION },
  });
}

/** Gets the Expo push token and registers it with the API. Never throws; returns why it could not. */
export async function registerForPush(): Promise<PushStatus> {
  if (Platform.OS === 'web') return { state: 'unavailable', reason: 'web' };
  // Remote push is not available inside Expo Go (SDK 53+ on Android; we treat it as unsupported on both)
  if (isExpoGo()) return { state: 'unavailable', reason: 'expo-go' };
  const projectId = easProjectId();
  if (!projectId) return { state: 'unavailable', reason: 'no-project-id' };
  if (!Device.isDevice) return { state: 'unavailable', reason: 'simulator' };
  try {
    await ensureAndroidChannel();
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) perm = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: true } });
    if (!perm.granted) return { state: 'unavailable', reason: 'denied' };
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await devicesApi.register(token, Platform.OS === 'ios' ? 'ios' : 'android');
    await sessionStore.setPushToken(token);
    return { state: 'registered', token };
  } catch (e) {
    return { state: 'unavailable', reason: 'error', detail: e instanceof Error ? e.message : String(e) };
  }
}

/** Called on logout BEFORE the session is cleared, so the phone stops alerting this user. */
export async function unregisterPush() {
  const token = await sessionStore.getPushToken();
  if (!token) return;
  try { await devicesApi.unregister(token); } catch { /* best effort: server also reassigns a token on next login */ }
  await sessionStore.clearPushToken();
}

export function noticeFor(s: PushStatus): string | null {
  if (s.state === 'registered') return null;
  switch (s.reason) {
    case 'denied': return 'Notifications are turned off for this app. Turn them on in system settings to get closed-app alerts.';
    case 'simulator': return 'Closed-app alerts need a real phone.';
    case 'error': return `Could not register for closed-app alerts${s.detail ? `: ${s.detail}` : '.'}`;
    default: return PUSH_UNAVAILABLE_NOTICE;
  }
}
