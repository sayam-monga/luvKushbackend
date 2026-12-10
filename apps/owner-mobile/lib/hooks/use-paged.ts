import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import type { Paginated } from '@wholesaleos/contracts';

// 25 rows per request: about two screens of rows on a phone, small enough to load fast on mobile data
export const PAGE_SIZE = 25;

/** Infinite list over the API's page/pageSize pagination. */
export function usePaged<T>(key: unknown[], fetcher: (page: number, pageSize: number) => Promise<Paginated<T>>, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => fetcher(pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (all.length * PAGE_SIZE < last.total ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    enabled,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const total = q.data?.pages[0]?.total ?? 0;
  return { ...q, items, total, loadMore: () => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage(); } };
}
