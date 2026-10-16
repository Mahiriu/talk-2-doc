import { QueryClient } from "@tanstack/react-query";

// The app-wide cache for server data (TanStack Query). A page the user has
// already opened shows its last data straight away, and refreshes it quietly
// in the background, instead of starting from "Loading…" every visit.
//
// Every query key that holds a user's own data starts with that user's id
// (see userKey below), and the whole cache is emptied on logout, so one
// account can never see another account's data — even in a shared browser.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Shown instantly on a return visit; refreshed if older than this.
      staleTime: 20_000,
      // Kept in memory this long after the page that used it is left.
      gcTime: 10 * 60_000,
      // Coming back to the tab refreshes what is on screen.
      refetchOnWindowFocus: true,
      // One quiet retry for a dropped connection; errors from the server
      // (already turned into sentences by the API handlers) are not retried.
      retry: (failureCount, error) => failureCount < 1 && /reach the server/i.test(error?.message || ""),
    },
  },
});

// How often pages showing data other people can change refresh it while the
// tab is visible (replaces hooks/useAutoRefresh on the converted pages).
export const AUTO_REFRESH_MS = 10_000;

// The first part of every per-user query key.
export const userKey = (user) => ["user", user?.id ?? "guest"];
