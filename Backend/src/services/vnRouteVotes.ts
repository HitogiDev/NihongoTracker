export const VN_ROUTE_TYPES = ['common', 'main', 'true', 'side', 'bonus', 'other'] as const;

/** Name of the common route when the user does not give one. */
export const VN_COMMON_ROUTE_NAME = 'Common route';
export type VnRouteType = (typeof VN_ROUTE_TYPES)[number];

export const VN_ROUTE_NAME_MAX_LENGTH = 80;

export interface IVnRouteVoteInput {
  vote: number;
  type?: VnRouteType | null;
  spoiler?: number | null;
}

export interface IVnRouteVoteSummary {
  score: number;
  voteCount: number;
  type: VnRouteType;
  spoiler: number;
}

export function isVnRouteType(value: unknown): value is VnRouteType {
  return (
    typeof value === 'string' &&
    (VN_ROUTE_TYPES as readonly string[]).includes(value)
  );
}

/** Compare route names without case, width, or spacing differences. */
export function normalizeVnRouteName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Summarize the votes of one route, like VNDB tags.
 * The score is the sum of the votes. Only positive votes choose the type and spoiler.
 * The type is the most voted type. A tie goes to the earlier type in VN_ROUTE_TYPES.
 * The spoiler level is the rounded average of the positive votes.
 */
export function summarizeVnRouteVotes(
  votes: IVnRouteVoteInput[],
  fallbackType: VnRouteType = 'other'
): IVnRouteVoteSummary {
  let score = 0;
  let spoilerSum = 0;
  let positive = 0;
  const typeCounts = new Map<VnRouteType, number>();

  for (const vote of votes) {
    score += vote.vote > 0 ? 1 : -1;
    if (vote.vote <= 0) continue;

    positive += 1;
    spoilerSum += Math.min(Math.max(vote.spoiler ?? 0, 0), 2);
    if (vote.type) {
      typeCounts.set(vote.type, (typeCounts.get(vote.type) ?? 0) + 1);
    }
  }

  let type = fallbackType;
  let best = 0;
  for (const candidate of VN_ROUTE_TYPES) {
    const count = typeCounts.get(candidate) ?? 0;
    if (count > best) {
      best = count;
      type = candidate;
    }
  }

  return {
    score,
    voteCount: votes.length,
    type,
    spoiler: positive > 0 ? Math.round(spoilerSum / positive) : 0,
  };
}
