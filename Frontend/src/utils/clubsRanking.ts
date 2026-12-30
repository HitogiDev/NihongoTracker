export const CLUBS_RANKING_METRICS = [
  'xp',
  'time',
  'chars',
  'reading',
  'listening',
] as const;
export const CLUBS_RANKING_VIEWS = ['total', 'average'] as const;
export const CLUBS_RANKING_PERIODS = [
  'all-time',
  'today',
  'week',
  'month',
  'year',
  'custom',
] as const;

/** Translation keys in the ranking namespace. */
export const CLUBS_RANKING_PERIOD_LABELS = {
  'all-time': 'time.allTime',
  today: 'time.today',
  week: 'time.week',
  month: 'time.month',
  year: 'time.year',
  custom: 'time.custom',
} as const;

export type ClubsRankingMetric = (typeof CLUBS_RANKING_METRICS)[number];
export type ClubsRankingView = (typeof CLUBS_RANKING_VIEWS)[number];
export type ClubsRankingPeriod = (typeof CLUBS_RANKING_PERIODS)[number];

export interface ClubsRankingFilters {
  metric: ClubsRankingMetric;
  view: ClubsRankingView;
  period: ClubsRankingPeriod;
  /** Local dates in YYYY-MM-DD format. Only the custom period uses them. */
  start: string;
  end: string;
}

export const isOneOf = <T extends string>(
  value: string | null | undefined,
  options: readonly T[]
): value is T => !!value && options.includes(value as T);

/** Reads the filters from the URL, then from the saved defaults. */
export function resolveClubsRankingFilters(
  params: URLSearchParams | null,
  defaults?: Partial<ClubsRankingFilters>
): ClubsRankingFilters {
  const pick = <T extends string>(
    param: string,
    saved: string | undefined,
    options: readonly T[],
    fallback: T
  ): T => {
    const value = params?.get(param);
    if (isOneOf(value, options)) return value;
    return isOneOf(saved, options) ? saved : fallback;
  };
  const start = params?.get('start') || defaults?.start || '';
  const end = params?.get('end') || defaults?.end || '';
  const period = pick(
    'time',
    defaults?.period,
    CLUBS_RANKING_PERIODS,
    'month'
  );
  const usable = period !== 'custom' || Boolean(start && end);

  return {
    metric: pick('metric', defaults?.metric, CLUBS_RANKING_METRICS, 'xp'),
    view: pick('view', defaults?.view, CLUBS_RANKING_VIEWS, 'total'),
    period: usable ? period : 'month',
    start: period === 'custom' && usable ? start : '',
    end: period === 'custom' && usable ? end : '',
  };
}

export function clubsRankingParams(
  filters: ClubsRankingFilters
): URLSearchParams {
  const params = new URLSearchParams({ mode: 'clubs' });
  if (filters.metric !== 'xp') params.set('metric', filters.metric);
  if (filters.view !== 'total') params.set('view', filters.view);
  if (filters.period !== 'month') params.set('time', filters.period);
  if (filters.start) params.set('start', filters.start);
  if (filters.end) params.set('end', filters.end);
  return params;
}

export function sameClubsRankingFilters(
  left: ClubsRankingFilters,
  right: ClubsRankingFilters
): boolean {
  return clubsRankingParams(left).toString() === clubsRankingParams(right).toString();
}
