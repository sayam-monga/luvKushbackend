import { useRouter } from 'expo-router';
import { BellRing, Globe, LogOut, StickyNote, Zap } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Switch, View } from 'react-native';
import { ReplaceStickerFlow } from '../components/replace-sticker';
import { Banner, Button, T, TopBar } from '../components/ui';
import { useAlerts } from '../lib/alerts';
import { API_URL } from '../lib/api/client';
import { useAuth } from '../lib/auth';
import { LANG_LABEL, LANGS } from '../lib/i18n';
import { noticeFor } from '../lib/push';
import { usePush } from '../lib/push-context';
import { useRealtime } from '../lib/realtime';
import { useLang, useQuickScan, useT } from '../lib/settings';
import { colors, hairline, radius } from '../lib/theme';

function Row({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'warn' }) {
  return (
    <View style={{ paddingVertical: 12, gap: 2 }}>
      <T v="small" weight="semibold" color={colors.muted}>{label}</T>
      <T weight="semibold" color={tone === 'ok' ? colors.ok : tone === 'warn' ? colors.urgent : colors.text}>{value}</T>
    </View>
  );
}

const box = { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: hairline, borderRadius: 16 } as const;

export default function Settings() {
  const router = useRouter();
  const t = useT();
  const [lang, setLang] = useLang();
  const { session, signOut } = useAuth();
  const { connected } = useRealtime();
  const { status, retry } = usePush();
  const { testAlert } = useAlerts();
  const notice = status ? noticeFor(status) : null;
  const [quick, setQuick] = useQuickScan();
  const [replacing, setReplacing] = useState(false);
  const pushOk = status?.state === 'registered';
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar title={t('settings.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={[box, { padding: 16, gap: 12 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Globe size={28} color={colors.text2} />
            <T v="h2" weight="bold">{t('settings.language')}</T>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {LANGS.map((l) => (
              <Pressable key={l} accessibilityRole="button" accessibilityState={{ selected: lang === l }} onPress={() => setLang(l)}
                style={{ flex: 1, minHeight: 72, borderRadius: radius, borderWidth: 3, borderColor: lang === l ? colors.accent : colors.border, backgroundColor: lang === l ? colors.accentSoft : colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                <T v="h2" weight="bold" color={lang === l ? colors.accent : colors.text}>{LANG_LABEL[l]}</T>
              </Pressable>
            ))}
          </View>
        </View>

        <Pressable accessibilityRole="switch" accessibilityState={{ checked: quick }} accessibilityLabel={t('settings.quick')} onPress={() => setQuick(!quick)}
          style={[box, { padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 88 }]}>
          <Zap size={30} color={quick ? colors.accent : colors.muted} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h2" weight="bold">{t('settings.quick')}</T>
            <T color={colors.muted}>{quick ? t('settings.quickOn') : t('settings.quickOff')}</T>
          </View>
          <Switch value={quick} onValueChange={setQuick} trackColor={{ false: colors.borderStrong, true: colors.accent }} thumbColor={colors.white} />
        </Pressable>

        <Button label={t('pack.damaged')} size="xl" icon={<StickyNote size={28} color={colors.text} />} onPress={() => setReplacing(true)} />
        <Button label={t('settings.testSound')} size="xl" icon={<BellRing size={28} color={colors.text} />} onPress={testAlert} />

        <View style={[box, { paddingHorizontal: 16 }]}>
          <Row label={t('settings.name')} value={session?.user.name ?? ''} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label={t('settings.business')} value={session?.tenant.name ?? ''} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label={t('settings.alerts')} value={connected && pushOk ? t('settings.connected') : connected ? `${t('settings.connected')} (app)` : t('settings.notConnected')} tone={connected ? 'ok' : 'warn'} />
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row label="Server" value={API_URL} />
        </View>
        {notice && !pushOk && Platform.OS !== 'web' ? <Banner tone="info" title={notice} /> : null}
        {status && status.state !== 'registered' && status.reason !== 'expo-go' && status.reason !== 'web' && status.reason !== 'no-project-id' ? <Button label={t('settings.retryPush')} onPress={retry} /> : null}
        <Button label={t('settings.logout')} variant="danger" size="xl" icon={<LogOut size={28} color={colors.white} />} onPress={() => { void signOut(); }} />
      </ScrollView>
      <ReplaceStickerFlow open={replacing} onClose={() => setReplacing(false)} />
    </View>
  );
}
