export const PUBLIC_STATISTICS_MATCH = {
  $or: [
    { 'settings.socialPrivacy.statistics': { $exists: false } },
    { 'settings.socialPrivacy.statistics': 'public' },
  ],
};

export const RANKING_MODERATION_MATCH = {
  $or: [
    { 'moderation.rankingBanned': { $exists: false } },
    { 'moderation.rankingBanned': false },
  ],
};

/** Matches the users that count in public rankings for every viewer. */
export const PUBLIC_RANKING_USER_MATCH = {
  $and: [RANKING_MODERATION_MATCH, PUBLIC_STATISTICS_MATCH],
};
