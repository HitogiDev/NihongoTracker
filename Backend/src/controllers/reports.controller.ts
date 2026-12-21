import { NextFunction, Request, Response } from 'express';
import { customError } from '../middlewares/errorMiddleware.js';
import {
  createMediaReport,
  createUserReport,
  listReports,
  reviewReport,
} from '../services/reports.service.js';

export async function postUserReport(req: Request, res: Response, next: NextFunction) {
  try {
    await createUserReport(res.locals.user, req.params.username, req.body ?? {});
    return res.sendStatus(201);
  } catch (error) {
    return next(error as customError);
  }
}

export async function postMediaReport(req: Request, res: Response, next: NextFunction) {
  try {
    await createMediaReport(res.locals.user, req.body ?? {});
    return res.sendStatus(201);
  } catch (error) {
    return next(error as customError);
  }
}

export async function getReports(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await listReports(res.locals.user, req.query));
  } catch (error) {
    return next(error as customError);
  }
}

export async function patchReportReview(req: Request, res: Response, next: NextFunction) {
  try {
    const report = await reviewReport(req.params.id, res.locals.user, req.body ?? {});
    return res.json({ report });
  } catch (error) {
    return next(error as customError);
  }
}
