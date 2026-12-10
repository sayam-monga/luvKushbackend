import type { ReactNode } from 'react';
import { View } from 'react-native';
import { inventoryApi } from '../lib/api/endpoints';
import { dateTime, num, qty } from '../lib/format';
import { usePaged } from '../lib/hooks/use-paged';
import { OPERATION_LABELS } from '../lib/labels';
import { colors } from '../lib/theme';
import { PagedList } from './list';
import { Row, T } from './ui';

/** Recent-first stock movements, optionally for a single product. */
export function MovementsList({ productId, header }: { productId?: string; header?: ReactNode }) {
  const q = usePaged(['movements', productId], (page, pageSize) => inventoryApi.movements({ productId, page, pageSize }));
  return (
    <PagedList
      q={q}
      keyExtractor={(m) => m.id}
      header={header}
      empty={<View style={{ padding: 28, alignItems: 'center' }}><T color={colors.text2}>No stock movements yet.</T></View>}
      renderItem={(m) => (
        <Row
          title={OPERATION_LABELS[m.type] ?? m.type}
          subtitle={`${dateTime(m.createdAt)}${m.reason ? ` · ${m.reason}` : ''}`}
          right={<T weight="semibold" num color={num(m.quantity) < 0 ? colors.danger : colors.success}>{`${num(m.quantity) > 0 ? '+' : ''}${qty(m.quantity)}`}</T>}
          rightSub={<T v="caption" num color={colors.muted}>{`Balance ${qty(m.balanceAfter)}`}</T>}
        />
      )}
    />
  );
}
