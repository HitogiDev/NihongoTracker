/**
 * VN ending seed
 * Run: npm run seed:vn-endings -- --file <vn_endings.jsonl> --user <id or username> [--min-support 1] [--dry-run]
 *
 * Imports the endings of each VN from a JSONL file of guide data.
 * Each ending links to the route of its character when that route exists.
 * The script never changes existing endings. A second run creates nothing.
 * Run seed:vn-routes first, so the endings can link to the routes.
 * --dry-run reads the database and prints the summary, but writes nothing.
 * In dry-run mode --user is optional.
 */

import mongoose, { Types } from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import {
  chunk,
  failedDuplicateIndexes,
  findSeedUser,
  printRow,
  readJsonl,
} from './seedUtils.js';
import type { IVnEndingSeedRecord } from '../services/vnEndings.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(currentDir, '../../.env') });

const MONGO_URI =
  process.env.DATABASE_URL ||
  process.env.MONGO_URI ||
  'mongodb://localhost:27017/nihongotracker';

const USAGE =
  'Usage: npm run seed:vn-endings -- --file <vn_endings.jsonl> --user <id or username> [--min-support 1] [--dry-run]';

interface IArgs {
  file: string | null;
  user: string | null;
  minSupport: number;
  dryRun: boolean;
}

function readArgs(argv: string[]): IArgs {
  const args: IArgs = { file: null, user: null, minSupport: 1, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--file' || arg === '--user' || arg === '--min-support') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value.\n${USAGE}`);
      if (arg === '--file') args.file = value;
      else if (arg === '--user') args.user = value;
      else {
        args.minSupport = Number(value);
        if (!Number.isInteger(args.minSupport) || args.minSupport < 0) {
          throw new Error(`--min-support must be a whole number of 0 or more.\n${USAGE}`);
        }
      }
      index += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option ${arg}.\n${USAGE}`);
    } else if (!args.file) {
      args.file = arg;
    } else {
      throw new Error(`Unexpected argument ${arg}.\n${USAGE}`);
    }
  }
  if (!args.file) throw new Error(`Give the endings file with --file.\n${USAGE}`);
  if (!args.user && !args.dryRun) {
    throw new Error(`Give the seed account with --user.\n${USAGE}`);
  }
  return args;
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  const [
    { MediaBase },
    { default: User },
    { default: VnRoute },
    { default: VnCharacter },
    { default: VnEnding },
    endings,
  ] = await Promise.all([
    import('../models/media.model.js'),
    import('../models/user.model.js'),
    import('../models/vnRoute.model.js'),
    import('../models/vnCharacter.model.js'),
    import('../models/vnEnding.model.js'),
    import('../services/vnEndings.js'),
  ]);

  const records = await readJsonl<IVnEndingSeedRecord>(
    args.file as string,
    endings.parseVnEndingSeedRecord
  );

  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');
  const seedUser = args.user ? await findSeedUser(User, args.user) : null;

  const mediaIds = [
    ...new Set(records.flatMap(({ record }) => (record ? [record.mediaId] : []))),
  ];
  const existingVnIds = new Set<string>();
  const characters = new Map<string, Set<string>>();
  const existingEndings: { mediaId: string; normalizedName: string; characterId: string | null }[] = [];
  const routes = new Map<string, string>();

  for (const ids of chunk(mediaIds)) {
    const [media, vnCharacters, vnEndings, vnRoutes] = await Promise.all([
      MediaBase.find({ type: 'vn', contentId: { $in: ids } })
        .select('contentId')
        .lean<{ contentId: string }[]>(),
      VnCharacter.find({ mediaId: { $in: ids } })
        .select('-_id mediaId characterId')
        .lean<{ mediaId: string; characterId: string }[]>(),
      VnEnding.find({ mediaId: { $in: ids } })
        .select('-_id mediaId normalizedName characterId')
        .lean<typeof existingEndings>(),
      // The route with the highest score represents the character, like on the Characters page.
      VnRoute.find({ mediaId: { $in: ids }, characterId: { $ne: null } })
        .sort({ score: -1, createdAt: 1 })
        .select('_id mediaId characterId')
        .lean<{ _id: Types.ObjectId; mediaId: string; characterId: string }[]>(),
    ]);
    for (const entry of media) existingVnIds.add(entry.contentId);
    for (const entry of vnCharacters) {
      let set = characters.get(entry.mediaId);
      if (!set) {
        set = new Set();
        characters.set(entry.mediaId, set);
      }
      set.add(entry.characterId);
    }
    existingEndings.push(...vnEndings);
    for (const route of vnRoutes) {
      const key = endings.vnEndingCharacterKey(route.mediaId, route.characterId);
      if (!routes.has(key)) routes.set(key, String(route._id));
    }
  }

  const plan = endings.planVnEndingSeed({
    records,
    existingVnIds,
    characters,
    existingEndings,
    routes,
    minSupport: args.minSupport,
  });

  let created = 0;
  let raced = 0;
  if (!args.dryRun && seedUser) {
    for (const batch of chunk(plan.create)) {
      const docs = batch.map((ending) => ({
        ...ending,
        route: ending.route ? new Types.ObjectId(ending.route) : null,
        createdBy: seedUser,
      }));
      let failed = new Set<number>();
      try {
        await VnEnding.bulkWrite(
          docs.map((document) => ({ insertOne: { document } })),
          { ordered: false }
        );
      } catch (error) {
        failed = failedDuplicateIndexes(error);
      }
      raced += failed.size;
      created += docs.length - failed.size;
      console.log(`Created ${created} of ${plan.create.length} endings`);
    }
  }

  const reasons = plan.skippedByReason;
  console.log('');
  console.log(args.dryRun ? 'Summary (dry run, nothing written)' : 'Summary');
  printRow('Lines read', records.length);
  printRow('VNs in the file', plan.vnCount);
  printRow('VNs with new endings', new Set(plan.create.map((ending) => ending.mediaId)).size);
  printRow(args.dryRun ? 'Endings to create' : 'Endings created', args.dryRun ? plan.create.length : created);
  printRow('Linked to a route', plan.create.filter((ending) => ending.route).length);
  console.log('  By kind:');
  for (const kind of endings.VN_ENDING_KINDS) printRow(kind, plan.createdByKind[kind], 4);
  console.log('  Skipped:');
  printRow('VN not found', reasons.vnNotFound, 4);
  printRow('Character not found', reasons.characterNotFound, 4);
  printRow('Duplicate', reasons.duplicate + raced, 4);
  printRow(`Below ${args.minSupport} support`, reasons.support, 4);
  printRow('Invalid line', reasons.invalid, 4);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
