'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader, cn, EmptyState, ErrorAlert, PageHeader } from '@/components/ui';
import { settingsApi } from '@/lib/api/endpoints';
import { useAuth, useFeatures } from '@/lib/auth';

function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50',
        checked ? 'border-brand-600 bg-brand-600' : 'border-zinc-300 bg-zinc-200',
      )}
    >
      <span className={cn('inline-block h-4 w-4 rounded-full bg-white transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  );
}

export default function SettingsPage() {
  const { can, refreshMe } = useAuth();
  const { gst } = useFeatures();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (enabled: boolean) => settingsApi.setGst(enabled),
    onSuccess: async () => {
      await refreshMe();
      // Prices and estimates resolve differently once tax applies
      qc.invalidateQueries();
    },
  });

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" />
      {!can('settings.manage') ? (
        <Card><EmptyState title="You do not have permission to change business settings." /></Card>
      ) : (
        <Card>
          <CardHeader title="Billing" />
          <div className="flex items-center justify-between gap-6 px-4 py-4">
            <div>
              <div className="text-[14px] font-medium text-zinc-900">GST on bills</div>
              <p className="mt-0.5 text-[13px] text-zinc-500">When off, bills have no tax. Existing bills are not changed.</p>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="w-7 text-right text-[13px] text-zinc-600">{(m.isPending ? m.variables : gst) ? 'On' : 'Off'}</span>
              <Switch label="GST on bills" checked={m.isPending ? !!m.variables : gst} disabled={m.isPending} onChange={(v) => m.mutate(v)} />
            </div>
          </div>
          {m.isError && <div className="px-4 pb-4"><ErrorAlert error={m.error} /></div>}
        </Card>
      )}
    </div>
  );
}
