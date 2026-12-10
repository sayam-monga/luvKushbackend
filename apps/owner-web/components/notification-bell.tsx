'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { notificationsApi, type AppNotification } from '@/lib/api/endpoints';
import { age } from './order-status';
import { cn, Spinner } from './ui';

// Enough to cover a day of order alerts; older ones are history, not action items
const LIST_SIZE = 20;
// Fallback poll in case the socket is down (e.g. a proxy that blocks websockets)
const POLL_MS = 60_000;

export function NotificationBell({ align = 'left' }: { align?: 'left' | 'right' }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.list({ pageSize: LIST_SIZE }),
    refetchInterval: POLL_MS,
  });
  const unread = q.data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const readOne = useMutation({ mutationFn: (id: string) => notificationsApi.read(id), onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const readAll = useMutation({ mutationFn: () => notificationsApi.readAll(), onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });

  const openItem = (n: AppNotification) => {
    if (!n.readAt) readOne.mutate(n.id);
    setOpen(false);
    if (n.data?.orderId) router.push(`/orders/${n.data.orderId}`);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-900 px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className={cn('absolute top-full z-50 mt-1 w-[340px] rounded-lg border border-zinc-200 bg-white shadow-pop', align === 'left' ? 'left-0' : 'right-0')}
        >
          <div className="flex h-10 items-center justify-between border-b border-zinc-200 px-3">
            <span className="text-[13px] font-medium text-zinc-900">Notifications</span>
            {unread > 0 && (
              <button type="button" onClick={() => readAll.mutate()} className="text-[12px] text-zinc-500 hover:text-zinc-900" disabled={readAll.isPending}>
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {q.isLoading ? (
              <div className="flex justify-center py-8"><Spinner className="h-4 w-4 text-zinc-400" /></div>
            ) : q.isError ? (
              <p className="px-3 py-6 text-center text-[13px] text-red-700">Could not load notifications.</p>
            ) : !q.data!.items.length ? (
              <p className="px-3 py-8 text-center text-[13px] text-zinc-500">No notifications yet.</p>
            ) : (
              <ul>
                {q.data!.items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className="flex w-full gap-2.5 border-b border-zinc-100 px-3 py-2.5 text-left last:border-0 hover:bg-zinc-50"
                    >
                      <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-600')} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn('text-[13px]', n.readAt ? 'text-zinc-700' : 'font-medium text-zinc-900')}>{n.title}</span>
                          <span className="shrink-0 text-[11px] text-zinc-400">{age(n.createdAt)}</span>
                        </span>
                        <span className="block text-[12px] leading-snug text-zinc-500">{n.body}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
