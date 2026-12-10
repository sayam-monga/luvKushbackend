import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** Haptics only on confirm actions (saved, posted, recorded); never on plain taps. */
export const haptic = {
  success() { if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); },
  warning() { if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); },
};
