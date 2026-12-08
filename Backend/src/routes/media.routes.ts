import { Router } from 'express';
import {
  getMedia,
  searchMedia,
  multiSearchMedia,
  getAverageColor,
  getCardImage,
  addMediaReview,
  getMediaReviews,
  editMediaReview,
  deleteMediaReview,
  toggleMediaReviewLike,
  getMediaReviewById,
  anilistSearchProxy,
  googleBooksSearchProxy,
} from '../controllers/media.controller.js';
import { optionalProtect, protect } from '../middlewares/authMiddleware.js';
import { requestRateLimit } from '../middlewares/requestRateLimit.js';
import { getCommunity } from '../controllers/mediaSocial.controller.js';
import {
  browseGenresHandler,
  browseMediaHandler,
} from '../controllers/browse.controller.js';

import { searchYouTubeVideo, searchYouTubePlaylist } from '../services/searchYoutube.js';

const router = Router();

router.get('/utils/avgcolor', requestRateLimit(100, 600_000), getAverageColor);
router.get(
  '/utils/card-image',
  protect,
  requestRateLimit(200, 600_000),
  getCardImage
);
router.get('/anilist/search', anilistSearchProxy);
router.get('/googlebooks/search', googleBooksSearchProxy);
router.get(
  '/browse',
  optionalProtect,
  requestRateLimit(300, 600_000),
  browseMediaHandler
);
router.get('/browse/genres', requestRateLimit(100, 600_000), browseGenresHandler);
router.get('/search', searchMedia);
router.get('/multi-search', multiSearchMedia);
router.get('/youtube/video', searchYouTubeVideo);
router.get('/youtube/playlist', searchYouTubePlaylist);
router.get('/reviews/:reviewId', getMediaReviewById);
router.get('/:mediaType/:contentId/community', optionalProtect, getCommunity);
router.get('/:mediaType/:contentId/reviews', getMediaReviews);
router.post('/:mediaType/:contentId/reviews', protect, addMediaReview);
router.put(
  '/:mediaType/:contentId/reviews/:reviewId',
  protect,
  editMediaReview
);
router.delete(
  '/:mediaType/:contentId/reviews/:reviewId',
  protect,
  deleteMediaReview
);
router.post(
  '/:mediaType/:contentId/reviews/:reviewId/like',
  protect,
  toggleMediaReviewLike
);
router.get('/:mediaType/:contentId', getMedia);

export default router;
