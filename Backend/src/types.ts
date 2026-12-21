import { Request } from 'express';
import { Document, Types } from 'mongoose';
import type {
  MediaChange,
  MediaReportReason,
  ReportStatus,
  ReportTargetType,
  UserReportReason,
} from './services/reportRules.js';

export interface decodedJWT {
  id: Types.ObjectId;
  iat: number;
  exp: number;
}

export enum userRoles {
  admin = 'admin',
  user = 'user',
  mod = 'mod'
}

export type StatsCardId =
  | 'totalXp'
  | 'timeSpent'
  | 'logCount'
  | 'dailyAverage'
  | 'currentStreak'
  | 'longestStreak'
  | 'readingHours'
  | 'listeningHours'
  | 'readingListeningBalance'
  | 'episodeTotals'
  | 'avgReadingSpeed'
  | 'dailyAvgChars'
  | 'charsRead'
  | 'pagesRead'
  | 'logCountChart'
  | 'timeDistributionChart'
  | 'xpDistributionChart'
  | 'readingSpeedChart'
  | 'progressTimelineChart';

export type StatsGroupId =
  | 'totals'
  | 'streaks'
  | 'timeBreakdown'
  | 'readingMetrics'
  | 'chartDistribution'
  | 'chartProgress'
  | 'chartReading';

interface StatsLayoutItem {
  id: StatsCardId;
  visible: boolean;
}

export interface StatsGroupLayout {
  id: StatsGroupId;
  visible: boolean;
  cards: StatsLayoutItem[];
}

export type ProfileWidgetId =
  | 'profileStats'
  | 'about'
  | 'favorites'
  | 'currentMedia'
  | 'progressStats'
  | 'immersionActivity'
  | 'immersionGoals'
  | 'duels'
  | 'achievements';

export interface ProfileWidgetLayout {
  id: ProfileWidgetId;
  visible: boolean;
}

/**
 * UI languages the app ships translations for.
 * Mirrored in Frontend/src/i18n/languages.ts: there is no shared package in
 * this monorepo, so both lists must be updated together when adding a locale.
 */
export const SUPPORTED_LANGUAGES = ['en', 'es'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/**
 * Cosmetic profile customization.
 *
 * Every option is gated by either merit (level, streak, unlocked achievements)
 * or an active Patreon tier: see `services/customization.ts`, which owns the
 * rules and is the only place allowed to decide what a user may equip. The
 * stored value is always re-validated on write, never trusted from the client.
 */
export const NAME_EFFECTS = ['none', 'gradient', 'glow', 'shimmer', 'aura'] as const;
export type NameEffect = (typeof NAME_EFFECTS)[number];

export const AVATAR_FRAMES = [
  'none',
  'bronze',
  'silver',
  'gold',
  'sakura',
  'neon',
  'rainbow',
  'hearts',
  'petals',
  'starlight',
  'sigil',
  'fireflies',
  'constellations',
  'aura',
  'segmented',
  'gradient',
  'sweep',
  'electric',
  'text',
  'crystal'
] as const;
export type AvatarFrame = (typeof AVATAR_FRAMES)[number];

/**
 * Accent applied to the owner's whole profile page: the immersion heatmap,
 * progress bars, highlights. `custom` reads `accentColor` instead of a preset.
 */
export const PROFILE_ACCENTS = [
  'default',
  'sakura',
  'ocean',
  'forest',
  'retro',
  'mono',
  'custom'
] as const;
export type ProfileAccent = (typeof PROFILE_ACCENTS)[number];

export const SIGNATURE_STATS = [
  'none',
  'hours',
  'chars',
  'streak',
  'level',
  'xp',
  'logs'
] as const;
export type SignatureStat = (typeof SIGNATURE_STATS)[number];

export const BANNER_EFFECTS = [
  'none',
  'sakura',
  'snow',
  'stars',
  'fireflies'
] as const;
export type BannerEffect = (typeof BANNER_EFFECTS)[number];

export interface IUserCustomization {
  nameEffect?: NameEffect;
  /** Primary name color in hex. Empty selects the theme color. */
  nameColor1?: string;
  /** Secondary gradient color or Glow halo color in hex. */
  nameColor2?: string;
  /** Strength from zero to one hundred for the animated name aura. */
  namePulseIntensity?: number;
  /** Pulse duration in seconds. */
  namePulseSpeed?: number;
  avatarFrame?: AvatarFrame;
  /** Optional outline and glow color around the avatar frame. */
  frameColor1?: string;
  frameColor2?: string;
  frameColor3?: string;
  frameText?: string;
  profileAccent?: ProfileAccent;
  /** Hex color backing `profileAccent: 'custom'`. Ignored by the presets. */
  accentColor?: string;
  signatureStat?: SignatureStat;
  /** `key` of an unlocked achievement, shown as a title next to the username. */
  equippedTitle?: string;
  bannerEffect?: BannerEffect;
}

export interface IUserSettings {
  blurAdultContent: boolean;
  customThemes?: IUserCustomTheme[];
  profileThemeId?: string | null;
  customTheme?: {
    background: string;
    foreground: string;
    primary: string;
    secondary: string;
    accent: string;
  };
  hideUnmatchedLogsAlert?: boolean;
  hideAdultFromSearch?: boolean;
  hideRankingFeatures?: boolean;
  timezone?: string;
  weekStartsOn?: 0 | 1;
  dayStartHour?: number;
  language?: SupportedLanguage;
  hiddenRecentMedia?: string[];
  statsLayout?: StatsGroupLayout[];
  profileLayout?: ProfileWidgetLayout[];
  notificationsLastViewedAt?: Date | null;
  insightsDigest?: IInsightsDigestSettings;
  dismissedNotificationClubIds?: string[];
  dismissedNotificationClubAt?: Record<string, Date | string>;
  lastSeenChangelogAt?: Date | null;
  socialPrivacy?: ISocialPrivacySettings;
  achievementShowcase?: string[];
}

export interface IInsightsDigestSettings {
  weekly: boolean;
  monthly: boolean;
  /** Last period key that received a digest: the week start day, YYYY-MM-DD. */
  lastWeeklyKey?: string | null;
  /** Last period key that received a digest: YYYY-MM. */
  lastMonthlyKey?: string | null;
}

export interface IUserCustomTheme {
  id: string;
  name: string;
  background: string;
  foreground: string;
  primary: string;
  secondary: string;
  accent: string;
}

export interface IPatreonData {
  patreonId?: string;
  patreonEmail?: string;
  patreonAccessToken?: string;
  patreonRefreshToken?: string;
  patreonTokenExpiry?: Date;
  tier?: 'donator' | 'enthusiast' | 'consumer' | null;
  customBadgeText?: string;
  badgeColor?: string;
  badgeTextColor?: string;
  /** Supporter opted out of showing the tier badge on their public profile */
  hideBadge?: boolean;
  memberSince?: Date;
  lastChecked?: Date;
  isActive?: boolean;
  /** Set when tier was granted manually by an admin. Auto-expires at this date */
  manualTierExpiry?: Date;
}

/**
 * A linked AniList account used for automatic logging.
 *
 * AniList access tokens are valid for a year and there is no refresh grant, so
 * `tokenExpiry` exists to tell the user to re-link rather than to refresh.
 */
/** A media title the user asked AniList sync to skip. */
export interface IAnilistMediaExclusion {
  /** AniList id of the excluded media. */
  anilistId: number;
  /** Denormalized for display in the settings UI. */
  title?: string;
  image?: string | null;
}

export interface IAnilistData {
  anilistId?: number;
  anilistUsername?: string;
  anilistAvatar?: string;
  accessToken?: string;
  tokenExpiry?: Date;
  linkedAt?: Date;
  /** Whether the scheduler may poll this account. Manual sync ignores it. */
  autoSync?: boolean;
  /** AniList shows the user asked not to import. */
  excludedMedia?: IAnilistMediaExclusion[];
  /** Highest AniList activity id already turned into a log. */
  lastActivityId?: number;
  /**
   * Activities older than this are ignored. Set to the link time so linking
   * does not retroactively log years of history. Cleared by a full backfill.
   */
  syncFrom?: Date | null;
  lastSyncedAt?: Date;
  lastSyncStatus?: 'ok' | 'error' | null;
  lastSyncError?: string | null;
  /** Logs this integration has created, for the settings summary. */
  syncedLogCount?: number;
  /** Set after the first successful full-history import. */
  fullSyncCompletedAt?: Date;
  /** Choice made for locally tracked anime during the first full import. */
  fullSyncIncludeExistingMedia?: boolean;
}

export interface IUserModeration {
  rankingBanned: boolean;
  banned: boolean;
  banReason?: string;
  updatedAt?: Date;
  updatedBy?: Types.ObjectId;
  updatedByUsername?: string;
  history?: IUserModerationHistoryItem[];
}

export interface IUserModerationHistoryItem {
  field: 'rankingBanned' | 'banned' | 'banReason';
  previousValue: boolean | string;
  newValue: boolean | string;
  reasonSnapshot?: string;
  updatedAt: Date;
  updatedBy?: Types.ObjectId;
  updatedByUsername?: string;
}

export interface IUserMediaStatus extends Document {
  user: Types.ObjectId;
  mediaId: string;
  type:
    | 'anime'
    | 'manga'
    | 'light-novel'
    | 'vn'
    | 'video'
    | 'movie'
    | 'tv show'
    | 'game'
    | 'book';
  status?:
    | 'completed'
    | 'dropped'
    | 'paused'
    | 'planning'
    | 'in_progress'
    | null;
  completed: boolean;
  completedAt?: Date | null;
  autoCompleteSuppressed?: boolean;
  /**
   * Set when the user removes the media from their immersion list without
   * deleting its logs. Hides the entry from getImmersionList. Cleared as soon as
   * the user logs the media again or sets a status on it explicitly.
   */
  hiddenFromList?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPatreonEvent {
  data: {
    attributes: {
      campaign_lifetime_support_cents: number;
      currently_entitled_amount_cents: number;
      email: string;
      full_name: string;
      is_follower: boolean;
      last_charge_date: Date;
      last_charge_status: string;
      lifetime_support_cents: number;
      next_charge_date: Date;
      note: string;
      patron_status: string;
      pledge_cadence: number;
      pledge_relationship_start: Date;
      will_pay_amount_cents: number;
    };
    id: string;
    relationships: {
      address: {
        data?: unknown[];
      };
      campaign: {
        data: {
          id: number;
          type: string;
        };
        links: {
          related: string;
        };
      };
      currently_entitled_tiers: {
        data: unknown[];
      };
      user: {
        data: {
          id: number;
          type: string;
        };
        links: {
          related: string;
        };
      };
    };
    type: string;
  };
  included: {
    attributes:
      | {
          created_at: Date;
          creation_name: string;
          discord_server_id?: string;
          google_analytics_id?: string;
          has_rss: boolean;
          has_sent_rss_notify: boolean;
          image_small_url: string;
          image_url: string;
          is_charged_immediately: boolean;
          is_monthly: boolean;
          is_nsfw: boolean;
          main_video_embed?: string;
          main_video_url?: string;
          one_liner?: string;
          patron_count: number;
          pay_per_name: string;
          pledge_url: string;
          published_at: Date;
          rss_artwork_url?: string;
          rss_feed_title?: string;
          summary: string;
          thanks_embed?: string;
          thanks_msg?: string;
          thanks_video_url?: string;
          url: string;
          vanity: string;
        }
      | {
          attributes: {
            about: string;
            created: Date;
            first_name: string;
            full_name: string;
            hide_pledges: boolean;
            image_url: string;
            is_creator: boolean;
            last_name: string;
            like_count: number;
            social_connections: {
              deviantart?: string;
              discord?: string;
              facebook?: string;
              google?: string;
              instagram?: string;
              reddit?: string;
              spotify?: string;
              twitch?: string;
              twitter?: string;
              vimeo?: string;
              youtube?: string;
            };
            thumb_url: string;
            url: string;
            vanity?: string;
          };
          id: number;
          type: string;
        }[];
  };
  links: {
    self: string;
  };
}

export interface IPatreonIncludedTier {
  id: string;
  type: 'tier';
  attributes: {
    title: string;
    amount_cents: number;
  };
}

export interface IPatreonIncludedMember {
  id: string;
  type: 'member';
  attributes?: {
    patron_status: 'active_patron' | 'former_patron' | string | null;
    currently_entitled_amount_cents: number | null;
    pledge_relationship_start?: string | Date | null;
  };
  relationships?: {
    campaign?: {
      data?: {
        id: string;
        type: 'campaign';
      };
      links: {
        related: string;
      };
    };
    currently_entitled_tiers?: {
      data?: Array<{
        id: string;
        type: 'tier';
      }>;
    };
  };
}

export interface IPatreonIdentityResponse {
  data: {
    id: string;
    type: 'user';
    attributes: {
      email: string | null;
      full_name: string | null;
      is_email_verified?: boolean; // Patreon la envía solo si aplica
    };
    relationships: {
      memberships?: {
        data: Array<{
          id: string;
          type: 'membership';
        }>;
      };
    };
  };

  included?: Array<IPatreonIncludedMember | IPatreonIncludedTier>;

  links?: {
    self: string;
  };
}

export interface IUser extends Document {
  _id: Types.ObjectId;
  avatar?: string;
  banner?: string;
  about?: string;
  pinnedActivity?: Types.ObjectId | null;
  username: string;
  /** Free text shown instead of the username, for example in kanji. It is not unique. */
  displayName?: string | null;
  email?: string;
  verified?: boolean;
  verificationToken?: string;
  verificationTokenExpiry?: Date;
  lastVerificationEmailSent?: Date;
  resetPasswordToken?: string;
  resetPasswordTokenExpiry?: Date;
  password: string;
  discordId?: string;
  clubs?: Types.ObjectId[];
  stats: IStats;
  manualImmersion?: {
    time: number;
    readingTime: number;
    listeningTime: number;
    chars: number;
  };
  titles: string[];
  roles: userRoles[];
  firstImport?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  settings?: IUserSettings;
  patreon?: IPatreonData;
  anilist?: IAnilistData;
  moderation?: IUserModeration;
  favorites?: IFavoriteEntry[];
  customization?: IUserCustomization;
  matchPassword: (enteredPassword: string) => Promise<boolean>;
}

export interface IFollow extends Document {
  follower: Types.ObjectId;
  following: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const ACTIVITY_TYPES = [
  'immersion_log',
  'notable_immersion_session',
  'media_started',
  'media_completed',
  'media_review',
  'journal_entry',
  'level_milestone',
  'streak_milestone',
  'achievement_unlocked',
  'personal_record',
  'goal_completed',
  'challenge_joined',
  'challenge_completed',
  'club_joined',
  'club_milestone',
  'club_challenge_started',
  'cooperative_goal_progress',
  'cooperative_goal_completed',
  'post',
  'duel_won'
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const SOCIAL_VISIBILITIES = [
  'public',
  'followers',
  'following',
  'private'
] as const;
export type SocialVisibility = (typeof SOCIAL_VISIBILITIES)[number];

export const COMMENT_PERMISSIONS = [
  'everyone',
  'followers',
  'following',
  'nobody'
] as const;
export type CommentPermission = (typeof COMMENT_PERMISSIONS)[number];

export interface ISocialPrivacySettings {
  profile: SocialVisibility;
  immersionActivity: SocialVisibility;
  statistics: SocialVisibility;
  commenting?: CommentPermission;
  /** Show the current Desktop Companion or extension session on the profile. A missing value means true. */
  immersionPresence?: boolean;
}

export const ACTIVITY_REACTIONS = ['like'] as const;
export type ActivityReactionType = (typeof ACTIVITY_REACTIONS)[number];

export interface IActivity extends Document {
  actor: Types.ObjectId;
  type: ActivityType;
  targetType: string;
  targetId: Types.ObjectId;
  club?: Types.ObjectId | null;
  metadata?: Record<string, unknown>;
  visibility: SocialVisibility;
  importance: 'normal' | 'important';
  dedupeKey?: string;
  reactionCounts: Partial<Record<ActivityReactionType, number>>;
  commentCount: number;
  occurredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const POST_IMAGE_SOURCES = ['external', 'hosted'] as const;
export type PostImageSource = (typeof POST_IMAGE_SOURCES)[number];

export interface IPostImage {
  _id: Types.ObjectId;
  url: string;
  source: PostImageSource;
  width?: number;
  height?: number;
  uploadedAt?: Date;
}

export const POST_BORDER_STYLES = [
  'none',
  'solid',
  'dashed',
  'dotted',
  'double',
  'gradient',
  'glow',
] as const;
export type PostBorderStyle = (typeof POST_BORDER_STYLES)[number];

export const POST_BACKGROUND_TYPES = ['none', 'color', 'pattern', 'image'] as const;
export type PostBackgroundType = (typeof POST_BACKGROUND_TYPES)[number];

export const POST_BACKGROUND_PATTERNS = [
  'dots',
  'grid',
  'stripes',
  'checks',
  'zigzag',
  'seigaiha',
] as const;
export type PostBackgroundPattern = (typeof POST_BACKGROUND_PATTERNS)[number];

export interface IPostDecoration {
  border: {
    style: PostBorderStyle;
    color1: string;
    color2: string;
  };
  background: {
    type: PostBackgroundType;
    color: string;
    pattern: PostBackgroundPattern;
    patternColor: string;
    /** Fill the pattern background with `color`. */
    patternBackdrop: boolean;
    /** 0 to 100. It applies to the whole background layer. */
    opacity: number;
    image?: {
      url: string;
      source: PostImageSource;
      uploadedAt?: Date;
    } | null;
  };
}

export interface IPost extends Document {
  author: Types.ObjectId;
  content: string;
  images: IPostImage[];
  visibility: SocialVisibility;
  sensitive: boolean;
  decoration?: IPostDecoration | null;
  editedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IActivityReaction extends Document {
  activity: Types.ObjectId;
  user: Types.ObjectId;
  type: ActivityReactionType;
  createdAt: Date;
  updatedAt: Date;
}

export interface IActivityComment extends Document {
  activity: Types.ObjectId;
  user: Types.ObjectId;
  parentComment?: Types.ObjectId | null;
  parentCommentPreview?: {
    _id: string;
    user: { _id: string; username: string; avatar?: string };
    content: string;
  } | null;
  content: string;
  likeCount: number;
  editedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IActivityCommentLike extends Document {
  comment: Types.ObjectId;
  user: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMediaTitle {
  contentTitleNative: string;
  contentTitleRomaji?: string;
  contentTitleEnglish?: string;
}

export interface IMediaDescription {
  description: string;
  language: 'eng' | 'jpn' | 'spa';
}

export interface IMediaScreenshot {
  url: string;
  thumbnailUrl: string;
  width: number | null;
  height: number | null;
  /** true when the community rates the image suggestive or explicit, or brutal */
  isAdult: boolean;
}

export interface IMediaDocument {
  _id?: Types.ObjectId;
  contentId: string;
  title: IMediaTitle;
  contentImage?: string;
  coverImage?: string;
  description?: IMediaDescription[];
  type:
    | 'anime'
    | 'manga'
    | 'light-novel'
    | 'vn'
    | 'video'
    | 'movie'
    | 'tv show'
    | 'game'
    | 'book';
  episodes?: number;
  episodeDuration?: number;
  /** Anime only: AniList airing window (end is null while still airing) */
  airingStartDate?: Date | null;
  airingEndDate?: Date | null;
  /** VN only: year of the earliest known release, from the VNDB dump */
  releaseYear?: number | null;
  /** VN only: screenshot references on the VNDB CDN, from the VNDB dump */
  screenshots?: IMediaScreenshot[];
  genres?: string[];
  chapters?: number;
  characters?: number;
  volumes?: number;
  seasons?: number;
  runtime?: number;
  igdbUpdatedAt?: number;
  platforms?: string[];
  // Book specific fields (Google Books)
  pageCount?: number;
  authors?: string[];
  publishedDate?: string;
  synonyms?: string[];
  isAdult: boolean;
  isAdultImage?: boolean;
  /** Native Jiten difficulty (0-6 scale), lazily cached from the Jiten API. */
  jitenDifficulty?: number | null;
  jitenSyncedAt?: Date | null;
  /** Manually selected Jiten deck, when automatic matching is incorrect. */
  jitenDeckId?: number | null;
  lastLogDate?: Date;
  /** Date of the first log of the requesting user for this media (immersion list only). */
  firstLogDate?: Date;
  /** Number of the requesting user's logs for this media (immersion list only). */
  logCount?: number;
  /** Total XP earned from those logs (immersion list only). */
  totalXp?: number;
  /** Characters, episodes, and minutes logged for this media (immersion list only). */
  totalChars?: number;
  totalEpisodes?: number;
  totalTime?: number;
  isCompleted?: boolean;
  completedAt?: Date | null;
  autoCompleteSuppressed?: boolean;
  mediaStatus?:
    | 'completed'
    | 'dropped'
    | 'paused'
    | 'planning'
    | 'in_progress'
    | null;
}

export interface IImportLogs {
  forced: boolean;
  logs: ILog[];
}

export type MediaRequestStatus = 'pending' | 'approved' | 'rejected';

export type MediaRequestType =
  | 'anime'
  | 'manga'
  | 'light-novel'
  | 'vn'
  | 'video'
  | 'movie'
  | 'tv show'
  | 'game'
  | 'book';

export interface IMediaRequest {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  title: IMediaTitle;
  type: MediaRequestType;
  description?: IMediaDescription[];
  referenceUrl?: string;
  coverImage?: string;
  isAdult: boolean;
  note?: string;
  status: MediaRequestStatus;
  reviewedBy?: Types.ObjectId | null;
  reviewNote?: string;
  reviewedAt?: Date | null;
  /** Set when approved: the contentId/type of the Media doc that was created. */
  createdMediaContentId?: string | null;
  createdMediaType?: MediaRequestType | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IReport {
  _id: Types.ObjectId;
  /** Null when the reporter deleted the account. */
  reporter: Types.ObjectId | null;
  targetType: ReportTargetType;
  reason: UserReportReason | MediaReportReason;
  details?: string;
  reportedUser: Types.ObjectId | null;
  media: { contentId: string; type: string; title: string } | null;
  changes: (MediaChange & { applied: boolean })[];
  status: ReportStatus;
  reviewedBy: Types.ObjectId | null;
  reviewedAt: Date | null;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IStats {
  userLevel: number;
  userXp: number;
  userXpToNextLevel: number;
  userXpToCurrentLevel: number;
  readingXp: number;
  readingLevel: number;
  readingXpToNextLevel: number;
  readingXpToCurrentLevel: number;
  listeningXp: number;
  listeningLevel: number;
  listeningXpToNextLevel: number;
  listeningXpToCurrentLevel: number;
  currentStreak: number;
  longestStreak: number;
  lastStreakDate: Date | null;
}

/**
 * Post-log celebration payload returned inline by createLog so the client can
 * play the full feedback sequence (XP roll-up, level up, rank overtakes)
 * without refetching the user.
 */
export interface ILogCelebration {
  xpGained: number;
  streak: number;
  levelUp?: { from: number; to: number };
  xp: {
    current: number;
    toCurrentLevel: number;
    toNextLevel: number;
    level: number;
  };
  rank?: {
    timeframe: 'month';
    rank: number;
    previousRank: number;
    overtaken: { username: string; avatar?: string; xp: number }[];
  };
  duels?: {
    _id: string;
    metric: DuelMetric;
    target: number;
    mediaType: string | null;
    rival: { username: string; avatar?: string };
    /** Number of other participants besides `rival`. */
    others: number;
    gained: number;
    you: number;
    rivalProgress: number;
    outcome: 'won' | 'lost' | 'draw' | null;
  }[];
}

export interface SearchAnilistArgs {
  search?: string | null;
  ids?: number[] | null;
  type?: 'ANIME' | 'MANGA' | null;
  format?:
    | 'TV'
    | 'TV_SHORT'
    | 'MOVIE'
    | 'SPECIAL'
    | 'OVA'
    | 'ONA'
    | 'MUSIC'
    | 'MANGA'
    | 'NOVEL'
    | 'ONE_SHOT'
    | null;
}

export interface IEditedFields {
  episodes?: number;
  pages?: number;
  chars?: number;
  time?: number;
  volume?: number;
  xp?: number;
}

/** AniList dates can be partially unknown: any component may be null. */
export interface AnilistFuzzyDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

export interface AnilistSearchResult {
  Page: {
    pageInfo: {
      total: number;
      currentPage: number;
      lastPage: number;
      hasNextPage: boolean;
      perPage: number;
    };
    media: {
      id: number;
      title: {
        romaji: string;
        english: string;
        native: string;
      };
      format: 'NOVEL' | 'MANGA' | 'ONE_SHOT';
      type: 'ANIME' | 'MANGA';
      coverImage: {
        extraLarge: string;
        medium: string;
        large: string;
        color: string;
      };
      synonyms: string[];
      episodes?: number;
      duration?: number;
      chapters?: number;
      volumes?: number;
      isAdult: boolean;
      bannerImage: string;
      siteUrl: string;
      description: string;
      startDate?: AnilistFuzzyDate | null;
      endDate?: AnilistFuzzyDate | null;
    }[];
  };
}

export interface ITag extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  name: string;
  color: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IXpBreakdown {
  baseXp: number;
  timeCreditedMin: number;
  difficulty: number | null;
  categoryLevelAt: number;
  /** Effective comfort point (0-100) used for the multiplier. */
  comfortAt?: number | null;
  /** Difficulty (0-100) where the full challenge bonus is reached. */
  targetDifficulty?: number | null;
  multiplier: number;
  version: number;
}

export interface ILog extends Document {
  createdAt?: Date;
  updatedAt?: Date;
  user: Types.ObjectId;
  type:
    | 'light-novel'
    | 'reading'
    | 'anime'
    | 'vn'
    | 'video'
    | 'manga'
    | 'audio'
    | 'movie'
    | 'other'
    | 'tv show'
    | 'game'
    | 'book';
  mediaId?: string;
  /** VN only: the route the user read in this log */
  vnRoute?: Types.ObjectId | null;
  /** VN only: the ending the user read in this log */
  vnEnding?: Types.ObjectId | null;
  matchDismissed?: boolean;
  manabeId?: string;
  /** AniList ListActivity this log was synced from: the dedupe key. */
  anilistActivityId?: number;
  /**
   * Episode range the source AniList activity covered (inclusive). Stored so a
   * later merged activity: AniList replaces the originals with a new id
   * spanning the combined range: can be recognised as superseding this log
   * instead of being written as a duplicate.
   */
  anilistProgressStart?: number;
  anilistProgressEnd?: number;
    clientOperationId?: string;
    clientOperationFinalized?: boolean;
  mediaTitle?: string;
  xp: number;
  private: boolean;
  isAdult: boolean;
  description?: string;
  playlistBatchId?: string;
  playlistBatchTitle?: string;
  editedFields?: IEditedFields | null;
  xpBreakdown?: IXpBreakdown | null;
  episodes?: number;
  volume?: number;
  pages?: number;
  chars?: number;
  time?: number;
  unknownDate?: boolean;
  date: Date;
  tags?: Types.ObjectId[];
}

export interface IContentMedia {
  contentId: string;
  contentImage?: string;
  coverImage?: string;
  contentTitleNative: string;
  contentTitleRomaji?: string;
  contentTitleEnglish: string;
  description?: {
    description: string;
    language: 'eng' | 'jpn' | 'spa';
  }[];
  type:
    | 'anime'
    | 'manga'
    | 'light-novel'
    | 'vn'
    | 'video'
    | 'movie'
    | 'game'
    | 'book';
  episodes?: number;
  episodeDuration?: number;
  chapters?: number;
  characters?: number;
  volumes?: number;
  runtime?: number;
  igdbUpdatedAt?: number;
  platforms?: string[];
  pageCount?: number;
  authors?: string[];
  publishedDate?: string;
  synonyms?: string[] | null;
  isAdult: boolean;
  isAdultImage?: boolean;
  date?: Date | null;
  // YouTube specific fields
  channelId?: string;
  channelTitle?: string;
  channelImage?: string;
  channelDescription?: string;
}

export interface ICreateLog extends ILog {
  mediaData?: IContentMedia;
}

export interface IUpdateRequest {
  username?: string;
  /** An empty string or null removes the display name. */
  displayName?: string | null;
  email?: string;
  password?: string;
  newPassword?: string;
  newPasswordConfirm?: string;
  discordId?: string;
  blurAdultContent?: string;
  hideAdultFromSearch?: string;
  hideUnmatchedLogsAlert?: string;
  hideRankingFeatures?: string;
  hiddenRecentMedia?: string;
  timezone?: string;
  weekStartsOn?: string;
  dayStartHour?: string;
  // string, not SupportedLanguage: PUT /users is multipart/form-data
  language?: string;
  about?: string;
  avatarCrop?: string;
  bannerCrop?: string;
  removeAvatar?: string;
  removeBanner?: string;
}

export interface IRegister {
  username: string;
  email?: string;
  password: string;
  passwordConfirmation: string;
  timezone?: string;
  language?: string;
}

export interface ILogin {
  login: string;
  password: string;
}

export interface IRequest<Type> extends Request {
  body: Type;
}

export interface TMWLog {
  'Log ID': string;
  'Media Type': string;
  'Media Name': string;
  Comment: string;
  'Amount Logged': string;
  'Points Received': string;
  'Log Date': string;
}

export interface ManabeTSVLog {
  Fecha: string; // Date
  Medio: string; // Media type
  Cantidad: string; // Quantity/Amount
  Descripción: string; // Description
  Puntos: string; // Points
  Caracteres: string; // Characters
  Tiempo: string; // Time (in minutes)
}

export interface VNCRLog {
  id: number;
  user_id: string;
  guild_id: string;
  name: string;
  primary_type: 'listening' | 'reading';
  media_type: 'anime' | 'manga' | 'visual_novel' | 'book';
  duration: number; // in seconds
  date: string;
  created_at: string;
  meta: {
    characters?: number;
    pages?: number;
    episodes?: number;
    episode_duration?: number;
    reading_speed?: number;
    anilist_id?: number;
    anilist?: {
      id: number;
      titles: {
        native: string;
        romaji: string;
        english: string;
      };
    };
    vn?: {
      id: string;
      titles: {
        ja: string;
        romaji: string;
        en: string;
      };
    };
  };
}

export interface OtherCSVLog {
  date: string;
  type: string;
  time?: string;
  characters?: string;
  episodes?: string;
  pages?: string;
  description?: string;
  tags?: string;
  mediaId?: string;
}

/**
 * Kechimochi's activity export. The current export has no `Media Type` column:
 * the medium is described by `Media Variant` (most specific, e.g. "Light Novel")
 * and the activity by `Activity Type` / `Default Activity Type` ("Reading",
 * "Watching"). `Media Type` is kept optional for older exports.
 */
export interface KechimochiCSVLog {
  Date: string;
  'Log Name': string;
  Duration: string;
  Language?: string;
  Characters?: string;
  'Activity Type'?: string;
  'Default Activity Type'?: string;
  'Media Variant'?: string;
  'Media Type'?: string;
  Notes?: string;
}

export interface IDailyGoal extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  type: 'time' | 'chars' | 'episodes' | 'pages';
  mediaType?: ILog['type'] | null;
  cadence: 'daily' | 'weekly';
  target: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IDailyGoalProgress {
  date: string;
  time: number;
  chars: number;
  episodes: number;
  pages: number;
  completed: {
    time: boolean;
    chars: boolean;
    episodes: boolean;
    pages: boolean;
  };
}

export interface ILongTermGoal extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  type: 'time' | 'chars' | 'episodes' | 'pages';
  mediaType?: ILog['type'] | null;
  totalTarget: number;
  targetDate: Date;
  displayTimeframe: 'daily' | 'weekly' | 'monthly';
  startDate: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ILongTermGoalProgress {
  goalId: Types.ObjectId;
  totalProgress: number;
  requiredPerTimeframe: number;
  remainingDays: number;
  remainingTarget: number;
  isOnTrack: boolean;
  timeframeName: string;
  progressToday?: number;
  progressThisWeek?: number;
  progressThisMonth?: number;
}

export type ImmersionForecastMetric =
  | 'chars'
  | 'pages'
  | 'volumes'
  | 'episodes'
  | 'minutes';

export type ImmersionForecastTargetSource =
  | 'media'
  | 'jiten'
  | 'google_books'
  | 'manual';

export type ImmersionForecastStatus =
  | 'on_track'
  | 'behind'
  | 'completed'
  | 'overdue';

export interface IImmersionForecast extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  mediaId: string;
  mediaType: IMediaDocument['type'];
  metric: ImmersionForecastMetric;
  targetTotal: number;
  targetSource: ImmersionForecastTargetSource;
  startingProgress: number;
  targetDate: Date;
  timezone: string;
  planStartedAt?: Date;
  mediaTitle: string;
  mediaImage?: string;
  episodeDuration?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IImmersionForecastProgress {
  currentProgress: number;
  remaining: number;
  percentage: number;
  remainingDays: number;
  requiredPerDay: number;
  behindBy: number;
  status: ImmersionForecastStatus;
  estimatedMinutes: number | null;
  paceStatus: 'available' | 'insufficient_data';
}

export type ClubRole =
  | 'owner'
  | 'leader'
  | 'moderator'
  | 'event_manager'
  | 'member';

export type ClubPermission =
  | 'manage_members'
  | 'moderate_content'
  | 'create_challenges'
  | 'manage_media'
  | 'pin_posts'
  | 'manage_settings';

export interface IClubMember {
  user: Types.ObjectId;
  role: ClubRole;
  joinedAt: Date;
  status: 'active' | 'pending' | 'banned';
}

export interface IClubMediaCandidate {
  mediaId: string;
  unknownDate?: boolean;
  title: string;
  description?: string;
  image?: string;
  addedBy: Types.ObjectId;
  addedAt?: Date;
  votes: Types.ObjectId[];
  isAdult?: boolean;
}

export interface IClubMediaVoting {
  _id?: Types.ObjectId;
  club: Types.ObjectId;
  title: string;
  description?: string;
  mediaType:
    | 'anime'
    | 'manga'
    | 'light-novel'
    | 'vn'
    | 'video'
    | 'movie'
    | 'game'
    | 'book'
    | 'custom';
  customMediaType?: string;
  candidateSubmissionType: 'manual' | 'member_suggestions';
  suggestionStartDate?: Date;
  suggestionEndDate?: Date;
  votingStartDate: Date;
  votingEndDate: Date;
  consumptionStartDate: Date;
  consumptionEndDate: Date;
  status:
    | 'setup'
    | 'suggestions_open'
    | 'suggestions_closed'
    | 'voting_open'
    | 'voting_closed'
    | 'completed';
  isActive: boolean;
  createdBy: Types.ObjectId;
  candidates: IClubMediaCandidate[];
  winnerCandidate?: {
    mediaId: string;
    title: string;
    description?: string;
    image?: string;
  };
  completedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IClubMedia {
  _id?: Types.ObjectId;
  mediaId?: string;
  mediaType:
    | 'anime'
    | 'manga'
    | 'light-novel'
    | 'vn'
    | 'video'
    | 'movie'
    | 'game'
    | 'book';
  title: string;
  description?: string;
  startDate: Date;
  endDate: Date;
  isActive: boolean;
  addedBy: Types.ObjectId;
  votingId?: Types.ObjectId;
  votes: Array<{
    user: Types.ObjectId;
    vote: number;
  }>;
  mediaDocument?: IMediaDocument;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IClubGoal {
  _id?: Types.ObjectId;
  title?: string;
  description?: string;
  createdBy?: Types.ObjectId;
  type: 'time' | 'chars' | 'episodes' | 'pages';
  target: number;
  period: 'weekly' | 'monthly' | 'custom' | 'indefinite';
  currentProgress: number;
  isActive: boolean;
  startDate?: Date;
  endDate?: Date;
  completedAt?: Date;
  createdAt?: Date;
}

export const DUEL_METRICS = [
  'time',
  'chars',
  'pages',
  'episodes',
  'streak'
] as const;
export type DuelMetric = (typeof DUEL_METRICS)[number];
export const DUEL_STATUSES = [
  'pending',
  'active',
  'completed',
  'declined',
  'cancelled',
  'expired'
] as const;
export type DuelStatus = (typeof DUEL_STATUSES)[number];
/**
 * What counts toward a duel. `types` limits logs to media types, `media` to
 * works that all participants share, and `personal` to works that each
 * participant chooses.
 */
export const DUEL_SCOPES = ['any', 'types', 'media', 'personal'] as const;
export type DuelScope = (typeof DUEL_SCOPES)[number];
export const DUEL_VISIBILITIES = ['private', 'public'] as const;
export type DuelVisibility = (typeof DUEL_VISIBILITIES)[number];
export const DUEL_PARTICIPANT_STATUSES = [
  'invited',
  'accepted',
  'declined',
  'forfeited',
  'expired'
] as const;
export type DuelParticipantStatus = (typeof DUEL_PARTICIPANT_STATUSES)[number];

export interface IDuelMedia {
  mediaId: string;
  mediaType: string;
  title: {
    contentTitleNative: string;
    contentTitleRomaji?: string | null;
    contentTitleEnglish?: string | null;
  };
  image?: string | null;
  isAdult?: boolean;
}

export interface IDuelParticipant {
  user: Types.ObjectId;
  status: DuelParticipantStatus;
  joinedAt?: Date;
  respondedAt?: Date;
  /** Works that this participant chose. Only the `personal` scope uses them. */
  media: IDuelMedia[];
}

export interface IDuel extends Document {
  _id: Types.ObjectId;
  /** The user who created the duel. */
  challenger: Types.ObjectId;
  /** Legacy one-on-one opponent. New duels keep everyone in `participants`. */
  opponent?: Types.ObjectId | null;
  participants: IDuelParticipant[];
  visibility: DuelVisibility;
  scope?: DuelScope;
  metric: DuelMetric;
  target: number;
  /** Legacy single media type. New duels use `mediaTypes`. */
  mediaType?: string | null;
  mediaTypes: string[];
  /** Works that all participants share in the `media` scope. */
  media: IDuelMedia[];
  /** 0 means an open-ended streak duel. It has no `endDate`. */
  durationDays: number;
  status: DuelStatus;
  startDate?: Date;
  endDate?: Date;
  acceptedAt?: Date;
  winner?: Types.ObjectId | null;
  isDraw: boolean;
  /** Participants who share a draw. Legacy draws leave it empty, and then everyone drew. */
  drawn: Types.ObjectId[];
  /** Participants who agreed to call off an active duel. */
  callOffVotes: Types.ObjectId[];
  finishedAt?: Date;
  rematchOf?: Types.ObjectId | null;
  /** Pending challenges expire at this instant. */
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const CLUB_CHALLENGE_METRICS = [
  'time',
  'chars',
  'pages',
  'episodes',
  'active_days'
] as const;
export type ClubChallengeMetric = (typeof CLUB_CHALLENGE_METRICS)[number];
export type ClubObjectiveMode = 'collective' | 'individual';
export type ClubObjectivePeriod =
  | 'weekly'
  | 'monthly'
  | 'custom'
  | 'indefinite';
export type ClubChallengeScope = 'global' | 'official' | 'club';
export type ClubChallengeStatus =
  | 'scheduled'
  | 'active'
  | 'completed'
  | 'cancelled';
export type ClubChallengeVisibility = 'public' | 'members';

export interface IClubChallenge extends Document {
  _id: Types.ObjectId;
  title: string;
  description: string;
  creator: Types.ObjectId;
  club?: Types.ObjectId | null;
  mode: ClubObjectiveMode;
  period?: ClubObjectivePeriod;
  /** Links legacy embedded club goals to their unified objective. */
  legacyGoalId?: Types.ObjectId;
  scope: ClubChallengeScope;
  startDate: Date;
  endDate: Date;
  metric: ClubChallengeMetric;
  goal: number;
  participants: Types.ObjectId[];
  completedParticipants: Types.ObjectId[];
  status: ClubChallengeStatus;
  visibility: ClubChallengeVisibility;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMediaReview extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  mediaContentId: string;
  mediaType:
    | 'anime'
    | 'manga'
    | 'light-novel'
    | 'vn'
    | 'video'
    | 'movie'
    | 'tv show'
    | 'game'
    | 'book';
  summary: string;
  content: string;
  rating?: number;
  hasSpoilers: boolean;
  likes: Types.ObjectId[];
  editedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IClub extends Document {
  _id: Types.ObjectId;
  name: string;
  description?: string;
  avatar?: string;
  banner?: string;
  isPublic: boolean;
  level: number;
  totalXp: number;
  members: IClubMember[];
  currentMedia: IClubMedia[];
  clubGoals: IClubGoal[];
  pinnedActivities: Types.ObjectId[];
  pinnedObjective?: Types.ObjectId | null;
  tags: string[];
  memberLimit: number;
  rules?: string;
  isActive: boolean;
  legacyMediaVotings?: IClubMediaVoting[];
  migratedMediaVotingsAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ICreateClubRequest {
  name: string;
  description?: string;
  isPublic?: boolean;
  tags?: string[];
  rules?: string;
  memberLimit?: number;
  clubGoals?: IClubGoal[];
}

export interface IClubResponse {
  _id: Types.ObjectId;
  name: string;
  description?: string;
  avatar?: string;
  banner?: string;
  isPublic: boolean;
  level: number;
  totalXp: number;
  members: IClubMember[];
  currentMedia: IClubMedia[];
  clubGoals: IClubGoal[];
  tags: string[];
  memberLimit: number;
  rules?: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  memberCount: number;
  isUserMember: boolean;
  userRole?: ClubRole;
  userStatus?: 'active' | 'pending' | 'banned';
}

export interface IClubListResponse {
  clubs: IClubResponse[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Every notification kind the platform can emit. Adding a new kind is a
 * one-line change here plus a `createNotification` call at the event source:
 * the API, the bell and the notifications page are all type-agnostic.
 */
export const NOTIFICATION_TYPES = [
  // Social
  'review_like',
  'review_comment',
  'comment_reply',
  'comment_like',
  'mention',
  'follow',
  'activity_reaction',
  'activity_comment',
  'media_recommendation',
  // Clubs
  'club_join_request',
  'club_join_approved',
  'club_join_rejected',
  'club_member_removed',
  'club_media_added',
  'club_voting_started',
  'club_voting_finished',
  'club_leadership_transferred',
  // Duels
  'duel_challenge',
  'duel_accepted',
  'duel_declined',
  'duel_won',
  'duel_lost',
  'duel_draw',
  'duel_joined',
  'duel_started',
  'duel_call_off',
  'duel_called_off',
  'duel_forfeit',
  // Media requests
  'media_request_approved',
  'media_request_rejected',
  // VN endings
  'vn_ending_approved',
  'vn_ending_rejected',
  // Reports
  'report_received',
  'report_resolved',
  'report_dismissed',
  // Progression
  'achievement_unlocked',
  'level_up',
  'goal_completed',
  'streak_lost',
  'insights_digest',
  // Platform
  'changelog',
  'system'
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Legacy derived sections (computed on read, not stored). Stored notifications
 * are grouped under `activity`.
 */
export type NotificationSectionType =
  | 'club_join_requests'
  | 'changelog'
  | 'activity';

export interface INotification extends Document {
  _id: Types.ObjectId;
  recipient: Types.ObjectId;
  actor?: Types.ObjectId | null;
  type: NotificationType;
  /**
   * English text, always written. Rows created before i18n have only this, and
   * the client falls back to it whenever a key is missing or unknown.
   */
  title: string;
  body?: string;
  /** Translation keys written alongside the English text (see `meta` for params). */
  titleKey?: string | null;
  bodyKey?: string | null;
  link?: string;
  image?: string;
  entityType?: string | null;
  entityId?: string | null;
  meta?: Map<string, string>;
  groupKey?: string | null;
  count: number;
  isRead: boolean;
  readAt?: Date | null;
  expireAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface INotificationSummaryItem {
  id: string;
  label: string;
  /** Translation key for `label`. The client falls back to `label` without it. */
  labelKey?: string;
  count: number;
  type: NotificationType | 'club_join_requests';
  meta?: Record<string, string>;
}

export interface INotificationSummarySection {
  type: NotificationSectionType;
  title: string;
  items: INotificationSummaryItem[];
}

export interface INotificationSummaryResponse {
  totalCount: number;
  sections: INotificationSummarySection[];
}

export interface IChangelogChange {
  type: 'feature' | 'improvement' | 'bugfix' | 'breaking';
  description: string;
}

export interface IChangelog extends Document {
  _id: Types.ObjectId;
  version: string;
  title: string;
  description: string;
  changes: IChangelogChange[];
  date: Date;
  createdBy: Types.ObjectId;
  published: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IManabeLogs {
  _id: string;
  descripcion: string;
  medio:
    | 'ANIME'
    | 'MANGA'
    | 'LECTURA'
    | 'TIEMPOLECTURA'
    | 'VN'
    | 'VIDEO'
    | 'AUDIO'
    | 'OUTPUT'
    | 'JUEGO'
    | 'LIBRO'
    | 'JUEGOLECTURA';
  tiempo?: number;
  caracteres?: number;
  parametro: number;
  createdAt: string;
  officialId?: string;
}

export interface ITextLine {
  id: string;
  text: string;
  charsCount: number;
  createdAt: Date;
  /** Active TextHooker timer position when this line arrived. */
  elapsedSeconds?: number;
}

export type TextSessionAttentionMode = 'automatic' | 'manual' | 'off';

export interface ITextSessionIntelligenceSettings {
  mode: TextSessionAttentionMode;
  manualThresholdSeconds?: number;
  afkThresholdSeconds: number;
}

export interface ITextSessionAttentionPeriod {
  startSecond: number;
  endSecond: number;
  type: 'distracted' | 'afk';
}

export interface ITextSessionIntelligence {
  algorithmVersion: number;
  detectionMode: TextSessionAttentionMode;
  baselineIntervalSeconds: number | null;
  distractionThresholdSeconds: number | null;
  afkThresholdSeconds: number;
  focusedSeconds: number;
  distractedSeconds: number;
  afkSeconds: number;
  distractionCount: number;
  longestDistractionSeconds: number;
  focusPercentage: number;
  firstThirtyMinutesSpeed: number;
  lastThirtyMinutesSpeed: number;
  peakReadingSpeed: number;
  charactersPerMinute: number[];
  periods: ITextSessionAttentionPeriod[];
}

export interface ITextSessionHistoryEntry {
  loggedAt: Date;
  isShared: boolean;
  connectedUsersCount: number;
  linesLogged?: number;
  charactersLogged: number;
  readingSpeed: number;
  sessionSeconds: number;
  intelligence?: ITextSessionIntelligence;
}

export interface ITextSession extends Document {
  roomId: string;
  hostToken?: string;
  userId?: Types.ObjectId;
  mediaId?: Types.ObjectId;
  blankId?: string;
  name?: string;
  timerSeconds: number;
  lines: ITextLine[];
  sessionHistory: ITextSessionHistoryEntry[];
  createdAt: Date;
  updatedAt?: Date;
  expireAt?: Date;
}

export interface ISocketJoinRoomData {
  roomId: string;
  role: 'host' | 'guest';
  hostToken?: string;
  username?: string;
  userId?: string;
}

export interface ISocketLineData {
  id: string;
  text: string;
  japaneseCount: number;
  createdAt: Date;
  elapsedSeconds?: number;
}

export interface ISocketSendLineData {
  roomId: string;
  lineData: ISocketLineData;
}

export interface IServerToClientEvents {
  room_created: (data: { roomId: string; hostToken: string }) => void;
  room_joined: (data: { role: 'host' | 'guest'; roomId: string }) => void;
  load_history: (history: ISocketLineData[]) => void;
  error_message: (message: string) => void;
  room_users_update: (
    members: Array<{
      id: string;
      role: 'host' | 'guest';
      username?: string;
      userId?: string;
    }>
  ) => void;
  receive_line: (lineData: ISocketLineData) => void;
  lines_deleted: (data: { lineIds: string[] }) => void;
  lines_restored: (data: { lines: ISocketLineData[] }) => void;
}

export interface IClientToServerEvents {
  join_room: (data: string | ISocketJoinRoomData) => void;
  send_line: (data: ISocketSendLineData) => void;
  delete_lines: (data: { roomId: string; lineIds: string[] }) => void;
  restore_lines: (data: { roomId: string; lines: ISocketLineData[] }) => void;
}

export interface ISocketData {
  hostRooms?: Record<string, string>;
  user?: {
    userId?: string;
    username: string;
  };
  role?: 'host' | 'guest';
}

export interface IApiKey extends Document {
  _id: Types.ObjectId;
  key: string;
  keyPrefix: string;
  name: string;
  user: Types.ObjectId;
  lastUsedAt?: Date;
  expiresAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

// ─── Achievement System ──────────────────────────────────────────────────────

export type AchievementRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'secret';

export type AchievementCategory =
  | 'streaks'
  | 'immersion'
  | 'social'
  | 'milestone'
  | 'secret';

export type AchievementConditionType =
  | 'streak'
  | 'totalXp'
  | 'logCount'
  | 'mediaType'
  | 'level'
  | 'totalHours'
  | 'mediaTypeHours'
  | 'achievementCount'
  | 'logTimeRange'
  | 'logOnDate'
  | 'singleDayHours'
  | 'weeklyHours'
  | 'sessionsInDay'
  | 'platformAge'
  | 'clubsCreated'
  | 'clubMvp'
  | 'mediaTypesInWeek'
  | 'mediaReleasedBefore'
  | 'logDuringAiring'
  | 'clubsJoined'
  | 'distinctMediaCount'
  | 'consecutiveDaysWithHours'
  | 'singleSessionHours'
  | 'rapidSuccession'
  | 'streakComeback'
  | 'streakAfterBreak'
  | 'rankDethroned'
  | 'secretAchievementCount'
  | 'earlyAdopter'
  | 'completedMediaCount'
  | 'completedClubChallenges'
  | 'duelsWon'
  | 'readingListeningLevel'
  | 'readingListeningDays'
  | 'manualGrant';

export interface IAchievementCondition {
  type: AchievementConditionType;
  threshold?: number;
  /** For mediaType / mediaTypeHours conditions */
  mediaType?: string;
  /** For level conditions, names the stat: userLevel, readingLevel, or listeningLevel */
  stat?: string;
  /** For logTimeRange: hour range [startHour, endHour) in the user's timezone */
  startHour?: number;
  endHour?: number;
  /** For logOnDate: MM-DD pattern (e.g. '07-07' for Tanabata) */
  datePattern?: string;
  /** For mediaReleasedBefore: exclusive upper bound on the release year */
  year?: number;
  /** For mediaTypesInWeek: size of the rolling window in days (default 7) */
  days?: number;
  /** For consecutiveDaysWithHours: hours required on each day */
  hours?: number;
  /** For rapidSuccession: max gap between two logs, in seconds */
  seconds?: number;
}

export interface IAchievement extends Document {
  _id: Types.ObjectId;
  key: string;
  name: string;
  description: string;
  hint?: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  iconSlug: string;
  isSecret: boolean;
  isHidden: boolean;
  condition: IAchievementCondition;
  points: number;
  isActive: boolean;
  order: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IUserAchievement extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  achievement: Types.ObjectId;
  unlockedAt: Date;
  progress: number;
  notified: boolean;
  /** Granted by an admin: exempt from automatic revocation */
  manuallyGranted?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IAchievementCheckContext {
  trigger:
    | 'log'
    | 'streak'
    | 'levelup'
    | 'mediaComplete'
    | 'clubChallengeComplete'
    | 'duelComplete'
    | 'clubJoin'
    | 'manual';
  log?: ILog;
  streakValue?: number;
  levelValue?: number;
  /** Admin backfills should not create historical social activity entries. */
  recordActivity?: boolean;
}

export type MediaListMediaType =
  | 'anime'
  | 'manga'
  | 'light-novel'
  | 'vn'
  | 'video'
  | 'movie'
  | 'tv show'
  | 'game'
  | 'book';

export const MEDIA_RECOMMENDATION_STATUSES = [
  'pending',
  'viewed',
  'dismissed',
  'accepted'
] as const;

export type MediaRecommendationStatus =
  (typeof MEDIA_RECOMMENDATION_STATUSES)[number];

export interface IMediaRecommendation extends Document {
  sender: Types.ObjectId;
  recipient: Types.ObjectId;
  mediaId: string;
  mediaType: MediaListMediaType;
  message?: string;
  status: MediaRecommendationStatus;
  viewedAt?: Date | null;
  respondedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMediaListEntry {
  mediaId: string;
  mediaType: MediaListMediaType;
  note?: string;
  order: number;
  addedAt?: Date;
}

export interface IFavoriteEntry {
  mediaId: string;
  mediaType: MediaListMediaType;
  note?: string;
  order: number;
  addedAt?: Date;
}

export interface IMediaList extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  title: string;
  description?: string;
  isRanked: boolean;
  isPublic: boolean;
  entries: IMediaListEntry[];
  likes: Types.ObjectId[];
  commentCount: number;
  clonedFrom?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IMediaListComment extends Document {
  _id: Types.ObjectId;
  list: Types.ObjectId;
  user: Types.ObjectId;
  content: string;
  editedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}
