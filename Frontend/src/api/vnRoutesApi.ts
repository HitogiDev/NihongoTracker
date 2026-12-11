import api from './axiosConfig';
import type {
  ICreateVnEndingPayload,
  ICreateVnRoutePayload,
  IVnEndingsResponse,
  IVnRouteCreateResponse,
  IVnRoutesResponse,
  VnRouteType,
} from '../types';

export async function getVnEndingsFn(mediaId: string): Promise<IVnEndingsResponse> {
  const { data } = await api.get<IVnEndingsResponse>(`/vn-routes/media/${mediaId}/endings`);
  return data;
}

export async function getVnRoutesFn(mediaId: string): Promise<IVnRoutesResponse> {
  const { data } = await api.get<IVnRoutesResponse>(`/vn-routes/media/${mediaId}`);
  return data;
}

export async function createVnRouteFn(
  mediaId: string,
  payload: ICreateVnRoutePayload
): Promise<IVnRouteCreateResponse> {
  const { data } = await api.post<IVnRouteCreateResponse>(
    `/vn-routes/media/${mediaId}`,
    payload
  );
  return data;
}

export async function voteVnRouteFn(
  routeId: string,
  vote: 1 | -1,
  details?: { type: VnRouteType; spoiler: number }
): Promise<void> {
  await api.put(`/vn-routes/${routeId}/vote`, { vote, ...details });
}

export async function removeVnRouteVoteFn(routeId: string): Promise<void> {
  await api.delete(`/vn-routes/${routeId}/vote`);
}

export async function setVnRouteCompletionFn(
  routeId: string,
  completed: boolean
): Promise<void> {
  if (completed) await api.put(`/vn-routes/${routeId}/completion`);
  else await api.delete(`/vn-routes/${routeId}/completion`);
}

export async function deleteVnRouteFn(routeId: string): Promise<void> {
  await api.delete(`/vn-routes/${routeId}`);
}

export async function createVnEndingFn(
  mediaId: string,
  payload: ICreateVnEndingPayload
): Promise<IVnEndingsResponse & { endingId: string }> {
  const { data } = await api.post<IVnEndingsResponse & { endingId: string }>(
    `/vn-routes/media/${mediaId}/endings`,
    payload
  );
  return data;
}

export async function approveVnEndingFn(endingId: string): Promise<void> {
  await api.put(`/vn-routes/endings/${endingId}/approval`);
}

export async function deleteVnEndingFn(endingId: string): Promise<void> {
  await api.delete(`/vn-routes/endings/${endingId}`);
}
