/**
 * Firebase Storage to Cloudflare R2 migration.
 *
 * The script finds every Firebase Storage URL in the listed collections.
 * It copies each file to R2 with the same object key and immutable caching.
 * Then it replaces the URL in the document, also inside text such as markdown.
 * Files that Firebase does not return keep their old URL, and the script reports them.
 *
 * Dry run first (no copies and no writes):
 *   npm run migrate:storage -- --dry-run
 * Then the real run:
 *   npm run migrate:storage
 * Limit the scan to some collections:
 *   npm run migrate:storage -- --collections=users,clubs
 *
 * You can run it again safely. Migrated URLs no longer match, so they are skipped.
 * Set the R2_* variables in Backend/.env before you run it.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getR2Config, publicUrlForKey } from '../services/storageConfig.js';
import { IMMUTABLE_CACHE_CONTROL } from '../services/uploadFile.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(currentDir, '../../.env') });

const MONGO_URI =
  process.env.DATABASE_URL ||
  process.env.MONGO_URI ||
  'mongodb://localhost:27017/nihongotracker';

const DEFAULT_COLLECTIONS = [
  'users',
  'clubs',
  'posts',
  'activities',
  'notifications',
  'activitycomments',
  'mediareviews',
  'medialists',
  'medialistcomments',
  'changelogs',
];

const FIREBASE_URL_PATTERN =
  /https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/\s"'<>()]+\/o\/[^\s"'<>()]+/g;

const dryRun = process.argv.includes('--dry-run');
const collectionsArg = process.argv.find((arg) => arg.startsWith('--collections='));
const collections = collectionsArg
  ? collectionsArg.slice('--collections='.length).split(',').filter(Boolean)
  : DEFAULT_COLLECTIONS;

const config = getR2Config();
if (!config) {
  console.error('R2 is not configured. Set the R2_* variables in Backend/.env.');
  process.exit(1);
}
const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
  },
});

const migrated = new Map<string, Promise<string | null>>();
const failures: { url: string; reason: string }[] = [];
let copiedFiles = 0;

function firebaseKey(fileUrl: string): string | null {
  try {
    const match = new URL(fileUrl).pathname.match(/\/o\/(.+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

async function copyToR2(fileUrl: string): Promise<string | null> {
  const key = firebaseKey(fileUrl);
  if (!key) {
    failures.push({ url: fileUrl, reason: 'no object key in URL' });
    return null;
  }
  const newUrl = publicUrlForKey(key, config!.publicUrl);
  if (dryRun) return newUrl;

  try {
    const response = await fetch(fileUrl);
    if (!response.ok) {
      failures.push({ url: fileUrl, reason: `Firebase answered ${response.status}` });
      return null;
    }
    const body = Buffer.from(await response.arrayBuffer());
    await s3.send(
      new PutObjectCommand({
        Bucket: config!.bucket,
        Key: key,
        Body: body,
        ContentType:
          response.headers.get('content-type') ?? 'application/octet-stream',
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      })
    );
    copiedFiles += 1;
    return newUrl;
  } catch (error) {
    failures.push({ url: fileUrl, reason: String(error) });
    return null;
  }
}

function migrateUrl(fileUrl: string): Promise<string | null> {
  let result = migrated.get(fileUrl);
  if (!result) {
    result = copyToR2(fileUrl);
    migrated.set(fileUrl, result);
  }
  return result;
}

function collectUrls(value: unknown, found: Set<string>): void {
  if (typeof value === 'string') {
    for (const match of value.matchAll(FIREBASE_URL_PATTERN)) found.add(match[0]);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectUrls(item, found));
  } else if (isPlainObject(value)) {
    Object.values(value).forEach((item) => collectUrls(item, found));
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function rewrite(value: unknown, replacements: Map<string, string>): unknown {
  if (typeof value === 'string') {
    return value.replace(
      FIREBASE_URL_PATTERN,
      (match) => replacements.get(match) ?? match
    );
  }
  if (Array.isArray(value)) return value.map((item) => rewrite(item, replacements));
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rewrite(item, replacements)])
    );
  }
  return value;
}

async function migrateCollection(name: string): Promise<void> {
  const db = mongoose.connection.db!;
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) {
    console.log(`- ${name}: collection not found, skipped`);
    return;
  }

  const collection = db.collection(name);
  let scanned = 0;
  let updated = 0;
  for await (const doc of collection.find({})) {
    scanned += 1;
    const found = new Set<string>();
    collectUrls(doc, found);
    if (found.size === 0) continue;

    const replacements = new Map<string, string>();
    for (const url of found) {
      const newUrl = await migrateUrl(url);
      if (newUrl) replacements.set(url, newUrl);
    }
    if (replacements.size === 0) continue;

    const changes: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(doc)) {
      if (field === '_id') continue;
      const next = rewrite(value, replacements);
      if (JSON.stringify(next) !== JSON.stringify(value)) changes[field] = next;
    }
    if (Object.keys(changes).length === 0) continue;

    updated += 1;
    if (!dryRun) await collection.updateOne({ _id: doc._id }, { $set: changes });
  }
  console.log(
    `- ${name}: ${scanned} documents scanned, ${updated} ${dryRun ? 'to update' : 'updated'}`
  );
}

async function main() {
  console.log(dryRun ? 'Dry run: no copies and no writes.' : 'Migrating files to R2.');
  console.log(`Bucket: ${config!.bucket}, public URL: ${config!.publicUrl}`);
  await mongoose.connect(MONGO_URI);
  try {
    for (const name of collections) await migrateCollection(name);
  } finally {
    await mongoose.disconnect();
  }

  console.log(
    `\nFiles found: ${migrated.size}. ${dryRun ? 'Not copied (dry run).' : `Copied: ${copiedFiles}.`}`
  );
  if (failures.length > 0) {
    console.log(`Failures (${failures.length}), these URLs were not changed:`);
    failures.forEach(({ url, reason }) => console.log(`  ${url}\n    ${reason}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
