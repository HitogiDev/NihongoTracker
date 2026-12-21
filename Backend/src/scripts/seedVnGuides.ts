/**
 * VN guide seed
 * Run: npm run seed:vn-guides -- <vn_guides.jsonl.gz> --sources <a,b> [--quality good|partial] [--media v4,v17] [--dry-run]
 *
 * Imports the guides of the named sources. There is no default source, because each
 * source needs the permission of its author.
 * --quality good (default) leaves out partial guides. --quality partial imports both.
 * --media imports only the guides of the named VNs.
 * A second run replaces the content of the guides. It keeps `hidden` and the user progress.
 * Run seed:vn-routes first, so the guide routes can link to the routes of the site.
 * --dry-run reads the database and prints the summary, but writes nothing.
 */

import mongoose, { Types } from 'mongoose';
import dotenv from 'dotenv';
import { createReadStream } from 'fs';
import { access } from 'fs/promises';
import { pipeline } from 'stream/promises';
import { createInterface } from 'readline';
import { createGunzip } from 'zlib';
import { fileURLToPath } from 'url';
import path from 'path';
import { printRow } from './seedUtils.js';
import type { IVnGuideSeedRecord } from '../services/vnGuideSeed.js';
import type { VnGuideQuality } from '../services/vnGuides.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(currentDir, '../../.env') });

const MONGO_URI =
  process.env.DATABASE_URL ||
  process.env.MONGO_URI ||
  'mongodb://localhost:27017/nihongotracker';

const USAGE =
  'Usage: npm run seed:vn-guides -- <vn_guides.jsonl.gz> --sources <a,b> [--quality good|partial] [--media v4,v17] [--dry-run]';

/** A guide can have 0.5 MB, so batches are small. */
const BATCH_SIZE = 100;

interface IArgs {
  file: string;
  sources: string[];
  quality: VnGuideQuality;
  media: Set<string> | null;
  dryRun: boolean;
}

const splitList = (value: string) =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

function readArgs(argv: string[]): IArgs {
  let file: string | null = null;
  const args: Omit<IArgs, 'file'> = {
    sources: [],
    quality: 'good',
    media: null,
    dryRun: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--sources' || arg === '--quality' || arg === '--media') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value.\n${USAGE}`);
      if (arg === '--sources') {
        args.sources = splitList(value);
      } else if (arg === '--media') {
        args.media = new Set(splitList(value));
      } else if (value === 'good' || value === 'partial') {
        args.quality = value;
      } else {
        throw new Error(`--quality must be good or partial.\n${USAGE}`);
      }
      index += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option ${arg}.\n${USAGE}`);
    } else if (!file) {
      file = arg;
    } else {
      throw new Error(`Unexpected argument ${arg}.\n${USAGE}`);
    }
  }
  if (!file) throw new Error(`Give the guides file.\n${USAGE}`);
  if (args.sources.length === 0) {
    throw new Error(
      `Name the sources to import with --sources. Nothing was imported.\n${USAGE}`
    );
  }
  return { file, ...args };
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  await access(args.file);
  const [{ MediaBase }, { default: VnRoute }, { default: VnGuide }, seed] =
    await Promise.all([
      import('../models/media.model.js'),
      import('../models/vnRoute.model.js'),
      import('../models/vnGuide.model.js'),
      import('../services/vnGuideSeed.js'),
    ]);

  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');
  // Each upsert scans the collection without this index.
  if (!args.dryRun) {
    await VnGuide.collection.createIndex(
      { guideId: 1 },
      { unique: true, name: 'guideId_1' }
    );
  }

  const totals = {
    lines: 0,
    notRequested: 0,
    create: 0,
    update: 0,
    routes: 0,
    linkedRoutes: 0,
    skipped: { source: 0, quality: 0, vnNotFound: 0, duplicate: 0, invalid: 0 },
  };
  const vnIds = new Set<string>();
  const bySource = new Map<string, number>(args.sources.map((source) => [source, 0]));

  const importBatch = async (records: (IVnGuideSeedRecord | null)[]) => {
    const mediaIds = [
      ...new Set(records.flatMap((record) => (record ? [record.mediaId] : []))),
    ];
    const guideIds = records.flatMap((record) => (record ? [record.guideId] : []));
    const [media, vnRoutes, guides] = await Promise.all([
      MediaBase.find({ type: 'vn', contentId: { $in: mediaIds } })
        .select('contentId')
        .lean<{ contentId: string }[]>(),
      // The route with the highest score represents the character, like on the Characters page.
      VnRoute.find({ mediaId: { $in: mediaIds }, characterId: { $ne: null } })
        .sort({ score: -1, createdAt: 1 })
        .select('_id mediaId characterId')
        .lean<{ _id: Types.ObjectId; mediaId: string; characterId: string }[]>(),
      VnGuide.find({ guideId: { $in: guideIds } })
        .select('guideId')
        .lean<{ guideId: string }[]>(),
    ]);
    const routes = new Map<string, string>();
    for (const route of vnRoutes) {
      const key = seed.vnGuideRouteKey(route.mediaId, route.characterId);
      if (!routes.has(key)) routes.set(key, String(route._id));
    }

    const plan = seed.planVnGuideSeed({
      records,
      sources: args.sources,
      quality: args.quality,
      existingVnIds: new Set(media.map((entry) => entry.contentId)),
      existingGuideIds: new Set(guides.map((guide) => guide.guideId)),
      routes,
    });
    const planned = [...plan.create, ...plan.update];
    if (!args.dryRun && planned.length) {
      await VnGuide.bulkWrite(planned.map(seed.vnGuideSeedOperation) as never, {
        ordered: false,
      });
    }

    totals.create += plan.create.length;
    totals.update += plan.update.length;
    totals.linkedRoutes += plan.linkedRoutes;
    for (const reason of Object.keys(plan.skipped) as (keyof typeof plan.skipped)[]) {
      totals.skipped[reason] += plan.skipped[reason];
    }
    for (const guide of planned) {
      vnIds.add(guide.mediaId);
      totals.routes += guide.routes.length;
      bySource.set(guide.source.key, (bySource.get(guide.source.key) ?? 0) + 1);
    }
  };

  const gunzip = createGunzip();
  const lines = createInterface({ input: gunzip, crlfDelay: Infinity });
  let readError: Error | null = null;
  const reading = pipeline(createReadStream(args.file), gunzip).catch((error) => {
    readError = error as Error;
    // A broken file does not end the line reader by itself.
    lines.close();
  });
  let batch: (IVnGuideSeedRecord | null)[] = [];
  for await (const line of lines) {
    if (!line.trim()) continue;
    totals.lines += 1;
    let value: unknown = null;
    try {
      value = JSON.parse(line);
    } catch {
      value = null;
    }
    const record = seed.parseVnGuideSeedRecord(value);
    if (record && args.media && !args.media.has(record.mediaId)) {
      totals.notRequested += 1;
      continue;
    }
    batch.push(record);
    if (batch.length >= BATCH_SIZE) {
      await importBatch(batch);
      batch = [];
    }
  }
  await reading;
  if (readError) throw readError as Error;
  if (batch.length) await importBatch(batch);

  console.log('');
  console.log(args.dryRun ? 'Summary (dry run, nothing written)' : 'Summary');
  printRow('Lines read', totals.lines);
  printRow(args.dryRun ? 'Guides to create' : 'Guides created', totals.create);
  printRow(args.dryRun ? 'Guides to update' : 'Guides updated', totals.update);
  printRow('VNs with guides', vnIds.size);
  printRow('Guide routes', totals.routes);
  printRow('Linked to a route', totals.linkedRoutes);
  console.log('  By source:');
  for (const [source, value] of bySource) printRow(source, value, 4);
  console.log('  Skipped:');
  if (args.media) printRow('Not in --media', totals.notRequested, 4);
  printRow('Other source', totals.skipped.source, 4);
  printRow('Partial quality', totals.skipped.quality, 4);
  printRow('VN not found', totals.skipped.vnNotFound, 4);
  printRow('Duplicate', totals.skipped.duplicate, 4);
  printRow('Invalid line', totals.skipped.invalid, 4);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
