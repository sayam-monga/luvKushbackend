import { Platform } from 'react-native';

/** X-Client-Platform: worker-android on Android, "other" on iOS (no iOS value exists; "web" is reserved for the Next.js app). */
export function clientPlatform(): 'worker-android' | 'other' {
  return Platform.OS === 'android' ? 'worker-android' : 'other';
}
