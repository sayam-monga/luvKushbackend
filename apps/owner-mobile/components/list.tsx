import type { ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, type ListRenderItem } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../lib/theme';
import { Card, ErrorState, Loading } from './ui';

/**
 * Pull-to-refresh, endless-scroll list inside one bordered card, with loading, error and
 * empty states. Rows draw their own bottom hairline (Row `last` handles the final one).
 */
export function PagedList<T>({
  q, renderItem, keyExtractor, empty, header, bottomPadding = true,
}: {
  q: { items: T[]; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown; loadMore: () => void; isFetchingNextPage: boolean; isRefetching: boolean };
  renderItem: (item: T, index: number, last: boolean) => ReactNode;
  keyExtractor: (item: T) => string;
  empty: ReactNode;
  header?: ReactNode;
  bottomPadding?: boolean;
}) {
  const insets = useSafeAreaInsets();
  // Full-bleed rows on white with hairlines, like a native grouped list
  const render: ListRenderItem<T> = ({ item, index }) => (
    <View style={{ backgroundColor: colors.surface, borderTopWidth: index === 0 ? 1 : 0, borderTopColor: colors.border }}>
      {renderItem(item, index, false)}
    </View>
  );
  return (
    <FlatList
      style={{ flex: 1 }}
      data={q.items}
      keyExtractor={keyExtractor}
      renderItem={render}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onEndReached={q.loadMore}
      onEndReachedThreshold={0.4}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => { void q.refetch(); }} tintColor={colors.accent} colors={[colors.accent]} />}
      ListHeaderComponent={header ? <View style={{ paddingHorizontal: 16 }}>{header}</View> : undefined}
      ListEmptyComponent={
        <View style={{ paddingHorizontal: 16 }}>
          <Card>{q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : empty}</Card>
        </View>
      }
      ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={colors.accent} style={{ padding: 16 }} /> : undefined}
      contentContainerStyle={{ paddingBottom: bottomPadding ? insets.bottom + 24 : 0 }}
    />
  );
}

