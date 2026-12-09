import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import {
  getUserImmersionPresence,
  updateCompanionPresence,
} from '../controllers/companionPresence.controller.js';

const mocks = vi.hoisted(() => ({
  userFindOne: vi.fn(),
  presenceFindOne: vi.fn(),
  presenceDeleteOne: vi.fn(),
  presenceFindOneAndUpdate: vi.fn(),
  followExists: vi.fn(),
}));

vi.mock('../models/user.model.js', () => ({
  default: { findOne: mocks.userFindOne },
}));
vi.mock('../models/follow.model.js', () => ({
  default: { exists: mocks.followExists },
}));
vi.mock('../models/companionPresence.model.js', () => ({
  PRESENCE_SOURCES: ['desktop', 'extension'],
  default: {
    findOne: mocks.presenceFindOne,
    deleteOne: mocks.presenceDeleteOne,
    findOneAndUpdate: mocks.presenceFindOneAndUpdate,
  },
}));
vi.mock('../services/customization.js', () => ({
  getDisplayCapabilities: vi.fn(),
  sanitizeCustomizationForDisplay: vi.fn(),
}));


const ownerId = new Types.ObjectId();
const viewerId = new Types.ObjectId();
const session = {
  owner: ownerId,
  active: true,
  source: 'desktop',
  mediaTitle: 'ゆめにっき',
  mediaType: 'vn',
  mediaId: 'v123',
  startedAt: new Date('2026-12-08T10:00:00Z'),
  elapsedSeconds: 600,
  updatedAt: new Date('2026-12-08T10:10:00Z'),
};

function owner(socialPrivacy: Record<string, unknown> = {}) {
  return {
    select: () => ({
      lean: () => Promise.resolve({ _id: ownerId, settings: { socialPrivacy } }),
    }),
  };
}

function response(viewer?: { _id: Types.ObjectId }) {
  const res = {
    locals: { user: viewer },
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

async function read(viewer?: { _id: Types.ObjectId }) {
  const res = response(viewer);
  const next = vi.fn();
  await getUserImmersionPresence(
    { params: { username: 'owner' } } as unknown as Request,
    res as unknown as Response,
    next as NextFunction
  );
  return { body: res.json.mock.calls[0]?.[0], next };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.presenceFindOne.mockReturnValue({ lean: () => Promise.resolve(session) });
  mocks.followExists.mockResolvedValue(null);
});

describe('getUserImmersionPresence', () => {
  it('returns the live session to anyone when immersion activity is public', async () => {
    mocks.userFindOne.mockReturnValue(owner());
    const { body } = await read();
    expect(body).toMatchObject({
      active: true,
      source: 'desktop',
      mediaTitle: 'ゆめにっき',
      mediaId: 'v123',
      elapsedSeconds: 600,
    });
  });

  it('hides the session when the owner turns it off', async () => {
    mocks.userFindOne.mockReturnValue(owner({ immersionPresence: false }));
    expect((await read({ _id: ownerId })).body).toEqual({ active: false });
    expect(mocks.presenceFindOne).not.toHaveBeenCalled();
  });

  it('follows the immersion activity visibility', async () => {
    mocks.userFindOne.mockReturnValue(owner({ immersionActivity: 'followers' }));
    expect((await read()).body).toEqual({ active: false });
    expect((await read({ _id: viewerId })).body).toEqual({ active: false });

    mocks.followExists.mockResolvedValue({ _id: new Types.ObjectId() });
    expect((await read({ _id: viewerId })).body).toMatchObject({ active: true });
  });

  it('drops the title and media ID when the client hid the title', async () => {
    mocks.userFindOne.mockReturnValue(owner());
    mocks.presenceFindOne.mockReturnValue({
      lean: () =>
        Promise.resolve({ ...session, mediaTitle: 'Japanese immersion', titleHidden: true }),
    });
    expect((await read()).body).toMatchObject({
      active: true,
      mediaTitle: null,
      mediaId: null,
      mediaType: 'vn',
    });
  });

  it('reports no session when none is live', async () => {
    mocks.userFindOne.mockReturnValue(owner());
    mocks.presenceFindOne.mockReturnValue({ lean: () => Promise.resolve(null) });
    expect((await read()).body).toEqual({ active: false });
  });

  it('sends an unknown user to the error handler', async () => {
    mocks.userFindOne.mockReturnValue({
      select: () => ({ lean: () => Promise.resolve(null) }),
    });
    const { next } = await read();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
  });
});

describe('updateCompanionPresence', () => {
  async function update(body: Record<string, unknown>) {
    const res = response({ _id: ownerId });
    await updateCompanionPresence(
      { body } as Request,
      res as unknown as Response,
      vi.fn() as NextFunction
    );
    return res.json.mock.calls[0]?.[0];
  }

  it('clears only the session of the client that stops', async () => {
    await update({ sharing: true, active: false, source: 'extension' });
    expect(mocks.presenceDeleteOne).toHaveBeenCalledWith({
      owner: ownerId,
      source: 'extension',
    });

    await update({ sharing: false, active: false });
    expect(mocks.presenceDeleteOne).toHaveBeenLastCalledWith({
      owner: ownerId,
      source: { $in: ['desktop', null] },
    });
  });

  it('stores the source and a valid media ID', async () => {
    await update({
      sharing: true,
      active: true,
      source: 'extension',
      mediaTitle: 'ダンジョン飯',
      mediaType: 'anime',
      mediaId: '153518',
      elapsedSeconds: 30,
    });
    expect(mocks.presenceFindOneAndUpdate.mock.calls[0][1].$set).toMatchObject({
      source: 'extension',
      mediaType: 'anime',
      mediaId: '153518',
    });

    await update({
      sharing: true,
      active: true,
      source: 'other',
      mediaTitle: 'x',
      mediaType: 'vn',
      mediaId: '../etc',
    });
    expect(mocks.presenceFindOneAndUpdate.mock.calls[1][1].$set).toMatchObject({
      source: 'desktop',
      mediaId: null,
    });
  });
});
