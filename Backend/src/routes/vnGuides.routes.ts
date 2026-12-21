import { Router } from 'express';
import { optionalProtect, protect } from '../middlewares/authMiddleware.js';
import { socialRateLimit } from '../middlewares/socialRateLimit.js';
import {
  deleteVnGuideProgress,
  getVnGuideById,
  getVnGuides,
  patchVnGuideProgress,
} from '../controllers/vnGuides.controller.js';

const router = Router();
// The client groups quick clicks, so a long session stays below this limit.
const progressRateLimit = socialRateLimit({
  action: 'vn-guide-progress',
  max: 1500,
  windowMs: 60 * 60_000,
});

router.get('/media/:mediaId', optionalProtect, getVnGuides);
router.get('/:guideId', optionalProtect, getVnGuideById);
router.patch('/:guideId/progress', protect, progressRateLimit, patchVnGuideProgress);
router.delete('/:guideId/progress', protect, progressRateLimit, deleteVnGuideProgress);

export default router;
