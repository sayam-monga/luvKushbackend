import type { OrderStatus } from '@wholesaleos/contracts';
import { View } from 'react-native';
import { Badge, type Tone } from './ui';

const TONE: Record<OrderStatus, Tone> = { PENDING: 'amber', PICKING: 'accent', READY: 'green', INVOICED: 'gray', CANCELLED: 'red' };
export const ORDER_LABEL: Record<OrderStatus, string> = { PENDING: 'Waiting', PICKING: 'Being packed', READY: 'Ready', INVOICED: 'Billed', CANCELLED: 'Cancelled' };

export function OrderStatusBadge({ status, urgent }: { status: OrderStatus; urgent?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      <Badge tone={TONE[status] ?? 'gray'}>{ORDER_LABEL[status] ?? status}</Badge>
      {urgent ? <Badge tone="red">Urgent</Badge> : null}
    </View>
  );
}
