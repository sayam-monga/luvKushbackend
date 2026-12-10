import { zodResolver } from '@hookform/resolvers/zod';
import type { TenantChoice } from '@wholesaleos/contracts';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Platform, View } from 'react-native';
import { z } from 'zod';
import { Button, Card, ErrorBanner, Field, Input, Row, Screen, T } from '../components/ui';
import { authApi } from '../lib/api/endpoints';
import { useAuth } from '../lib/auth';
import { colors } from '../lib/theme';

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email').email('That does not look like an email address'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [choices, setChoices] = useState<TenantChoice[] | null>(null);
  const { control, handleSubmit, getValues, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const login = useMutation({
    mutationFn: (v: Values & { tenantId?: string }) =>
      authApi.login({ email: v.email.toLowerCase(), password: v.password, tenantId: v.tenantId, deviceName: `Owner app (${Platform.OS})` }),
    onSuccess: async (res) => {
      if (res.status === 'tenant_selection_required') setChoices(res.tenants);
      else await signIn(res);
    },
  });

  return (
    <Screen
      footer={choices ? undefined : (
        <Button label="Sign in" variant="primary" loading={login.isPending} onPress={handleSubmit((v) => login.mutate(v))} />
      )}
    >
      <View style={{ paddingTop: 72, paddingBottom: 32 }}>
        <T v="largeTitle">WholesaleOS</T>
        <T color={colors.muted} style={{ marginTop: 4 }}>{choices ? 'Choose a business to continue.' : 'Sign in to your business.'}</T>
      </View>

      {choices ? (
        <>
          <Card>
            {choices.map((c, i) => (
              <Row
                key={c.tenantId}
                title={c.name}
                subtitle={c.role.replace(/_/g, ' ').toLowerCase()}
                chevron
                last={i === choices.length - 1}
                onPress={() => login.mutate({ ...getValues(), tenantId: c.tenantId })}
              />
            ))}
          </Card>
          <View style={{ marginTop: 12 }}><ErrorBanner error={login.error} /></View>
          <Button label="Use a different account" variant="ghost" onPress={() => setChoices(null)} style={{ marginTop: 8 }} />
        </>
      ) : (
        <>
          <Field label="Email" error={errors.email?.message}>
            <Controller control={control} name="email" render={({ field }) => (
              <Input
                value={field.value} onChangeText={field.onChange} onBlur={field.onBlur}
                autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="email"
                invalid={!!errors.email} accessibilityLabel="Email" placeholder="you@business.com"
              />
            )} />
          </Field>
          <Field label="Password" error={errors.password?.message}>
            <Controller control={control} name="password" render={({ field }) => (
              <Input
                value={field.value} onChangeText={field.onChange} onBlur={field.onBlur}
                secureTextEntry textContentType="password" autoComplete="current-password" autoCapitalize="none"
                invalid={!!errors.password} accessibilityLabel="Password" returnKeyType="go"
                onSubmitEditing={() => { void handleSubmit((v) => login.mutate(v))(); }}
              />
            )} />
          </Field>
          <ErrorBanner error={login.error} />
        </>
      )}
    </Screen>
  );
}
