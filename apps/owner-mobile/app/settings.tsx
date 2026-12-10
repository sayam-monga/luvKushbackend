import { useMutation, useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { Card, EmptyState, ErrorBanner, Screen, T, Toggle } from '../components/ui';
import { settingsApi } from '../lib/api/endpoints';
import { useAuth, useFeatures } from '../lib/auth';
import { colors } from '../lib/theme';

export default function SettingsScreen() {
  const { can, refreshMe } = useAuth();
  const { gst } = useFeatures();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (enabled: boolean) => settingsApi.setGst(enabled),
    onSuccess: async () => {
      await refreshMe();
      // Prices and estimates resolve differently once tax applies
      void qc.invalidateQueries();
    },
  });
  const shown = m.isPending ? !!m.variables : gst;
  return (
    <Screen>
      {!can('settings.manage') ? (
        <Card><EmptyState title="You do not have permission to change business settings." /></Card>
      ) : (
        <>
          <Card padded>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <View style={{ flex: 1 }}>
                <T weight="medium">GST on bills</T>
                <T v="small" color={colors.muted} style={{ marginTop: 2 }}>When off, bills have no tax. Existing bills are not changed.</T>
              </View>
              <Toggle label="GST on bills" value={shown} disabled={m.isPending} onChange={(v) => m.mutate(v)} />
            </View>
          </Card>
          <View style={{ marginTop: 12 }}><ErrorBanner error={m.error} /></View>
        </>
      )}
    </Screen>
  );
}
