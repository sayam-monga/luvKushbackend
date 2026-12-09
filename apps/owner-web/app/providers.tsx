'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { AuthProvider } from '@/lib/auth';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // 30s keeps lists snappy when hopping between pages while still picking up other users' changes
            staleTime: 30_000,
            refetchOnWindowFocus: true,
            // Retrying 4xx (validation, 404, 403) only delays the error; retry transient failures once
            retry: (count, err) => !(err instanceof ApiError && err.isClientError) && count < 1,
          },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
}
