import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClipboardList, History, PackagePlus, UserRound } from 'lucide-react-native';
import { colors, fonts, hairline } from '../../lib/theme';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: colors.accent, tabBarInactiveTintColor: colors.muted,
      tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
      tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: hairline, height: 68 + insets.bottom, paddingTop: 6 },
      tabBarItemStyle: { paddingBottom: 4 },
      sceneStyle: { backgroundColor: colors.bg },
    }}>
      <Tabs.Screen name="index" options={{ title: 'Orders', tabBarIcon: ({ color }) => <ClipboardList size={26} color={color} /> }} />
      <Tabs.Screen name="stock" options={{ title: 'Add stock', tabBarIcon: ({ color }) => <PackagePlus size={26} color={color} /> }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: ({ color }) => <History size={26} color={color} /> }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: ({ color }) => <UserRound size={26} color={color} /> }} />
    </Tabs>
  );
}
