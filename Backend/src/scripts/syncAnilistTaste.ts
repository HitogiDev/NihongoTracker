/**
 * AniList taste sync
 * Run: npm run sync:anilist-taste [-- --max-requests 100] [-- --discover]
 *
 * Fetches the taste features of anime, manga, and light novels for "For you"
 * recommendations. Without a limit, a full first sync makes about 550 requests
 * and takes about 20 minutes because of the AniList rate limit.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(currentDir, '../../.env') });

const MONGO_URI =
  process.env.DATABASE_URL ||
  process.env.MONGO_URI ||
  'mongodb://localhost:27017/nihongotracker';

function readMaxRequests(): number | undefined {
  const index = process.argv.indexOf('--max-requests');
  if (index < 0) return undefined;
  const value = Number(process.argv[index + 1]);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

async function main() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');
  const { runAnilistTasteSync } = await import('../services/anilistTasteSync.js');
  const result = await runAnilistTasteSync({
    maxRequests: readMaxRequests(),
    forceDiscovery: process.argv.includes('--discover'),
  });
  console.log(
    `Done: ${result.updated} titles updated, ${result.createdMedia} added, ${result.requests} requests${result.complete ? '' : ' (budget reached)'}`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
