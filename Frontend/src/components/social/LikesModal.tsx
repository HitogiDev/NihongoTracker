import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  getLikesFn,
  likesQueryKey,
  type LikeTarget,
} from '../../api/likesApi';
import InfiniteScrollSentinel from '../ui/InfiniteScrollSentinel';
import Modal from '../ui/Modal';
import QueryError from '../ui/QueryError';
import Spinner from '../ui/Spinner';
import LikeUserLink from './LikeUserLink';

const PAGE_SIZE = 30;

interface LikesModalProps {
  target: LikeTarget;
  targetId: string;
  open: boolean;
  onClose: () => void;
}

/** All users who liked something. */
export default function LikesModal({
  target,
  targetId,
  open,
  onClose,
}: LikesModalProps) {
  const { t } = useTranslation('social');
  const likes = useInfiniteQuery({
    queryKey: [...likesQueryKey(target, targetId), 'all'],
    queryFn: ({ pageParam }) =>
      getLikesFn(target, targetId, pageParam, PAGE_SIZE),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    initialPageParam: 1,
    enabled: open,
    meta: { persist: false },
  });
  // A like added between two page requests can repeat a user on the next page.
  const users = [
    ...new Map(
      likes.data?.pages.flatMap((page) =>
        page.users.map((user) => [user._id, user] as const)
      )
    ).values(),
  ];

  return (
    <Modal open={open} onClose={onClose} title={t('reactions.likedBy')} size="sm">
      {likes.isPending && (
        <div className="flex justify-center py-8" role="status">
          <Spinner />
        </div>
      )}
      {likes.isError && !likes.data && (
        <QueryError
          error={likes.error}
          onRetry={() => void likes.refetch()}
          retrying={likes.isFetching}
        />
      )}
      <ul className="space-y-1">
        {users.map((user) => (
          <li key={user._id}>
            <LikeUserLink user={user} size="md" onNavigate={onClose} />
          </li>
        ))}
      </ul>
      {open && (
        <InfiniteScrollSentinel
          hasNextPage={likes.hasNextPage}
          isFetchingNextPage={likes.isFetchingNextPage}
          onLoadMore={() => void likes.fetchNextPage()}
        />
      )}
    </Modal>
  );
}
