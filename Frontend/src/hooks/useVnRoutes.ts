import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import {
  approveVnEndingFn,
  createVnEndingFn,
  createVnRouteFn,
  deleteVnEndingFn,
  deleteVnRouteFn,
  getVnEndingsFn,
  getVnRoutesFn,
  removeVnRouteVoteFn,
  setVnRouteCompletionFn,
  voteVnRouteFn,
} from '../api/vnRoutesApi';
import { getApiErrorMessage } from '../utils/apiError';
import type {
  ICreateVnEndingPayload,
  ICreateVnRoutePayload,
  IVnRoute,
  VnRouteType,
} from '../types';

export const VN_ROUTE_TYPES: VnRouteType[] = ['common', 'main', 'true', 'side', 'bonus', 'other'];
export const VN_SPOILER_LEVELS = [0, 1, 2] as const;

export const VN_ROUTE_BADGE: Record<VnRouteType, string> = {
  common: 'badge badge-neutral badge-sm',
  main: 'badge badge-primary badge-sm',
  true: 'badge badge-secondary badge-sm',
  side: 'badge badge-accent badge-sm',
  bonus: 'badge badge-info badge-sm',
  other: 'badge badge-ghost badge-sm',
};

/** Characters and community routes of one VN, with the route actions. */
export function useVnRoutes(mediaId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['vnRoutes', mediaId];

  const query = useQuery({
    queryKey,
    queryFn: () => getVnRoutesFn(mediaId as string),
    enabled: Boolean(mediaId),
    staleTime: 60_000,
  });

  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const create = useMutation({
    mutationFn: (payload: ICreateVnRoutePayload) =>
      createVnRouteFn(mediaId as string, payload),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result),
    onError,
  });

  const vote = useMutation({
    mutationFn: ({
      route,
      value,
      details,
    }: {
      route: IVnRoute;
      value: 1 | -1 | null;
      details?: { type: VnRouteType; spoiler: number };
    }) =>
      value === null
        ? removeVnRouteVoteFn(route._id)
        : voteVnRouteFn(route._id, value, details),
    onSuccess: refresh,
    onError,
  });

  const toggleCompletion = useMutation({
    mutationFn: (route: IVnRoute) =>
      setVnRouteCompletionFn(route._id, !route.completedByMe),
    onSuccess: refresh,
    onError,
  });

  const remove = useMutation({
    mutationFn: (route: IVnRoute) => deleteVnRouteFn(route._id),
    onSuccess: refresh,
    onError,
  });

  return { query, create, vote, toggleCompletion, remove };
}

export type VnRouteActions = ReturnType<typeof useVnRoutes>;

/** Endings of one VN, grouped by character, with the proposal and moderation actions. */
export function useVnEndings(mediaId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['vnEndings', mediaId];

  const query = useQuery({
    queryKey,
    queryFn: () => getVnEndingsFn(mediaId as string),
    enabled: Boolean(mediaId),
    staleTime: 5 * 60_000,
  });

  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const create = useMutation({
    mutationFn: (payload: ICreateVnEndingPayload) =>
      createVnEndingFn(mediaId as string, payload),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result),
    onError,
  });

  const approve = useMutation({
    mutationFn: (endingId: string) => approveVnEndingFn(endingId),
    onSuccess: refresh,
    onError,
  });

  const remove = useMutation({
    mutationFn: (endingId: string) => deleteVnEndingFn(endingId),
    onSuccess: refresh,
    onError,
  });

  return { query, create, approve, remove };
}

export type VnEndingActions = ReturnType<typeof useVnEndings>;
