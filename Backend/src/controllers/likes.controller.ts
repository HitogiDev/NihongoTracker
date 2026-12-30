import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { customError } from '../middlewares/errorMiddleware.js';
import {
  isLikeTarget,
  LIKES_PAGE_SIZE_MAX,
  listLikes,
} from '../services/likes.service.js';

export async function getLikes(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { target, targetId } = req.params;
    if (!isLikeTarget(target)) {
      throw new customError('Invalid like target', 400);
    }
    if (!Types.ObjectId.isValid(targetId)) {
      throw new customError('Invalid like target ID', 400);
    }
    const page = Math.max(
      Number.parseInt(String(req.query.page ?? ''), 10) || 1,
      1
    );
    const limit = Math.min(
      Math.max(Number.parseInt(String(req.query.limit ?? ''), 10) || 20, 1),
      LIKES_PAGE_SIZE_MAX
    );
    const result = await listLikes({
      target,
      targetId: new Types.ObjectId(targetId),
      viewerId: res.locals.user?._id,
      page,
      limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error as customError);
  }
}
