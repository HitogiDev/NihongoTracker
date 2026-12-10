/**
 * VN route seed
 * Run: npm run seed:vn-routes -- [<file.jsonl>] --user <id or username> [--remove <removed.jsonl>] [--min-confidence high|medium|low] [--dry-run]
 *
 * Imports routes from a JSONL file. Each new route gets a positive vote of the --user account,
 * like the creator vote of createVnRoute, so it starts with score 1.
 * The import never changes existing routes. A second run creates nothing.
 * It also gives the creator vote to routes of --user that lack it, after a run that stopped early.
 *
 * --remove deletes seed routes that a later seed version retired. It runs before the import.
 * It deletes a route only when --user created it, no other user voted on it,
 * no user finished it, and no log uses it. Other routes stay and show in the summary.
 *
 * --dry-run reads the database and prints the summary, but writes nothing.
 * --user is optional only for a dry run of the import alone.
 */

import mongoose, { Types } from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';
import {
  SEED_BATCH_SIZE as BATCH_SIZE,
  chunk,
  failedDuplicateIndexes,
  findSeedUser,
  printRow as row,
  readJsonl,
} from './seedUtils.js';
import type {
  IVnRouteRemovalCandidate,
  IVnRouteRemovalRecord,
  IVnRouteSeedRecord,
  VnRouteSeedConfidence,
} from '../services/vnRouteSeed.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(currentDir, '../../.env') });

const MONGO_URI =
  process.env.DATABASE_URL ||
  process.env.MONGO_URI ||
  'mongodb://localhost:27017/nihongotracker';

const USAGE =
  'Usage: npm run seed:vn-routes -- [<file.jsonl>] --user <id or username> [--remove <removed.jsonl>] [--min-confidence high|medium|low] [--dry-run]';

interface IArgs {
  file: string | null;
  remove: string | null;
  user: string | null;
  minConfidence: string;
  dryRun: boolean;
}

function readArgs(argv: string[]): IArgs {
  const args: IArgs = {
    file: null,
    remove: null,
    user: null,
    minConfidence: 'medium',
    dryRun: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--user' || arg === '--min-confidence' || arg === '--remove') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value.\n${USAGE}`);
      if (arg === '--user') args.user = value;
      else if (arg === '--remove') args.remove = value;
      else args.minConfidence = value;
      index += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option ${arg}.\n${USAGE}`);
    } else if (!args.file) {
      args.file = arg;
    } else {
      throw new Error(`Unexpected argument ${arg}.\n${USAGE}`);
    }
  }
  if (!args.file && !args.remove) {
    throw new Error(`Give a JSONL file to import, a file to --remove, or both.\n${USAGE}`);
  }
  return args;
}

async function loadModules() {
  const [
    { MediaBase },
    { default: User },
    { default: VnRoute },
    { default: VnRouteVote },
    { default: VnRouteCompletion },
    { default: VnCharacter },
    { default: VnEnding },
    { default: Log },
    seed,
    { summarizeVnRouteVotes },
    { refreshVnRouteStats },
  ] = await Promise.all([
    import('../models/media.model.js'),
    import('../models/user.model.js'),
    import('../models/vnRoute.model.js'),
    import('../models/vnRouteVote.model.js'),
    import('../models/vnRouteCompletion.model.js'),
    import('../models/vnCharacter.model.js'),
    import('../models/vnEnding.model.js'),
    import('../models/log.model.js'),
    import('../services/vnRouteSeed.js'),
    import('../services/vnRouteVotes.js'),
    import('../services/vnRoutes.service.js'),
  ]);
  return {
    MediaBase,
    User,
    VnRoute,
    VnRouteVote,
    VnRouteCompletion,
    VnCharacter,
    VnEnding,
    Log,
    seed,
    summarizeVnRouteVotes,
    refreshVnRouteStats,
  };
}

type Modules = Awaited<ReturnType<typeof loadModules>>;

async function runRemoval(
  m: Modules,
  file: string,
  seedUser: Types.ObjectId,
  dryRun: boolean
): Promise<Set<string>> {
  const records = await readJsonl<IVnRouteRemovalRecord>(
    file,
    m.seed.parseVnRouteRemovalRecord
  );
  const valid = records.flatMap(({ record }) => (record ? [record] : []));
  const wanted = new Set(valid.map((record) => `${record.mediaId}\u0000${record.normalizedName}`));

  const routes = (
    await m.VnRoute.find({
      mediaId: { $in: [...new Set(valid.map((record) => record.mediaId))] },
      normalizedName: { $in: [...new Set(valid.map((record) => record.normalizedName))] },
    })
      .select('_id mediaId name normalizedName createdBy')
      .lean()
  ).filter((route) => wanted.has(`${route.mediaId}\u0000${route.normalizedName}`));
  const routeIds = routes.map((route) => route._id);

  // Count completions and logs from their own collections, not from the cached route fields.
  const [votes, completions, logs] = await Promise.all([
    m.VnRouteVote.find({ route: { $in: routeIds } }).select('route user').lean(),
    m.VnRouteCompletion.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { route: { $in: routeIds } } },
      { $group: { _id: '$route', count: { $sum: 1 } } },
    ]),
    m.Log.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { vnRoute: { $in: routeIds } } },
      { $group: { _id: '$vnRoute', count: { $sum: 1 } } },
    ]),
  ]);

  const votersByRoute = new Map<string, string[]>();
  for (const vote of votes) {
    const key = String(vote.route);
    votersByRoute.set(key, [...(votersByRoute.get(key) ?? []), String(vote.user)]);
  }
  const completionsByRoute = new Map(completions.map((entry) => [String(entry._id), entry.count]));
  const logsByRoute = new Map(logs.map((entry) => [String(entry._id), entry.count]));

  const candidates: IVnRouteRemovalCandidate[] = routes.map((route) => ({
    id: String(route._id),
    mediaId: route.mediaId,
    normalizedName: route.normalizedName,
    name: route.name,
    createdBy: String(route.createdBy),
    voters: votersByRoute.get(String(route._id)) ?? [],
    completions: completionsByRoute.get(String(route._id)) ?? 0,
    logs: logsByRoute.get(String(route._id)) ?? 0,
  }));

  const plan = m.seed.planVnRouteRemoval({
    records,
    routes: candidates,
    seedUserId: String(seedUser),
  });

  if (!dryRun && plan.remove.length > 0) {
    // Use the same cleanup as deleteVnRoute, without the user permission check.
    const ids = plan.remove.map((route) => new Types.ObjectId(route.id));
    await Promise.all([
      m.VnRoute.deleteMany({ _id: { $in: ids } }),
      m.VnRouteVote.deleteMany({ route: { $in: ids } }),
      m.VnRouteCompletion.deleteMany({ route: { $in: ids } }),
      m.Log.updateMany({ vnRoute: { $in: ids } }, { $set: { vnRoute: null } }),
      m.VnEnding.updateMany({ route: { $in: ids } }, { $set: { route: null } }),
    ]);
  }

  const reasonLabels: Record<keyof typeof plan.keptByReason, string> = {
    invalid: 'Invalid line',
    notFound: 'Route not found',
    otherCreator: 'Created by another user',
    otherVotes: 'Voted by other users',
    completed: 'Finished by users',
    usedByLogs: 'Used by logs',
  };

  console.log('');
  console.log(dryRun ? 'Removal summary (dry run, nothing written)' : 'Removal summary');
  row('Lines read', records.length);
  row(dryRun ? 'Routes to delete' : 'Routes deleted', plan.remove.length);
  for (const route of plan.remove) {
    console.log(`    ${route.mediaId}  ${route.name}`);
  }
  console.log('  Kept:');
  for (const [reason, label] of Object.entries(reasonLabels)) {
    row(label, plan.keptByReason[reason as keyof typeof reasonLabels], 4);
  }
  const review = plan.kept.filter((entry) => entry.reason !== 'notFound');
  if (review.length > 0) {
    console.log('  Kept routes to review:');
    for (const entry of review) {
      console.log(
        `    line ${entry.line}  ${entry.mediaId ?? '?'}  ${entry.name ?? '?'}  (${reasonLabels[entry.reason]})`
      );
    }
  }
  return new Set(plan.remove.map((route) => route.id));
}

async function runImport(
  m: Modules,
  file: string,
  seedUser: Types.ObjectId | null,
  minConfidence: VnRouteSeedConfidence,
  dryRun: boolean,
  removedRouteIds: ReadonlySet<string>
) {
  const { VnRoute, VnRouteVote } = m;
  const records = await readJsonl<IVnRouteSeedRecord>(file, m.seed.parseVnRouteSeedRecord);

  const mediaIds = [
    ...new Set(records.flatMap(({ record }) => (record ? [record.mediaId] : []))),
  ];

  const existingVnIds = new Set<string>();
  const characters = new Map<string, Set<string>>();
  const existingRoutes: {
    _id: Types.ObjectId;
    mediaId: string;
    normalizedName: string;
    characterId: string | null;
    type: IVnRouteSeedRecord['type'];
  }[] = [];

  for (const ids of chunk(mediaIds, BATCH_SIZE)) {
    const [media, vnCharacters, routes] = await Promise.all([
      m.MediaBase.find({ type: 'vn', contentId: { $in: ids } })
        .select('contentId')
        .lean<{ contentId: string }[]>(),
      m.VnCharacter.find({ mediaId: { $in: ids } })
        .select('-_id mediaId characterId')
        .lean<{ mediaId: string; characterId: string }[]>(),
      VnRoute.find({ mediaId: { $in: ids } })
        .select('_id mediaId normalizedName characterId type')
        .lean<typeof existingRoutes>(),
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
    // A dry run with --remove still sees the routes that the removal would delete.
    existingRoutes.push(...routes.filter((route) => !removedRouteIds.has(String(route._id))));
  }

  const plan = m.seed.planVnRouteSeed({
    records,
    existingVnIds,
    existingRoutes,
    characters,
    minConfidence,
  });

  const addCreatorVotes = async (
    createdBy: Types.ObjectId,
    routes: { _id: Types.ObjectId; mediaId: string; type: IVnRouteSeedRecord['type']; spoiler: number }[]
  ) => {
    if (routes.length === 0) return;
    await VnRouteVote.bulkWrite(
      routes.map((route) => ({
        updateOne: {
          filter: { route: route._id, user: createdBy },
          update: {
            $setOnInsert: {
              mediaId: route.mediaId,
              vote: 1,
              type: route.type,
              spoiler: route.spoiler,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  };

  // An earlier run can stop after it inserts routes and before it inserts their votes.
  // Give those routes the creator vote, so a new run completes them.
  let repaired = 0;
  if (seedUser) {
    const createdBy = seedUser;
    for (const ids of chunk(mediaIds, BATCH_SIZE)) {
      const [ownRoutes, ownVotes] = await Promise.all([
        VnRoute.find({ createdBy, mediaId: { $in: ids } })
          .select('_id mediaId type spoiler')
          .lean(),
        VnRouteVote.find({ user: createdBy, mediaId: { $in: ids } })
          .select('route')
          .lean(),
      ]);
      const voted = new Set(ownVotes.map((vote) => String(vote.route)));
      const missing = ownRoutes.filter((route) => !voted.has(String(route._id)));
      repaired += missing.length;
      if (dryRun || missing.length === 0) continue;
      await addCreatorVotes(createdBy, missing);
      for (const route of missing) await m.refreshVnRouteStats(route._id);
    }
  }

  let created = 0;
  let raced = 0;
  if (!dryRun && seedUser) {
    const createdBy = seedUser;
    for (const batch of chunk(plan.create, BATCH_SIZE)) {
      const docs = batch.map((route) => ({
        _id: new Types.ObjectId(),
        ...route,
        createdBy,
        ...m.summarizeVnRouteVotes(
          [{ vote: 1, type: route.type, spoiler: route.spoiler }],
          route.type
        ),
        completedCount: 0,
      }));

      let failed = new Set<number>();
      try {
        await VnRoute.bulkWrite(
          docs.map((document) => ({ insertOne: { document } })),
          { ordered: false }
        );
      } catch (error) {
        // A user can add the same route while the script runs. The unique index rejects it.
        failed = failedDuplicateIndexes(error);
      }
      const inserted = docs.filter((_, index) => !failed.has(index));
      raced += failed.size;

      await addCreatorVotes(createdBy, inserted);
      created += inserted.length;
      console.log(`Created ${created} of ${plan.create.length} routes`);
    }
  }

  const reasons = plan.skippedByReason;
  console.log('');
  console.log(dryRun ? 'Import summary (dry run, nothing written)' : 'Import summary');
  row('Lines read', records.length);
  row('VNs in the file', plan.vnCount);
  row('VNs with new routes', new Set(plan.create.map((route) => route.mediaId)).size);
  row(dryRun ? 'Routes to create' : 'Routes created', dryRun ? plan.create.length : created);
  if (repaired > 0) {
    row(dryRun ? 'Creator votes to repair' : 'Creator votes repaired', repaired);
  }
  console.log('  Skipped:');
  row('VN not found', reasons.vnNotFound, 4);
  row('Character not found', reasons.characterNotFound, 4);
  row('Duplicate', reasons.duplicate + raced, 4);
  row('Route limit', reasons.limit, 4);
  row(`Below ${minConfidence} confidence`, reasons.confidence, 4);
  row('Invalid line', reasons.invalid, 4);
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  const m = await loadModules();

  if (!m.seed.isVnRouteSeedConfidence(args.minConfidence)) {
    throw new Error(`--min-confidence must be high, medium, or low.\n${USAGE}`);
  }
  const minConfidence: VnRouteSeedConfidence = args.minConfidence;
  if (!args.user && (args.remove || !args.dryRun)) {
    throw new Error(`Give the seed account with --user.\n${USAGE}`);
  }

  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');
  const seedUser = args.user ? await findSeedUser(m.User, args.user) : null;

  // Remove first, so a retired route does not block a corrected route of the same character.
  const removedRouteIds =
    args.remove && seedUser
      ? await runRemoval(m, args.remove, seedUser, args.dryRun)
      : new Set<string>();
  if (args.file) {
    await runImport(m, args.file, seedUser, minConfidence, args.dryRun, removedRouteIds);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
