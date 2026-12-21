import { QueryClient, QueryCache } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { getApiErrorMessage, isPrivateProfileError } from './utils/apiError';
import { isNativeApp } from './utils/nativeRuntime';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: {
      /** Skip the global error toast. The component shows the failure itself. */
      silentError?: boolean;
      /** Set to false to keep the result out of the saved native cache. */
      persist?: boolean;
    };
  }
}

const queryClient = new QueryClient({
  defaultOptions: isNativeApp()
    ? {
        // gcTime must cover the persisted cache lifetime, or restored screens are discarded.
        // A tab switch remounts its screen. Fresh data within 30 seconds skips the refetch and the extra render.
        queries: {
          networkMode: 'always',
          retry: 0,
          gcTime: 24 * 60 * 60 * 1000,
          staleTime: 30 * 1000,
        },
        mutations: { networkMode: 'always' },
      }
    : undefined,
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.meta?.silentError || isPrivateProfileError(error)) return;
      // `installToastDefaults` shows one toast when several queries fail for the same reason.
      toast.error(getApiErrorMessage(error));
    },
  }),
});

export default queryClient;
