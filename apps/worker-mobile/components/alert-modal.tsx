import { useRouter } from 'expo-router';
import { useScreenAwake } from '../lib/awake';
import { useState } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { useAlerts } from '../lib/alerts';
import { ApiError, errorMessage } from '../lib/api/client';
import { ordersApi } from '../lib/api/endpoints';
import { feedback } from '../lib/sound';
import { colors } from '../lib/theme';
import { shortNumber } from '../lib/format';
import { useT } from '../lib/settings';
import { BellRing, Package } from 'lucide-react-native';
import { Button, T } from './ui';

function AlertBody() {
  const { current, waiting, dismiss } = useAlerts();
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useScreenAwake('new-order-alert'); // the screen stays on until the alert is answered
  if (!current) return null;
  const urgent = current.urgent;
  const bg = urgent ? '#92400E' : colors.accent;
  const isTest = current.orderId.startsWith('test-');

  const start = async () => {
    setBusy(true); setError(null);
    feedback.stopAll();
    try {
      if (!isTest) qc.setQueryData(['orders', 'detail', current.orderId], await ordersApi.start(current.orderId));
      dismiss(current.orderId);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      if (!isTest) router.push(`/pack/${current.orderId}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ORDER_BEING_PACKED') { dismiss(current.orderId); router.push(`/order/${current.orderId}`); }
      else { setError(errorMessage(e)); feedback.startAlarm(); }
    } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 16) + 8, paddingHorizontal: 24, justifyContent: 'space-between' }}>
      <View style={{ gap: 12 }}>
        {urgent ? (
          <View style={{ backgroundColor: colors.urgentStrong, borderRadius: 10, paddingVertical: 12, alignItems: 'center' }}>
            <T v="h2" weight="bold" color={colors.white}>{t('orders.urgent')}</T>
          </View>
        ) : null}
        {waiting > 0 ? <T v="h2" weight="semibold" color={colors.white}>{t('alert.more', { n: waiting })}</T> : null}
      </View>
      <View style={{ gap: 14 }}>
        <BellRing size={96} color={colors.white} strokeWidth={2} />
        <T v="display" weight="bold" color={colors.white} style={{ fontSize: 48, lineHeight: 56 }}>{t('alert.new')}</T>
        <T weight="bold" color={colors.white} style={{ fontSize: 72, lineHeight: 80 }}>{shortNumber(current.number)}</T>
        {current.customerName ? <T v="h2" weight="medium" color={colors.white}>{current.customerName}</T> : null}
        {current.itemCount > 0 ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Package size={28} color={colors.white} /><T v="h2" weight="semibold" color={colors.white}>{current.itemCount === 1 ? t('orders.item') : t('orders.items', { n: current.itemCount })}</T></View> : null}
        {error ? <View style={{ backgroundColor: colors.danger, borderRadius: 10, padding: 12 }}><T weight="bold" color={colors.white}>{error}</T></View> : null}
      </View>
      <View style={{ gap: 12 }}>
        <Button label={t('alert.start')} variant="inverse" size="xl" loading={busy} onPress={() => { void start(); }} />
        <Button label={t('alert.later')} variant="onDark" size="xl" onPress={() => { feedback.stopAll(); dismiss(current.orderId); }} />
      </View>
    </View>
  );
}

/** Full-screen alert above whatever screen is showing (also above the scanner). */
export function AlertModal() {
  const { current } = useAlerts();
  return (
    <Modal visible={!!current} animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={() => undefined}>
      {current ? <AlertBody /> : null}
    </Modal>
  );
}
