# Telegram AI Video Gift Bot

Production-oriented stage-1 foundation for a Telegram bot that collects a personalized video-gift request and processes it asynchronously with mock providers. No paid AI API is called.

## Architecture

- `apps/bot` — grammY onboarding, Redis session state, photo ingestion, order creation, BullMQ enqueueing.
- `apps/worker` — idempotent generation pipeline, provider usage logging, ffmpeg rendering, Telegram delivery.
- `packages/config` — strict, fail-fast environment validation.
- `packages/db` — Prisma schema/client and initial PostgreSQL migration.
- `packages/ai` — AI contracts implementation with mock LLM/TTS/image/video providers.
- `packages/storage` — swappable storage contract and path-safe local implementation.
- `packages/video` — vertical H.264 MP4 renderer with zoom/pan, audio, and subtitles.
- `packages/payments` — simulated test payment provider.
- `packages/shared` — provider interfaces, domain values, onboarding, queue payloads, safety checks.

All vendor-specific integrations belong behind provider interfaces. Business logic depends only on those interfaces. The worker blocks generation unless payment is `CONFIRMED`, `SIMULATED`, or explicitly `NOT_REQUIRED`; a real paid stage should use only `CONFIRMED`.

## Requirements

- Node.js 22+
- Docker with Compose
- A Telegram bot token from BotFather
- ffmpeg on `PATH` when running apps outside Docker

## Local setup

1. Copy `.env.example` to `.env` and set `TELEGRAM_BOT_TOKEN` and `ADMIN_TELEGRAM_ID`. Keep every provider set to `mock`.
2. Start infrastructure:

   ```bash
   docker compose up -d postgres redis
   ```

3. Install and prepare the database:

   ```bash
   npm install
   npm run db:generate
   npm run db:migrate
   ```

4. In separate terminals, start the bot and worker:

   ```bash
   npm run dev:bot
   npm run dev:worker
   ```

5. Open the bot in Telegram and send `/start`.

The local storage directory defaults to `./storage`. The bot downloads the largest Telegram photo rendition there. The worker writes a silent mock WAV, renders a 1080×1920 MP4 with the submitted photo and generated Russian script, stores it, and sends it to the originating chat.

## Environment variables

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development`, `test`, or `production` |
| `DATABASE_URL` | PostgreSQL connection URL |
| `REDIS_URL` | Redis connection URL |
| `TELEGRAM_BOT_TOKEN` | Telegram bot secret |
| `ADMIN_TELEGRAM_ID` | Admin user/chat ID for lifecycle notifications |
| `STORAGE_PROVIDER` | `local` in stage 1 |
| `LOCAL_STORAGE_DIR` | Persistent local asset directory |
| `LLM_PROVIDER` | `mock` in stage 1 |
| `TTS_PROVIDER` | `mock` in stage 1 |
| `IMAGE_PROVIDER` | `mock` in stage 1 |
| `IMAGE_TO_VIDEO_PROVIDER` | `mock` in stage 1 |
| `PAYMENT_PROVIDER` | `mock` in stage 1 |

Unknown providers and missing/invalid variables stop startup immediately. Never commit `.env`.

## Validation and tests

```bash
npm run db:validate
npm run typecheck
npm test
```

Tests cover provider selection, onboarding transitions, content safety, local asset creation, the complete status sequence, failure handling, retry-safe completed delivery, and BASIC_VIDEO with mocks.

## Containers

`docker compose up` starts PostgreSQL and Redis. The included application `Dockerfile` contains ffmpeg and can be used to build bot/worker images when deployment services are added. Apply migrations with `npm run db:deploy` in production before starting workers.

## Safety and current limitations

Facts are checked for sexual, humiliating, hateful, threatening, political-manipulation, and deceptive-deepfake requests before an order is accepted. This is a basic first gate, not a substitute for moderation in later providers. `PHOTO_ANIMATION` and `AI_MOVIE` invoke only the mock animation adapter and use the local placeholder renderer for the deliverable. Payments are simulated and clearly marked as test-only.
