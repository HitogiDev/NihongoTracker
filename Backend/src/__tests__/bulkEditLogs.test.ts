import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import Log from '../models/log.model.js';
import User from '../models/user.model.js';
import { calculateEditedLogXp } from '../middlewares/calculateXp.js';
import { recalculateUserXpFromLogs } from '../services/updateStats.js';
import { recalculateStreaksForUser } from '../services/streaks.js';
import { evaluateAutoCompleteForUserMedia } from '../services/autoComplete.js';
import { bulkEditLogs } from '../services/bulkEditLogs.js';
import { resolveLogVnEnding, resolveLogVnRoute } from '../services/vnRoutes.service.js';

vi.mock('../models/log.model.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../models/user.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../middlewares/calculateXp.js', () => ({ calculateEditedLogXp: vi.fn() }));
vi.mock('../services/updateStats.js', () => ({ recalculateUserXpFromLogs: vi.fn() }));
vi.mock('../services/streaks.js', () => ({ recalculateStreaksForUser: vi.fn() }));
vi.mock('../services/autoComplete.js', () => ({ evaluateAutoCompleteForUserMedia: vi.fn() }));
vi.mock('../services/vnRoutes.service.js', () => ({
  resolveLogVnRoute: vi.fn(),
  resolveLogVnEnding: vi.fn(),
}));

const ownerId = new Types.ObjectId();
const firstId = new Types.ObjectId().toString();
const secondId = new Types.ObjectId().toString();

function makeLog(id: string, type = 'video', mediaId = 'video-1') {
  const log = {
    _id: new Types.ObjectId(id),
    user: ownerId,
    type,
    mediaId,
    vnRoute: null as Types.ObjectId | null,
    vnEnding: null as Types.ObjectId | null,
    date: new Date('2025-01-01T12:00:00.000Z'),
    description: 'Original',
    time: 30,
    xp: 20,
    validate: vi.fn().mockResolvedValue(undefined),
    save: vi.fn().mockResolvedValue(undefined),
    set: vi.fn((patch: Record<string, unknown>) => Object.assign(log, patch)),
  };
  return log;
}

describe('bulkEditLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(User.findById).mockResolvedValue({ _id: ownerId } as never);
    vi.mocked(calculateEditedLogXp).mockResolvedValue({ xp: 80, xpBreakdown: null } as never);
  });

  it('rejects an empty selection before reading logs', async () => {
    await expect(bulkEditLogs([], { description: 'New' }, ownerId)).rejects.toThrow();
    expect(Log.find).not.toHaveBeenCalled();
  });

  it('rejects Other as a new media type', async () => {
    await expect(bulkEditLogs([firstId], { type: 'other' }, ownerId)).rejects.toThrow();
    expect(Log.find).not.toHaveBeenCalled();
  });

  it('rejects any missing or unowned ID without writing', async () => {
    const first = makeLog(firstId);
    vi.mocked(Log.find).mockResolvedValue([first] as never);
    await expect(bulkEditLogs([firstId, secondId], { description: 'New' }, ownerId)).rejects.toThrow();
    expect(Log.find).toHaveBeenCalledWith({
      _id: { $in: [firstId, secondId] },
      user: ownerId,
    });
    expect(first.save).not.toHaveBeenCalled();
  });

  it('validates every log before saving the first one', async () => {
    const first = makeLog(firstId);
    const second = makeLog(secondId);
    second.validate.mockRejectedValue(new Error('Invalid log'));
    vi.mocked(Log.find).mockResolvedValue([first, second] as never);
    await expect(bulkEditLogs([firstId, secondId], { time: 45 }, ownerId)).rejects.toThrow('Invalid log');
    expect(first.save).not.toHaveBeenCalled();
    expect(second.save).not.toHaveBeenCalled();
  });

  it('updates all selected logs and recalculates owner totals and streak once', async () => {
    const first = makeLog(firstId);
    const second = makeLog(secondId);
    vi.mocked(Log.find).mockResolvedValue([first, second] as never);
    const date = '2025-01-02T12:00:00.000Z';

    await expect(bulkEditLogs([firstId, secondId], { date, description: 'New' }, ownerId)).resolves.toBe(2);

    expect(first.description).toBe('New');
    expect(second.description).toBe('New');
    expect(first.time).toBe(30);
    expect(first.xp).toBe(80);
    expect(second.xp).toBe(80);
    expect(calculateEditedLogXp).toHaveBeenCalledTimes(2);
    expect(first.save).toHaveBeenCalledOnce();
    expect(second.save).toHaveBeenCalledOnce();
    expect(recalculateUserXpFromLogs).toHaveBeenCalledOnce();
    expect(recalculateStreaksForUser).toHaveBeenCalledOnce();
    expect(evaluateAutoCompleteForUserMedia).toHaveBeenCalledOnce();
  });
  it('sets the route and ending of every selected VN log', async () => {
    const routeId = new Types.ObjectId();
    const endingId = new Types.ObjectId();
    const first = makeLog(firstId, 'vn', 'v17');
    const second = makeLog(secondId, 'vn', 'v17');
    vi.mocked(Log.find).mockResolvedValue([first, second] as never);
    vi.mocked(resolveLogVnRoute).mockResolvedValue(routeId);
    vi.mocked(resolveLogVnEnding).mockResolvedValue({ ending: endingId, route: routeId });

    await expect(bulkEditLogs(
      [firstId, secondId],
      { vnRoute: routeId.toString(), vnEnding: endingId.toString() },
      ownerId
    )).resolves.toBe(2);

    expect(resolveLogVnRoute).toHaveBeenCalledWith(routeId.toString(), 'vn', 'v17');
    expect(resolveLogVnEnding).toHaveBeenCalledWith(endingId.toString(), 'vn', 'v17', routeId);
    expect(first.vnRoute).toBe(routeId);
    expect(second.vnEnding).toBe(endingId);
  });

  it('writes nothing when one log rejects the route', async () => {
    const first = makeLog(firstId, 'vn', 'v17');
    const second = makeLog(secondId, 'vn', 'v99');
    vi.mocked(Log.find).mockResolvedValue([first, second] as never);
    vi.mocked(resolveLogVnRoute)
      .mockResolvedValueOnce(new Types.ObjectId())
      .mockRejectedValueOnce(new Error('Wrong VN'));

    await expect(bulkEditLogs(
      [firstId, secondId],
      { vnRoute: new Types.ObjectId().toString() },
      ownerId
    )).rejects.toThrow('Wrong VN');
    expect(first.save).not.toHaveBeenCalled();
  });

  it('clears the ending when a new route does not match it', async () => {
    const routeId = new Types.ObjectId();
    const first = makeLog(firstId, 'vn', 'v17');
    first.vnEnding = new Types.ObjectId();
    vi.mocked(Log.find).mockResolvedValue([first] as never);
    vi.mocked(resolveLogVnRoute).mockResolvedValue(routeId);
    vi.mocked(resolveLogVnEnding).mockRejectedValue(new Error('Other route'));

    await expect(bulkEditLogs([firstId], { vnRoute: routeId.toString() }, ownerId)).resolves.toBe(1);
    expect(first.vnRoute).toBe(routeId);
    expect(first.vnEnding).toBeNull();
  });

  it('rejects an invalid route ID before reading logs', async () => {
    await expect(bulkEditLogs([firstId], { vnRoute: 'route' }, ownerId)).rejects.toThrow();
    expect(Log.find).not.toHaveBeenCalled();
  });
});
