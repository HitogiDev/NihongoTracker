import { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import fac from 'fast-average-color-node';
import {
  downloadAverageColorImage,
  downloadCardImage,
} from '../services/remoteImage.js';
import {
  Anime,
  Manga,
  MediaBase,
  Reading,
  Movie,
  VideoGame,
  Book,
} from '../models/media.model.js';
import User from '../models/user.model.js';
import UserMediaStatus from '../models/userMediaStatus.model.js';
import MediaReview from '../models/mediaReview.model.js';
import { customError } from '../middlewares/errorMiddleware.js';
import { searchAnilist } from '../services/searchAnilist.js';
import { getIgdbGame, searchIgdb } from '../services/searchIgdb.js';
import {
  searchGoogleBooks,
  getGoogleBook,
} from '../services/searchGoogleBooks.js';
import {
  addMediaToIndex,
  MEDIA_INDEXES,
} from '../services/meilisearch/mediaIndex.js';
import { fetchJitenDetail } from '../services/jiten.js';
import {
  addDocuments,
  searchDocuments,
  multiSearchDocuments,
} from '../services/meilisearch/meiliSearch.js';
import {
  createNotification,
  decrementNotification,
  removeNotifications,
} from '../services/notifications.service.js';
import {
  recordReviewActivity,
} from '../services/activityEvents.service.js';
import { notifyMentionedUsers } from '../services/mentions.service.js';
import { deleteActivitiesBySource } from '../services/activity.service.js';
import type { IMediaDocument } from '../types.js';

/** Notify users that a review mentions. Reviews are public, so no access check is needed. */
async function notifyReviewMentions(input: {
  reviewId: string;
  content: string;
  previousContent?: string;
  summary: string;
  mediaType: string;
  contentId: string;
  actor: { _id: Types.ObjectId; username: string; avatar?: string };
}) {
  await notifyMentionedUsers({
    content: input.content,
    previousContent: input.previousContent,
    actor: input.actor,
    entityType: 'mediaReview',
    entityId: input.reviewId,
    link: `/review/${input.reviewId}`,
    title: `${input.actor.username} mentioned you in a review`,
    titleKey: 'social.mentionedInReview',
    body: input.summary,
    meta: { mediaType: input.mediaType, contentId: input.contentId },
  });
}

const REVIEW_SUMMARY_MIN_LENGTH = 20;
const REVIEW_SUMMARY_MAX_LENGTH = 150;
const REVIEW_CONTENT_MAX_LENGTH = 5000;

export async function getAverageColor(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { imageUrl } = req.query as { imageUrl: string };
    if (typeof imageUrl !== 'string' || !imageUrl) {
      return res.status(400).json({ message: 'Image URL is required' });
    }

    const color = await fac.getAverageColor(
      await downloadAverageColorImage(imageUrl),
      {
        algorithm: 'simple',
        mode: 'speed',
      }
    );

    return res.status(200).json(color);
  } catch (error) {
    return next(error as customError);
  }
}

export async function getCardImage(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { url } = req.query as { url?: string };
    if (typeof url !== 'string' || !url) {
      return res.status(400).json({ message: 'Image URL is required' });
    }
    const image = await downloadCardImage(url);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.status(200).send(image);
  } catch (error) {
    return next(error as customError);
  }
}

function normalizeMediaTypeParam(mediaType: string): string {
  const rawMediaType = mediaType.trim().toLowerCase();
  const mediaTypeMap: Record<string, string> = {
    game: 'game',
    'video game': 'game',
    videogame: 'game',
    // Legacy alias: light novels used to be stored/linked as 'reading'.
    reading: 'light-novel',
  };

  return mediaTypeMap[rawMediaType] ?? rawMediaType;
}

async function indexGameMediaForSearch(media: any[]) {
  if (!media.length) return;

  await addDocuments(
    'game',
    media.map((doc) => ({
      _id: String(doc._id),
      contentId: doc.contentId,
      title: doc.title,
      contentImage: doc.contentImage,
      coverImage: doc.coverImage,
      isAdult: doc.isAdult,
      synonyms: doc.synonyms || [],
      type: doc.type,
    }))
  );
}

async function resolveIgdbSearchResults(
  results: IMediaDocument[]
): Promise<any[]> {
  if (results.length === 0) return [];

  const contentIds = results.map((result) => result.contentId);
  const existingMedia = await MediaBase.find({
    type: 'game',
    contentId: { $in: contentIds },
  })
    .select('contentId title contentImage coverImage isAdult synonyms type')
    .lean();

  const existingIds = new Set(existingMedia.map((item) => item.contentId));
  const newMedia = results.filter((item) => !existingIds.has(item.contentId));

  if (newMedia.length > 0) {
    await Promise.all(
      newMedia.map((media) =>
        VideoGame.findOneAndUpdate(
          { contentId: media.contentId, type: 'game' },
          { $setOnInsert: media },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).exec()
      )
    );
  }

  const persistedMedia = await MediaBase.find({
    type: 'game',
    contentId: { $in: contentIds },
  })
    .select('contentId title contentImage coverImage isAdult synonyms type')
    .lean();

  await indexGameMediaForSearch(persistedMedia);

  const mediaByContentId = new Map(
    persistedMedia.map((media) => [media.contentId, media])
  );

  return contentIds
    .map((contentId) => mediaByContentId.get(contentId))
    .filter((media): media is (typeof persistedMedia)[number] => Boolean(media));
}

export async function getMedia(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { contentId, mediaType } = req.params;
    const requestedUsername =
      typeof req.query.username === 'string' ? req.query.username.trim() : '';

    if (!contentId) {
      return res.status(400).json({ message: 'Content ID is required' });
    }

    if (!mediaType) {
      return res.status(400).json({ message: 'Media type is required' });
    }

    const normalizedMediaType = normalizeMediaTypeParam(mediaType);
    const mediaQuery = { contentId, type: normalizedMediaType };

    const completionStatus = {
      isCompleted: false,
      completedAt: null as Date | null,
      autoCompleteSuppressed: false,
      mediaStatus: null as string | null,
    };

    // YouTube channels have no status
    if (requestedUsername && normalizedMediaType !== 'video') {
      const targetUser = await User.findOne({ username: requestedUsername })
        .select('_id')
        .lean();

      if (targetUser?._id) {
        const status = await UserMediaStatus.findOne({
          user: targetUser._id,
          mediaId: String(contentId),
          type: normalizedMediaType,
        })
          .select('completed completedAt autoCompleteSuppressed status')
          .lean();

        completionStatus.isCompleted = status?.completed ?? false;
        completionStatus.completedAt = status?.completedAt ?? null;
        completionStatus.autoCompleteSuppressed =
          status?.autoCompleteSuppressed ?? false;
        completionStatus.mediaStatus = status?.status ?? null;
      }
    }

    const media = await MediaBase.findOne(mediaQuery);

    const jitenResponse = await fetchJitenDetail(
      normalizedMediaType,
      contentId,
      media?.title?.contentTitleNative,
      media?.jitenDeckId
    );

    // Lazily cache the Jiten difficulty on the media doc so the XP engine can
    // apply the difficulty multiplier without live Jiten calls. Must stay on
    // the same field the backfill writes (`difficultyRaw`, see
    // services/jiten.ts): caching the rounded `difficulty` bucket here would
    // overwrite the precise value with a coarser one on every page view.
    if (media && jitenResponse?.data?.mainDeck) {
      const fetchedDifficulty = jitenResponse.data.mainDeck.difficultyRaw;
      if (
        typeof fetchedDifficulty === 'number' &&
        fetchedDifficulty >= 0 &&
        (media.jitenDifficulty == null ||
          Math.abs(media.jitenDifficulty - fetchedDifficulty) > 1e-6)
      ) {
        MediaBase.updateOne(
          { _id: media._id },
          { jitenDifficulty: fetchedDifficulty, jitenSyncedAt: new Date() }
        )
          .exec()
          .catch((err) =>
            console.warn('Failed to cache Jiten difficulty:', err)
          );
      }
    }

    // Backfill missing AniList metadata on existing records so details pages
    // do not keep showing Unknown for fields like volumes/episodes.
    if (
      media &&
      (normalizedMediaType === 'anime' ||
        normalizedMediaType === 'manga' ||
        normalizedMediaType === 'light-novel' ||
        normalizedMediaType === 'movie')
    ) {
      const needsAnimeFields =
        normalizedMediaType === 'anime' &&
        (media.episodes == null ||
          media.episodeDuration == null ||
          // Airing window was added later: fill it in for existing records
          media.airingStartDate == null);
      const needsMangaLikeFields =
        (normalizedMediaType === 'manga' ||
          normalizedMediaType === 'light-novel') &&
        (media.chapters == null || media.volumes == null);

      if (needsAnimeFields || needsMangaLikeFields) {
        const parsedContentId = Number.parseInt(contentId, 10);

        if (!Number.isNaN(parsedContentId)) {
          const refreshType =
            normalizedMediaType === 'anime' ? 'ANIME' : 'MANGA';
          const refreshFormat = null;

          try {
            const refreshedFromAnilist = await searchAnilist({
              ids: [parsedContentId],
              type: refreshType,
              format: refreshFormat,
            });

            const refreshedMedia = refreshedFromAnilist[0];
            if (refreshedMedia) {
              const metadataUpdates: Record<string, number | Date> = {};

              if (media.episodes == null && refreshedMedia.episodes != null) {
                metadataUpdates.episodes = refreshedMedia.episodes;
              }
              if (
                media.episodeDuration == null &&
                refreshedMedia.episodeDuration != null
              ) {
                metadataUpdates.episodeDuration =
                  refreshedMedia.episodeDuration;
              }
              if (
                media.airingStartDate == null &&
                refreshedMedia.airingStartDate != null
              ) {
                metadataUpdates.airingStartDate =
                  refreshedMedia.airingStartDate;
              }
              if (
                media.airingEndDate == null &&
                refreshedMedia.airingEndDate != null
              ) {
                metadataUpdates.airingEndDate = refreshedMedia.airingEndDate;
              }
              if (media.chapters == null && refreshedMedia.chapters != null) {
                metadataUpdates.chapters = refreshedMedia.chapters;
              }
              if (media.volumes == null && refreshedMedia.volumes != null) {
                metadataUpdates.volumes = refreshedMedia.volumes;
              }

              if (Object.keys(metadataUpdates).length > 0) {
                await MediaBase.updateOne(
                  { _id: media._id },
                  { $set: metadataUpdates }
                );
                Object.assign(media, metadataUpdates);
              }
            }
          } catch (error) {
            // This record already exists locally. AniList enrichment is
            // optional, so an upstream outage or blocked IP must not turn a
            // usable media-details response into a 500.
            console.warn(
              `Failed to refresh AniList metadata for ${normalizedMediaType}/${contentId}:`,
              error instanceof Error ? error.message : error
            );
          }
        }
      }
    }

    if (
      !media &&
      (normalizedMediaType === 'anime' ||
        normalizedMediaType === 'manga' ||
        normalizedMediaType === 'light-novel' ||
        normalizedMediaType === 'movie')
    ) {
      const searchType =
        normalizedMediaType === 'movie' || normalizedMediaType === 'anime'
          ? 'ANIME'
          : 'MANGA';
      const searchFormat = normalizedMediaType === 'movie' ? 'MOVIE' : null;

      const mediaAnilist = await searchAnilist({
        ids: [parseInt(contentId, 10)],
        type: searchType,
        format: searchFormat,
      });

      if (mediaAnilist.length > 0) {
        if (normalizedMediaType === 'anime') {
          await Anime.insertMany(mediaAnilist, {
            ordered: false,
          });
        } else if (normalizedMediaType === 'manga') {
          await Manga.insertMany(mediaAnilist, {
            ordered: false,
          });
        } else if (normalizedMediaType === 'light-novel') {
          await Reading.insertMany(mediaAnilist, {
            ordered: false,
          });
        } else if (normalizedMediaType === 'movie') {
          await Movie.insertMany(mediaAnilist, {
            ordered: false,
          });
        }
        return res.status(200).json({
          ...mediaAnilist[0],
          ...completionStatus,
          jiten: jitenResponse ? jitenResponse.data : null,
        });
      }
      return res.status(404).json({ message: 'Media not found' });
    }

    if (!media && normalizedMediaType === 'game') {
      const parsedIgdbId = contentId.startsWith('igdb-')
        ? Number.parseInt(contentId.slice(5), 10)
        : Number.parseInt(contentId, 10);

      if (!Number.isNaN(parsedIgdbId)) {
        const igdbMedia = await getIgdbGame(parsedIgdbId);

        if (igdbMedia) {
          const savedMedia = await VideoGame.findOneAndUpdate(
            { contentId: igdbMedia.contentId, type: 'game' },
            { $setOnInsert: igdbMedia },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          );

          if (savedMedia) {
            await indexGameMediaForSearch([savedMedia]);

            return res.status(200).json({
              ...savedMedia.toObject(),
              ...completionStatus,
              jiten: null,
            });
          }
        }
      }

      return res.status(404).json({ message: 'Media not found' });
    }

    if (!media && normalizedMediaType === 'book') {
      const googleBook = await getGoogleBook(contentId);

      if (googleBook) {
        const savedMedia = await Book.findOneAndUpdate(
          { contentId: googleBook.contentId, type: 'book' },
          { $setOnInsert: googleBook },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        if (savedMedia) {
          await addMediaToIndex(savedMedia.toObject());

          return res.status(200).json({
            ...savedMedia.toObject(),
            ...completionStatus,
            jiten: null,
          });
        }
      }

      return res.status(404).json({ message: 'Media not found' });
    }

    if (!media) return res.status(404).json({ message: 'Media not found' });
    return res.status(200).json({
      ...media.toObject(),
      ...completionStatus,
      jiten: jitenResponse ? jitenResponse.data : null,
    });
  } catch (error) {
    return next(error as customError);
  }
}

export async function anilistSearchProxy(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const title = String(req.query.search || '');
    const rawType = String(req.query.type || '')
      .trim()
      .toLowerCase();
    const normalizedTypeMap: Record<string, string> = {
      anime: 'anime',
      manga: 'manga',
      reading: 'light-novel',
      'light novel': 'light-novel',
      'light novels': 'light-novel',
      light_novel: 'light-novel',
      'light-novel': 'light-novel',
      ln: 'light-novel',
      movie: 'movie',
    };
    const type = normalizedTypeMap[rawType] ?? rawType;

    if (!title || !type)
      return res.status(400).json({ message: 'Invalid query parameters' });

    if (type === 'vn' || type === 'game' || type === 'tv_show') {
      return res
        .status(400)
        .json({ message: 'Unsupported media type for AniList search' });
    }

    const searchType =
      type === 'movie' || type === 'anime' ? 'ANIME' : 'MANGA';

    const format = req.query.format ? String(req.query.format) : null;
    const idsParam = req.query.ids ? String(req.query.ids) : null;
    const ids = idsParam
      ? idsParam
          .split(',')
          .map((s) => Number.parseInt(s, 10))
          .filter((n) => !Number.isNaN(n))
      : undefined;

    const variables: any = { search: title, type: searchType };
    if (format) variables.format = format;
    if (ids && ids.length) variables.ids = ids;

    const results = await searchAnilist(variables);

    return res.status(200).json(results);
  } catch (error) {
    return next(error as customError);
  }
}

export async function googleBooksSearchProxy(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const title = String(req.query.search || '').trim();

    if (!title)
      return res.status(400).json({ message: 'Invalid query parameters' });

    const results = await searchGoogleBooks(title);

    return res.status(200).json(results);
  } catch (error) {
    return next(error as customError);
  }
}

export async function searchMedia(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const title = req.query.search as string;
    const rawType = String(req.query.type || '')
      .trim()
      .toLowerCase();
    const normalizedTypeMap: Record<string, string> = {
      anime: 'anime',
      manga: 'manga',
      reading: 'light-novel',
      'light-novel': 'light-novel',
      ln: 'light-novel',
      vn: 'vn',
      movie: 'movie',
      tv_show: 'tv_show',
      'tv show': 'tv_show',
      game: 'game',
      book: 'book',
    };
    const type = normalizedTypeMap[rawType] ?? rawType;
    const page = parseInt(req.query.page as string, 10) || 1;
    const limit = parseInt(req.query.perPage as string, 10) || 10;
    const offset = (page - 1) * limit;

    if (!title || !type)
      return res.status(400).json({ message: 'Invalid query parameters' });

    const allowedTypes = new Set([
      'anime',
      'manga',
      'light-novel',
      'vn',
      'movie',
      'tv_show',
      'game',
      'book',
    ]);

    if (!allowedTypes.has(type)) {
      return res.status(400).json({ message: 'Unsupported media type' });
    }

    if (type === 'game') {
      const normalizedTitle = title.trim();
      if (!normalizedTitle) {
        return res.status(200).json([]);
      }

      const localResults = await searchDocuments('game', normalizedTitle, {
        limit,
        offset,
      });

      // The dump is the fast local catalogue, but it can lag behind IGDB or
      // exclude a valid title while applying the Japanese/standalone-game filters.
      // Use the live API to fill missing results on the first page.
      if (offset > 0 || localResults.hits.length >= limit) {
        return res.status(200).json(localResults.hits);
      }

      const igdbResults = await searchIgdb(
        normalizedTitle,
        Math.max(limit * 3, 30)
      );
      const localContentIds = new Set(
        localResults.hits.map((item) => item.contentId)
      );
      const missingIgdbResults = igdbResults
        .filter((item) => !localContentIds.has(item.contentId))
        .slice(0, Math.max(limit - localResults.hits.length, 0));
      const persistedIgdbResults = await resolveIgdbSearchResults(
        missingIgdbResults
      );
      const seenContentIds = new Set<string>();
      const combinedResults = [...localResults.hits, ...persistedIgdbResults]
        .filter((item) => {
          if (seenContentIds.has(item.contentId)) return false;
          seenContentIds.add(item.contentId);
          return true;
        })
        .slice(0, limit);

      return res.status(200).json(combinedResults);
    }

    const media = await searchDocuments(type, title, { limit, offset });
    const hits = media.hits;

    // Meilisearch is synced when an index is empty, so metadata later enriched
    // in MongoDB can leave stale episode durations in search results. The log
    // forms use this value to calculate time, so return the current stored
    // duration for anime and TV results.
    if (type === 'anime' || type === 'tv_show') {
      const contentIds = hits
        .map((hit) => 'contentId' in hit && typeof hit.contentId === 'string'
          ? hit.contentId
          : undefined)
        .filter((contentId: string | undefined): contentId is string =>
          Boolean(contentId)
        );
      const mediaType = type === 'tv_show' ? 'tv show' : type;
      const storedMedia = await MediaBase.find({
        type: mediaType,
        contentId: { $in: contentIds },
      })
        .select('contentId episodes episodeDuration')
        .lean();
      const storedMediaById = new Map(
        storedMedia.map((item) => [item.contentId, item])
      );

      return res.status(200).json(
        hits.map((hit) => {
          const contentId = 'contentId' in hit && typeof hit.contentId === 'string'
            ? hit.contentId
            : undefined;
          const currentMedia = contentId
            ? storedMediaById.get(contentId)
            : undefined;
          if (!currentMedia) return hit;

          return {
            ...hit,
            episodes: currentMedia.episodes ?? hit.episodes,
            episodeDuration: currentMedia.episodeDuration ?? undefined,
          };
        })
      );
    }

    return res.status(200).json(hits);
  } catch (error) {
    return next(error as customError);
  }
}

const MULTI_SEARCH_INDEXES = MEDIA_INDEXES;

export async function multiSearchMedia(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const title = req.query.search as string;
    const limit = parseInt(req.query.perPage as string, 10) || 3;

    if (!title || title.trim().length < 2) {
      return res.status(400).json({ message: 'Search query too short' });
    }

    const queries = MULTI_SEARCH_INDEXES.map((indexUid) => ({
      indexUid,
      q: title.trim(),
      limit,
      showRankingScore: true,
    }));

    const multiResult = await multiSearchDocuments(queries);

    // Flatten and sort by _rankingScore for true cross-index relevance ranking
    const allHits = multiResult.results
      .flatMap((result: any) => result.hits)
      .sort(
        (a: any, b: any) => (b._rankingScore ?? 0) - (a._rankingScore ?? 0)
      );

    return res.status(200).json(allHits);
  } catch (error) {
    return next(error as customError);
  }
}

export async function addMediaReview(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { mediaType, contentId } = req.params;
    const { content, rating, hasSpoilers, summary } = req.body;
    const userId = res.locals.user?._id;

    if (!userId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const trimmedSummary = summary?.trim();
    const trimmedContent = content?.trim();

    if (!trimmedSummary || trimmedSummary.length === 0) {
      return res.status(400).json({ message: 'Review summary is required' });
    }

    if (trimmedSummary.length < REVIEW_SUMMARY_MIN_LENGTH) {
      return res.status(400).json({
        message: `Review summary must be at least ${REVIEW_SUMMARY_MIN_LENGTH} characters`,
      });
    }

    if (trimmedSummary.length > REVIEW_SUMMARY_MAX_LENGTH) {
      return res.status(400).json({
        message: `Review summary must be ${REVIEW_SUMMARY_MAX_LENGTH} characters or less`,
      });
    }

    if (!trimmedContent || trimmedContent.length === 0) {
      return res.status(400).json({ message: 'Review content is required' });
    }

    if (content.length > REVIEW_CONTENT_MAX_LENGTH) {
      return res.status(400).json({
        message: `Review content must be ${REVIEW_CONTENT_MAX_LENGTH} characters or less`,
      });
    }

    if (rating && (rating < 0.5 || rating > 5 || (rating * 2) % 1 !== 0)) {
      return res.status(400).json({
        message: 'Rating must be between 0.5 and 5 in 0.5 increments',
      });
    }

    const existingReview = await MediaReview.findOne({
      user: userId,
      mediaContentId: contentId,
      mediaType,
    });

    if (existingReview) {
      return res
        .status(400)
        .json({ message: 'You have already reviewed this media' });
    }

    const review = await MediaReview.create({
      user: userId,
      mediaContentId: contentId,
      mediaType,
      summary: trimmedSummary,
      content: trimmedContent,
      rating,
      hasSpoilers: hasSpoilers || false,
      likes: [],
    });

    await recordReviewActivity({
      reviewId: review._id as Types.ObjectId,
      userId,
      mediaContentId: contentId,
      mediaType,
      summary: trimmedSummary,
      rating,
    });

    await notifyReviewMentions({
      reviewId: review._id.toString(),
      content: trimmedContent,
      summary: trimmedSummary,
      mediaType,
      contentId,
      actor: res.locals.user,
    });

    return res
      .status(201)
      .json({ message: 'Review added successfully', review });
  } catch (error) {
    if ((error as Error).message.includes('E11000')) {
      return res
        .status(400)
        .json({ message: 'You have already reviewed this media' });
    }
    return next(error as customError);
  }
}

export async function getMediaReviews(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { mediaType, contentId } = req.params;

    const reviews = await MediaReview.find({
      mediaContentId: contentId,
      mediaType,
    })
      .populate('user', 'username displayName avatar')
      .sort({ createdAt: -1 });

    return res.status(200).json({ reviews });
  } catch (error) {
    return next(error as customError);
  }
}

export async function getUserMediaReviews(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const owner = await User.findOne({ username: req.params.username })
      .select('_id')
      .lean();
    if (!owner) {
      throw new customError('User not found', 404);
    }

    const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const limit = Math.min(
      Math.max(parseInt(String(req.query.limit ?? '20'), 10) || 20, 1),
      50
    );
    const filter = { user: owner._id };
    const [reviews, total] = await Promise.all([
      MediaReview.find(filter)
        .populate('user', 'username displayName avatar')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      MediaReview.countDocuments(filter),
    ]);

    return res.status(200).json({
      reviews,
      total,
      page,
      limit,
      hasMore: page * limit < total,
    });
  } catch (error) {
    return next(error as customError);
  }
}

export async function editMediaReview(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { mediaType, contentId, reviewId } = req.params;
    const { content, rating, hasSpoilers, summary } = req.body;
    const userId = res.locals.user?._id;

    if (!userId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    if (!Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({ message: 'Invalid review ID' });
    }

    const trimmedSummary = summary?.trim();
    const trimmedContent = content?.trim();

    if (!trimmedSummary || trimmedSummary.length === 0) {
      return res.status(400).json({ message: 'Review summary is required' });
    }

    if (trimmedSummary.length < REVIEW_SUMMARY_MIN_LENGTH) {
      return res.status(400).json({
        message: `Review summary must be at least ${REVIEW_SUMMARY_MIN_LENGTH} characters`,
      });
    }

    if (trimmedSummary.length > REVIEW_SUMMARY_MAX_LENGTH) {
      return res.status(400).json({
        message: `Review summary must be ${REVIEW_SUMMARY_MAX_LENGTH} characters or less`,
      });
    }

    if (!trimmedContent || trimmedContent.length === 0) {
      return res.status(400).json({ message: 'Review content is required' });
    }

    if (content.length > REVIEW_CONTENT_MAX_LENGTH) {
      return res.status(400).json({
        message: `Review content must be ${REVIEW_CONTENT_MAX_LENGTH} characters or less`,
      });
    }

    if (rating && (rating < 0.5 || rating > 5 || (rating * 2) % 1 !== 0)) {
      return res.status(400).json({
        message: 'Rating must be between 0.5 and 5 in 0.5 increments',
      });
    }

    const review = await MediaReview.findOne({
      _id: reviewId,
      mediaContentId: contentId,
      mediaType,
      user: userId,
    });

    if (!review) {
      return res
        .status(404)
        .json({ message: 'Review not found or you are not the author' });
    }

    const previousContent = review.content;
    review.summary = trimmedSummary;
    review.content = trimmedContent;
    review.hasSpoilers = hasSpoilers || false;
    review.editedAt = new Date();
    if (rating !== undefined) {
      review.rating = rating;
    }

    await review.save();

    await notifyReviewMentions({
      reviewId: review._id.toString(),
      content: trimmedContent,
      previousContent,
      summary: trimmedSummary,
      mediaType,
      contentId,
      actor: res.locals.user,
    });

    const updatedReview = await MediaReview.findById(reviewId).populate(
      'user',
      'username displayName avatar'
    );

    return res
      .status(200)
      .json({ message: 'Review updated successfully', review: updatedReview });
  } catch (error) {
    return next(error as customError);
  }
}

export async function toggleMediaReviewLike(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { mediaType, contentId, reviewId } = req.params;
    const userId = res.locals.user?._id;

    if (!userId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    if (!Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({ message: 'Invalid review ID' });
    }

    const review = await MediaReview.findOne({
      _id: reviewId,
      mediaContentId: contentId,
      mediaType,
    });

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    const userIdString = userId.toString();
    const isLiked = review.likes.some((id) => id.toString() === userIdString);

    if (isLiked) {
      review.likes = review.likes.filter(
        (id) => id.toString() !== userIdString
      );
    } else {
      review.likes.push(userId);
    }

    await review.save();

    const likeGroupKey = `review_like:${review._id.toString()}`;

    if (isLiked) {
      await decrementNotification(review.user, likeGroupKey);
    } else {
      const liker = res.locals.user;
      await createNotification({
        recipient: review.user,
        actor: userId,
        type: 'review_like',
        title:
          review.likes.length > 1
            ? `${liker?.username ?? 'Someone'} and ${review.likes.length - 1} other${
                review.likes.length - 1 === 1 ? '' : 's'
              } liked your review`
            : `${liker?.username ?? 'Someone'} liked your review`,
        // The client picks the plural form from `count`. No English
        // pluralisation logic has to be mirrored per language.
        titleKey: 'review.liked',
        body: review.summary,
        link: `/review/${review._id.toString()}`,
        entityType: 'mediaReview',
        entityId: review._id.toString(),
        groupKey: likeGroupKey,
        meta: {
          mediaType: review.mediaType,
          contentId: review.mediaContentId,
          username: liker?.username ?? '',
          // `meta` is a Map of String, so the client must Number() this before
          // using it as an i18next `count` or plural selection silently fails.
          count: String(review.likes.length - 1),
        },
      });
    }

    return res.status(200).json({
      message: isLiked ? 'Review unliked' : 'Review liked',
      liked: !isLiked,
      likesCount: review.likes.length,
    });
  } catch (error) {
    return next(error as customError);
  }
}
export async function deleteMediaReview(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { mediaType, contentId, reviewId } = req.params;
    const userId = res.locals.user?._id;

    if (!userId) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    if (!Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({ message: 'Invalid review ID' });
    }

    const review = await MediaReview.findOneAndDelete({
      _id: reviewId,
      mediaContentId: contentId,
      mediaType,
      user: userId,
    });

    if (!review) {
      return res
        .status(404)
        .json({ message: 'Review not found or you are not the author' });
    }

    // Drop notifications that pointed at a review that no longer exists.
    await removeNotifications({
      entityType: 'mediaReview',
      entityId: review._id.toString(),
    });
    await deleteActivitiesBySource('mediaReview', [
      review._id as Types.ObjectId,
    ]);

    return res.status(200).json({ message: 'Review deleted successfully' });
  } catch (error) {
    return next(error as customError);
  }
}

export async function getMediaReviewById(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { reviewId } = req.params;

    if (!Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({ message: 'Invalid review ID' });
    }

    const review = await MediaReview.findById(reviewId).populate(
      'user',
      'username displayName avatar'
    );

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Fetch associated media document
    const media = await MediaBase.findOne({
      contentId: review.mediaContentId,
      type: review.mediaType,
    });

    return res.status(200).json({
      review,
      media: media ? media.toObject() : null,
    });
  } catch (error) {
    return next(error as customError);
  }
}
