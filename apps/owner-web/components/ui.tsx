'use client';

import { ChevronLeft, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';
import { errorMessage } from '@/lib/api/client';
import { money } from '@/lib/format';

export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ───────────── Buttons ─────────────

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
const variants: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white border-brand-600 hover:bg-brand-700 hover:border-brand-700',
  secondary: 'bg-white text-zinc-800 border-zinc-300 hover:bg-zinc-50 hover:border-zinc-400',
  ghost: 'bg-transparent text-zinc-600 border-transparent hover:bg-zinc-100 hover:text-zinc-900',
  danger: 'bg-white text-red-700 border-zinc-300 hover:bg-red-50 hover:border-red-300',
  // Kept as an alias: secondary actions never get their own colour
  success: 'bg-white text-zinc-800 border-zinc-300 hover:bg-zinc-50 hover:border-zinc-400',
};
const sizes = { sm: 'h-7 px-2.5 text-[12px]', md: 'h-9 px-3.5 text-[13px]' };

export function buttonClass(variant: Variant = 'secondary', size: 'sm' | 'md' = 'md', extra?: string) {
  return cn(
    'inline-flex items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap transition-colors',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
    'disabled:opacity-50 disabled:pointer-events-none',
    variants[variant],
    sizes[size],
    extra,
  );
}

export function Button({
  variant = 'secondary', size = 'md', loading, className, children, disabled, type = 'button', ...rest
}: React.ComponentProps<'button'> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean }) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({
  href, variant = 'secondary', size = 'md', className, children,
}: { href: string; variant?: Variant; size?: 'sm' | 'md'; className?: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)}>
      {children}
    </Link>
  );
}

// ───────────── Form controls ─────────────

const control =
  'block w-full rounded-md border border-zinc-300 bg-white px-2.5 text-[14px] text-zinc-900 placeholder:text-zinc-400 ' +
  'transition-colors focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15 ' +
  'disabled:bg-zinc-50 disabled:text-zinc-500 aria-[invalid=true]:border-red-600';

export function Input({ className, ...rest }: React.ComponentProps<'input'>) {
  return <input className={cn(control, 'h-9', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: React.ComponentProps<'select'>) {
  return (
    <select className={cn(control, 'h-9 pr-8', className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: React.ComponentProps<'textarea'>) {
  return <textarea className={cn(control, 'py-2', className)} rows={3} {...rest} />;
}

export function Field({
  label, error, hint, children, className, required, htmlFor,
}: {
  label: string; error?: string; hint?: string; children: React.ReactNode; className?: string; required?: boolean; htmlFor?: string;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-zinc-700">
        {label}
        {required && <span className="ml-0.5 text-zinc-400">*</span>}
      </label>
      {children}
      {error ? <p className="text-[12px] text-red-700">{error}</p> : hint ? <p className="text-[12px] text-zinc-500">{hint}</p> : null}
    </div>
  );
}

// ───────────── Layout ─────────────

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('rounded-lg border border-zinc-200 bg-white', className)}>{children}</div>;
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={cn('text-[12px] font-medium uppercase tracking-wide text-zinc-500', className)}>{children}</h2>;
}

export function CardHeader({ title, actions, className }: { title: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2', className)}>
      <SectionLabel>{title}</SectionLabel>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({
  title, subtitle, actions, back,
}: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="no-print mb-5 border-b border-zinc-200 pb-4">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-0.5 text-[13px] text-zinc-500 hover:text-zinc-900">
          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-[20px] font-semibold leading-7 tracking-[-0.01em] text-zinc-900">{title}</h1>
          {subtitle && <div className="mt-0.5 text-[13px] text-zinc-500">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

// ───────────── Feedback ─────────────

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('animate-spin', className ?? 'h-4 w-4')} strokeWidth={2} aria-hidden />;
}

export function Loading({ label = 'Loading', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-2 py-14 text-[13px] text-zinc-500', className)} role="status">
      <Spinner className="h-4 w-4 text-zinc-400" /> {label}
    </div>
  );
}

/** One short sentence and at most one action. */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-4 py-14 text-center">
      <p className="text-[13px] text-zinc-500">{title}{body ? ` ${body}` : ''}</p>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-4 py-12 text-center', className)} role="alert">
      <p className="text-[13px] text-red-700">{errorMessage(error)}</p>
      {onRetry && <Button size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

type Tone = 'error' | 'warning' | 'info' | 'success';
const alertTones: Record<Tone, string> = {
  error: 'border-red-200 bg-red-50 text-red-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
  info: 'border-zinc-200 bg-zinc-50 text-zinc-700',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
};

export function Alert({ tone = 'info', title, children, className }: { tone?: Tone; title?: string; children?: React.ReactNode; className?: string }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-md border px-3 py-2.5 text-[13px]', alertTones[tone], className)}>
      {title && <div className="font-medium">{title}</div>}
      {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
    </div>
  );
}

export function ErrorAlert({ error, className }: { error: unknown; className?: string }) {
  if (!error) return null;
  return <Alert tone="error" className={className}>{errorMessage(error)}</Alert>;
}

const badgeTones = {
  gray: 'border-zinc-200 text-zinc-600',
  blue: 'border-zinc-300 text-zinc-800',
  green: 'border-emerald-200 text-emerald-700',
  amber: 'border-amber-200 text-amber-800',
  red: 'border-red-200 text-red-700',
};
export type BadgeTone = keyof typeof badgeTones;

export function Badge({ tone = 'gray', children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return (
    <span className={cn('inline-flex h-5 items-center rounded border bg-white px-1.5 text-[11px] font-medium leading-none whitespace-nowrap', badgeTones[tone])}>
      {children}
    </span>
  );
}

// ───────────── Money ─────────────

/** Formatted rupee amount. `signTone` colours advances (negative balances) green. */
export function Money({ value, className, signTone }: { value: string | null | undefined; className?: string; signTone?: boolean }) {
  const neg = !!value && value.trim().startsWith('-') && Number(value) !== 0;
  return <span className={cn('tabular-nums whitespace-nowrap', signTone && neg && 'text-emerald-700', className)}>{money(value)}</span>;
}

// ───────────── Table ─────────────

export const table = {
  wrap: 'overflow-x-auto',
  table: 'min-w-full text-[13px]',
  thead: 'sticky top-0 z-[1] border-b border-zinc-200 bg-white text-left text-[12px] font-medium text-zinc-500',
  th: 'h-9 px-3 font-medium whitespace-nowrap',
  thNum: 'h-9 px-3 font-medium text-right whitespace-nowrap',
  tr: 'h-10 border-b border-zinc-100 last:border-0',
  trLink: 'h-10 border-b border-zinc-100 last:border-0 hover:bg-zinc-50 cursor-pointer',
  td: 'px-3 py-2 align-middle',
  tdNum: 'px-3 py-2 align-middle num',
};

export function Pagination({
  page, pageSize, total, onPage,
}: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) {
    return <div className="border-t border-zinc-100 px-3 py-2.5 text-[12px] text-zinc-500">{total} {total === 1 ? 'record' : 'records'}</div>;
  }
  return (
    <div className="flex items-center justify-between border-t border-zinc-200 px-3 py-2 text-[12px] text-zinc-500">
      <span className="tabular-nums">{(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of {total}</span>
      <div className="flex gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

// ───────────── Dialog ─────────────

export function Dialog({
  open, onClose, title, children, footer, width = 'max-w-lg',
}: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; width?: string }) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    // Focus the first field so keyboard users can type immediately
    const first = panelRef.current?.querySelector<HTMLElement>('input:not([type=radio]), select, textarea');
    (first ?? panelRef.current?.querySelector<HTMLElement>('input, button'))?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    // stopPropagation: React events bubble through the component tree, so a dialog opened
    // from a clickable table row would otherwise trigger the row's navigation
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-zinc-900/30 p-4 pt-[6vh]"
      onMouseDown={onClose}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn('w-full rounded-lg border border-zinc-200 bg-white shadow-pop', width)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h2 id={titleId} className="text-[15px] font-semibold text-zinc-900">{title}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Close">
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 rounded-b-lg border-t border-zinc-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ───────────── Tabs ─────────────

export function Tabs<T extends string>({
  tabs, value, onChange,
}: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="no-print mb-4 flex gap-5 overflow-x-auto border-b border-zinc-200" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            '-mb-px flex h-9 items-center gap-1.5 whitespace-nowrap border-b-2 text-[13px] font-medium transition-colors',
            value === t.value ? 'border-zinc-900 text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800',
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className="text-[12px] tabular-nums text-zinc-400">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ───────────── Stat tile ─────────────

export function Stat({
  label, value, sub, tone, href,
}: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'default' | 'warning' | 'danger'; href?: string }) {
  const body = (
    <div className={cn('h-full rounded-lg border border-zinc-200 bg-white px-4 py-3.5', href && 'transition-colors hover:border-zinc-300')}>
      <div className="text-[12px] font-medium text-zinc-500">{label}</div>
      <div className={cn('mt-1.5 text-[24px] font-semibold leading-8 tracking-[-0.01em] tabular-nums', tone === 'danger' ? 'text-red-700' : tone === 'warning' ? 'text-amber-800' : 'text-zinc-900')}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[12px] text-zinc-500">{sub}</div>}
    </div>
  );
  return href ? <Link href={href} className="block focus-visible:outline-2 focus-visible:outline-brand-600 rounded-lg">{body}</Link> : body;
}
