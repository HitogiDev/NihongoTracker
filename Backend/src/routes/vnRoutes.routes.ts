import { Router } from 'express';
import { optionalProtect, protect } from '../middlewares/authMiddleware.js';
import { socialRateLimit } from '../middlewares/socialRateLimit.js';
import {
  deleteVnRouteCompletion,
  deleteVnRouteVote,
  getVnEndings,
  postVnEnding,
  putVnEndingApproval,
  removeVnEnding,
  getVnRoutes,
  postVnRoute,
  putVnRouteCompletion,
  putVnRouteVote,
  removeVnRoute,
} from '../controllers/vnRoutes.controller.js';

const router = Router();
const createRateLimit = socialRateLimit({
  action: 'vn-route-create',
  max: 30,
  windowMs: 60 * 60_000,
});
const voteRateLimit = socialRateLimit({
  action: 'vn-route-vote',
  max: 300,
  windowMs: 60 * 60_000,
});

router.get('/media/:mediaId', optionalProtect, getVnRoutes);
router.get('/media/:mediaId/endings', optionalProtect, getVnEndings);
router.post('/media/:mediaId/endings', protect, createRateLimit, postVnEnding);
router.put('/endings/:endingId/approval', protect, putVnEndingApproval);
router.delete('/endings/:endingId', protect, removeVnEnding);
router.post('/media/:mediaId', protect, createRateLimit, postVnRoute);
router.put('/:routeId/vote', protect, voteRateLimit, putVnRouteVote);
router.delete('/:routeId/vote', protect, voteRateLimit, deleteVnRouteVote);
router.put('/:routeId/completion', protect, voteRateLimit, putVnRouteCompletion);
router.delete('/:routeId/completion', protect, voteRateLimit, deleteVnRouteCompletion);
router.delete('/:routeId', protect, removeVnRoute);

export default router;
