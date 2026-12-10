import { Platform, ScrollView, View } from 'react-native';
import { Banner, Button, card, ScreenTitle, T } from '../../components/ui';
import { useAlerts } from '../../lib/alerts';
import { API_URL } from '../../lib/api/client';
import { useAuth } from '../../lib/auth';
import { noticeFor } from '../../lib/push';
import { usePush } from '../../lib/push-context';
import { useRealtime } from '../../lib/realtime';
import { colors } from '../../lib/theme';

const ROLE_LABEL: Record<string, string> = { WAREHOUSE_WORKER: 'Warehouse worker', WAREHOUSE_MANAGER: 'Warehouse manager', BUSINESS_OWNER: 'Owner', ADMIN: 'Admin' };

function Row({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'warn' }) {
  return (
    <View style={{ paddingVertical: 12, gap: 2 }}>
      <T v="label" color={colors.muted}>{label}</T>
      <T weight="medium" color={tone === 'ok' ? colors.accent : tone === 'warn' ? colors.urgent : colors.text}>{value}</T>
    </View>
  );
}

export default function Account() {
  const { session, signOut } = useAuth();
  const { connected } = useRealtime();
  const { status, retry } = usePush();
  const { testAlert } = useAlerts();
  const notice = status ? noticeFor(status) : null;
  return (
    <View style={{ flex: 1 }}>
      <ScreenTitle title="Account" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={[card, { paddingHorizontal: 16 }]}>
          <Row label="Name" value={session?.user.name ?? ''} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label="Role" value={ROLE_LABEL[session?.role ?? ''] ?? session?.role ?? ''} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label="Business" value={session?.tenant.name ?? ''} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label="Server" value={API_URL} />
        </View>
        <View style={[card, { paddingHorizontal: 16 }]}>
          <Row label="Live alerts (app open)" value={connected ? 'Connected' : 'Not connected'} tone={connected ? 'ok' : 'warn'} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label="Closed-app alerts" value={status?.state === 'registered' ? 'Registered' : Platform.OS === 'web' ? 'Not available in browser' : 'Not registered'} tone={status?.state === 'registered' ? 'ok' : 'warn'} />
        </View>
        {notice ? <Banner tone="info" title={notice} /> : null}
        {status && status.state !== 'registered' && status.reason !== 'expo-go' && status.reason !== 'web' && status.reason !== 'no-project-id' ? <Button label="Try registering again" onPress={retry} /> : null}
        <Button label="Test alert sound" onPress={testAlert} />
        <Button label="Log out" variant="danger" onPress={() => { void signOut(); }} />
      </ScrollView>
    </View>
  );
}
