import { NextFunction, Request, Response } from 'express';
import { customError } from '../middlewares/errorMiddleware.js';
import {
  approveVnEnding,
  createVnEnding,
  createVnRoute,
  deleteVnEnding,
  deleteVnRoute,
  listVnEndings,
  listVnRoutes,
  parseVnEndingId,
  parseVnRouteId,
  removeVnRouteVote,
  setVnRouteCompletion,
  voteVnRoute,
} from '../services/vnRoutes.service.js';

export async function getVnRoutes(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await listVnRoutes(String(req.params.mediaId), res.locals.user));
  } catch (error) {
    return next(error as customError);
  }
}

export async function getVnEndings(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await listVnEndings(String(req.params.mediaId), res.locals.user));
  } catch (error) {
    return next(error as customError);
  }
}

export async function postVnRoute(req: Request, res: Response, next: NextFunction) {
  try {
    const mediaId = String(req.params.mediaId);
    const routeId = await createVnRoute(mediaId, res.locals.user, req.body ?? {});
    const list = await listVnRoutes(mediaId, res.locals.user);
    return res.status(201).json({ ...list, routeId: String(routeId) });
  } catch (error) {
    return next(error as customError);
  }
}

export async function putVnRouteVote(req: Request, res: Response, next: NextFunction) {
  try {
    await voteVnRoute(parseVnRouteId(req.params.routeId), res.locals.user, req.body ?? {});
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}

export async function deleteVnRouteVote(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    await removeVnRouteVote(parseVnRouteId(req.params.routeId), res.locals.user);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}

export async function putVnRouteCompletion(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    await setVnRouteCompletion(parseVnRouteId(req.params.routeId), res.locals.user, true);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}

export async function deleteVnRouteCompletion(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    await setVnRouteCompletion(parseVnRouteId(req.params.routeId), res.locals.user, false);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}

export async function removeVnRoute(req: Request, res: Response, next: NextFunction) {
  try {
    await deleteVnRoute(parseVnRouteId(req.params.routeId), res.locals.user);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}

export async function postVnEnding(req: Request, res: Response, next: NextFunction) {
  try {
    const mediaId = String(req.params.mediaId);
    const endingId = await createVnEnding(mediaId, res.locals.user, req.body ?? {});
    const list = await listVnEndings(mediaId, res.locals.user);
    return res.status(201).json({ ...list, endingId: String(endingId) });
  } catch (error) {
    return next(error as customError);
  }
}

export async function putVnEndingApproval(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    await approveVnEnding(parseVnEndingId(req.params.endingId), res.locals.user);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}

export async function removeVnEnding(req: Request, res: Response, next: NextFunction) {
  try {
    await deleteVnEnding(parseVnEndingId(req.params.endingId), res.locals.user);
    return res.status(204).end();
  } catch (error) {
    return next(error as customError);
  }
}
