import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { CircleCheckBig, Globe, PackageOpen, Settings, Truck, Wifi, WifiOff } from 'lucide-react-native';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BigTile, T } from '../components/ui';
import { ordersApi } from '../lib/api/endpoints';
import { useAuth } from '../lib/auth';
import { LANG_LABEL } from '../lib/i18n';
import { useRealtime } from '../lib/realtime';
import { useLang, useT } from '../lib/settings';
import { colors } from '../lib/theme';

/**
 * Home: two giant buttons, nothing else to learn. Pack (teal, box) shows how many orders wait;
 * Receive (blue, truck) books new goods. Smaller round buttons below for finished work, settings and language.
 */
export default function Home() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const t = useT();
  const [lang, setLang] = useLang();
  const { session } = useAuth();
  const { connected } = useRealtime();
  const q = useQuery({ queryKey: ['orders', 'queue'], queryFn: ordersApi.queue, refetchInterval: 60_000 });
  const waiting = q.data?.items.length ?? 0;
  const urgent = q.data?.items.some((o) => o.isUrgent) ?? false;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ flexGrow: 1, padding: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <View style={{ flex: 1 }}>
          <T v="h2" weight="bold" numberOfLines={1}>{t('home.hello', { name: session?.user.name.split(' ')[0] ?? '' })}</T>
        </View>
        <View accessibilityLabel={connected ? t('home.live') : t('home.offline')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: 20, backgroundColor: connected ? colors.okSoft : colors.dangerSoft }}>
          {connected ? <Wifi size={20} color={colors.ok} /> : <WifiOff size={20} color={colors.danger} />}
          <T v="small" weight="bold" color={connected ? colors.ok : colors.danger}>{connected ? t('home.live') : t('home.offline')}</T>
        </View>
      </View>

      <BigTile
        label={t('home.pack')}
        sub={waiting ? t('home.waiting', { n: waiting }) : t('home.noneWaiting')}
        badge={waiting || undefined}
        icon={<PackageOpen size={72} color={colors.white} strokeWidth={2} />}
        color={urgent ? colors.urgentStrong : colors.accent} pressedColor={urgent ? colors.urgent : colors.accentPressed}
        onPress={() => router.push('/orders')}
      />
      <BigTile
        label={t('home.receive')}
        icon={<Truck size={72} color={colors.white} strokeWidth={2} />}
        color={colors.receive} pressedColor={colors.receivePressed}
        onPress={() => router.push('/receive')}
      />

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <RoundButton label={t('home.history')} onPress={() => router.push('/history')} icon={<CircleCheckBig size={30} color={colors.ok} />} />
        <RoundButton label={LANG_LABEL[lang === 'hi' ? 'en' : 'hi']} onPress={() => setLang(lang === 'hi' ? 'en' : 'hi')} icon={<Globe size={30} color={colors.text2} />} />
        <RoundButton label={t('home.settings')} onPress={() => router.push('/settings')} icon={<Settings size={30} color={colors.text2} />} />
      </View>
    </ScrollView>
  );
}

function RoundButton({ label, icon, onPress }: { label: string; icon: React.ReactNode; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 96, borderRadius: 18, backgroundColor: pressed ? colors.pressed : colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8 })}>
      {icon}
      <T v="small" weight="semibold" align="center" numberOfLines={2}>{label}</T>
    </Pressable>
  );
}
