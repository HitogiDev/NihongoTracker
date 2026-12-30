import { Link } from 'react-router-dom';
import type { LikeUser } from '../../api/likesApi';
import { displayNameOf } from '../../utils/displayName';
import UserAvatar from '../UserAvatar';
import UserName from '../UserName';

const AVATAR_CLASSES = {
  sm: 'h-7 w-7 rounded-full',
  md: 'h-10 w-10 rounded-full',
} as const;

interface LikeUserLinkProps {
  user: LikeUser;
  size: keyof typeof AVATAR_CLASSES;
  onNavigate: () => void;
}

export default function LikeUserLink({
  user,
  size,
  onNavigate,
}: LikeUserLinkProps) {
  return (
    <Link
      to={`/user/${encodeURIComponent(user.username)}`}
      className="flex min-w-0 items-center gap-3 rounded-field px-2 py-1.5 transition-colors hover:bg-base-200"
      onClick={onNavigate}
    >
      <span className="shrink-0">
        <UserAvatar
          username={user.username}
          avatar={user.avatar}
          alt=""
          containerClassName={AVATAR_CLASSES[size]}
          textClassName="text-xs font-semibold"
        />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">
          <UserName user={user} />
        </span>
        {size === 'md' && displayNameOf(user) !== user.username && (
          <span className="block truncate text-xs text-base-content/70">
            @{user.username}
          </span>
        )}
      </span>
    </Link>
  );
}
