import { Router } from 'express';
import { getLikes } from '../controllers/likes.controller.js';
import { optionalProtect } from '../middlewares/authMiddleware.js';
import { requestRateLimit } from '../middlewares/requestRateLimit.js';

const router = Router();

router.get(
  '/:target/:targetId',
  requestRateLimit(600, 600_000),
  optionalProtect,
  getLikes
);

export default router;
