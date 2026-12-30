import api from './axiosConfig';

export type LikeTarget = 'activity' | 'comment' | 'review' | 'list';

export interface LikeUser {
  _id: string;
  username: string;
  displayName?: string;
  avatar?: string;
}

export interface LikesResponse {
  users: LikeUser[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/** The prefix of all like queries of one target. */
export function likesQueryKey(target: LikeTarget, targetId: string) {
  return ['likes', target, targetId] as const;
}

export async function getLikesFn(
  target: LikeTarget,
  targetId: string,
  page: number,
  limit: number
): Promise<LikesResponse> {
  const { data } = await api.get<LikesResponse>(
    `likes/${target}/${targetId}`,
    { params: { page, limit } }
  );
  return data;
}
