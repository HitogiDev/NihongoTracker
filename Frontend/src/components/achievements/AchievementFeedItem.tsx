import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@iconify/react';
import { useTranslation } from 'react-i18next';
import type { IPendingAchievement } from '../../types';
import { RARITY_COLOR, rarityTint } from './rarity';
import { AchievementDetailModal } from './AchievementCard';
import { useDateFormatting } from '../../hooks/useDateFormatting';
import { getAchievementName } from '../../utils/achievementText';
import { getAchievementIconSlug } from '../../utils/achievementIcon';
import { displayNameOf } from '../../utils/displayName';
import UserAvatar from '../UserAvatar';
import SupporterBadge from '../SupporterBadge';

interface AchievementFeedItemProps {
  item: IPendingAchievement;
  /** Whether to show the user's avatar/username (global feed). Default false (profile feed). */
  showUser?: boolean;
  /** Optional formatted relative date string. */
  relativeDate?: string;
}

export default function AchievementFeedItem({
  item,
  showUser = false,
  relativeDate,
}: AchievementFeedItemProps) {
  const { t } = useTranslation('achievements');
  const { formatDate } = useDateFormatting();
  const [showDetail, setShowDetail] = useState(false);
  const a = item.achievement;
  const rarity = a.rarity ?? 'common';
  const color = RARITY_COLOR[rarity] ?? RARITY_COLOR.common;
  const user = item.user as { username: string; avatar?: string } | undefined;

  const dateLabel = relativeDate
    ? relativeDate
    : item.unlockedAt
      ? formatDate(item.unlockedAt, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : '';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setShowDetail(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setShowDetail(true);
        }
      }}
      className="flex items-center gap-3 rounded-2xl px-3 py-2.5 bg-base-200/60 border border-base-300 cursor-pointer hover:border-primary/40 hover:bg-base-200 transition"
    >
      {showUser && user?.username && (
        <Link
          to={`/user/${user.username}`}
          onClick={(e) => e.stopPropagation()}
          className="shrink-0"
        >
          <UserAvatar
            username={user.username}
            avatar={user.avatar}
            alt={user.username}
            containerClassName="w-10 h-10 overflow-hidden rounded-full border border-base-300"
            imageClassName="w-full h-full object-cover"
            fallbackClassName="w-full h-full bg-base-300 flex items-center justify-center"
            textClassName="text-sm font-bold"
          />
        </Link>
      )}

      <div className="shrink-0">
        {a.iconSlug ? (
          <Icon
            icon={`game-icons:${getAchievementIconSlug(a.iconSlug, a.key)}`}
            width={26}
            height={26}
            color={color}
          />
        ) : (
          <span className="text-xl">🏆</span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          {showUser && user?.username ? (
            <Link
              to={`/user/${user.username}`}
              onClick={(e) => e.stopPropagation()}
              className="font-semibold hover:underline"
            >
              {displayNameOf(user)}
            </Link>
          ) : null}
          {showUser && user?.username ? (
            <SupporterBadge username={user.username} />
          ) : null}
          <span className="text-base-content/70 text-xs">
            {showUser ? t('feed.earned') : t('feed.unlocked')}
          </span>
          <span className="font-medium text-sm">
            {getAchievementName(a) || t('secretName')}
          </span>
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          <span
            className="text-xs px-1.5 py-0.5 rounded-full border font-semibold"
            style={{
              borderColor: rarityTint(rarity, '40'),
              background: rarityTint(rarity, '10'),
              color,
            }}
          >
            {t(`rarity.${rarity}`)}
          </span>
          <span className="text-xs text-base-content/70">{dateLabel}</span>
        </div>
      </div>

      {showDetail && (
        <AchievementDetailModal
          achievement={{
            ...a,
            isEarned: true,
            unlockedAt: a.unlockedAt ?? item.unlockedAt,
            rarityPercent: a.rarityPercent ?? item.rarityPercent,
          }}
          onClose={() => setShowDetail(false)}
        />
      )}
    </div>
  );
}
