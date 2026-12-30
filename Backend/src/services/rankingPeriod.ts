export interface RankingDateRange {
  $gte?: Date;
  $lt?: Date;
}

export interface RankingPeriodInput {
  timeFilter: string;
  timezone: string;
  /** Inclusive local dates in YYYY-MM-DD format. They override timeFilter. */
  start?: string;
  end?: string;
}

/** Returns the date range of a ranking period, or undefined for all time. */
export function getRankingDateRange(
  { timeFilter, timezone, start, end }: RankingPeriodInput,
  now = new Date()
): RankingDateRange | undefined {
  // Whole seconds keep the limits stable between requests.
  const current = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const local = new Date(
    current.toLocaleString('en-US', { timeZone: timezone })
  );
  const offset = current.getTime() - local.getTime();
  const toUtc = (date: Date) => new Date(date.getTime() + offset);

  if (start || end) {
    const range: RankingDateRange = {};
    if (start) range.$gte = toUtc(new Date(`${start}T00:00:00`));
    if (end) {
      const dayAfterEnd = new Date(`${end}T00:00:00`);
      dayAfterEnd.setDate(dayAfterEnd.getDate() + 1);
      range.$lt = toUtc(dayAfterEnd);
    }
    return range;
  }

  const year = local.getFullYear();
  const month = local.getMonth();
  const day = local.getDate();
  switch (timeFilter) {
    case 'today':
      return { $gte: toUtc(new Date(year, month, day)) };
    case 'week':
      return { $gte: toUtc(new Date(year, month, day - local.getDay())) };
    case 'month':
      return { $gte: toUtc(new Date(year, month, 1)) };
    case 'year':
      return { $gte: toUtc(new Date(year, 0, 1)) };
    default:
      return undefined;
  }
}
