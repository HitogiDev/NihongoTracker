import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import {
  BookOpen,
  CalendarCheck,
  CircleCheck,
  Clock,
  Filter,
  Gauge,
  Hourglass,
  Layers,
  Library,
  MonitorPlay,
  Play,
  Ruler,
  Star,
  Tv,
} from 'lucide-react';
import {
  getImmersionListFn,
  getImmersionListStatsFn,
  type IImmersionListStatsData,
} from '../api/trackerApi';
import type { IImmersionList, IMediaDocument } from '../types';
import { getMediaTypeColor, MEDIA_TYPE_CLASSES } from '../constants/mediaColors';
import { useUserDataStore } from '../store/userData';
import { MEDIA_STATUSES, type StatusFilter } from '../utils/immersionList';
import {
  DEFAULT_READING_SPEED_CPH,
  buildImmersionListStats,
  type TitleEstimate,
  type WorkloadTotals,
} from '../utils/immersionListStats';
import { getLogTypeLabelKey } from '../utils/logTypes';
import { getLocale } from '../utils/timezone';
import Button from './ui/Button';
import MultiSelectDropdown from './ui/MultiSelectDropdown';
import QueryError from './ui/QueryError';
import { Skeleton } from './ui/Skeleton';
import Spinner from './ui/Spinner';

const STATUS_ORDER: StatusFilter[] = [...MEDIA_STATUSES, 'unset'];

const STATUS_BAR_CLASS: Record<StatusFilter, string> = {
  completed: 'bg-success',
  in_progress: 'bg-primary',
  planning: 'bg-info',
  paused: 'bg-warning',
  dropped: 'bg-error',
  unset: 'bg-base-content/30',
};

const STATUS_LABEL_KEY: Record<StatusFilter, ParseKeys<'media'>> = {
  completed: 'list.status.completed',
  in_progress: 'list.status.inProgress',
  planning: 'list.status.planning',
  paused: 'list.status.paused',
  dropped: 'list.status.dropped',
  unset: 'list.status.unset',
};

const LIST_TYPES: IMediaDocument['type'][] = [
  'anime',
  'manga',
  'light-novel',
  'vn',
  'game',
  'movie',
  'tv show',
  'book',
];

const PACE_OPTIONS = [0.5, 1, 2, 3] as const;
/** `user` uses the owner's average daily reading and watching. A number is hours per day. */
type PaceMode = 'user' | (typeof PACE_OPTIONS)[number];
const TITLE_PAGE_SIZE = 8;

type TitleScope = 'all' | 'planning' | 'in_progress';
const TITLE_SCOPES: TitleScope[] = ['all', 'planning', 'in_progress'];

interface Formatters {
  number: (value: number) => string;
  percent: (value: number) => string;
  duration: (minutes: number) => string;
}

export default function ImmersionListStats({
  username,
}: {
  username?: string;
}) {
  const { t } = useTranslation(['media', 'common']);
  const [selectedTypes, setSelectedTypes] = useState<string[]>(LIST_TYPES);
  const {
    data: list,
    isLoading: listLoading,
    error: listError,
    refetch: refetchList,
    isFetching: listFetching,
  } = useQuery<IImmersionList>({
    queryKey: ['ImmersionList', username],
    queryFn: () => getImmersionListFn(username!),
    enabled: Boolean(username),
    staleTime: 30 * 1000,
  });
  const { data: extra, isLoading: extraLoading } = useQuery({
    queryKey: ['ImmersionListStats', username],
    queryFn: () => getImmersionListStatsFn(username!),
    enabled: Boolean(username),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const speed = extra?.readingSpeed;
  const typeLabel = (type: string) => {
    const key = getLogTypeLabelKey(type);
    return key ? t(key, { ns: 'common' }) : type;
  };
  const media = list
    ? (Object.values(list).flat() as IMediaDocument[]).filter((item) =>
        selectedTypes.includes(item.type),
      )
    : [];

  const speedCph = speed?.charsPerHour ?? DEFAULT_READING_SPEED_CPH;
  const stats = buildImmersionListStats(
    media,
    speedCph,
    extra?.characterCounts,
  );
  const locale = getLocale();
  const fmt: Formatters = {
    number: (value) =>
      new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value),
    percent: (value) =>
      new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format(value),
    duration: (minutes) => {
      if (minutes <= 0) return t('list.stats.none');
      if (minutes < 60) {
        return t('list.stats.minutes', {
          value: new Intl.NumberFormat(locale).format(Math.round(minutes)),
        });
      }
      const hours = minutes / 60;
      return t('list.stats.hours', {
        value: new Intl.NumberFormat(locale, {
          maximumFractionDigits: hours < 10 ? 1 : 0,
        }).format(hours),
      });
    },
  };
  const share = (count: number) => (stats.total ? count / stats.total : 0);

  if (listLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-32 w-full rounded-box" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-5">
          <Skeleton className="h-72 w-full rounded-box lg:col-span-2" />
          <Skeleton className="h-72 w-full rounded-box lg:col-span-3" />
        </div>
      </div>
    );
  }

  if (listError) {
    return (
      <div className="card surface">
        <QueryError
          error={listError}
          onRetry={() => void refetchList()}
          retrying={listFetching}
        />
      </div>
    );
  }

  const typeFilter = (
    <MultiSelectDropdown
      label={
        <>
          <Filter className="w-4 h-4 shrink-0" />
          {selectedTypes.length === 0
            ? t('list.noTypes')
            : selectedTypes.length === LIST_TYPES.length
              ? t('list.allTypes')
              : selectedTypes.length === 1
                ? typeLabel(selectedTypes[0])
                : t('list.typesCount', { count: selectedTypes.length })}
        </>
      }
      value={selectedTypes}
      onChange={setSelectedTypes}
      options={LIST_TYPES.map((type) => ({
        value: type,
        checkboxColor: getMediaTypeColor(type),
        label: (
          <span className={MEDIA_TYPE_CLASSES[type].color}>
            {typeLabel(type)}
          </span>
        ),
      }))}
      selectAllLabel={t('list.selectAll')}
      selectNoneLabel={t('list.selectNone')}
    />
  );

  const speedNote = speed?.charsPerHour
    ? speed.windowDays
      ? t('list.stats.speedRecent', {
          speed: fmt.number(speed.charsPerHour),
          days: speed.windowDays,
        })
      : t('list.stats.speedAllTime', { speed: fmt.number(speed.charsPerHour) })
    : t('list.stats.speedDefault', {
        speed: fmt.number(DEFAULT_READING_SPEED_CPH),
      });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">{t('list.stats.title')}</h2>
          <p className="text-sm text-base-content/70 flex items-center gap-2 mt-1">
            {extraLoading && <Spinner size="xs" />}
            {extraLoading ? t('list.stats.loadingCounts') : speedNote}
          </p>
        </div>
        {typeFilter}
      </div>

      {stats.total === 0 ? (
        <div className="card surface">
          <p className="py-16 text-center text-base-content/70">
            {t('list.stats.empty')}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiTile
              icon={Library}
              iconClass="text-secondary"
              label={t('list.stats.kpiTitles')}
              value={fmt.number(stats.total)}
              sub={t('list.stats.kpiTypes', { count: stats.byType.length })}
            />
            <KpiTile
              icon={CircleCheck}
              iconClass="text-success"
              label={t('list.stats.kpiCompleted')}
              value={fmt.percent(share(stats.byStatus.completed))}
              sub={t('list.stats.ofTotal', {
                count: fmt.number(stats.byStatus.completed),
                total: fmt.number(stats.total),
              })}
            />
            <KpiTile
              icon={Star}
              iconClass="text-info"
              label={t('list.stats.kpiPlanned')}
              value={fmt.percent(share(stats.byStatus.planning))}
              sub={t('list.stats.ofTotal', {
                count: fmt.number(stats.byStatus.planning),
                total: fmt.number(stats.total),
              })}
            />
            <KpiTile
              icon={Hourglass}
              iconClass="text-warning"
              label={t('list.stats.kpiBacklog')}
              value={fmt.duration(stats.backlog.totalMinutes)}
              sub={t('list.stats.kpiBacklogSub', {
                planned: fmt.duration(stats.planned.totalMinutes),
                remaining: fmt.duration(stats.remaining.totalMinutes),
              })}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <section className="card surface lg:col-span-2">
              <div className="card-body gap-4">
                <h3 className="card-title text-lg">
                  <Gauge className="w-5 h-5 text-primary" />
                  {t('list.stats.statusTitle')}
                </h3>
                <StackedBar
                  counts={stats.byStatus}
                  total={stats.total}
                  className="h-4"
                  label={STATUS_ORDER.map(
                    (status) =>
                      `${t(STATUS_LABEL_KEY[status])}: ${stats.byStatus[status]}`,
                  ).join(', ')}
                />
                <ul className="space-y-2">
                  {STATUS_ORDER.map((status) => (
                    <li key={status} className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`w-3 h-3 rounded-full shrink-0 ${STATUS_BAR_CLASS[status]}`}
                      />
                      <span className="flex-1 text-sm">
                        {t(STATUS_LABEL_KEY[status])}
                      </span>
                      <span className="text-sm font-semibold tabular-nums">
                        {fmt.number(stats.byStatus[status])}
                      </span>
                      <span className="w-14 text-right text-sm text-base-content/70 tabular-nums">
                        {fmt.percent(share(stats.byStatus[status]))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="card surface lg:col-span-3">
              <div className="card-body gap-4">
                <h3 className="card-title text-lg">
                  <Layers className="w-5 h-5 text-primary" />
                  {t('list.stats.byTypeTitle')}
                </h3>
                <ul className="space-y-4">
                  {stats.byType.map((entry) => {
                    const backlogMinutes =
                      entry.plannedMinutes + entry.remainingMinutes;
                    return (
                      <li key={entry.type} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-3 flex-wrap">
                          <span
                            className={`font-semibold ${MEDIA_TYPE_CLASSES[entry.type].color}`}
                          >
                            {typeLabel(entry.type)}
                          </span>
                          <span className="text-xs text-base-content/70 tabular-nums">
                            {t('list.stats.byTypeCompleted', {
                              done: fmt.number(entry.byStatus.completed),
                              total: fmt.number(entry.total),
                              percent: fmt.percent(
                                entry.byStatus.completed / entry.total,
                              ),
                            })}
                            {backlogMinutes > 0 &&
                              ` · ${t('list.stats.byTypeLeft', {
                                time: fmt.duration(backlogMinutes),
                              })}`}
                          </span>
                        </div>
                        <StackedBar
                          counts={entry.byStatus}
                          total={entry.total}
                          className="h-2.5"
                          label={`${typeLabel(entry.type)}: ${STATUS_ORDER.map(
                            (status) =>
                              `${t(STATUS_LABEL_KEY[status])} ${entry.byStatus[status]}`,
                          ).join(', ')}`}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <WorkloadCard
              icon={Star}
              iconClass="text-info"
              title={t('list.stats.planned')}
              totals={stats.planned}
              fmt={fmt}
            />
            <WorkloadCard
              icon={Play}
              iconClass="text-primary"
              title={t('list.stats.remaining')}
              totals={stats.remaining}
              fmt={fmt}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <PaceCard
              planned={stats.planned}
              remaining={stats.remaining}
              backlog={stats.backlog}
              pace={extra?.pace}
              fmt={fmt}
            />
            <TitlesCard titles={stats.titles} fmt={fmt} typeLabel={typeLabel} />
          </div>

          {(stats.completedChars > 0 || stats.completedWatchMinutes > 0) && (
            <p className="text-sm text-base-content/70">
              {t('list.stats.completedTotals', {
                chars: fmt.number(stats.completedChars),
                time: fmt.duration(stats.completedWatchMinutes),
              })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function StackedBar({
  counts,
  total,
  className,
  label,
}: {
  counts: Record<StatusFilter, number>;
  total: number;
  className: string;
  label: string;
}) {
  return (
    <div
      className={`flex w-full overflow-hidden rounded-full bg-base-200 ${className}`}
      role="img"
      aria-label={label}
    >
      {STATUS_ORDER.map((status) =>
        counts[status] > 0 ? (
          <div
            key={status}
            className={STATUS_BAR_CLASS[status]}
            style={{ width: `${(counts[status] / total) * 100}%` }}
          />
        ) : null,
      )}
    </div>
  );
}

function KpiTile({
  icon: Icon,
  iconClass,
  label,
  value,
  sub,
}: {
  icon: typeof Star;
  iconClass: string;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="card surface">
      <div className="card-body p-4 sm:p-5">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-base-content/70 flex items-center gap-1.5">
            <Icon className={`w-4 h-4 shrink-0 ${iconClass}`} />
            {label}
          </p>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums truncate">
            {value}
          </p>
          <p className="text-xs text-base-content/70">{sub}</p>
        </div>
      </div>
    </div>
  );
}

function WorkloadCard({
  icon: Icon,
  iconClass,
  title,
  totals,
  fmt,
}: {
  icon: typeof Star;
  iconClass: string;
  title: string;
  totals: WorkloadTotals;
  fmt: Formatters;
}) {
  const { t } = useTranslation('media');
  const unknown = totals.charsUnknown + totals.watchUnknown;
  const readShare =
    totals.totalMinutes > 0 ? totals.readMinutes / totals.totalMinutes : 0;

  return (
    <section className="card surface">
      <div className="card-body gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="card-title text-lg">
              <Icon className={`w-5 h-5 ${iconClass}`} />
              {title}
            </h3>
            <p className="text-sm text-base-content/70">
              {t('list.stats.titlesCount', { count: totals.titles })}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-base-content/70 flex items-center justify-end gap-1">
              <Clock className="w-3.5 h-3.5" />
              {t('list.stats.totalTime')}
            </p>
            <p className="text-3xl font-bold tabular-nums">
              {fmt.duration(totals.totalMinutes)}
            </p>
          </div>
        </div>

        {totals.totalMinutes > 0 && (
          <div className="space-y-1">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-base-200">
              <div
                className="bg-secondary"
                style={{ width: `${readShare * 100}%` }}
              />
              <div
                className="bg-accent"
                style={{ width: `${(1 - readShare) * 100}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-base-content/70">
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-secondary" />
                {t('list.stats.readingShare', { percent: fmt.percent(readShare) })}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-accent" />
                {t('list.stats.watchingShare', {
                  percent: fmt.percent(1 - readShare),
                })}
              </span>
            </div>
          </div>
        )}

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <WorkloadStat
            icon={BookOpen}
            label={t('list.stats.characters')}
            value={fmt.number(totals.chars)}
          />
          <WorkloadStat
            icon={Clock}
            label={t('list.stats.readingTime')}
            value={fmt.duration(totals.readMinutes)}
          />
          <WorkloadStat
            icon={MonitorPlay}
            label={t('list.stats.episodes')}
            value={fmt.number(totals.episodes)}
          />
          <WorkloadStat
            icon={Tv}
            label={t('list.stats.watchTime')}
            value={fmt.duration(totals.watchMinutes)}
          />
        </dl>
        {unknown > 0 && (
          <p className="text-xs text-base-content/70">
            {t('list.stats.unknown', { count: unknown })}
          </p>
        )}
      </div>
    </section>
  );
}

function WorkloadStat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Star;
  label: string;
  value: string;
}) {
  return (
    <div className="surface-muted px-3 py-2.5">
      <dt className="text-xs text-base-content/70 flex items-center gap-1">
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function PaceCard({
  planned,
  remaining,
  backlog,
  pace,
  fmt,
}: {
  planned: WorkloadTotals;
  remaining: WorkloadTotals;
  backlog: WorkloadTotals;
  pace?: IImmersionListStatsData['pace'];
  fmt: Formatters;
}) {
  const { t } = useTranslation('media');
  const hasUserPace = Boolean(
    pace && (pace.charsPerDay > 0 || pace.watchMinutesPerDay > 0),
  );
  const [selectedMode, setMode] = useState<PaceMode>('user');
  const mode: PaceMode =
    selectedMode === 'user' && !hasUserPace ? 1 : selectedMode;
  const locale = getLocale();
  const rows = [
    { key: 'remaining', label: t('list.stats.remaining'), totals: remaining },
    { key: 'planned', label: t('list.stats.planned'), totals: planned },
    { key: 'backlog', label: t('list.stats.backlog'), totals: backlog },
  ];

  /**
   * Return the days until a workload is done, or null when the pace cannot finish it.
   * With the user pace, reading and watching advance at the same time.
   */
  const daysFor = (totals: WorkloadTotals): number | null => {
    if (mode !== 'user') return Math.ceil(totals.totalMinutes / (mode * 60));
    if (!pace) return null;
    const readDays =
      totals.chars > 0
        ? pace.charsPerDay > 0
          ? totals.chars / pace.charsPerDay
          : null
        : 0;
    const watchDays =
      totals.watchMinutes > 0
        ? pace.watchMinutesPerDay > 0
          ? totals.watchMinutes / pace.watchMinutesPerDay
          : null
        : 0;
    if (readDays === null || watchDays === null) return null;
    return Math.ceil(Math.max(readDays, watchDays));
  };

  return (
    <section className="card surface">
      <div className="card-body gap-4">
        <h3 className="card-title text-lg">
          <CalendarCheck className="w-5 h-5 text-primary" />
          {t('list.stats.paceTitle')}
        </h3>
        <div className="space-y-2">
          {hasUserPace && (
            <button
              type="button"
              className={`btn btn-sm w-full ${mode === 'user' ? 'btn-primary' : 'btn-outline'}`}
              aria-pressed={mode === 'user'}
              onClick={() => setMode('user')}
            >
              {t('list.stats.paceUser')}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {PACE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`btn btn-sm whitespace-nowrap ${mode === option ? 'btn-primary' : 'btn-outline'}`}
                aria-pressed={mode === option}
                onClick={() => setMode(option)}
              >
                {t('list.stats.pacePerDay', {
                  value: new Intl.NumberFormat(locale).format(option),
                })}
              </button>
            ))}
          </div>
          {mode === 'user' && pace && (
            <p className="text-xs text-base-content/70">
              {t('list.stats.paceUserDetail', {
                chars: fmt.number(pace.charsPerDay),
                time: fmt.duration(pace.watchMinutesPerDay),
                days: pace.days,
              })}
            </p>
          )}
        </div>
        <ul className="space-y-3">
          {rows.map((row) => {
            const days = daysFor(row.totals);
            const finish = new Date();
            if (days !== null) finish.setDate(finish.getDate() + days);
            return (
              <li
                key={row.key}
                className={`flex items-center justify-between gap-3 ${row.key === 'backlog' ? 'pt-3 border-t border-base-300' : ''}`}
              >
                <div className="min-w-0">
                  <p className={`text-sm ${row.key === 'backlog' ? 'font-semibold' : ''}`}>
                    {row.label}
                  </p>
                  <p className="text-xs text-base-content/70">
                    {fmt.duration(row.totals.totalMinutes)}
                  </p>
                </div>
                <div className="text-right">
                  {row.totals.totalMinutes <= 0 ? (
                    <p className="text-sm text-base-content/70">
                      {t('list.stats.paceNothing')}
                    </p>
                  ) : days === null ? (
                    <p className="text-sm text-base-content/70">
                      {t('list.stats.paceNoRate')}
                    </p>
                  ) : (
                    <>
                      <p className="font-semibold tabular-nums">
                        {t('list.stats.paceDays', { count: days })}
                      </p>
                      <p className="text-xs text-base-content/70">
                        {t('list.stats.paceFinish', {
                          date: finish.toLocaleDateString(locale, {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          }),
                        })}
                      </p>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function TitlesCard({
  titles,
  fmt,
  typeLabel,
}: {
  titles: TitleEstimate[];
  fmt: Formatters;
  typeLabel: (type: string) => string;
}) {
  const { t } = useTranslation('media');
  const { user } = useUserDataStore();
  const [scope, setScope] = useState<TitleScope>('all');
  const [visible, setVisible] = useState(TITLE_PAGE_SIZE);
  const scoped =
    scope === 'all' ? titles : titles.filter((item) => item.status === scope);
  const scopeLabel: Record<TitleScope, string> = {
    all: t('list.status.all'),
    planning: t('list.status.planning'),
    in_progress: t('list.status.inProgress'),
  };

  return (
    <section className="card surface lg:col-span-2">
      <div className="card-body gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="card-title text-lg">
            <Ruler className="w-5 h-5 text-primary" />
            {t('list.stats.titlesTitle')}
          </h3>
          <div className="join">
            {TITLE_SCOPES.map((value) => (
              <button
                key={value}
                type="button"
                className={`join-item btn btn-sm ${scope === value ? 'btn-primary' : 'btn-outline'}`}
                aria-pressed={scope === value}
                onClick={() => {
                  setScope(value);
                  setVisible(TITLE_PAGE_SIZE);
                }}
              >
                {scopeLabel[value]}
              </button>
            ))}
          </div>
        </div>

        {scoped.length === 0 ? (
          <p className="py-8 text-center text-sm text-base-content/70">
            {t('list.stats.titlesEmpty')}
          </p>
        ) : (
          <ul className="divide-y divide-base-300">
            {scoped.slice(0, visible).map((item) => {
              const cover = item.media.contentImage || item.media.coverImage;
              const blurred =
                Boolean(user?.settings?.blurAdultContent) &&
                (item.media.type === 'vn'
                  ? (item.media.isAdultImage ?? false)
                  : item.media.isAdult);
              const amount =
                item.chars !== null
                  ? t('list.stats.charsLeft', { value: fmt.number(item.chars) })
                  : item.episodes !== null
                    ? t('list.stats.episodesLeft', {
                        value: fmt.number(item.episodes),
                      })
                    : null;
              return (
                <li key={`${item.media.type}:${item.media.contentId}`}>
                  <Link
                    to={`/${item.media.type}/${item.media.contentId}`}
                    className="flex items-center gap-3 py-2.5 rounded-box hover:bg-base-200/60 transition-colors"
                  >
                    <div className="w-10 h-14 shrink-0 overflow-hidden rounded-box bg-base-300">
                      {cover && (
                        <img
                          src={cover}
                          alt=""
                          loading="lazy"
                          className={`w-full h-full object-cover ${blurred ? 'blur-sm' : ''}`}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium truncate">
                        {item.media.title.contentTitleNative ||
                          item.media.title.contentTitleRomaji ||
                          item.media.title.contentTitleEnglish}
                      </p>
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className={MEDIA_TYPE_CLASSES[item.media.type].color}>
                          {typeLabel(item.media.type)}
                        </span>
                        <span
                          className={`badge badge-xs ${item.status === 'planning' ? 'badge-info' : 'badge-primary'}`}
                        >
                          {scopeLabel[item.status]}
                        </span>
                        {amount && (
                          <span className="text-base-content/70">{amount}</span>
                        )}
                      </div>
                      {item.status === 'in_progress' &&
                        item.progress !== null && (
                          <progress
                            className="progress progress-primary h-1.5 w-full max-w-48"
                            value={Math.round(item.progress * 100)}
                            max={100}
                            aria-label={fmt.percent(item.progress)}
                          />
                        )}
                    </div>
                    <span
                      className={`shrink-0 text-right font-semibold tabular-nums ${item.minutes === null ? 'text-xs font-normal text-base-content/70' : ''}`}
                    >
                      {item.minutes === null
                        ? t('list.stats.unknownLength')
                        : fmt.duration(item.minutes)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {scoped.length > visible && (
          <Button
            appearance="ghost"
            size="sm"
            onClick={() => setVisible((previous) => previous + TITLE_PAGE_SIZE)}
          >
            {t('list.stats.showMore', { count: scoped.length - visible })}
          </Button>
        )}
      </div>
    </section>
  );
}
