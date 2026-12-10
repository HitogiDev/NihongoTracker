import { Types } from 'mongoose';
import { readFile } from 'fs/promises';
import type UserModel from '../models/user.model.js';

export const SEED_BATCH_SIZE = 1000;

export function chunk<T>(values: T[], size = SEED_BATCH_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

/** Return the indexes of the operations that failed. Throw for errors other than duplicate keys. */
export function failedDuplicateIndexes(error: unknown): Set<number> {
  const writeErrors = (error as { writeErrors?: { index: number; code?: number }[] })
    .writeErrors;
  if (!Array.isArray(writeErrors) || writeErrors.length === 0) throw error;
  const failed = new Set<number>();
  for (const writeError of writeErrors) {
    if (writeError.code !== 11000) throw error;
    failed.add(writeError.index);
  }
  return failed;
}

/** Parse each line of a JSONL file. Lines that are not valid JSON give `parse(null)`. */
export async function readJsonl<T>(
  file: string,
  parse: (value: unknown) => T | null
): Promise<{ line: number; record: T | null }[]> {
  const text = await readFile(file, 'utf8');
  const records: { line: number; record: T | null }[] = [];
  text.split(/\r?\n/).forEach((content, index) => {
    if (!content.trim()) return;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = null;
    }
    records.push({ line: index + 1, record: parse(parsed) });
  });
  return records;
}

export function printRow(label: string, value: number, indent = 2) {
  console.log(`${' '.repeat(indent)}${`${label}:`.padEnd(30 - indent)}${value}`);
}

/** Find the seed account by ID or username. Throw a clear error when it does not exist. */
export async function findSeedUser(
  User: typeof UserModel,
  value: string
): Promise<Types.ObjectId> {
  const filter = /^[0-9a-f]{24}$/i.test(value)
    ? { _id: new Types.ObjectId(value) }
    : { username: value };
  const user = await User.findOne(filter)
    .collation({ locale: 'en', strength: 2 })
    .select('_id username')
    .lean<{ _id: Types.ObjectId; username: string }>();
  if (!user) {
    throw new Error(
      `User "${value}" was not found. Create the account first, then give its ID or username with --user.`
    );
  }
  console.log(`Seed account: ${user.username} (${String(user._id)})`);
  return user._id;
}
