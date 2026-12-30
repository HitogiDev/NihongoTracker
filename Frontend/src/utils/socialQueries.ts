import type { QueryClient } from '@tanstack/react-query';

/** Query keys that hold activity reactions, comment counts, or posts. */
const SOCIAL_QUERY_KEYS = [
  'socialActivities',
  'mediaCommunity',
  'profileActivities',
  'profilePosts',
  'logs',
  'likes',
] as const;

export function invalidateSocialQueries(queryClient: QueryClient) {
  return Promise.all(
    SOCIAL_QUERY_KEYS.map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] })
    )
  );
}
