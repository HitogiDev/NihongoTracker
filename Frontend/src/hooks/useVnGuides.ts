import { useEffect } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { getVnGuideFn, getVnGuidesFn } from '../api/vnGuidesApi';
import { getApiErrorMessage } from '../utils/apiError';
import {
  flushVnGuideProgress,
  resetVnGuideProgress,
  vnGuideQueryKey,
  vnGuidesQueryKey,
  withUnsavedSteps,
} from '../utils/vnGuideProgress';

/** Guides of one VN, without their steps. */
export function useVnGuideList(mediaId: string | undefined) {
  return useQuery({
    queryKey: vnGuidesQueryKey(mediaId),
    queryFn: () => getVnGuidesFn(mediaId as string),
    enabled: Boolean(mediaId),
    staleTime: 60_000,
    // The navigation bar reads this list on every VN page. The guide page shows the failure.
    meta: { silentError: true },
  });
}

/** One guide with the steps that the user checked. */
export function useVnGuide(guideId: string | undefined) {
  const query = useQuery({
    queryKey: vnGuideQueryKey(guideId),
    queryFn: async () => withUnsavedSteps(await getVnGuideFn(guideId as string)),
    enabled: Boolean(guideId),
    staleTime: 60_000,
    // A guide can have 0.5 MB, and the native API cache already keeps it for offline use.
    meta: { silentError: true, persist: false },
  });

  // Save at once when the user leaves the guide or the page.
  useEffect(() => {
    if (!guideId) return undefined;
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushVnGuideProgress(guideId, true);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushVnGuideProgress(guideId);
    };
  }, [guideId]);

  const reset = useMutation({
    mutationFn: () => resetVnGuideProgress(guideId as string),
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  return { query, reset };
}
