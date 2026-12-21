import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMediaUpdate,
  parseMediaChanges,
} from '../services/reportRules.js';
import {
  createMediaReport,
  createUserReport,
  listReports,
  MAX_OPEN_REPORTS,
  reviewReport,
} from '../services/reports.service.js';
import { IMediaDocument, IUser, userRoles } from '../types.js';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  count: vi.fn(),
  exists: vi.fn(),
  find: vi.fn(),
  findOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
  userFind: vi.fn(),
  userFindOne: vi.fn(),
  mediaFindOne: vi.fn(),
  applyMediaUpdate: vi.fn(),
  notify: vi.fn(),
  notifyMany: vi.fn(),
}));

vi.mock('../models/report.model.js', () => ({
  default: {
    create: mocks.create,
    countDocuments: mocks.count,
    exists: mocks.exists,
    find: mocks.find,
    findOne: mocks.findOne,
    findOneAndUpdate: mocks.findOneAndUpdate,
  },
}));
vi.mock('../models/user.model.js', () => ({
  default: { find: mocks.userFind, findOne: mocks.userFindOne },
}));
vi.mock('../models/media.model.js', () => ({
  MediaBase: { findOne: mocks.mediaFindOne },
}));
vi.mock('../services/mediaUpdate.service.js', () => ({
  applyMediaUpdate: mocks.applyMediaUpdate,
}));
vi.mock('../services/notifications.service.js', () => ({
  createNotification: mocks.notify,
  createNotifications: mocks.notifyMany,
}));

function chain<T>(value: T) {
  const query = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    populate: () => query,
    lean: () => Promise.resolve(value),
  };
  return query;
}

function user(role = userRoles.user): IUser {
  return { _id: new Types.ObjectId(), roles: [role] } as unknown as IUser;
}

const media = {
  contentId: '1',
  type: 'anime',
  title: { contentTitleNative: '題名', contentTitleEnglish: 'Title' },
  description: [
    { language: 'eng', description: 'Old' },
    { language: 'jpn', description: '説明' },
  ],
  synonyms: ['One, Two'],
  episodes: 12,
  isAdult: false,
} as unknown as IMediaDocument;

describe('media change rules', () => {
  it('keeps valid edits with the stored value and drops unchanged ones', () => {
    expect(
      parseMediaChanges(media, [
        { field: 'episodes', value: '13' },
        { field: 'titleEnglish', value: ' Title ' },
        { field: 'isAdult', value: 'true' },
      ])
    ).toEqual([
      { field: 'episodes', current: '12', value: '13' },
      { field: 'isAdult', current: 'false', value: 'true' },
    ]);
  });

  it.each([
    [{ field: 'roles', value: 'admin' }],
    [{ field: 'pageCount', value: '10' }],
    [{ field: 'episodes', value: '-1' }],
    [{ field: 'episodes', value: 'many' }],
    [{ field: 'coverImage', value: 'data:text/html,test' }],
    [{ field: 'isAdult', value: 'maybe' }],
    [{ field: 'titleNative', value: '  ' }],
    [null],
  ])('rejects %j', (change) => {
    expect(() => parseMediaChanges(media, [change])).toThrow();
  });

  it('builds an update that keeps other descriptions and commas in synonyms', () => {
    expect(
      buildMediaUpdate(media, [
        { field: 'titleRomaji', value: 'Daimei' },
        { field: 'descriptionEng', value: 'New' },
        { field: 'synonyms', value: 'One, Two\nThree' },
        { field: 'episodes', value: '13' },
        { field: 'isAdult', value: 'true' },
      ])
    ).toEqual({
      title: { contentTitleRomaji: 'Daimei' },
      description: [
        { language: 'jpn', description: '説明' },
        { language: 'eng', description: 'New' },
      ],
      synonyms: ['One, Two', 'Three'],
      episodes: 13,
      isAdult: true,
    });
  });
});

describe('reports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.count.mockResolvedValue(0);
    mocks.exists.mockResolvedValue(null);
    mocks.create.mockImplementation(async (value) => value);
    mocks.userFind.mockReturnValue(chain([{ _id: new Types.ObjectId() }]));
    mocks.mediaFindOne.mockResolvedValue(media);
  });

  it('creates a user report and tells the moderators', async () => {
    const reporter = user();
    const target = new Types.ObjectId();
    mocks.userFindOne.mockReturnValue(chain({ _id: target }));

    await createUserReport(reporter, 'someone', { reason: 'spam' });

    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ targetType: 'user', reportedUser: target })
    );
    expect(mocks.userFind).toHaveBeenCalledWith(
      expect.objectContaining({ _id: { $nin: [reporter._id, target] } })
    );
    expect(mocks.notifyMany).toHaveBeenCalledOnce();
  });

  it('rejects self reports, repeated reports, and unexplained other reports', async () => {
    const reporter = user();
    mocks.userFindOne.mockReturnValue(chain({ _id: reporter._id }));
    await expect(
      createUserReport(reporter, 'me', { reason: 'spam' })
    ).rejects.toMatchObject({ code: 'report.self' });

    mocks.userFindOne.mockReturnValue(chain({ _id: new Types.ObjectId() }));
    mocks.exists.mockResolvedValue({ _id: 'report' });
    await expect(
      createUserReport(reporter, 'someone', { reason: 'spam' })
    ).rejects.toMatchObject({ code: 'report.alreadyOpen' });
    await expect(
      createUserReport(reporter, 'someone', { reason: 'other' })
    ).rejects.toMatchObject({ code: 'report.detailsRequired' });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('limits open reports', async () => {
    mocks.count.mockResolvedValue(MAX_OPEN_REPORTS);
    await expect(
      createMediaReport(user(), {
        mediaId: '1',
        mediaType: 'anime',
        reason: 'duplicate',
        details: 'Same as 2',
      })
    ).rejects.toMatchObject({ code: 'report.tooManyOpen' });
  });

  it('requires details or an edit for media', async () => {
    const input = { mediaId: '1', mediaType: 'anime', reason: 'incorrectInfo' };
    await expect(
      createMediaReport(user(), {
        ...input,
        changes: [{ field: 'episodes', value: '12' }],
      })
    ).rejects.toMatchObject({ code: 'report.detailsRequired' });
    await createMediaReport(user(), {
      ...input,
      changes: [{ field: 'episodes', value: '13' }],
    });
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it('hides reports about the moderator', async () => {
    const moderator = user(userRoles.mod);
    mocks.find.mockReturnValue(chain([]));
    await listReports(moderator, { status: 'open' });
    expect(mocks.find).toHaveBeenCalledWith({
      reportedUser: { $ne: moderator._id },
      status: 'open',
    });
  });

  describe('review', () => {
    const report = {
      _id: new Types.ObjectId(),
      reporter: new Types.ObjectId(),
      targetType: 'media',
      media: { contentId: '1', type: 'anime', title: '題名' },
      changes: [
        { field: 'episodes', current: '12', value: '13', applied: false },
        { field: 'isAdult', current: 'false', value: 'true', applied: false },
      ],
      status: 'open',
    };

    beforeEach(() => {
      mocks.findOne.mockReturnValue(chain(report));
      mocks.findOneAndUpdate.mockReturnValue(chain(report));
    });

    it('applies only the selected edits', async () => {
      await reviewReport(String(report._id), user(userRoles.mod), {
        action: 'resolve',
        applyFields: ['episodes'],
      });
      expect(mocks.applyMediaUpdate).toHaveBeenCalledWith(media, { episodes: 13 });
      const update = mocks.findOneAndUpdate.mock.calls[0][1].$set;
      expect(update.changes.map((change: { applied: boolean }) => change.applied)).toEqual([
        true,
        false,
      ]);
      expect(mocks.notify).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'report_resolved' })
      );
    });

    it('never applies edits on dismissal', async () => {
      await reviewReport(String(report._id), user(userRoles.mod), {
        action: 'dismiss',
        applyFields: ['episodes'],
      });
      expect(mocks.applyMediaUpdate).not.toHaveBeenCalled();
      expect(mocks.notify).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'report_dismissed' })
      );
    });

    it('does not disclose the outcome or note of a user report', async () => {
      const userReport = {
        ...report,
        targetType: 'user',
        media: null,
        changes: [],
        reviewNote: 'Internal',
      };
      mocks.findOne.mockReturnValue(chain(userReport));
      mocks.findOneAndUpdate.mockReturnValue(chain(userReport));
      await reviewReport(String(report._id), user(userRoles.mod), {
        action: 'dismiss',
      });
      const sent = mocks.notify.mock.calls[0][0];
      expect(sent).toMatchObject({ type: 'report_resolved' });
      expect(sent.body).toBeUndefined();
      expect(sent.actor).toBeUndefined();
    });

    it('rejects a second review', async () => {
      mocks.findOne.mockReturnValue(chain({ ...report, status: 'resolved' }));
      await expect(
        reviewReport(String(report._id), user(userRoles.mod), { action: 'resolve' })
      ).rejects.toMatchObject({ code: 'report.alreadyReviewed' });
    });
  });
});
