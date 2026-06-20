# Telegram AI Video Gift Bot

Production-oriented foundation for a Telegram bot that collects a personalized video-gift request and processes it asynchronously. Mock providers are the default; optional ProxyAPI LLM and GenAPI TTS adapters make paid calls only when explicitly configured.

## Architecture

- `apps/bot` — grammY onboarding, Redis session state, photo ingestion, order creation, BullMQ enqueueing.
- `apps/worker` — idempotent generation pipeline, provider usage logging, ffmpeg rendering, Telegram delivery.
- `packages/config` — strict, fail-fast environment validation.
- `packages/db` — Prisma schema/client and initial PostgreSQL migration.
- `packages/ai` — AI contracts with mock providers plus opt-in ProxyAPI LLM and GenAPI ElevenLabs TTS adapters.
- `packages/storage` — swappable storage contract and path-safe local implementation.
- `packages/video` — vertical H.264 MP4 renderer with zoom/pan, audio, and subtitles.
- `packages/payments` — simulated test payment provider.
- `packages/shared` — provider interfaces, domain values, onboarding, queue payloads, safety checks.

All vendor-specific integrations belong behind provider interfaces. Business logic depends only on those interfaces. LLM and TTS can run in local mock mode or through their configured real adapters. The worker blocks generation unless payment is `CONFIRMED`, `SIMULATED`, or explicitly `NOT_REQUIRED`; a real paid stage should use only `CONFIRMED`.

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
| `LLM_PROVIDER` | `mock` or `proxyapi` |
| `LLM_BASE_URL` | OpenAI-compatible base URL; required for `proxyapi` |
| `LLM_API_KEY` | ProxyAPI secret; required for `proxyapi` |
| `LLM_MODEL` | ProxyAPI model identifier; required for `proxyapi` |
| `LLM_TIMEOUT_MS` | Request timeout in milliseconds; defaults to `30000` |
| `TTS_PROVIDER` | `mock` or `genapi` |
| `TTS_BASE_URL` | GenAPI base URL; required for `genapi` |
| `TTS_API_KEY` | GenAPI secret; required for `genapi` |
| `TTS_MODEL` | GenAPI network ID, such as `tts-turbo` |
| `TTS_VOICE_ID` | Preconfigured GenAPI/ElevenLabs voice; no voice cloning |
| `TTS_TIMEOUT_MS` | Overall synthesis timeout; defaults to `120000` |
| `TTS_POLL_INTERVAL_MS` | Delay between task polls; defaults to `3000` |
| `TTS_MAX_POLL_ATTEMPTS` | Maximum status polls; defaults to `40` |
| `IMAGE_PROVIDER` | `mock` in stage 1 |
| `IMAGE_TO_VIDEO_PROVIDER` | `mock` in stage 1 |
| `PAYMENT_PROVIDER` | `mock` in stage 1 |
| `RUN_PAID_SMOKE_TEST` | Explicit opt-in for real providers in the local smoke command |
| `SMOKE_PHOTO_PATH` | Optional local JPG/PNG for the smoke video |
| `SMOKE_OUTPUT_DIR` | Smoke storage root; defaults to `storage/smoke-results` |
| `SMOKE_SEND_TELEGRAM_RESULT` | Send smoke result only when explicitly `true` |
| `SMOKE_NOTIFY_ADMIN` | Send smoke lifecycle notices only when explicitly `true` |

Unknown providers and missing/invalid variables stop startup immediately. Never commit `.env`.

## LLM modes

For local development without paid calls, keep the default in `.env`:

```dotenv
LLM_PROVIDER=mock
```

To generate real Russian greeting scripts through ProxyAPI, put these values in your local `.env`:

```dotenv
LLM_PROVIDER=proxyapi
LLM_BASE_URL=https://openai.api.proxyapi.ru/v1
LLM_API_KEY=your_proxyapi_key
LLM_MODEL=your_model_name
LLM_TIMEOUT_MS=30000
```

Start the bot and worker normally with `npm run dev:bot` and `npm run dev:worker`. ProxyAPI uses the OpenAI-compatible `chat/completions` endpoint and does not fall back to mock on errors. Real API keys belong only in ignored local or deployment environment variables—never commit them. Unsafe requests are rejected before a paid HTTP call is made.

## TTS modes

For local development with silent placeholder audio:

```dotenv
TTS_PROVIDER=mock
```

For real ElevenLabs TTS through GenAPI, configure your local `.env`:

```dotenv
TTS_PROVIDER=genapi
TTS_BASE_URL=https://api.gen-api.ru
TTS_API_KEY=your_genapi_key
TTS_MODEL=tts-turbo
TTS_VOICE_ID=your_voice_id
TTS_TIMEOUT_MS=120000
TTS_POLL_INTERVAL_MS=3000
TTS_MAX_POLL_ATTEMPTS=40
```

Run the bot and worker with the same commands shown above. The worker submits an asynchronous GenAPI task, polls it, downloads the temporary result, and persists the audio through the configured `StorageProvider`. It never silently falls back to mock. Retries reuse an existing generated-audio asset instead of creating another paid task. Use only a licensed/preconfigured voice; this integration does not clone or impersonate real people. Never commit a real GenAPI key.

## Running a local BASIC_VIDEO smoke test

With PostgreSQL running and migrations applied, generate one local MP4 using mock LLM/TTS providers:

```bash
npm run smoke:basic-video
```

The smoke command does not require Redis, a Telegram bot token, or Telegram UI by default. If no photo is supplied, it creates a safe local placeholder PNG. Results are written beneath `storage/smoke-results` unless `SMOKE_OUTPUT_DIR` is set. ffmpeg must be available on `PATH`.

Use a custom local JPG or PNG:

```bash
SMOKE_PHOTO_PATH=./test-photo.jpg npm run smoke:basic-video
```

Real providers require an explicit paid-call opt-in in addition to their normal credentials:

```bash
RUN_PAID_SMOKE_TEST=true LLM_PROVIDER=proxyapi TTS_PROVIDER=genapi npm run smoke:basic-video
```

Real providers can spend API balance. Never commit `.env`, API keys, source photos, generated audio, or generated MP4 files. Paid providers are refused unless `RUN_PAID_SMOKE_TEST=true`. Even in paid mode, Telegram delivery and admin notifications remain disabled unless `SMOKE_SEND_TELEGRAM_RESULT=true` or `SMOKE_NOTIFY_ADMIN=true` respectively; those opt-ins also require `TELEGRAM_BOT_TOKEN` and `ADMIN_TELEGRAM_ID`.

## Validation and tests

```bash
npm run db:validate
npm run typecheck
npm test
```

Tests cover provider selection, onboarding transitions, content safety, local asset creation, GenAPI task polling/download/failures, usage logging, retry-safe paid-call behavior, the complete status sequence, and BASIC_VIDEO with mocks.

## Containers

`docker compose up` starts PostgreSQL and Redis. The included application `Dockerfile` contains ffmpeg and can be used to build bot/worker images when deployment services are added. Apply migrations with `npm run db:deploy` in production before starting workers.

## Safety and current limitations

Facts are checked for sexual, humiliating, hateful, threatening, political-manipulation, and deceptive-deepfake requests before an order is accepted. This is a basic first gate, not a substitute for moderation in later providers. `PHOTO_ANIMATION` and `AI_MOVIE` invoke only the mock animation adapter and use the local placeholder renderer for the deliverable. Payments are simulated and clearly marked as test-only.
