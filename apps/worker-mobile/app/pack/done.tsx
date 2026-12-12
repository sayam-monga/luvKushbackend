import { useLocalSearchParams, useRouter } from 'expo-router';
import { CircleCheckBig } from 'lucide-react-native';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, T } from '../../components/ui';
import { useT } from '../../lib/settings';
import { colors } from '../../lib/theme';

/** Whole screen green with a big tick: the order is packed and the owner has been told. */
export default function Done() {
  const { number } = useLocalSearchParams<{ number?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const t = useT();
  return (
    <View style={{ flex: 1, backgroundColor: colors.ok, padding: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, justifyContent: 'space-between' }}>
      <View />
      <View style={{ alignItems: 'center', gap: 16 }}>
        <CircleCheckBig size={160} color={colors.white} strokeWidth={2} />
        <T v="display" weight="bold" color={colors.white} align="center">{t('done.title')}</T>
        {number ? <T v="title" weight="semibold" color={colors.white}>{number}</T> : null}
      </View>
      <View style={{ gap: 12 }}>
        <Button label={t('done.next')} variant="inverse" size="xl" onPress={() => router.replace('/orders')} />
        <Button label={t('pack.back')} variant="onDark" size="xl" onPress={() => router.replace('/')} />
      </View>
    </View>
  );
}
