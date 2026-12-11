import { Heart } from 'lucide-react';
import { useUserCosmetics } from '../hooks/useUserCosmetics';
import { usePatreonBadgeText } from '../hooks/usePatreonBadgeText';
import {
  getPatreonBadgeProps,
  type PatreonBadgeData,
} from '../utils/patreonBadge';

const SIZE_CLASSES = {
  xs: 'badge badge-xs gap-1',
  sm: 'badge badge-sm gap-1',
} as const;

interface SupporterBadgeProps {
  /** Badge data when the response already has it. */
  patreon?: PatreonBadgeData;
  /** Load the badge by username when `patreon` is not set. */
  username?: string;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}

/** Patreon supporter badge shown next to a user name. */
export default function SupporterBadge({
  patreon,
  username,
  size = 'xs',
  className = '',
}: SupporterBadgeProps) {
  const badgeText = usePatreonBadgeText();
  const loaded = useUserCosmetics(username, patreon === undefined);
  const badge = getPatreonBadgeProps(patreon ?? loaded?.patreon);
  if (!badge) return null;

  return (
    <span
      className={`${SIZE_CLASSES[size]} max-w-[9rem] shrink-0 overflow-hidden whitespace-nowrap ${badge.colorClass} ${className}`}
      style={badge.style}
    >
      <Heart className="h-3 w-3 shrink-0 fill-current" />
      <span className="truncate font-bold">{badgeText(badge)}</span>
    </span>
  );
}
