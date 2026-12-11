import { useQuery } from '@tanstack/react-query';
import { getUserCosmeticsFn } from '../api/trackerApi';
import type { IUserCosmetics } from '../types';

const BATCH_DELAY_MS = 20;
const MAX_BATCH = 100;
const RESERVED_NAMES = new Set(['deleted']);

type Waiter = {
  resolve: (value: IUserCosmetics | null) => void;
  reject: (error: unknown) => void;
};

const pending = new Map<string, Waiter[]>();
let timer: ReturnType<typeof setTimeout> | undefined;

async function flush() {
  timer = undefined;
  const batch = new Map(pending);
  pending.clear();
  const names = [...batch.keys()];

  for (let start = 0; start < names.length; start += MAX_BATCH) {
    const chunk = names.slice(start, start + MAX_BATCH);
    try {
      const users = await getUserCosmeticsFn(chunk);
      const byName = new Map(
        users.map((user) => [user.username.toLowerCase(), user])
      );
      for (const name of chunk) {
        const value = byName.get(name) ?? null;
        batch.get(name)?.forEach((waiter) => waiter.resolve(value));
      }
    } catch (error) {
      for (const name of chunk) {
        batch.get(name)?.forEach((waiter) => waiter.reject(error));
      }
    }
  }
}

/** Queue a lookup. Lookups in the same short window share one request. */
function loadUserCosmetics(key: string): Promise<IUserCosmetics | null> {
  return new Promise((resolve, reject) => {
    const waiters = pending.get(key) ?? [];
    waiters.push({ resolve, reject });
    pending.set(key, waiters);
    timer ??= setTimeout(() => void flush(), BATCH_DELAY_MS);
  });
}

export function userCosmeticsQueryKey(username: string) {
  return ['userCosmetics', username.toLowerCase()] as const;
}

/**
 * Avatar frame and supporter badge of a user.
 * Use it where a list carries only the username and avatar.
 */
export function useUserCosmetics(
  username: string | null | undefined,
  enabled = true
): IUserCosmetics | null | undefined {
  const key = username?.trim().toLowerCase() ?? '';
  const { data } = useQuery({
    queryKey: userCosmeticsQueryKey(key),
    queryFn: () => loadUserCosmetics(key),
    enabled: enabled && key.length > 0 && !RESERVED_NAMES.has(key),
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });
  return data;
}
