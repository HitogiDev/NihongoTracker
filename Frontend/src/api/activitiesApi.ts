import api from './axiosConfig';
import {
  ActivityReactionType,
  IActivityComment,
  ISocialActivity,
} from '../types';

export type ActivityFeedScope = 'following' | 'global' | 'clubs' | 'user';

export async function getActivityFeedFn(params: {
  scope: ActivityFeedScope;
  before?: string;
  limit?: number;
  clubId?: string;
  username?: string;
  /** Comma-separated activity types, for example `post`. */
  types?: string;
  /** Comma-separated activity types to leave out. */
  excludeTypes?: string;
}): Promise<{
  activities: ISocialActivity[];
  nextCursor: string | null;
  /** User feeds only: the pinned post, sent with the first page. */
  pinned?: ISocialActivity | null;
}> {
  const { data } = await api.get('/activities', { params });
  return data;
}

export async function getActivityFn(
  activityId: string
): Promise<{ activity: ISocialActivity }> {
  const { data } = await api.get(`/activities/${activityId}`);
  return data;
}

/** Pin an own activity to the top of the profile. A new pin replaces the previous one. */
export async function pinActivityFn(activityId: string): Promise<void> {
  await api.put(`/activities/${activityId}/pin`);
}

export async function unpinActivityFn(): Promise<void> {
  await api.delete('/activities/pin');
}

/** Return the feed activity of a log, and create it when the log has none. */
export async function ensureLogActivityFn(
  logId: string
): Promise<{ activityId: string }> {
  const { data } = await api.post(`/activities/logs/${logId}`);
  return data;
}

export async function setActivityReactionFn(
  activityId: string,
  type: ActivityReactionType
): Promise<{ reaction: ActivityReactionType }> {
  const { data } = await api.put(`/activities/${activityId}/reaction`, {
    type,
  });
  return data;
}

export async function removeActivityReactionFn(
  activityId: string
): Promise<void> {
  await api.delete(`/activities/${activityId}/reaction`);
}

export async function getActivityCommentsFn(
  activityId: string,
  /** Include this comment and its thread, even when the first page lacks them. */
  focus?: string,
  page = 1,
  limit = 20
): Promise<{
  comments: IActivityComment[];
  total: number;
  canComment: boolean;
  page: number;
  limit: number;
}> {
  const { data } = await api.get(`/activities/${activityId}/comments`, {
    params: { page, limit, ...(focus ? { focus } : {}) },
  });
  return data;
}

export async function addActivityCommentFn(
  activityId: string,
  content: string,
  parentCommentId?: string
): Promise<{ comment: IActivityComment }> {
  const { data } = await api.post(`/activities/${activityId}/comments`, {
    content,
    ...(parentCommentId ? { parentCommentId } : {}),
  });
  return data;
}

export async function editActivityCommentFn(
  activityId: string,
  commentId: string,
  content: string
): Promise<{ comment: IActivityComment }> {
  const { data } = await api.patch(
    `/activities/${activityId}/comments/${commentId}`,
    { content }
  );
  return data;
}

export async function deleteActivityCommentFn(
  activityId: string,
  commentId: string
): Promise<void> {
  await api.delete(`/activities/${activityId}/comments/${commentId}`);
}

export async function likeActivityCommentFn(
  activityId: string,
  commentId: string
): Promise<{ liked: boolean; likeCount: number }> {
  const { data } = await api.put(
    `/activities/${activityId}/comments/${commentId}/like`
  );
  return data;
}

export async function unlikeActivityCommentFn(
  activityId: string,
  commentId: string
): Promise<{ liked: boolean; likeCount: number }> {
  const { data } = await api.delete(
    `/activities/${activityId}/comments/${commentId}/like`
  );
  return data;
}
