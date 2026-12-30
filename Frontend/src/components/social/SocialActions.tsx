import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Heart, MessageCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import {
  removeActivityReactionFn,
  setActivityReactionFn,
} from '../../api/activitiesApi';
import type { ActivityReactionType } from '../../types';
import { getApiErrorMessage } from '../../utils/apiError';
import { useUserDataStore } from '../../store/userData';
import LikesPopover from './LikesPopover';
import { invalidateSocialQueries } from '../../utils/socialQueries';

interface SocialActionsProps {
  /** Null when the activity does not exist yet. `ensureActivityId` then creates it. */
  activityId: string | null;
  ensureActivityId?: () => Promise<string>;
  likes: number;
  commentCount: number;
  currentReaction: ActivityReactionType | null;
  canComment: boolean;
  commentsOpen: boolean;
  commentsId: string;
  onToggleComments: () => void;
}

/** The comment and like buttons of a feed card. */
export default function SocialActions({
  activityId,
  ensureActivityId,
  likes,
  commentCount,
  currentReaction,
  canComment,
  commentsOpen,
  commentsId,
  onToggleComments,
}: SocialActionsProps) {
  const { t } = useTranslation('social');
  const queryClient = useQueryClient();
  const { user: currentUser } = useUserDataStore();
  const liked = currentReaction === 'like';

  const reactionMutation = useMutation({
    mutationFn: async (type: ActivityReactionType) => {
      const id = activityId ?? (await ensureActivityId?.());
      if (!id) return;
      if (currentReaction === type) {
        await removeActivityReactionFn(id);
        return;
      }
      await setActivityReactionFn(id, type);
    },
    onSuccess: () => invalidateSocialQueries(queryClient),
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  return (
    <>
      {(commentCount > 0 || canComment) && (
        <button
          type="button"
          className="btn btn-ghost btn-sm gap-1 px-2 text-base-content/70"
          aria-controls={commentsId}
          aria-expanded={commentsOpen}
          disabled={!currentUser}
          onClick={onToggleComments}
        >
          <MessageCircle className="h-4 w-4" />
          {commentCount > 0 && <span>{commentCount}</span>}
          <span className="sr-only">{t('comments.show')}</span>
        </button>
      )}
      <LikesPopover target="activity" targetId={activityId} count={likes}>
        <button
          type="button"
          className={
            liked
              ? 'btn btn-primary btn-sm gap-1 px-2'
              : 'btn btn-ghost btn-sm gap-1 px-2 text-base-content/70'
          }
          aria-label={t('reactions.like')}
          aria-pressed={liked}
          title={likes > 0 ? undefined : t('reactions.like')}
          disabled={reactionMutation.isPending || !currentUser}
          onClick={() => reactionMutation.mutate('like')}
        >
          <Heart className="h-4 w-4" fill={liked ? 'currentColor' : 'none'} />
          {likes > 0 && <span>{likes}</span>}
        </button>
      </LikesPopover>
    </>
  );
}
