import { Injectable, Logger } from '@nestjs/common';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Android notification channel the app creates with a loud sound */
  channelId?: string;
  sound?: 'default' | null;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
// Expo accepts up to 100 messages per request
const EXPO_BATCH_SIZE = 100;

/**
 * Sends push notifications through Expo's push service (works for iOS and Android
 * builds without separate APNs/FCM plumbing in this codebase). Delivery is best
 * effort: a failure is logged and never fails the business transaction.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  /** Captured instead of sent when running tests, so tests can assert on alerts. */
  readonly sentInTest: PushMessage[] = [];

  async send(messages: PushMessage[]) {
    if (!messages.length) return;
    if (process.env.NODE_ENV === 'test') { this.sentInTest.push(...messages); return; }
    for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
      const batch = messages.slice(i, i + EXPO_BATCH_SIZE).map((m) => ({
        ...m,
        // High priority wakes a sleeping phone; time-sensitive breaks through Focus modes on iOS
        priority: 'high', sound: m.sound === undefined ? 'default' : m.sound, interruptionLevel: 'time-sensitive',
      }));
      try {
        const res = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) this.logger.warn(`Expo push responded ${res.status}`);
      } catch (e) {
        this.logger.warn(`Expo push failed: ${e instanceof Error ? e.message : e}`);
      }
    }
  }
}
