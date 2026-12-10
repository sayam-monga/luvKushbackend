import { Platform } from 'react-native';

/**
 * Value for the X-Client-Platform header. The server accepts web | owner-android |
 * worker-android | other. iOS has no dedicated value, so it sends "other"; "web" is
 * reserved for the Next.js app and never used here (react-native-web included).
 */
export function clientPlatform(): 'owner-android' | 'other' {
  return Platform.OS === 'android' ? 'owner-android' : 'other';
}
