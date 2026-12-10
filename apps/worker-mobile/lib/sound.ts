import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform, Vibration } from 'react-native';

/**
 * Sound and haptic feedback. Honest limits (also in the README):
 * - In-app alarm plays through the media channel; on iOS `playsInSilentMode` lets it sound with the
 *   ringer switch off, but it can never override the hardware volume.
 * - Closed-app alerts are the OS notification sound (see push.ts), not this player.
 */
const SOURCES = {
  alarm: require('../assets/sounds/new_order.wav'),
  ok: require('../assets/sounds/beep_ok.wav'),
  err: require('../assets/sounds/beep_err.wav'),
};

const players: Partial<Record<keyof typeof SOURCES, AudioPlayer>> = {};
let modeSet = false;

async function ensureMode() {
  if (modeSet) return;
  modeSet = true;
  try { await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'duckOthers' }); } catch { /* audio mode is best effort */ }
}

function player(k: keyof typeof SOURCES): AudioPlayer {
  if (!players[k]) players[k] = createAudioPlayer(SOURCES[k]);
  return players[k]!;
}

async function play(k: keyof typeof SOURCES, loop = false, volume = 1) {
  try {
    await ensureMode();
    const p = player(k);
    p.loop = loop; p.volume = volume;
    await p.seekTo(0);
    p.play();
  } catch { /* a failed beep must never break scanning */ }
}

const haptic = (fn: () => Promise<void>) => { if (Platform.OS !== 'web') void fn().catch(() => undefined); };

export const feedback = {
  /** Good scan: short high beep + light success haptic. */
  success() { void play('ok'); haptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)); },
  /** Bad scan: harsh low double buzz + error haptic + long vibration. */
  error() {
    void play('err');
    haptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
    if (Platform.OS !== 'web') Vibration.vibrate([0, 250, 100, 250]);
  },
  /** Order cancelled mid-packing: the loudest thing the app does besides the new-order alarm. */
  alarmBurst() { void play('err', true); Vibration.vibrate([0, 500, 200], true); setTimeout(() => feedback.stopAll(), 4000); },
  startAlarm() {
    void play('alarm', true);
    // Android repeats the pattern; iOS ignores repeat, so the haptic engine is also pulsed below
    if (Platform.OS !== 'web') Vibration.vibrate([0, 700, 400], true);
    startPulse();
  },
  stopAll() {
    for (const p of Object.values(players)) { try { p?.pause(); } catch { /* already stopped */ } }
    if (Platform.OS !== 'web') Vibration.cancel();
    stopPulse();
  },
};

let pulse: ReturnType<typeof setInterval> | null = null;
function startPulse() {
  if (pulse || Platform.OS !== 'ios') return;
  pulse = setInterval(() => haptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)), 1100);
}
function stopPulse() { if (pulse) { clearInterval(pulse); pulse = null; } }
