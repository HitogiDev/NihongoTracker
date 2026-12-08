# 🇯🇵 NihongoTracker

**Transform your Japanese immersion into a game**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.0+-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://reactjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-6.0+-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![License](https://img.shields.io/badge/License-ISC-blue?style=for-the-badge)](LICENSE)
[![Patreon](https://img.shields.io/badge/Support-Patreon-FF424D?style=for-the-badge&logo=patreon&logoColor=white)](https://www.patreon.com/nihongotracker)

A Japanese immersion tracker with auto-complete and focused on ease of use, gamification and competitiveness.
Earn XP, level up, maintain streaks, and compete on leaderboards while immersing in Japanese.

---

## Table of Contents

- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Docker Setup (Recommended)](#docker-setup-recommended)
  - [Manual Setup](#manual-setup-for-development)
  - [Environment Variables](#environment-variables)
- [Support](#support)
- [License](#license)

---

## Screenshots

All screenshots below are in the dark theme.

### Dashboard

![Dashboard](./screenshots/dashboard-v3.png)

*Main dashboard showing your recent activity, a feed and some useful stats*

### Log Tracking

![Log Tracking](./screenshots/log-tracking-v3.png)

*Track your immersion across multiple media types with autocomplete*

### Stats

![Stats](./screenshots/user-stats-v3.png)

*Detailed charts and stats of your immersion*

### Media Stats

![Media Stats](./screenshots/media-stats-v3.png)

*Media-specific breakdowns and progress analytics*

### TextHooker

![TextHooker](./screenshots/texthooker-v3.png)

*Texthooker to easily log your visual novel immersion with one click*

### Leaderboards

![Leaderboards](./screenshots/leaderboards-v3.png)

*Compete with other immersion learners*

### Clubs

![Clubs](./screenshots/clubs-v3.png)

*Join or create immersion clubs*

Club leaderboards can rank members across all media or only club media, including titles selected by a vote or added by a club admin. The Club media filter ranks logged activity by XP, hours, or characters, including past selections. Titles do not need to be completed. Anime logs without explicit time count as 24 minutes per episode.

## Technology Stack

### Frontend

- **Framework:** React 19 + TypeScript 5
- **Routing:** React Router v6
- **State Management:** Zustand + TanStack Query
- **Styling:** Tailwind CSS v4 + DaisyUI v5
- **Charts:** Chart.js / Recharts
- **Realtime:** Socket.IO client + WebSocket text capture
- **Build Tool:** Vite

### Backend

- **Runtime:** Node.js 18+ (20+ recommended)
- **Framework:** Express.js + TypeScript
- **Database:** MongoDB + Mongoose
- **Authentication:** JWT + bcrypt
- **Realtime:** Socket.IO
- **Search:** Meilisearch
- **File Storage:** Cloudflare R2 (S3 API)
- **External APIs:** GraphQL (AniList), REST (VNDB, YouTube)

## Getting Started

### Prerequisites

- **Node.js** 18 or higher (20+ recommended)
- **MongoDB** 6.0+ (local or Atlas)
- **Cloudflare R2** bucket with a public custom domain (for file storage)
- **API Keys** (optional): AniList, VNDB, YouTube

### Docker Setup (Recommended)

You can use the prebuilt docker images for more ease.

#### Requirements

- **Docker Engine** 24+
- **Docker Compose plugin** (or `docker compose` support)

#### Quick Start

```bash
# Clone the repository
git clone https://github.com/HitogiDev/NihongoTracker.git
cd NihongoTracker

# Copy and configure environment variables
cp Backend/.env.example Backend/.env
# Edit Backend/.env with your configuration

# Pull latest images (optional but recommended)
docker compose --env-file Backend/.env pull

# Start app + MongoDB + Meilisearch
docker compose --env-file Backend/.env up -d
```

For Docker, make sure these values are correct in `Backend/.env`:

```env
DATABASE_URL=mongodb://mongo:27017/nihongotracker
MEILISEARCH_API_KEY=replace-with-a-unique-random-key-at-least-16-bytes
BACKEND_URL=http://localhost:3000
FRONTEND_URL=http://localhost:3000
```

Services will be available at:

- **App + API:** `http://localhost:3000`
- MongoDB and Meilisearch are accessible only on the container network. They do not publish host ports.

Use `--env-file Backend/.env` so Compose reads the required search key during configuration.
The nginx variant connects only the app to the proxy network. Data services use a separate internal network.

When using a reverse proxy, set `TRUST_PROXY` to its actual IP or CIDR so request limits use the client IP.
Do not trust arbitrary forwarding headers. Authentication and image request limits apply per process.
Password reset links use random 256-bit tokens with hashes stored in MongoDB. Old six-digit links must be requested again.
The average-color endpoint accepts HTTPS images only from the supported cover CDNs and the R2 public domain. Downloads are limited to 5 MB and five seconds per request.

#### Optional: Run Production Index Migration

```bash
docker compose --env-file Backend/.env --profile migration up migration
```

#### Optional: Use nginx external network compose

If you're running behind an existing nginx reverse proxy network:

```bash
docker network create nginx_default
docker compose --env-file Backend/.env -f docker-compose.nginx.yml up -d
```

#### Image publication

`.github/workflows/docker-publish.yml` builds `elaxdev/nihongotracker` on GitHub and pushes it to Docker Hub. It runs when a push to `main` changes `Backend/`, `Frontend/`, or the Docker files. You can also run it manually. Each image gets the `latest` tag and a `sha-<commit>` tag.

The workflow requires the `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` repository secrets. Use a Docker Hub personal access token with read and write access.

The image bakes `VITE_APP_ENV` and `VITE_DOMAIN_URL` into the frontend with the `nihongotracker.app` defaults. To build for another domain, pass `--build-arg VITE_DOMAIN_URL=https://example.com`.

### Manual Setup (for Development)

#### Backend Setup

```bash
cd Backend
npm install

# Configure environment
cp .env.example .env
# Edit .env with your settings (see Environment Variables below)

# Start development server
npm run dev
```

The API server runs on `http://localhost:3000` by default.

#### Frontend Setup

```bash
cd Frontend
npm install

# Start Vite dev server
npm run dev
```

The frontend runs on `http://localhost:5173` with HMR enabled.

#### Production Build

```bash
# Build frontend
cd Frontend
npm run build

# Build backend and copy frontend assets
cd ../Backend
npm run build:frontend  # Copies Frontend/dist to Backend/dist
npm run build           # Compile TypeScript

# Start production server
npm start
```

In production, Express serves both the API and static frontend from a single server.

IGDB game search and scheduled dump imports accept Japanese main games, standalone expansions, remakes, remasters, expanded games, and ports. Both use `game_type`, with legacy `category` as a fallback. After deploying a game filter change, an admin can request `POST /api/admin/igdb-dump/sync` with `{ "force": true }` to refresh the catalogue immediately. Otherwise, the next updated games dump applies the filter. First-page searches also query the live IGDB API when the local catalogue returns fewer results than requested.

### Environment Variables

Create a `Backend/.env` file with the following variables:

| Variable                        | Required | Description                                                           |
| ------------------------------- | -------- | --------------------------------------------------------------------- |
| `PORT`                          | No       | Server port (default: 3000)                                           |
| `NODE_ENV`                      | No       | `development` or `production`                                         |
| `TOKEN_SECRET`                  | **Yes**  | JWT signing secret (use a secure random string)                       |
| `DATABASE_URL`                  | **Yes**  | MongoDB connection string                                             |
| `PROD_DOMAIN`                   | No       | Production domain used for app links and metadata                     |
| `BACKEND_URL`                   | No       | Backend base URL (default local: `http://localhost:3000`)             |
| `FRONTEND_URL`                  | No       | Frontend base URL (default local: `http://localhost:5173`)            |
| `VITE_API_BASE_URL`             | No       | Capacitor build API URL. Set in the build terminal, including `/api/`. Local USB default: `http://localhost:3000/api/`. |
| `VITE_PUSH_ENABLED`             | No       | Capacitor build flag for push registration. The build script sets `true` when `android/app/google-services.json` exists. |
| `ANDROID_APP_ID`                | No       | Android package name for App Links (default: `app.nihongotracker.mobile`) |
| `ANDROID_APP_SHA256_FINGERPRINTS` | No     | Comma-separated SHA-256 fingerprints of the Android signing certificates. Serves `/.well-known/assetlinks.json` when set. |
| `R2_ACCOUNT_ID`                 | **Yes**  | Cloudflare account ID that owns the R2 bucket                         |
| `R2_ACCESS_KEY_ID`              | **Yes**  | R2 API token access key ID (Object Read & Write on the bucket)        |
| `R2_SECRET_ACCESS_KEY`          | **Yes**  | R2 API token secret access key                                        |
| `R2_BUCKET`                     | **Yes**  | R2 bucket name for uploaded images                                    |
| `R2_PUBLIC_URL`                 | **Yes**  | Public origin of the bucket custom domain, for example `https://cdn.example.com`. Do not use `r2.dev` in production, because it is rate limited. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | No      | Firebase service account JSON on one line. Enables Android push notifications through FCM. |
| `YOUTUBE_API_KEY`               | No       | YouTube Data API key (for video metadata)                             |
| `GOOGLE_BOOKS_API_KEY`          | No       | Google Books API key (book search); keyless works at lower quota      |
| `JITEN_API_URL`                 | No       | Dictionary API URL used by text tooling                               |
| `MANABE_API_URL`                | No       | Manabe integration base URL                                           |
| `MANABE_WEBHOOK_TOKEN`          | No       | Shared token for Manabe webhook imports                               |
| `PATREON_CLIENT_ID`             | No       | Patreon OAuth client ID                                               |
| `PATREON_CLIENT_SECRET`         | No       | Patreon OAuth client secret                                           |
| `PATREON_WEBHOOK_SECRET`        | No       | Patreon webhook verification secret                                   |
| `PATREON_CREATOR_ACCESS_TOKEN`  | No       | Patreon creator access token                                          |
| `PATREON_CAMPAIGN_ID`           | No       | Patreon campaign ID                                                   |
| `ANILIST_CLIENT_ID`             | No       | AniList OAuth client ID (automatic anime logging)                     |
| `ANILIST_CLIENT_SECRET`         | No       | AniList OAuth client secret                                           |
| `ANILIST_TASTE_SYNC_ENABLED`    | No       | Set `false` to stop the AniList taste sync for "For you" recommendations (default: `true`, production only). Run it by hand with `npm run sync:anilist-taste`. |
| `MAILTRAP_TOKEN`                | No       | Mailtrap API token for transactional email                            |
| `MAILTRAP_INBOX_DOMAIN`         | No       | Mailtrap inbox domain                                                 |
| `MEILISEARCH_HOST`              | Yes      | Meilisearch host URL                                                  |
| `TRUST_PROXY`                   | No       | Trusted reverse proxy IPs or CIDRs, comma-separated. Default: none.    |
| `MEILISEARCH_API_KEY`           | Yes      | Meilisearch admin/search API key                                      |

**Example `.env` file:**

```env
PORT=3000
NODE_ENV=development
TOKEN_SECRET=your-super-secret-jwt-key-change-this
DATABASE_URL=mongodb://localhost:27017/nihongotracker
BACKEND_URL=http://localhost:3000
FRONTEND_URL=http://localhost:5173

# Cloudflare R2 (file storage)
R2_ACCOUNT_ID=your-cloudflare-account-id
R2_ACCESS_KEY_ID=your-r2-access-key-id
R2_SECRET_ACCESS_KEY=your-r2-secret-access-key
R2_BUCKET=nihongotracker
R2_PUBLIC_URL=https://cdn.example.com

# Optional: External APIs
YOUTUBE_API_KEY=your-youtube-api-key
GOOGLE_BOOKS_API_KEY=your-google-books-api-key

# Optional: Search
MEILISEARCH_HOST=http://localhost:7700
MEILISEARCH_API_KEY=your-meilisearch-key
```

## Support

Need help or have questions?

- Check the [Issues](https://github.com/HitogiDev/NihongoTracker/issues) page
- [Report a bug](https://github.com/HitogiDev/NihongoTracker/issues/new?template=bug_report.md)
- [Request a feature](https://github.com/HitogiDev/NihongoTracker/issues/new?template=feature_request.md)
- Support development on [Patreon](https://www.patreon.com/nihongotracker)

## Acknowledgements

- [Jiten](https://github.com/Sirush/Jiten) - Difficulty and character count.

### XP formula

NihongoTracker awards 135 base XP per credited immersion hour. Reading quantities can estimate or validate credited time, and game time without character evidence receives a 0.75 factor. Content with Jiten difficulty can earn a relative challenge bonus from 0% to 30%. The full bonus is reached 0.5 Jiten points above the user's effective comfort, capped at Jiten 5. Effective comfort starts from the reading or listening level and may move by at most 0.25 Jiten based on the hours-weighted median difficulty consumed during the last 90 days, after 10 tagged hours. This estimates relative challenge and does not measure comprehension.

Before deploying XP formula changes, back up the database and pause log writes and automatic sync. Preview XP v3 impact with `cd Backend && npm run migrate:xp -- --dry-run`, run `npm run migrate:xp`, then grant newly eligible achievements with `npm run backfill:achievements -- --no-revoke` and rebuild completed rank achievements with `npm run backfill:ranks`. If validation fails, restore the backup and previous application version before reopening writes.

### Club role migration

The club role migration converts legacy `leader` member roles to the canonical `owner` role. It is a dry run by default. Back up the database, preview with `cd Backend && npm run migrate:club-leaders`, then apply with `npm run migrate:club-leaders -- --apply`.

- [Texthooker-ui](https://github.com/Renji-XD/texthooker-ui) - Texthooker inspiration.
- [VNDB](https://vndb.org/) - Visual Novel data.
- [Anilist](https://anilist.co/) - Anime, manga and light novels data.

## License

This project is licensed under the **ISC License** — see the [LICENSE](LICENSE) file for details.

---

**Built with ❤️ for Japanese learners worldwide**

⭐ Star this repo if NihongoTracker helps your learning journey!
