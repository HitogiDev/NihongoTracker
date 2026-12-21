import { NextFunction, Request, Response } from 'express';
import { customError } from '../middlewares/errorMiddleware.js';
import {
  getVnGuide,
  listVnGuides,
  resetVnGuideProgress,
  updateVnGuideProgress,
} from '../services/vnGuides.service.js';

export async function getVnGuides(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await listVnGuides(String(req.params.mediaId), res.locals.user));
  } catch (error) {
    return next(error as customError);
  }
}

export async function getVnGuideById(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await getVnGuide(String(req.params.guideId), res.locals.user));
  } catch (error) {
    return next(error as customError);
  }
}

export async function patchVnGuideProgress(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    return res.json(
      await updateVnGuideProgress(String(req.params.guideId), res.locals.user, req.body)
    );
  } catch (error) {
    return next(error as customError);
  }
}

export async function deleteVnGuideProgress(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    await resetVnGuideProgress(String(req.params.guideId), res.locals.user);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}
