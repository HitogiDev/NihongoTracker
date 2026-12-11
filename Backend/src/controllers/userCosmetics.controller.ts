import { NextFunction, Request, Response } from 'express';
import User from '../models/user.model.js';
import {
  getDisplayCapabilities,
  getPublicPatreonProfile,
  sanitizeCustomizationForDisplay,
} from '../services/customization.js';
import { IUser } from '../types.js';

export const MAX_COSMETICS_USERNAMES = 100;

/**
 * Parse `usernames` from the query string.
 * Accept a comma-separated value or a repeated parameter.
 */
export function parseCosmeticsUsernames(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value];
  const names = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    for (const part of entry.split(',')) {
      const name = part.trim();
      if (name && name.length <= 64) names.add(name);
      if (names.size >= MAX_COSMETICS_USERNAMES) return [...names];
    }
  }
  return [...names];
}

/**
 * Return the name effect, avatar frame, and supporter badge of each requested user.
 * Feeds, comments, and other lists only carry the name and avatar.
 * The client loads these cosmetics in batches.
 */
export async function getUserCosmetics(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const usernames = parseCosmeticsUsernames(req.query.usernames);
    if (usernames.length === 0) {
      return res.status(200).json({ users: [] });
    }

    const users = await User.find({
      username: { $in: usernames },
      'moderation.banned': { $ne: true },
    })
      .collation({ locale: 'en', strength: 2 })
      .select('username patreon customization')
      .lean<Pick<IUser, 'username' | 'patreon' | 'customization'>[]>();

    return res.status(200).json({
      users: users.map((user) => {
        const customization = sanitizeCustomizationForDisplay(
          user.customization,
          getDisplayCapabilities(user.patreon)
        );
        return {
          username: user.username,
          customization: {
            nameEffect: customization.nameEffect,
            nameColor1: customization.nameColor1,
            nameColor2: customization.nameColor2,
            namePulseIntensity: customization.namePulseIntensity,
            namePulseSpeed: customization.namePulseSpeed,
            avatarFrame: customization.avatarFrame,
            frameColor1: customization.frameColor1,
            frameColor2: customization.frameColor2,
            frameColor3: customization.frameColor3,
            frameText: customization.frameText,
          },
          patreon: getPublicPatreonProfile(user.patreon),
        };
      }),
    });
  } catch (error) {
    return next(error);
  }
}
