import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveVnEnding,
  createVnEnding,
  deleteVnEnding,
  listVnEndings,
  resolveLogVnEnding,
} from '../services/vnRoutes.service.js';
import { IUser, userRoles } from '../types.js';

const mocks = vi.hoisted(() => ({
  mediaExists: vi.fn(),
  mediaFindOne: vi.fn(),
  notify: vi.fn(),
  endingFindOneAndUpdate: vi.fn(),
  characterExists: vi.fn(),
  routeFindOne: vi.fn(),
  endingFind: vi.fn(),
  endingExists: vi.fn(),
  endingCount: vi.fn(),
  endingFindOne: vi.fn(),
  endingFindById: vi.fn(),
  endingCreate: vi.fn(),
  endingUpdateOne: vi.fn(),
  endingDeleteOne: vi.fn(),
  userFind: vi.fn(),
}));

vi.mock('../models/media.model.js', () => ({
  MediaBase: { exists: mocks.mediaExists, findOne: mocks.mediaFindOne },
}));
vi.mock('../services/notifications.service.js', () => ({
  createNotification: mocks.notify,
}));
vi.mock('../models/vnCharacter.model.js', () => ({
  default: { exists: mocks.characterExists },
}));
vi.mock('../models/vnRoute.model.js', () => ({
  default: { findOne: mocks.routeFindOne },
}));
vi.mock('../models/vnEnding.model.js', () => ({
  default: {
    find: mocks.endingFind,
    exists: mocks.endingExists,
    countDocuments: mocks.endingCount,
    findOne: mocks.endingFindOne,
    findById: mocks.endingFindById,
    findOneAndUpdate: mocks.endingFindOneAndUpdate,
    create: mocks.endingCreate,
    updateOne: mocks.endingUpdateOne,
    deleteOne: mocks.endingDeleteOne,
  },
}));
vi.mock('../models/user.model.js', () => ({
  default: { find: mocks.userFind },
}));
vi.mock('../models/log.model.js', () => ({
  default: {
    aggregate: vi.fn().mockResolvedValue([]),
    updateMany: vi.fn().mockResolvedValue({}),
  },
}));
vi.mock('../models/vnRouteCompletion.model.js', () => ({
  default: { find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }) }) },
}));
vi.mock('../services/meilisearch/meiliClient.js', () => ({ default: {} }));

function chain<T>(value: T) {
  const query = {
    sort: () => query,
    select: () => query,
    lean: () => Promise.resolve(value),
  };
  return query;
}

function user(roles: string[] = [userRoles.user]): IUser {
  return { _id: new Types.ObjectId(), roles } as unknown as IUser;
}

describe('VN ending proposals', () => {
  const routeId = new Types.ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mediaExists.mockResolvedValue({ _id: 'media' });
    mocks.characterExists.mockResolvedValue({ _id: 'character' });
    mocks.routeFindOne.mockReturnValue(chain({ _id: routeId }));
    mocks.endingExists.mockResolvedValue(null);
    mocks.endingCount.mockResolvedValue(3);
    mocks.endingFindOne.mockReturnValue(chain({ order: 4 }));
    mocks.mediaFindOne.mockReturnValue(
      chain({ title: { contentTitleNative: '君が望む永遠' }, contentImage: 'cover.webp' })
    );
    mocks.endingDeleteOne.mockResolvedValue({ deletedCount: 1 });
    mocks.endingCreate.mockImplementation(async (doc) => ({ _id: new Types.ObjectId(), ...doc }));
  });

  it('creates a pending proposal for a normal user', async () => {
    const author = user();
    await createVnEnding('v94', author, { name: ' 茜エンド ', characterId: 'c1', kind: 'good' });

    expect(mocks.endingCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaId: 'v94',
        characterId: 'c1',
        route: routeId,
        name: '茜エンド',
        kind: 'good',
        order: 5,
        spoiler: 2,
        source: 'user',
        status: 'pending',
        createdBy: author._id,
      })
    );
  });

  it('creates an approved ending for a moderator', async () => {
    await createVnEnding('v94', user([userRoles.mod]), { name: 'Bad End', kind: 'bad', spoiler: 0 });

    expect(mocks.endingCreate).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: null, route: null, status: 'approved', spoiler: 0 })
    );
  });

  it('rejects a duplicate name and an invalid kind', async () => {
    await expect(createVnEnding('v94', user(), { name: 'X', kind: 'happy' })).rejects.toMatchObject({
      statusCode: 400,
    });
    mocks.endingExists.mockResolvedValue({ _id: 'existing' });
    await expect(createVnEnding('v94', user(), { name: 'X', kind: 'bad' })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(mocks.endingCreate).not.toHaveBeenCalled();
  });

  it('lets only moderators approve and notifies the author once', async () => {
    const id = new Types.ObjectId();
    const author = new Types.ObjectId();
    const admin = user([userRoles.admin]);
    await expect(approveVnEnding(id, user())).rejects.toMatchObject({ statusCode: 403 });

    mocks.endingFindOneAndUpdate.mockReturnValue(
      chain({ _id: id, mediaId: 'v94', name: '茜エンド', createdBy: author })
    );
    await approveVnEnding(id, admin);
    expect(mocks.endingFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: id, status: 'pending' },
      { $set: { status: 'approved' } }
    );
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: author,
        actor: admin._id,
        type: 'vn_ending_approved',
        titleKey: 'vnEnding.approved',
        link: '/vn/v94/characters',
        image: 'cover.webp',
        meta: { name: '茜エンド', mediaTitle: '君が望む永遠' },
      })
    );

    mocks.notify.mockClear();
    mocks.endingFindOneAndUpdate.mockReturnValue(chain(null));
    mocks.endingExists.mockResolvedValue({ _id: id });
    await approveVnEnding(id, admin);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('notifies the author when a moderator rejects a proposal', async () => {
    const author = new Types.ObjectId();
    const id = new Types.ObjectId();
    mocks.endingFindById.mockReturnValue(
      chain({ _id: id, mediaId: 'v94', name: 'Bad End', status: 'pending', createdBy: author })
    );
    await deleteVnEnding(id, user([userRoles.mod]));
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ recipient: author, type: 'vn_ending_rejected' })
    );

    mocks.notify.mockClear();
    mocks.endingFindById.mockReturnValue(
      chain({ _id: id, mediaId: 'v94', name: 'Bad End', status: 'approved', createdBy: author })
    );
    await deleteVnEnding(id, user([userRoles.mod]));
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('lets the author withdraw only a pending proposal', async () => {
    const author = user();
    const id = new Types.ObjectId();
    mocks.endingFindById.mockReturnValue(chain({ status: 'pending', createdBy: author._id }));
    await deleteVnEnding(id, author);
    expect(mocks.endingDeleteOne).toHaveBeenCalledWith({ _id: id, status: 'pending' });
    expect(mocks.notify).not.toHaveBeenCalled();

    mocks.endingFindById.mockReturnValue(chain({ status: 'approved', createdBy: author._id }));
    await expect(deleteVnEnding(id, author)).rejects.toMatchObject({ statusCode: 403 });
    await expect(deleteVnEnding(id, user())).rejects.toMatchObject({ statusCode: 403 });

    await deleteVnEnding(id, user([userRoles.mod]));
    expect(mocks.endingDeleteOne).toHaveBeenCalledTimes(2);
  });

  it('hides pending endings from the groups and shows them to the right viewers', async () => {
    const author = user();
    const other = user();
    const base = { route: null, order: 0, spoiler: 2, createdAt: new Date('2026-01-01') };
    mocks.endingFind.mockReturnValue(
      chain([
        { _id: new Types.ObjectId(), characterId: null, name: 'A', kind: 'good', status: 'approved', createdBy: other._id, ...base },
        { _id: new Types.ObjectId(), characterId: null, name: 'B', kind: 'bad', status: 'pending', createdBy: author._id, ...base },
        { _id: new Types.ObjectId(), characterId: null, name: 'C', kind: 'bad', status: 'pending', createdBy: other._id, ...base },
      ])
    );
    mocks.userFind.mockReturnValue(chain([{ _id: author._id, username: 'hitogi' }]));

    const anonymous = await listVnEndings('v94');
    expect(anonymous.total).toBe(1);
    expect(anonymous.pending).toBeUndefined();

    const mine = await listVnEndings('v94', author);
    expect(mine.total).toBe(1);
    expect(mine.canModerate).toBe(false);
    expect(mine.pending?.map((ending) => [ending.name, ending.mine])).toEqual([['B', true]]);
    expect(mine.pending?.[0].proposedBy?.username).toBe('hitogi');

    const moderator = await listVnEndings('v94', user([userRoles.mod]));
    expect(moderator.canModerate).toBe(true);
    expect(moderator.pending?.map((ending) => ending.name)).toEqual(['B', 'C']);
  });
});

describe('resolveLogVnEnding', () => {
  const routeId = new Types.ObjectId();
  const endingId = new Types.ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('gives a log without a route the route of the ending', async () => {
    mocks.endingFindOne.mockReturnValue(chain({ _id: endingId, route: routeId }));
    await expect(resolveLogVnEnding(String(endingId), 'vn', 'v94', null)).resolves.toEqual({
      ending: endingId,
      route: routeId,
    });
    expect(mocks.endingFindOne).toHaveBeenCalledWith({
      _id: String(endingId),
      mediaId: 'v94',
      status: { $ne: 'pending' },
    });
  });

  it('rejects an ending of another route', async () => {
    mocks.endingFindOne.mockReturnValue(chain({ _id: endingId, route: routeId }));
    await expect(
      resolveLogVnEnding(String(endingId), 'vn', 'v94', new Types.ObjectId())
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects an ending on a log that is not a VN log', async () => {
    await expect(
      resolveLogVnEnding(String(endingId), 'anime', 'v94', null)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.endingFindOne).not.toHaveBeenCalled();
  });

  it('clears the ending and keeps the route for an empty value', async () => {
    await expect(resolveLogVnEnding(null, 'vn', 'v94', routeId)).resolves.toEqual({
      ending: null,
      route: routeId,
    });
  });
});
