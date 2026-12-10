'use client';

import type { OrderStatus } from '@wholesaleos/contracts';
import { Badge, type BadgeTone } from './ui';

const LABELS: Record<OrderStatus, string> = {
  PENDING: 'Pending',
  PICKING: 'Packing',
  READY: 'Ready',
  INVOICED: 'Billed',
  CANCELLED: 'Cancelled',
};
// Only "Ready" asks for the owner's attention (it is waiting to be billed); the rest stay neutral
const TONES: Record<OrderStatus, BadgeTone> = {
  PENDING: 'gray',
  PICKING: 'blue',
  READY: 'green',
  INVOICED: 'gray',
  CANCELLED: 'red',
};

export function orderStatusLabel(status: OrderStatus, picker?: string | null) {
  if (status === 'PICKING' && picker) return `Packing by ${picker.split(' ')[0]}`;
  return LABELS[status];
}

export function OrderStatusBadge({ status, picker }: { status: OrderStatus; picker?: string | null }) {
  return <Badge tone={TONES[status]}>{orderStatusLabel(status, picker)}</Badge>;
}

/** Plain-text urgent marker. Red text only, no fill, so it reads without shouting. */
export function UrgentTag() {
  return <Badge tone="red">Urgent</Badge>;
}

/** "3 of 7 packed" with a thin bar; counts lines that are packed or reported short. */
export function PackProgress({ picked, total }: { picked: number; total: number }) {
  const pct = total ? Math.round((picked / total) * 100) : 0;
  return (
    <div className="min-w-[7.5rem]">
      <div className="text-[12px] tabular-nums text-zinc-700">{picked} of {total} packed</div>
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-zinc-100" aria-hidden>
        <div className="h-full rounded-full bg-zinc-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Short relative age: "4 min", "2 h", "3 d". */
export function age(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}
