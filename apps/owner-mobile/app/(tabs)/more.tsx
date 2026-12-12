import Constants from 'expo-constants';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { notificationsApi } from '../../lib/api/endpoints';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, Badge, Banner, Button, Card, IconBubble, Row, Screen, SectionTitle, T, Toggle } from '../../components/ui';
import { API_URL } from '../../lib/api/client';
import { useAuth } from '../../lib/auth';
import { colors } from '../../lib/theme';
import { Bell, Banknote, ClipboardList, FileBarChart, Landmark, Ruler, Settings as SettingsIcon } from 'lucide-react-native';

const ic = (Icon: typeof Bell, color: string, bg: string) => <IconBubble bg={bg}><Icon size={20} color={color} /></IconBubble>;

export default function MoreScreen() {
  const router = useRouter();
  const { session, can, signOut, biometricEnabled, setBiometricEnabled } = useAuth();
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => notificationsApi.list({ pageSize: 1 }) }).data?.unread ?? 0;
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  return (
    <Screen title="More">
      <Card padded style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={session?.user.name ?? '?'} size={52} />
        <View style={{ flex: 1 }}>
        <T v="h2">{session?.user.name}</T>
        <T v="small" color={colors.muted}>{session?.user.email}</T>
        <T v="small" color={colors.muted} style={{ marginTop: 2 }}>{`${session?.tenant.name} · ${session?.role.replace(/_/g, ' ').toLowerCase()}`}</T>
        </View>
      </Card>

      <SectionTitle>Orders</SectionTitle>
      <Card>
        {can('order.read') && <Row leading={ic(ClipboardList, colors.info, colors.infoBg)} title="Orders" chevron onPress={() => router.push('/orders')} />}
        <Row leading={ic(Bell, colors.text2, colors.subtle)} title="Notifications" chevron last onPress={() => router.push('/notifications')} right={unread > 0 ? <Badge tone="red">{String(unread)}</Badge> : undefined} />
      </Card>

      <SectionTitle>Money</SectionTitle>
      <Card>
        {can('payment.read') && <Row leading={ic(Banknote, colors.success, colors.successSoft)} title="Payments" chevron onPress={() => router.push('/payments')} />}
        {can('payment.read') && <Row leading={ic(Landmark, colors.warn, colors.warnSoft)} title="Cheques in hand" chevron onPress={() => router.push('/payments/cheques')} />}
        {can('report.read') && <Row leading={ic(FileBarChart, colors.danger, colors.dangerSoft)} title="Outstanding report" chevron last onPress={() => router.push('/reports/outstanding')} />}
      </Card>

      <SectionTitle>Business</SectionTitle>
      <Card>
        <Row leading={ic(Ruler, colors.text2, colors.subtle)} title="Units" chevron onPress={() => router.push('/units')} />
        <Row leading={ic(SettingsIcon, colors.text2, colors.subtle)} title="Settings" chevron last onPress={() => router.push('/settings')} />
      </Card>

      <SectionTitle>Security</SectionTitle>
      <Card>
        <Row
          title="Biometric unlock"
          subtitle="Ask for Face ID or fingerprint on opening, and after 1 minute in the background."
          right={<Toggle label="Biometric unlock" value={biometricEnabled} onChange={async (on) => { setBioMsg(null); const r = await setBiometricEnabled(on); if (!r.ok) setBioMsg(r.message ?? null); }} />}
          last
        />
      </Card>
      {bioMsg ? <View style={{ marginTop: 10 }}><Banner tone="amber">{bioMsg}</Banner></View> : null}

      <View style={{ marginTop: 24 }}>
        <Button label="Sign out" variant="danger" loading={signingOut} onPress={async () => { setSigningOut(true); try { await signOut(); } finally { setSigningOut(false); } }} />
      </View>
      <T v="caption" color={colors.faint} align="center" style={{ marginTop: 16 }}>{`WholesaleOS ${Constants.expoConfig?.version ?? ''} · ${API_URL}`}</T>
    </Screen>
  );
}
