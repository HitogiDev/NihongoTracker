import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  Clock,
  Crown,
  Flag,
  Flame,
  Globe,
  Handshake,
  Hourglass,
  Infinity as InfinityIcon,
  Lock,
  Swords,
  Timer,
  TrendingUp,
  Trophy,
  Tv,
  Type,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  respondToDuelFn,
  voteDuelCallOffFn,
  type DuelAction,
} from '../../api/duelsApi';
import type {
  DuelMetric,
  DuelParticipantStatus,
  DuelStatus,
  IDuel,
  IDuelMedia,
  IDuelMediaRef,
  IDuelParticipant,
} from '../../types';
import { getApiErrorMessage } from '../../utils/apiError';
import { confirmDialog } from '../../utils/confirmDialog';
import { displayNameOf } from '../../utils/displayName';
import UserName from '../UserName';
import {
  duelCategoryOf,
  duelCompetitors,
  duelMediaTitle,
  duelParticipants,
  formatDuelTimeLeft,
  getDuelOutcome,
  type DuelOutcome,
} from '../../utils/duels';
import { goalMediaTypeKey } from '../../utils/goalMediaTypes';
import { useUserDataStore } from '../../store/userData';
import Button from '../ui/Button';
import UserAvatar from '../UserAvatar';
import { DuelMediaThumb } from './DuelMediaPicker';
import DuelVersus from './DuelVersus';
import JoinDuelModal from './JoinDuelModal';

const STATUS_BADGE: Record<DuelStatus, string> = {
  pending: 'badge badge-warning badge-sm',
  active: 'badge badge-primary badge-sm',
  completed: 'badge badge-success badge-sm',
  declined: 'badge badge-ghost badge-sm',
  cancelled: 'badge badge-ghost badge-sm',
  expired: 'badge badge-ghost badge-sm',
};

const METRIC_ICON: Record<DuelMetric, LucideIcon> = {
  time: Clock,
  chars: Type,
  pages: BookOpen,
  episodes: Tv,
  streak: Flame,
};

const METRIC_TILE: Record<DuelMetric, string> = {
  time: 'bg-primary/15 text-primary',
  chars: 'bg-primary/15 text-primary',
  pages: 'bg-primary/15 text-primary',
  episodes: 'bg-primary/15 text-primary',
  streak: 'bg-warning/15 text-warning',
};

// Lobby avatars of players who left are dimmed.
const LOBBY_AVATAR: Record<DuelParticipantStatus, string> = {
  accepted: '',
  invited: '',
  declined: 'opacity-40 grayscale',
  forfeited: 'opacity-40 grayscale',
  expired: 'opacity-40 grayscale',
};

// A finished duel shows its result as an accent strip and a footer line.
const OUTCOME_STYLE: Record<
  DuelOutcome,
  { strip: string; text: string; icon: LucideIcon }
> = {
  won: { strip: 'bg-success', text: 'text-success', icon: Trophy },
  lost: { strip: 'bg-error', text: 'text-error', icon: Flag },
  draw: { strip: 'bg-info', text: 'text-info', icon: Handshake },
};

const TOAST_KEYS = {
  accept: 'toasts.accepted',
  join: 'toasts.joined',
  decline: 'toasts.declined',
  cancel: 'toasts.cancelled',
  start: 'toasts.started',
  forfeit: 'toasts.forfeited',
  rematch: 'toasts.rematchSent',
} as const satisfies Record<DuelAction, string>;

const isOut = (p: IDuelParticipant) => p.status === 'forfeited' || p.broken;

function MediaLink({ media }: { media: IDuelMedia }) {
  return (
    <Link
      to={`/${encodeURIComponent(media.mediaType)}/${encodeURIComponent(media.mediaId)}`}
      className="flex min-w-0 items-center gap-2 rounded-field pr-2 hover:bg-base-200"
    >
      <DuelMediaThumb media={media} />
      <span className="truncate text-sm font-medium">{duelMediaTitle(media)}</span>
    </Link>
  );
}

function RankMark({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warning text-xs font-black text-warning-content">
        1
      </span>
    );
  }
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-base-300 text-xs font-bold">
      {rank}
    </span>
  );
}

interface RowProps {
  participant: IDuelParticipant;
  rank: number;
  target: number;
  crowned: boolean;
  isViewer: boolean;
  showMedia: boolean;
}

function RowHeader({
  participant,
  rank,
  isViewer,
  children,
}: Pick<RowProps, 'participant' | 'rank' | 'isViewer'> & { children: ReactNode }) {
  const { t } = useTranslation('duels');
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <RankMark rank={rank} />
        <Link
          to={`/user/${encodeURIComponent(participant.user.username)}`}
          className="link link-hover truncate text-sm font-semibold"
        >
          {isViewer ? t('card.you') : <UserName user={participant.user} />}
        </Link>
        {participant.status === 'forfeited' && (
          <span className="shrink-0 text-xs font-semibold text-error">
            {t('participant.forfeited')}
          </span>
        )}
        {participant.broken && (
          <span className="shrink-0 text-xs font-semibold text-error">
            {t('participant.broken')}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function RowMedia({ participant }: { participant: IDuelParticipant }) {
  if (participant.media.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {participant.media.map((media) => (
        <MediaLink key={`${media.mediaType}:${media.mediaId}`} media={media} />
      ))}
    </div>
  );
}

const rowClass = (isViewer: boolean, out: boolean) =>
  `rounded-box px-3 py-2 ${isViewer ? 'bg-primary/10' : ''} ${out ? 'opacity-60' : ''}`;

/** A racer whose avatar rides along the track toward the trophy. */
function RaceRow({ participant, rank, target, crowned, isViewer, showMedia }: RowProps) {
  const out = isOut(participant);
  const ratio = Math.max(0, Math.min(participant.progress / target, 1));
  let fill = 'bg-secondary';
  let ring = 'ring-secondary';
  if (isViewer) {
    fill = 'bg-primary';
    ring = 'ring-primary';
  }
  if (out) {
    fill = 'bg-error/60';
    ring = 'ring-error';
  }
  return (
    <li className={rowClass(isViewer, out)}>
      <RowHeader participant={participant} rank={rank} isViewer={isViewer}>
        <span className="shrink-0 text-sm font-bold tabular-nums">
          {Math.round(participant.progress).toLocaleString()}
          <span className="font-normal text-base-content/70">
            {' / '}
            {target.toLocaleString()}
          </span>
        </span>
      </RowHeader>
      <div
        className="relative mt-3 h-10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(participant.progress, target)}
      >
        <div className="absolute top-1/2 right-7 left-4 h-2.5 -translate-y-1/2 overflow-hidden rounded-full bg-base-300">
          <div
            className={`h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none ${fill}`}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
        <Trophy
          className={`absolute top-1/2 right-0 h-5 w-5 -translate-y-1/2 ${
            ratio >= 1 ? 'fill-warning text-warning' : 'text-base-content/70'
          }`}
          aria-hidden="true"
        />
        <div
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-[left] duration-700 motion-reduce:transition-none"
          style={{ left: `calc(1rem + (100% - 2.75rem) * ${ratio})` }}
        >
          {crowned && (
            <Crown className="absolute -top-2.5 -right-2.5 z-10 h-4 w-4 rotate-[38deg] fill-warning text-warning" />
          )}
          <div className={`rounded-full ring-2 ring-offset-2 ring-offset-base-100 ${ring}`}>
            <UserAvatar
              username={participant.user.username}
              avatar={participant.user.avatar}
              containerClassName="h-8 w-8 rounded-full"
            />
          </div>
        </div>
      </div>
      {showMedia && <RowMedia participant={participant} />}
    </li>
  );
}

/** A streak player with one cell per day of the duel. */
function StreakRow({ participant, rank, target, crowned, isViewer, showMedia }: RowProps) {
  const out = isOut(participant);
  // An open-ended duel has a target of 0. Its row shows the latest days.
  const openEnded = target <= 0;
  const days = openEnded ? Math.max(7, participant.progress + 1) : Math.max(1, Math.round(target));
  const done = Math.min(participant.progress, days);
  const first = openEnded ? Math.max(0, days - 14) : 0;
  const shown = days - first;
  const cellClass = (index: number) => {
    if (index < done) return 'bg-warning';
    if (index === done && participant.broken) return 'bg-error';
    return 'bg-base-300';
  };
  return (
    <li className={rowClass(isViewer, out)}>
      <RowHeader participant={participant} rank={rank} isViewer={isViewer}>
        <span className="flex shrink-0 items-center gap-1 text-sm font-bold tabular-nums">
          <Flame
            className={`h-4 w-4 ${
              done > 0 && !out ? 'fill-warning text-warning' : 'text-base-content/70'
            }`}
          />
          {done}
          {!openEnded && (
            <span className="font-normal text-base-content/70">/ {days}</span>
          )}
        </span>
      </RowHeader>
      <div className="mt-3 flex items-center gap-3">
        <div className="relative shrink-0">
          {crowned && (
            <Crown className="absolute -top-2 -right-2 z-10 h-4 w-4 rotate-[38deg] fill-warning text-warning" />
          )}
          <UserAvatar
            username={participant.user.username}
            avatar={participant.user.avatar}
            containerClassName="h-8 w-8 rounded-full"
          />
        </div>
        <div
          className="grid flex-1 gap-1"
          style={{ gridTemplateColumns: `repeat(${shown}, minmax(0, 1fr))` }}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={openEnded ? undefined : days}
          aria-valuenow={done}
        >
          {Array.from({ length: shown }, (_, offset) => (
            <span
              key={first + offset}
              className={`h-3 rounded-sm ${cellClass(first + offset)}`}
            />
          ))}
        </div>
      </div>
      {showMedia && <RowMedia participant={participant} />}
    </li>
  );
}

export default function DuelCard({ duel }: { duel: IDuel }) {
  const { t } = useTranslation(['duels', 'common']);
  const queryClient = useQueryClient();
  const viewer = useUserDataStore((state) => state.user);
  const viewerId = viewer?._id;
  const [joinAction, setJoinAction] = useState<'accept' | 'join' | null>(null);

  const participants = duelParticipants(duel);
  const competitors = duelCompetitors(duel);
  const self = participants.find((p) => p.user._id === viewerId);
  const isCreator = duel.challenger._id === viewerId;
  const isStreak = duel.metric === 'streak';
  const openEnded = isStreak && duel.durationDays === 0;
  const outcome = getDuelOutcome(duel, viewerId);
  const callOffVotes = duel.callOffVotes ?? [];
  const votedCallOff = !!viewerId && callOffVotes.includes(viewerId);
  const playing = participants.filter((p) => p.status === 'accepted');

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['duels'] });
  const mutation = useMutation({
    mutationFn: ({
      action,
      media,
    }: {
      action: DuelAction;
      media?: IDuelMediaRef[];
    }) => respondToDuelFn(duel._id, action, media).then((result) => ({ action, result })),
    onSuccess: ({ action, result }) => {
      const leaving = action === 'decline' && self?.status === 'accepted';
      toast.success(t(leaving ? 'toasts.left' : TOAST_KEYS[action]));
      if (action === 'forfeit' && result.status === 'completed') {
        toast.info(t('toasts.duelEnded'));
      }
      setJoinAction(null);
      invalidate();
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });
  const callOff = useMutation({
    mutationFn: (agree: boolean) => voteDuelCallOffFn(duel._id, agree),
    onSuccess: (result, agree) => {
      let key: 'toasts.callOffWithdrawn' | 'toasts.calledOff' | 'toasts.callOffSent' =
        'toasts.callOffWithdrawn';
      if (result.status === 'cancelled') key = 'toasts.calledOff';
      else if (agree) key = 'toasts.callOffSent';
      toast.success(t(key));
      invalidate();
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });
  const busy = mutation.isPending || callOff.isPending;

  const run = (action: DuelAction) => {
    if ((action === 'accept' || action === 'join') && duel.scope === 'personal') {
      setJoinAction(action);
      return;
    }
    mutation.mutate({ action });
  };

  const forfeit = async () => {
    const confirmed = await confirmDialog(t('confirm.forfeit'), {
      title: t('confirm.forfeitTitle'),
      confirmLabel: t('actions.forfeit'),
      destructive: true,
    });
    if (confirmed) mutation.mutate({ action: 'forfeit' });
  };

  const metric = t(`metrics.${duel.metric}`);
  const MetricIcon = METRIC_ICON[duel.metric];
  const title = isStreak
    ? duel.durationDays > 0
      ? t('card.streakGoal', { count: duel.durationDays })
      : t('card.endlessStreak')
    : `${duel.target.toLocaleString()} ${metric}`;

  let scopeLine: string | null = null;
  const types = duel.mediaTypes?.length
    ? duel.mediaTypes
    : duel.mediaType
      ? [duel.mediaType]
      : [];
  if (duel.scope === 'personal') {
    scopeLine = t('scope.personal');
  } else if (types.length > 0) {
    const category = duelCategoryOf(types);
    scopeLine = category
      ? t(`modal.categories.${category}`)
      : types
          .map((type) => t(`common:mediaTypes.${goalMediaTypeKey(type)}`))
          .join(', ');
  }
  const subtitle = [
    isStreak ? null : t('card.inDays', { count: duel.durationDays }),
    scopeLine,
  ]
    .filter(Boolean)
    .join(' · ');

  const started =
    !!duel.startDate &&
    (duel.status === 'active' ||
      duel.status === 'completed' ||
      duel.status === 'cancelled');
  const useVersus =
    started && !isStreak && competitors.length === 2 && duel.scope !== 'personal';
  const pendingMsLeft = new Date(duel.expiresAt).getTime() - Date.now();

  let body;
  if (!started) {
    let headline: string;
    if (self?.status === 'invited') {
      headline = t('card.incoming', { username: displayNameOf(duel.challenger) });
    } else if (duel.visibility === 'public' && self?.status === 'accepted' && !isCreator) {
      headline = t('card.waitingHost', { username: displayNameOf(duel.challenger) });
    } else if (duel.visibility === 'public') {
      headline = t('card.roomOpen', { count: playing.length });
    } else {
      headline = t('card.awaitingMany', {
        count: participants.filter((p) => p.status === 'invited').length,
      });
    }
    body = (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ul className="flex -space-x-2">
          {participants.map((participant) => {
            const name =
              participant.user._id === viewerId
                ? t('card.you')
                : displayNameOf(participant.user);
            const role =
              participant.user._id === duel.challenger._id
                ? t('participant.host')
                : t(`participant.${participant.status}`);
            return (
              <li
                key={participant.user._id}
                className="tooltip relative hover:z-10"
                data-tip={`${name} · ${role}`}
              >
                <Link
                  to={`/user/${encodeURIComponent(participant.user.username)}`}
                  className={`block rounded-full ring-2 ring-base-100 ${LOBBY_AVATAR[participant.status]}`}
                  aria-label={`${name} · ${role}`}
                >
                  <UserAvatar
                    username={participant.user.username}
                    avatar={participant.user.avatar}
                    containerClassName="h-10 w-10 rounded-full"
                  />
                </Link>
                {participant.status === 'accepted' && (
                  <span className="absolute -right-0.5 -bottom-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-success text-success-content ring-2 ring-base-100">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                )}
                {participant.status === 'invited' && (
                  <span className="absolute -right-0.5 -bottom-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-base-300 ring-2 ring-base-100">
                    <Clock className="h-3 w-3" />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {duel.status === 'pending' && (
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{headline}</p>
            <p className="flex items-center gap-1 text-sm text-base-content/70">
              <Hourglass className="h-3.5 w-3.5" />
              {t('card.expiresIn', { time: formatDuelTimeLeft(pendingMsLeft) })}
            </p>
          </div>
        )}
      </div>
    );
  } else if (useVersus) {
    // The viewer faces the rival from the left side.
    const [left, right] =
      competitors[1].user._id === viewerId
        ? [competitors[1], competitors[0]]
        : [competitors[0], competitors[1]];
    let winnerSide: 'left' | 'right' | null = null;
    if (duel.status === 'completed' && duel.winner) {
      winnerSide = duel.winner === left.user._id ? 'left' : 'right';
    }
    body = (
      <DuelVersus
        left={{
          username: left.user.username,
          avatar: left.user.avatar,
          label: left.user._id === viewerId ? t('card.you') : displayNameOf(left.user),
          current: left.progress,
        }}
        right={{
          username: right.user.username,
          avatar: right.user.avatar,
          label: displayNameOf(right.user),
          current: right.progress,
        }}
        target={duel.target}
        showProgress
        winner={winnerSide}
      />
    );
  } else {
    const rankOf = (p: IDuelParticipant) => (isOut(p) ? -1e12 : 0) + p.progress;
    const standings = [...competitors].sort((a, b) => rankOf(b) - rankOf(a));
    // While the duel runs, a crown marks a single leader with progress.
    const soleLeader =
      duel.status === 'active' &&
      standings[0] &&
      !isOut(standings[0]) &&
      standings[0].progress > 0 &&
      (!standings[1] || isOut(standings[1]) || standings[1].progress < standings[0].progress)
        ? standings[0].user._id
        : null;
    const Row = isStreak ? StreakRow : RaceRow;
    body = (
      <ol className="flex flex-col gap-2">
        {standings.map((participant) => (
          <Row
            key={participant.user._id}
            participant={participant}
            rank={
              standings.findIndex((p) => rankOf(p) === rankOf(participant)) + 1
            }
            target={duel.target}
            crowned={
              participant.user._id === soleLeader ||
              (duel.status === 'completed' && duel.winner === participant.user._id)
            }
            isViewer={participant.user._id === viewerId}
            showMedia={duel.scope === 'personal'}
          />
        ))}
      </ol>
    );
  }

  // The active strip tells the viewer where they stand and how much time is left.
  let strip = null;
  if (duel.status === 'active') {
    const msLeft = duel.endDate ? new Date(duel.endDate).getTime() - Date.now() : 0;
    const alive = competitors.filter((p) => !isOut(p));
    let standing: { text: string; icon: LucideIcon; tone: string } | null = null;
    if (self?.status === 'accepted') {
      if (isStreak) {
        standing = self.broken
          ? { text: t('card.youBroke'), icon: Flame, tone: 'text-error' }
          : {
              text: t('card.standing', { count: alive.length }),
              icon: Flame,
              tone: 'text-warning',
            };
      } else {
        const sorted = [...alive].sort((a, b) => b.progress - a.progress);
        const leader = sorted[0];
        const rival = sorted.find((p) => p.user._id !== viewerId);
        if (!leader || leader.progress <= 0) {
          standing = { text: t('card.noProgress'), icon: Flag, tone: 'text-primary' };
        } else if (leader.user._id === viewerId || leader.progress === self.progress) {
          const gap = Math.round(self.progress - (rival?.progress ?? 0));
          standing =
            gap > 0
              ? {
                  text: t('card.leading', { gap: gap.toLocaleString(), metric }),
                  icon: Crown,
                  tone: 'text-warning',
                }
              : { text: t('card.tied'), icon: Swords, tone: 'text-primary' };
        } else {
          standing = {
            text: t('card.behind', {
              gap: Math.round(leader.progress - self.progress).toLocaleString(),
              metric,
              username: displayNameOf(leader.user),
            }),
            icon: TrendingUp,
            tone: 'text-primary',
          };
        }
      }
    }
    const StandingIcon = standing?.icon;
    strip = (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-box bg-base-200 px-3 py-2 text-sm">
        {standing && (
          <span className="flex items-center gap-2 font-semibold">
            {StandingIcon && <StandingIcon className={`h-4 w-4 ${standing.tone}`} />}
            {standing.text}
          </span>
        )}
        <span className="flex items-center gap-1 text-base-content/70">
          {openEnded ? (
            <>
              <InfinityIcon className="h-4 w-4" />
              {t('card.noEnd')}
            </>
          ) : (
            <>
              <Timer className="h-4 w-4" />
              {msLeft > 0
                ? t('card.timeLeft', { time: formatDuelTimeLeft(msLeft) })
                : t('card.ended')}
            </>
          )}
        </span>
      </div>
    );
  }

  let footer;
  if (duel.status === 'active' && callOffVotes.length > 0) {
    footer = (
      <span className="text-sm text-base-content/70">
        {t('card.callOffVotes', { count: callOffVotes.length, total: playing.length })}
      </span>
    );
  } else if (outcome) {
    const { text, icon: OutcomeIcon } = OUTCOME_STYLE[outcome];
    footer = (
      <span className={`flex items-center gap-2 text-lg font-extrabold ${text}`}>
        <OutcomeIcon className="h-5 w-5" />
        {t(`card.${outcome}`)}
      </span>
    );
  } else if (duel.status === 'completed' && duel.winner) {
    const winner = participants.find((p) => p.user._id === duel.winner);
    footer = winner && (
      <span className="text-sm text-base-content/70">
        {t('card.winnerIs', { username: displayNameOf(winner.user) })}
      </span>
    );
  } else if (duel.status === 'completed') {
    footer = (
      <span className="text-sm text-base-content/70">{t('card.draw')}</span>
    );
  }

  const canJoin =
    duel.status === 'pending' &&
    duel.visibility === 'public' &&
    (!self || self.status === 'declined' || self.status === 'expired');
  // The tab already names pending and active duels.
  const showStatus = !outcome && duel.status !== 'pending' && duel.status !== 'active';

  return (
    <article className="card surface relative">
      {outcome && (
        <div
          className={`absolute inset-x-0 top-0 h-1 rounded-t-box ${OUTCOME_STYLE[outcome].strip}`}
          aria-hidden="true"
        />
      )}
      <div className="card-body gap-4 p-4">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-box ${METRIC_TILE[duel.metric]}`}
          >
            <MetricIcon className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-bold">{title}</h2>
            {subtitle && <p className="text-sm text-base-content/70">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {showStatus && (
              <span className={STATUS_BADGE[duel.status]}>
                {t(`status.${duel.status}`)}
              </span>
            )}
            <span
              className="tooltip tooltip-left"
              data-tip={t(`modal.visibilityOptions.${duel.visibility ?? 'private'}`)}
            >
              {duel.visibility === 'public' ? (
                <Globe className="h-4 w-4 text-base-content/70" />
              ) : (
                <Lock className="h-4 w-4 text-base-content/70" />
              )}
            </span>
          </div>
        </div>

        {duel.scope === 'media' && duel.media.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {duel.media.map((media) => (
              <MediaLink key={`${media.mediaType}:${media.mediaId}`} media={media} />
            ))}
          </div>
        )}

        {body}

        {strip}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>{footer}</div>
          <div className="flex flex-wrap items-center gap-2">
            {duel.status === 'pending' && self?.status === 'invited' && (
              <>
                <Button
                  size="sm"
                  appearance="ghost"
                  disabled={busy}
                  onClick={() => run('decline')}
                >
                  {t('actions.decline')}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={mutation.isPending}
                  onClick={() => run('accept')}
                >
                  {t('actions.accept')}
                </Button>
              </>
            )}
            {canJoin && (
              <Button
                size="sm"
                variant="primary"
                loading={mutation.isPending}
                onClick={() => run('join')}
              >
                {t('actions.join')}
              </Button>
            )}
            {duel.status === 'pending' &&
              self?.status === 'accepted' &&
              !isCreator && (
                <Button
                  size="sm"
                  appearance="ghost"
                  disabled={busy}
                  onClick={() => run('decline')}
                >
                  {t('actions.leave')}
                </Button>
              )}
            {duel.status === 'pending' && isCreator && (
              <>
                <Button
                  size="sm"
                  appearance="ghost"
                  disabled={busy}
                  onClick={() => run('cancel')}
                >
                  {t('actions.cancel')}
                </Button>
                {playing.length >= 2 && (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={mutation.isPending}
                    onClick={() => run('start')}
                  >
                    {t('actions.start')}
                  </Button>
                )}
              </>
            )}
            {duel.status === 'active' && self?.status === 'accepted' && (
              <>
                <Button
                  size="sm"
                  appearance="ghost"
                  loading={callOff.isPending}
                  disabled={busy}
                  onClick={() => callOff.mutate(!votedCallOff)}
                >
                  {t(votedCallOff ? 'actions.withdrawCallOff' : 'actions.callOff')}
                </Button>
                <Button
                  size="sm"
                  variant="error"
                  appearance="outline"
                  disabled={busy}
                  onClick={forfeit}
                >
                  <Flag className="h-4 w-4" />
                  {t('actions.forfeit')}
                </Button>
              </>
            )}
            {duel.status === 'completed' &&
              self &&
              (self.status === 'accepted' || self.status === 'forfeited') && (
                <Button
                  size="sm"
                  appearance="outline"
                  loading={mutation.isPending}
                  onClick={() => run('rematch')}
                >
                  {t('actions.rematch')}
                </Button>
              )}
          </div>
        </div>
      </div>
      <JoinDuelModal
        open={joinAction !== null}
        onClose={() => setJoinAction(null)}
        pending={mutation.isPending}
        onConfirm={(media) =>
          joinAction && mutation.mutate({ action: joinAction, media })
        }
      />
    </article>
  );
}
