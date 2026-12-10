import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { View } from 'react-native';
import { Button, Centered, T } from '../../components/ui';
import { colors } from '../../lib/theme';

export default function Done() {
  const { number } = useLocalSearchParams<{ number?: string }>();
  const router = useRouter();
  return (
    <Centered>
      <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}><Check size={52} color={colors.white} strokeWidth={3} /></View>
      <T v="title" align="center">Order ready for dispatch</T>
      {number ? <T v="h2" weight="regular" color={colors.muted}>{number}</T> : null}
      <Button label="Back to orders" variant="primary" size="xl" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch', marginTop: 16 }} />
    </Centered>
  );
}
