import { NextFunction, Request, Response } from 'express';
import { customError } from '../middlewares/errorMiddleware.js';
import {
  browseMedia,
  getBrowseGenres,
  parseBrowseGenres,
  parseBrowseJiten,
  parseBrowseLimit,
  parseBrowsePage,
  parseBrowseSort,
  parseBrowseTypes,
  parseBrowseYear,
} from '../services/browse.service.js';

export async function browseMediaHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const q =
      typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    let minJiten = parseBrowseJiten(req.query.minJiten);
    let maxJiten = parseBrowseJiten(req.query.maxJiten);
    if (minJiten !== undefined && maxJiten !== undefined && minJiten > maxJiten) {
      [minJiten, maxJiten] = [maxJiten, minJiten];
    }
    const result = await browseMedia(
      {
        q: q || undefined,
        types: parseBrowseTypes(req.query.types),
        genres: parseBrowseGenres(req.query.genres),
        year: parseBrowseYear(req.query.year),
        minJiten,
        maxJiten,
        sort: parseBrowseSort(req.query.sort, q.length > 0),
        page: parseBrowsePage(req.query.page),
        limit: parseBrowseLimit(req.query.limit),
      },
      res.locals.user ?? null
    );
    return res.status(200).json(result);
  } catch (error) {
    return next(error as customError);
  }
}

export async function browseGenresHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const genres = await getBrowseGenres(parseBrowseTypes(req.query.types));
    return res.status(200).json({ genres });
  } catch (error) {
    return next(error as customError);
  }
}
