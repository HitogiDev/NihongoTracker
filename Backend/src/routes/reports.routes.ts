import { Router } from 'express';
import {
  getReports,
  patchReportReview,
  postMediaReport,
  postUserReport,
} from '../controllers/reports.controller.js';
import { protect } from '../middlewares/authMiddleware.js';
import { checkAnyPermission } from '../middlewares/checkPermission.js';
import { socialRateLimit } from '../middlewares/socialRateLimit.js';
import { userRoles } from '../types.js';

const router = Router();
const moderatorsOnly = checkAnyPermission(userRoles.admin, userRoles.mod);
const reportRateLimit = socialRateLimit({
  action: 'report-create',
  max: 20,
  windowMs: 60 * 60_000,
});

router.post('/users/:username', protect, reportRateLimit, postUserReport);
router.post('/media', protect, reportRateLimit, postMediaReport);
router.get('/', protect, moderatorsOnly, getReports);
router.patch('/:id/review', protect, moderatorsOnly, patchReportReview);

export default router;
