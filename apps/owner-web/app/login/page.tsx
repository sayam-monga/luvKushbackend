'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { loginRequest, type TenantChoice } from '@wholesaleos/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, ErrorAlert, Field, Input } from '@/components/ui';
import { authApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';

const formSchema = loginRequest.pick({ email: true, password: true });
type FormValues = z.input<typeof formSchema>;

function safeNext(next: string | null) {
  // Only same-origin paths, never protocol-relative or absolute URLs (open redirect)
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { signIn, isAuthenticated, ready } = useAuth();
  const [error, setError] = useState<unknown>(null);
  const [tenants, setTenants] = useState<TenantChoice[] | null>(null);
  const [creds, setCreds] = useState<FormValues | null>(null);
  const [busyTenant, setBusyTenant] = useState<string | null>(null);
  const next = safeNext(params.get('next'));

  const { register, handleSubmit, formState } = useForm<FormValues>({ resolver: zodResolver(formSchema) });

  useEffect(() => {
    if (ready && isAuthenticated) router.replace(next);
  }, [ready, isAuthenticated, router, next]);

  const doLogin = async (values: FormValues, tenantId?: string) => {
    setError(null);
    try {
      const res = await authApi.login({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        tenantId,
        deviceName: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : undefined,
      });
      if (res.status === 'tenant_selection_required') {
        setCreds(values);
        setTenants(res.tenants);
        return;
      }
      signIn(res);
      router.replace(next);
    } catch (e) {
      setError(e);
    }
  };

  return (
    <div className="flex min-h-screen items-start justify-center px-4 pt-[18vh]">
      <div className="w-full max-w-[360px]">
        <div className="mb-5">
          <div className="text-[14px] font-semibold tracking-[-0.01em] text-zinc-900">WholesaleOS</div>
          <h1 className="mt-4 text-[20px] font-semibold text-zinc-900">Sign in</h1>
          <p className="text-[13px] text-zinc-500">Use the email and password for your business account.</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5">
          {tenants ? (
            <div className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold">Choose a business</h2>
                <p className="text-xs text-zinc-500">Your account has access to more than one business.</p>
              </div>
              <ErrorAlert error={error} />
              <ul className="space-y-2">
                {tenants.map((t) => (
                  <li key={t.tenantId}>
                    <button
                      type="button"
                      disabled={!!busyTenant}
                      onClick={async () => {
                        setBusyTenant(t.tenantId);
                        await doLogin(creds!, t.tenantId);
                        setBusyTenant(null);
                      }}
                      className="flex w-full items-center justify-between rounded-md border border-zinc-200 px-3 py-2.5 text-left hover:border-zinc-400 hover:bg-zinc-50 disabled:opacity-60"
                    >
                      <span>
                        <span className="block font-medium">{t.name}</span>
                        <span className="block text-xs text-zinc-500">{t.role.replace(/_/g, ' ').toLowerCase()}</span>
                      </span>
                      <span className="text-[12px] text-zinc-500">{busyTenant === t.tenantId ? 'Signing in…' : 'Open'}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <Button variant="ghost" size="sm" onClick={() => { setTenants(null); setError(null); }}>
                Use a different account
              </Button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit((v) => doLogin(v))} noValidate>
              <ErrorAlert error={error} />
              <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
                <Input id="email" type="email" autoComplete="username" autoFocus {...register('email')} aria-invalid={!!formState.errors.email} />
              </Field>
              <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
                <Input id="password" type="password" autoComplete="current-password" {...register('password')} aria-invalid={!!formState.errors.password} />
              </Field>
              <Button type="submit" variant="primary" className="w-full" loading={formState.isSubmitting}>
                Sign in
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
