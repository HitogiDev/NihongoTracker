import { NextFunction, Request, Response } from 'express';
import {
  applyVndbImport,
  previewVndbImport,
} from '../services/vndbImport.service.js';

export async function previewVndbImportHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const preview = await previewVndbImport(
      res.locals.user._id,
      req.body?.user
    );
    return res.status(200).json(preview);
  } catch (error) {
    return next(error);
  }
}

export async function applyVndbImportHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await applyVndbImport(
      res.locals.user._id,
      req.body?.items,
      req.body?.overwrite === true
    );
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}
