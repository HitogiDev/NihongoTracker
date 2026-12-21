import api from './axiosConfig';
import { queueOfflineMutation } from '../offline/offlineQueue';
import { overlayVnGuide } from '../offline/offlineViews';
import { isNativeApp } from '../utils/nativeRuntime';
import type {
  IVnGuide,
  IVnGuideListResponse,
  IVnGuideProgressChange,
} from '../types';

export async function getVnGuidesFn(mediaId: string): Promise<IVnGuideListResponse> {
  const { data } = await api.get<IVnGuideListResponse>(`/vn-guides/media/${mediaId}`);
  return data;
}

export async function getVnGuideFn(guideId: string): Promise<IVnGuide> {
  const { data } = await api.get<IVnGuide>(`/vn-guides/${guideId}`);
  return overlayVnGuide(data);
}

/** Return the saved steps, or null when the change waits in the offline queue. */
export async function saveVnGuideProgressFn(
  guideId: string,
  change: IVnGuideProgressChange,
  pageIsClosing = false
): Promise<string[] | null> {
  if (isNativeApp()) {
    const result = await queueOfflineMutation<{ checked: string[] } | null>(
      'vnGuideProgress',
      { guideId, ...change },
      () => null
    );
    return result?.checked ?? null;
  }
  const { data } = await api.patch<{ checked: string[] }>(
    `/vn-guides/${guideId}/progress`,
    change,
    // The browser cancels normal requests when the page closes.
    pageIsClosing ? { adapter: 'fetch', fetchOptions: { keepalive: true } } : undefined
  );
  return data.checked;
}

export async function resetVnGuideProgressFn(guideId: string): Promise<void> {
  if (isNativeApp()) {
    await queueOfflineMutation('vnGuideProgress', { guideId, reset: true }, () => null);
    return;
  }
  await api.delete(`/vn-guides/${guideId}/progress`);
}
