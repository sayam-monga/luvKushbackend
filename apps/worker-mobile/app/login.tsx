import type { TenantChoice } from '@wholesaleos/contracts';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Banner, Button, card, Input, T } from '../components/ui';
import { errorMessage } from '../lib/api/client';
import { authApi } from '../lib/api/endpoints';
import { useAuth } from '../lib/auth';
import { useT } from '../lib/settings';
import { colors } from '../lib/theme';
import { PackageOpen } from 'lucide-react-native';

export default function Login() {
  const { signIn } = useAuth();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tenants, setTenants] = useState<TenantChoice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (tenantId?: string) => {
    setBusy(true); setError(null);
    try {
      const r = await authApi.login(email.trim(), password, tenantId);
      if (r.status === 'tenant_selection_required') setTenants(r.tenants);
      else await signIn(r);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, gap: 20 }}>
        <View style={{ gap: 6 }}>
          <View style={{ width: 88, height: 88, borderRadius: 24, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
            <PackageOpen size={52} color={colors.white} />
          </View>
          <T v="title" weight="bold">{t('login.title')}</T>
        </View>
        {tenants ? (
          <View style={{ gap: 10 }}>
            <T v="h2" weight="bold">{t('login.choose')}</T>
            {tenants.map((t) => (
              <Pressable key={t.tenantId} accessibilityRole="button" onPress={() => { void submit(t.tenantId); }} style={({ pressed }) => [card, { padding: 16, minHeight: 64, justifyContent: 'center', backgroundColor: pressed ? colors.pressed : colors.surface }]}>
                <T weight="semibold">{t.name}</T>
                <T v="small" color={colors.muted}>{t.role}</T>
              </Pressable>
            ))}
            <Button label={t('pack.back')} variant="ghost" onPress={() => setTenants(null)} />
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Input label={t('login.email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="email" />
            <Input label={t('login.password')} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" autoComplete="password" onSubmitEditing={() => { void submit(); }} />
            {error ? <Banner tone="error" title={error} /> : null}
            <Button label={t('login.signIn')} variant="primary" size="xl" loading={busy} disabled={!email.trim() || !password} onPress={() => { void submit(); }} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
