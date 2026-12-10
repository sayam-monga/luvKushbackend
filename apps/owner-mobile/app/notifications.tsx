import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { PagedList } from '../components/list';
import { Button, Row, T } from '../components/ui';
import { notificationsApi } from '../lib/api/endpoints';
import { dateTime } from '../lib/format';
import { usePaged } from '../lib/hooks/use-paged';
import { colors } from '../lib/theme';

export default function NotificationsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const q = usePaged(['notifications', 'list'], (page, pageSize) => notificationsApi.list({ page, pageSize }));
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => notificationsApi.list({ pageSize: 1 }) }).data?.unread ?? 0;
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({ mutationFn: notificationsApi.readAll, onSuccess: refresh });
  const readOne = useMutation({ mutationFn: notificationsApi.read, onSuccess: refresh });
  return (
    <PagedList
      q={q}
      keyExtractor={(n) => n.id}
      header={unread > 0 ? <View style={{ paddingVertical: 12 }}><Button label={`Mark all ${unread} as read`} loading={readAll.isPending} onPress={() => readAll.mutate()} /></View> : <View style={{ height: 12 }} />}
      empty={<View style={{ padding: 28 }}><T color={colors.text2} align="center">No notifications yet. New and ready orders show up here.</T></View>}
      renderItem={(n) => (
        <Row
          title={<T weight={n.readAt ? 'regular' : 'semibold'} color={n.readAt ? colors.text2 : colors.text}>{n.title}</T>}
          subtitle={<><T v="small" color={colors.text2} numberOfLines={2}>{n.body}</T><T v="caption" color={colors.muted}>{dateTime(n.createdAt)}</T></>}
          chevron={!!n.data?.orderId}
          onPress={() => { if (!n.readAt) readOne.mutate(n.id); if (n.data?.orderId) router.push(`/orders/${n.data.orderId}`); }}
        />
      )}
    />
  );
}
