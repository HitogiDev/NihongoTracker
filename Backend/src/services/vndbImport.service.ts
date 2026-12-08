import { Types, type AnyBulkWriteOperation } from 'mongoose';
import { MediaBase } from '../models/media.model.js';
import UserMediaStatus from '../models/userMediaStatus.model.js';
import { apiError } from '../i18n/errorCodes.js';
import type { IUserMediaStatus } from '../types.js';
import { checkAchievements } from './achievements/achievementEngine.js';
import {
  fetchVndbUserList,
  isVndbDate,
  normalizeVndbUserQuery,
  resolveVndbUser,
  type ImportedListStatus,
} from './vndbUserList.js';

export const VNDB_IMPORT_MAX_ITEMS = 2000;
const STATUSES: ImportedListStatus[] = [
  'completed',
  'dropped',
  'paused',
  'in_progress',
  'planning',
];

export type VndbImportState = 'new' | 'same' | 'conflict';

export interface VndbImportPreviewItem {
  mediaId: string;
  title: {
    contentTitleNative: string;
    contentTitleRomaji?: string | null;
    contentTitleEnglish?: string | null;
  };
  contentImage: string | null;
  isAdult: boolean;
  status: ImportedListStatus;
  finished: string | null;
  current: string | null;
  state: VndbImportState;
}

export function importState(
  current: string | null | undefined,
  status: ImportedListStatus
): VndbImportState {
  if (!current) return 'new';
  return current === status ? 'same' : 'conflict';
}

async function currentStatuses(userId: Types.ObjectId, mediaIds: string[]) {
  const rows = await UserMediaStatus.find(
    { user: userId, type: 'vn', mediaId: { $in: mediaIds } },
    { mediaId: 1, status: 1, completed: 1 }
  ).lean();
  return new Map(
    rows.map((row) => [
      row.mediaId,
      row.status ?? (row.completed ? 'completed' : null),
    ])
  );
}

export async function previewVndbImport(
  userId: Types.ObjectId,
  rawQuery: unknown
) {
  const query = normalizeVndbUserQuery(rawQuery);
  if (!query) {
    throw apiError('vndbImport.invalidUser', 400, 'Invalid VNDB user');
  }
  const vndbUser = await resolveVndbUser(query);
  const { entries, truncated } = await fetchVndbUserList(vndbUser.id);
  const vnIds = entries.map((entry) => entry.vnId);

  const media = await MediaBase.find(
    { type: 'vn', contentId: { $in: vnIds } },
    { contentId: 1, title: 1, contentImage: 1, isAdult: 1 }
  ).lean();
  const mediaById = new Map(media.map((item) => [item.contentId, item]));
  const current = await currentStatuses(userId, [...mediaById.keys()]);

  const items: VndbImportPreviewItem[] = [];
  for (const entry of entries) {
    const found = mediaById.get(entry.vnId);
    if (!found) continue;
    const existing = current.get(entry.vnId) ?? null;
    items.push({
      mediaId: entry.vnId,
      title: found.title,
      contentImage: found.contentImage ?? null,
      isAdult: Boolean(found.isAdult),
      status: entry.status,
      finished: entry.finished,
      current: existing,
      state: importState(existing, entry.status),
    });
  }

  return {
    vndbUser,
    items,
    unmatched: entries.length - items.length,
    truncated,
  };
}

interface ApplyItem {
  mediaId: string;
  status: ImportedListStatus;
  finished: string | null;
}

export function parseApplyItems(raw: unknown): ApplyItem[] {
  if (!Array.isArray(raw) || raw.length > VNDB_IMPORT_MAX_ITEMS) {
    throw apiError('vndbImport.invalidItems', 400, 'Invalid import items');
  }
  const seen = new Map<string, ApplyItem>();
  for (const value of raw) {
    const item = value as Partial<ApplyItem> | null;
    if (
      !item ||
      typeof item.mediaId !== 'string' ||
      !/^v\d+$/.test(item.mediaId) ||
      !STATUSES.includes(item.status as ImportedListStatus)
    ) {
      throw apiError('vndbImport.invalidItems', 400, 'Invalid import items');
    }
    seen.set(item.mediaId, {
      mediaId: item.mediaId,
      status: item.status as ImportedListStatus,
      finished: isVndbDate(item.finished) ? item.finished : null,
    });
  }
  return [...seen.values()];
}

/**
 * Write the selected statuses. An existing status changes only when
 * `overwrite` is true. Equal statuses are skipped.
 */
export async function applyVndbImport(
  userId: Types.ObjectId,
  rawItems: unknown,
  overwrite: boolean
) {
  const items = parseApplyItems(rawItems);
  const mediaIds = items.map((item) => item.mediaId);
  const known = new Set(
    (
      await MediaBase.find(
        { type: 'vn', contentId: { $in: mediaIds } },
        { contentId: 1 }
      ).lean()
    ).map((item) => item.contentId)
  );
  const current = await currentStatuses(userId, mediaIds);

  const operations: AnyBulkWriteOperation<IUserMediaStatus>[] = [];
  let anyCompleted = false;
  let skipped = 0;
  for (const item of items) {
    const existing = current.get(item.mediaId) ?? null;
    if (
      !known.has(item.mediaId) ||
      existing === item.status ||
      (existing && !overwrite)
    ) {
      skipped += 1;
      continue;
    }
    const completed = item.status === 'completed';
    anyCompleted ||= completed;
    operations.push({
      updateOne: {
        filter: { user: userId, mediaId: item.mediaId, type: 'vn' },
        update: {
          $set: {
            status: item.status,
            completed,
            completedAt: completed
              ? new Date(
                  item.finished ? `${item.finished}T12:00:00Z` : Date.now()
                )
              : null,
            autoCompleteSuppressed: !completed,
            hiddenFromList: false,
          },
          $setOnInsert: { user: userId, mediaId: item.mediaId, type: 'vn' },
        },
        upsert: true,
      },
    });
  }

  if (operations.length > 0) {
    await UserMediaStatus.bulkWrite(operations, { ordered: false });
  }
  if (anyCompleted) {
    await checkAchievements(userId, { trigger: 'mediaComplete' });
  }

  return { imported: operations.length, skipped };
}
