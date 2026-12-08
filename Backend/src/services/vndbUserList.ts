import { apiError } from '../i18n/errorCodes.js';

export type ImportedListStatus =
  | 'completed'
  | 'dropped'
  | 'paused'
  | 'in_progress'
  | 'planning';

export interface VndbListEntry {
  vnId: string;
  status: ImportedListStatus;
  finished: string | null;
}

const VNDB_API = 'https://api.vndb.org/kana';
const PAGE_SIZE = 100;
export const VNDB_IMPORT_MAX_PAGES = 20;
const REQUEST_TIMEOUT_MS = 15000;

// VNDB built-in labels. Custom labels have IDs of 10 or more and are ignored.
// The first match in this order wins when an entry has more than one label.
const LABEL_STATUS: Array<[number, ImportedListStatus]> = [
  [2, 'completed'],
  [4, 'dropped'],
  [3, 'paused'],
  [1, 'in_progress'],
  [5, 'planning'],
];

export function statusFromLabels(
  labels: Array<{ id: number }> | undefined
): ImportedListStatus | null {
  const ids = new Set((labels ?? []).map((label) => label.id));
  if (ids.has(6)) return null;
  for (const [id, status] of LABEL_STATUS) {
    if (ids.has(id)) return status;
  }
  return null;
}

/**
 * Accept a VNDB user ID (u123), a profile URL, or a username.
 * Return null when the value cannot be a VNDB user.
 */
export function normalizeVndbUserQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  const fromUrl = value.match(/vndb\.org\/(u\d+)/i);
  if (fromUrl) return fromUrl[1].toLowerCase();
  if (/^u\d+$/i.test(value)) return value.toLowerCase();
  if (/^[a-z0-9_-]{2,30}$/i.test(value)) return value;
  return null;
}

export function isVndbDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

interface UlistResponse {
  results?: Array<{
    id?: string;
    finished?: string | null;
    labels?: Array<{ id: number }>;
  }>;
  more?: boolean;
}

export function parseUlistPage(body: UlistResponse): {
  entries: VndbListEntry[];
  more: boolean;
} {
  const entries: VndbListEntry[] = [];
  for (const row of body.results ?? []) {
    if (typeof row.id !== 'string' || !/^v\d+$/.test(row.id)) continue;
    const status = statusFromLabels(row.labels);
    if (!status) continue;
    entries.push({
      vnId: row.id,
      status,
      finished: isVndbDate(row.finished) ? row.finished : null,
    });
  }
  return { entries, more: Boolean(body.more) };
}

async function vndbRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${VNDB_API}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw apiError('vndbImport.unavailable', 502, 'VNDB is not available');
  }
  if (response.status === 429) {
    throw apiError('vndbImport.rateLimited', 429, 'VNDB rate limit reached');
  }
  if (!response.ok) {
    throw apiError('vndbImport.unavailable', 502, 'VNDB is not available');
  }
  return (await response.json()) as T;
}

export async function resolveVndbUser(
  query: string
): Promise<{ id: string; username: string }> {
  const body = await vndbRequest<
    Record<string, { id: string; username: string } | null>
  >(`/user?q=${encodeURIComponent(query)}`);
  const user = body[query];
  if (!user?.id) {
    throw apiError('vndbImport.userNotFound', 404, 'VNDB user not found');
  }
  return { id: user.id, username: user.username };
}

/**
 * Read the public list of a VNDB user. Without a token VNDB returns only
 * entries with public labels.
 */
export async function fetchVndbUserList(
  userId: string
): Promise<{ entries: VndbListEntry[]; truncated: boolean }> {
  const entries: VndbListEntry[] = [];
  for (let page = 1; page <= VNDB_IMPORT_MAX_PAGES; page += 1) {
    const body = await vndbRequest<UlistResponse>('/ulist', {
      method: 'POST',
      body: JSON.stringify({
        user: userId,
        fields: 'id, finished, labels.id',
        sort: 'id',
        results: PAGE_SIZE,
        page,
      }),
    });
    const parsed = parseUlistPage(body);
    entries.push(...parsed.entries);
    if (!parsed.more) return { entries, truncated: false };
  }
  return { entries, truncated: true };
}
