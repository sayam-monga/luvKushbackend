import { AppShell } from '@/components/app-shell';
import { RealtimeProvider } from '@/lib/realtime';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <RealtimeProvider>
      <AppShell>{children}</AppShell>
    </RealtimeProvider>
  );
}
