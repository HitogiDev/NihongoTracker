import { useInfiniteQuery } from '@tanstack/react-query';
import { Crown, Lock, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { getClubsRankingFn, type ClubsRankingEntry } from '../api/clubApi';
import { useTimezone } from '../hooks/useTimezone';
import {
  CLUBS_RANKING_METRICS,
  CLUBS_RANKING_PERIOD_LABELS,
  CLUBS_RANKING_PERIODS,
  CLUBS_RANKING_VIEWS,
  isOneOf,
  type ClubsRankingFilters,
} from '../utils/clubsRanking';
import { numberWithCommas } from '../utils/utils';
import OfflineImage from './OfflineImage';
import DatePickerInput from './ui/DatePickerInput';
import DropdownSelect from './ui/DropdownSelect';
import Field from './ui/Field';
import InfiniteScrollSentinel from './ui/InfiniteScrollSentinel';
import QueryError from './ui/QueryError';
import Skeleton from './ui/Skeleton';

const PAGE_SIZE = 20;

const PODIUM_SLOTS = [
  {
    index: 1,
    avatarClass: 'h-12 w-12 sm:h-16 sm:w-16 ring ring-base-content/40',
    badgeClass: 'badge badge-sm bg-base-content text-base-100 font-bold',
    valueClass: 'text-sm sm:text-lg font-bold',
  },
  {
    index: 0,
    avatarClass:
      'h-16 w-16 sm:h-24 sm:w-24 ring ring-warning ring-offset-2 ring-offset-base-100',
    badgeClass: 'badge badge-sm bg-warning text-warning-content font-bold',
    valueClass: 'text-base sm:text-xl font-bold text-warning',
  },
  {
    index: 2,
    avatarClass: 'h-12 w-12 sm:h-16 sm:w-16 ring ring-accent/50',
    badgeClass: 'badge badge-sm bg-accent text-accent-content font-bold',
    valueClass: 'text-sm sm:text-lg font-bold',
  },
] as const;

interface FiltersProps {
  filters: ClubsRankingFilters;
  onChange: (filters: ClubsRankingFilters) => void;
}

export function ClubsRankingFilterFields({ filters, onChange }: FiltersProps) {
  const { t } = useTranslation('ranking');

  return (
    <>
      <Field label={t('metricLabel')}>
        <DropdownSelect
          className="select w-full"
          value={filters.metric}
          onChange={({ target: { value } }) => {
            if (isOneOf(value, CLUBS_RANKING_METRICS))
              onChange({ ...filters, metric: value });
          }}
        >
          {CLUBS_RANKING_METRICS.map((metric) => (
            <option key={metric} value={metric}>
              {t(`clubs.metrics.${metric}`)}
            </option>
          ))}
        </DropdownSelect>
      </Field>
      <Field label={t('clubs.viewLabel')}>
        <DropdownSelect
          className="select w-full"
          value={filters.view}
          onChange={({ target: { value } }) => {
            if (isOneOf(value, CLUBS_RANKING_VIEWS))
              onChange({ ...filters, view: value });
          }}
        >
          {CLUBS_RANKING_VIEWS.map((view) => (
            <option key={view} value={view}>
              {t(`clubs.views.${view}`)}
            </option>
          ))}
        </DropdownSelect>
      </Field>
      <Field label={t('clubs.periodLabel')}>
        <DropdownSelect
          className="select w-full"
          value={filters.period}
          onChange={({ target: { value } }) => {
            if (isOneOf(value, CLUBS_RANKING_PERIODS))
              onChange({ ...filters, period: value, start: '', end: '' });
          }}
        >
          {CLUBS_RANKING_PERIODS.map((period) => (
            <option key={period} value={period}>
              {t(CLUBS_RANKING_PERIOD_LABELS[period])}
            </option>
          ))}
        </DropdownSelect>
      </Field>
      {filters.period === 'custom' && (
        <>
          <Field label={t('time.startDate')}>
            <DatePickerInput
              value={filters.start}
              onChange={(start) => onChange({ ...filters, start })}
              max={filters.end || undefined}
              ariaLabel={t('time.startDate')}
            />
          </Field>
          <Field label={t('time.endDate')}>
            <DatePickerInput
              value={filters.end}
              onChange={(end) => onChange({ ...filters, end })}
              min={filters.start || undefined}
              ariaLabel={t('time.endDate')}
            />
          </Field>
        </>
      )}
    </>
  );
}

function ClubAvatar({
  club,
  className,
}: {
  club: ClubsRankingEntry['club'];
  className: string;
}) {
  if (club.avatar) {
    return (
      <OfflineImage
        src={club.avatar}
        alt=""
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-primary/10 ${className}`}
    >
      <Users className="h-1/2 w-1/2 text-primary" aria-hidden="true" />
    </span>
  );
}

function PrivateClubIcon() {
  const { t } = useTranslation('ranking');
  return (
    <Lock
      className="h-3.5 w-3.5 shrink-0 text-base-content/70"
      role="img"
      aria-label={t('clubs.private')}
    />
  );
}

function ClubsRanking({ filters }: { filters: ClubsRankingFilters }) {
  const { t } = useTranslation('ranking');
  const { timezone } = useTimezone();
  const { metric, view, period, start, end } = filters;
  const isCustom = period === 'custom';
  const ranking = useInfiniteQuery({
    queryKey: ['ranking-clubs', metric, view, period, start, end, timezone],
    queryFn: ({ pageParam }) =>
      getClubsRankingFn({
        page: pageParam,
        limit: PAGE_SIZE,
        metric,
        view,
        timeFilter: isCustom ? undefined : period,
        timezone,
        start: start || undefined,
        end: end || undefined,
      }),
    getNextPageParam: ({ pagination }) =>
      pagination.page < pagination.totalPages ? pagination.page + 1 : undefined,
    initialPageParam: 1,
    enabled: !isCustom || Boolean(start && end),
  });

  const formatValue = (value: number) => {
    if (metric === 'xp') return `${numberWithCommas(Math.round(value))} XP`;
    if (metric === 'chars') {
      return t('clubs.charsValue', {
        value: numberWithCommas(Math.round(value)),
      });
    }
    return t('clubs.hoursValue', {
      value: numberWithCommas(Math.round((value / 60) * 10) / 10),
    });
  };

  if (isCustom && (!start || !end)) {
    return (
      <p className="surface p-8 text-center text-base-content/70">
        {t('clubs.chooseDates')}
      </p>
    );
  }
  if (ranking.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label={t('loading')}>
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="h-20 w-full" />
        ))}
      </div>
    );
  }
  if (ranking.isError && !ranking.data) {
    return (
      <QueryError
        error={ranking.error}
        onRetry={() => void ranking.refetch()}
        retrying={ranking.isFetching}
      />
    );
  }

  const clubs = ranking.data.pages.flatMap((page) => page.rankings);
  const myClubs = ranking.data.pages[0].myClubs;
  const myClubIds = new Set(myClubs.map((entry) => entry.club._id));
  const hasPodium = clubs.length >= 3;

  const renderRow = (entry: ClubsRankingEntry, highlighted: boolean) => (
    <li key={entry.club._id}>
      <Link
        to={`/clubs/${entry.club._id}`}
        className={`flex min-h-16 items-center gap-3 px-3 py-3 transition-colors sm:px-6 ${highlighted ? 'bg-primary/10 hover:bg-primary/20' : 'hover:bg-base-200'}`}
      >
        <span className="w-8 shrink-0 text-center font-bold tabular-nums text-base-content/70">
          {entry.rank ?? '-'}
        </span>
        <ClubAvatar club={entry.club} className="h-10 w-10 sm:h-12 sm:w-12" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{entry.club.name}</span>
            {!entry.club.isPublic && <PrivateClubIcon />}
          </span>
          <span className="block text-xs text-base-content/70">
            {t('clubs.members', { count: entry.memberCount })}
          </span>
        </span>
        <span className="shrink-0 text-end text-sm font-bold tabular-nums sm:text-base">
          {formatValue(entry.value)}
        </span>
      </Link>
    </li>
  );

  return (
    <div className="space-y-6">
      {myClubs.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">{t('clubs.yourClubs')}</h2>
          <ul className="surface divide-y divide-base-300 overflow-hidden">
            {myClubs.map((entry) => renderRow(entry, false))}
          </ul>
          {view === 'average' && (
            <p className="text-xs text-base-content/70">
              {t('clubs.averageMinimum')}
            </p>
          )}
        </section>
      )}

      {clubs.length === 0 ? (
        <p className="surface p-8 text-center text-base-content/70">
          {t('clubs.empty')}
        </p>
      ) : (
        <div className="surface overflow-hidden">
          {hasPodium && (
            <div className="bg-primary/15 px-2 pb-4 pt-10 sm:px-8 sm:pb-8">
              <ol className="mx-auto grid max-w-2xl grid-cols-3 items-end gap-2 sm:gap-4">
                {PODIUM_SLOTS.map((slot) => {
                  const entry = clubs[slot.index];
                  return (
                    <li key={entry.club._id} className="min-w-0">
                      <Link
                        to={`/clubs/${entry.club._id}`}
                        className="flex flex-col items-center gap-2 text-center"
                      >
                        <span className="relative">
                          {slot.index === 0 && (
                            <Crown
                              className="absolute -top-8 left-1/2 h-7 w-7 -translate-x-1/2 fill-warning text-warning"
                              aria-hidden="true"
                            />
                          )}
                          <ClubAvatar
                            club={entry.club}
                            className={slot.avatarClass}
                          />
                        </span>
                        <span className={slot.badgeClass}>{entry.rank}</span>
                        <span className="flex w-full items-center justify-center gap-1">
                          <span
                            className={`truncate text-sm font-semibold sm:text-base ${myClubIds.has(entry.club._id) ? 'text-primary' : ''}`}
                          >
                            {entry.club.name}
                          </span>
                          {!entry.club.isPublic && <PrivateClubIcon />}
                        </span>
                        <span className="text-xs text-base-content/70">
                          {t('clubs.members', { count: entry.memberCount })}
                        </span>
                        <span className={slot.valueClass}>
                          {formatValue(entry.value)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          <ul className="divide-y divide-base-300">
            {clubs
              .slice(hasPodium ? 3 : 0)
              .map((entry) => renderRow(entry, myClubIds.has(entry.club._id)))}
          </ul>
        </div>
      )}
      <InfiniteScrollSentinel
        hasNextPage={ranking.hasNextPage}
        isFetchingNextPage={ranking.isFetchingNextPage}
        onLoadMore={() => void ranking.fetchNextPage()}
      />
    </div>
  );
}

export default ClubsRanking;
