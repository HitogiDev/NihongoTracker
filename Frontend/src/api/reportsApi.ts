import api from './axiosConfig';
import type {
  ICreateMediaReportPayload,
  IReportListResponse,
  MediaChangeField,
  ReportStatus,
  ReportTargetType,
  UserReportReason,
} from '../types';

export async function createUserReportFn(
  username: string,
  payload: { reason: UserReportReason; details?: string }
): Promise<void> {
  await api.post(`/reports/users/${encodeURIComponent(username)}`, payload);
}

export async function createMediaReportFn(
  payload: ICreateMediaReportPayload
): Promise<void> {
  await api.post('/reports/media', payload);
}

export async function getReportsFn(params: {
  status: ReportStatus;
  targetType?: ReportTargetType;
  page: number;
}): Promise<IReportListResponse> {
  const { data } = await api.get<IReportListResponse>('/reports', { params });
  return data;
}

export async function reviewReportFn(
  id: string,
  payload: {
    action: 'resolve' | 'dismiss';
    reviewNote?: string;
    applyFields?: MediaChangeField[];
  }
): Promise<void> {
  await api.patch(`/reports/${id}/review`, payload);
}
