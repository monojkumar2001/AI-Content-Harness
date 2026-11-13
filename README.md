# Universal AI Content Automation Harness

Modular TypeScript backend for short-form content pipelines.

## Stack

- Node.js + TypeScript + Express
- SQLite via built-in `node:sqlite` (Node 22.5+)
  - Phase 2 targets `better-sqlite3`, but native builds require Visual Studio C++ tools on Windows; `node:sqlite` is the compatible sync driver used here
- Zod validation, Pino logging, UUID identifiers

## Quick start

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run dev
```

Health: `GET http://localhost:3000/api/health`

## Database setup

Default DB path:

```env
DATABASE_PATH=./storage/database/content-harness.sqlite
STORAGE_DIR=./storage/assets
```

Directories are created automatically. Migrations never delete existing data and only apply pending files.

```bash
npm run db:migrate   # apply pending migrations
npm run db:status    # show applied vs pending
```

### Schema

- `projects` — content project metadata
- `jobs` — pipeline jobs with status/progress
- `job_steps` — per-step workflow execution state
- `assets` — media file metadata (files on disk, not in SQLite)
- `workflow_logs` — per-job step logs
- `schema_migrations` — migration tracking

### Inspect records

```bash
sqlite3 ./storage/database/content-harness.sqlite
.tables
SELECT id, name, pipeline_type, status FROM projects;
SELECT id, title, status, progress FROM jobs;
SELECT step_name, status, attempts FROM job_steps WHERE job_id = '<JOB_ID>';
```

## Phase 2 API

### Projects

- `POST /api/projects`
- `GET /api/projects`
- `GET /api/projects/:id`
- `PATCH /api/projects/:id`
- `DELETE /api/projects/:id`

### Jobs

- `POST /api/jobs`
- `GET /api/jobs`
- `GET /api/jobs/:id`
- `GET /api/projects/:projectId/jobs`
- `PATCH /api/jobs/:id`
- `PATCH /api/jobs/:id/status`
- `DELETE /api/jobs/:id`

### Assets / logs

- `GET /api/jobs/:jobId/assets`
- `GET /api/projects/:projectId/assets`
- `GET /api/jobs/:jobId/logs`

### Workflow (Phase 3)

- `GET /api/jobs/:jobId/steps`
- `GET /api/jobs/:jobId/workflow`
- `POST /api/jobs/:jobId/retry`
- `POST /api/jobs/:jobId/cancel`

### Example

Create project:

```bash
curl -X POST http://localhost:3000/api/projects ^
  -H "content-type: application/json" ^
  -d "{\"name\":\"Dental ASMR\",\"pipelineType\":\"dental_asmr\",\"platform\":\"youtube\",\"settings\":{\"tone\":\"calm\"}}"
```

Response shape:

```json
{
  "success": true,
  "data": {
    "id": "...",
    "name": "Dental ASMR",
    "pipelineType": "dental_asmr",
    "platform": "youtube",
    "status": "active"
  }
}
```

Create job:

```bash
curl -X POST http://localhost:3000/api/jobs ^
  -H "content-type: application/json" ^
  -d "{\"projectId\":\"<PROJECT_ID>\",\"title\":\"Brushing tips\",\"topic\":\"Gentle brushing\",\"pipelineType\":\"dental_asmr\"}"
```

Update status (safe transitions only):

```bash
curl -X PATCH http://localhost:3000/api/jobs/<JOB_ID>/status ^
  -H "content-type: application/json" ^
  -d "{\"status\":\"queued\"}"
```

Job status rules:

- `pending` → `queued` | `cancelled`
- `queued` → `processing` | `cancelled`
- `processing` → `completed` | `failed` | `cancelled`
- `failed` → `pending` (explicit retry)
- `completed` / `cancelled` cannot silently resume
- completed jobs always have `progress = 100`

## Phase 3 workflow architecture

```
POST /api/jobs
  → create job (pending)
  → initialize job_steps from pipeline registry
  → enqueue (queued)
  → in-process worker claims job (processing)
  → workflow engine runs steps sequentially
  → persist step outputs / workflow_logs
  → completed | failed | cancelled
```

### Pipelines

| ID | Steps |
|---|---|
| `general` | validate_input → prepare_topic → generate_script_mock → generate_scene_plan_mock → prepare_output_mock |
| `dental_asmr` | validate_input → prepare_dental_topic → generate_dental_script_mock → generate_dental_scene_plan_mock → prepare_output_mock |
| `custom` | validate_input → prepare_custom_workflow → prepare_output_mock |

Script/scene steps for `general` and `dental_asmr` are AI-backed through the provider layer (default provider: **mock**). Custom pipeline remains mock-only.

### Add a new step

1. Create a step with `createMockStep` or extend `BaseStep` in `src/workflow/steps/`.
2. Append it to the target pipeline in `src/workflow/pipelines/<name>/`.
3. New jobs pick up the new ordered step list when steps are initialized.

### Add a new pipeline

1. Add a pipeline definition under `src/workflow/pipelines/`.
2. Register it in `src/workflow/engine/workflow-registry.ts`.
3. Add the pipeline id to `PIPELINE_TYPES` in `src/database/types.ts` + DB check constraint via a new migration if needed.

### Worker lifecycle

- Starts with the API server when `WORKER_ENABLED=true`
- Polls every `WORKER_POLL_MS` (default 1000)
- Concurrency = 1
- Atomically claims `queued` jobs
- On startup, re-queues interrupted `processing` jobs
- Stops on graceful shutdown

### Retry / resume / cancel

- **Retry** (`POST /api/jobs/:id/retry`): only for `failed` jobs; resets failed steps (keeps completed outputs); re-queues
- **Resume**: completed steps are skipped automatically
- **Cancel** (`POST /api/jobs/:id/cancel`): pending/queued cancel immediately; processing stops between steps

## Phase 4 AI provider layer

Architecture:

```
workflow step
  → prompts/<pipeline>/*.prompt.ts
  → aiProviderService (common interface)
  → mock | gemini | openai provider
  → Zod schema validation (+ one repair attempt)
  → step output_data (+ _ai usage metadata)
```

### Supported providers

| Provider | Default model | API key required |
|---|---|---|
| `mock` | `mock-content-v1` | No |
| `gemini` | `gemini-2.0-flash` | Yes (`AI_API_KEY`) |
| `openai` | `gpt-4o-mini` | Yes (`AI_API_KEY`) |

Default is `AI_PROVIDER=mock`. Real providers never silently fall back to mock.

### Environment

```env
AI_PROVIDER=mock
AI_MODEL=mock-content-v1
AI_API_KEY=
AI_TIMEOUT_MS=30000
AI_MAX_RETRIES=3
AI_TEMPERATURE=0.4
AI_MAX_TOTAL_DURATION_SECONDS=180
AI_TEST_RATE_LIMIT_WINDOW_MS=60000
AI_TEST_RATE_LIMIT_MAX=10
```

Never commit real API keys. Supply them only through secure environment configuration.

### Prompt templates

- `src/prompts/general/script.prompt.ts`
- `src/prompts/general/scene-plan.prompt.ts`
- `src/prompts/dental-asmr/script.prompt.ts`
- `src/prompts/dental-asmr/scene-plan.prompt.ts`
- `src/prompts/custom/*` (reserved)

### Structured schemas

- Script: title, hook, script, description, hashtags, estimated_duration_seconds
- Scene plan: numbered scenes with duration, narration, visual_description, on_screen_text, transition

### AI API endpoints

- `GET /api/ai/providers`
- `GET /api/ai/status`
- `POST /api/ai/test` (rate-limited)

### Add a new provider

1. Implement `AiProvider` under `src/providers/ai/providers/`.
2. Register construction in `ai-provider.service.ts`.
3. Extend `AI_PROVIDER` enum in `src/config/env.ts`.
4. Keep secrets in env only — never return them from APIs/logs.

## Scripts

```bash
npm run dev
npm run typecheck
npm test
npm run build
npm run start
npm run db:migrate
npm run db:status
```

## Phase 5 image generation engine

Architecture:

```
scene plan output
  → prompts/<pipeline>/image.prompt.ts
  → imageProviderService
  → mock | gemini (Imagen via @google/genai) | openai (images.generate)
  → image signature + size validation
  → STORAGE_DIR/{projectId}/{jobId}/images/
  → assets table metadata
```

Workflow steps never import provider SDKs directly.

### Supported image providers

| Provider | Default model | API key required |
|---|---|---|
| `mock` | `mock-image-v1` | No |
| `gemini` | `imagen-4.0-generate-001` | Yes (`IMAGE_API_KEY`) |
| `openai` | `gpt-image-2` | Yes (`IMAGE_API_KEY`) |

Default is `IMAGE_PROVIDER=mock`. Real providers never silently fall back to mock.

### Environment

```env
IMAGE_PROVIDER=mock
IMAGE_MODEL=mock-image-v1
IMAGE_API_KEY=
IMAGE_TIMEOUT_MS=120000
IMAGE_MAX_RETRIES=2
IMAGE_DEFAULT_FORMAT=png
IMAGE_DEFAULT_QUALITY=standard
IMAGE_MAX_FILE_BYTES=15728640
IMAGE_DEFAULT_ASPECT_RATIO=9:16
```

Never commit real API keys. Supply them only through secure environment configuration.

### Image prompt templates

- `src/prompts/general/image.prompt.ts`
- `src/prompts/dental-asmr/image.prompt.ts`

Prompts consume structured scene inputs (visual description, on-screen text, aspect ratio, platform, tone). Dental prompts stay educational/non-diagnostic.

### Storage and assets

- Files: `STORAGE_DIR/{projectId}/{jobId}/images/scene-{n}-{uuid}.png`
- Unique filenames; never overwrite
- Path traversal blocked; UUID ownership validated
- Image signatures validated (PNG/JPEG/WebP) with max file size
- Metadata on asset rows: provider, model, prompt, scene number, dimensions, format, size, timestamps, duration, usage

### Workflow integration

- General: `generate_scene_images` after `generate_scene_plan_mock`
- Dental ASMR: `generate_dental_scene_images` after `generate_dental_scene_plan_mock`
- Successful scene images are persisted immediately; resume reuses existing assets and does not regenerate them
- Step completes only when every required scene image is saved and validated

### Asset API

- `GET /api/assets/:assetId` — safe metadata
- `GET /api/assets/:assetId/file` — binary with path + ownership checks
- Existing `GET /api/jobs/:jobId/assets` and `GET /api/projects/:projectId/assets`

### Add a new image provider

1. Implement `ImageProvider` under `src/providers/image/providers/`.
2. Register construction in `image-provider.service.ts`.
3. Extend `IMAGE_PROVIDER` enum in `src/config/env.ts`.
4. Keep secrets in env only — never return them from APIs/logs.

### Testing image generation

```bash
npm test
```

Automated tests use the mock image provider only (no paid API calls) and temporary SQLite databases.

## Phase 6 video generation engine

Architecture:

```
scene image asset
  → prompts/<pipeline>/video.prompt.ts
  → videoProviderService
  → mock | gemini (Veo via @google/genai generateVideos + poll)
  → MP4 ftyp + size validation
  → STORAGE_DIR/{projectId}/{jobId}/videos/
  → assets table metadata (file_type=video)
```

Clips stay per-scene. No FFmpeg assembly, audio, or publishing in this phase.

### Supported video providers

| Provider | Default model | API key | Notes |
|---|---|---|---|
| `mock` | `mock-video-v1` | No | Writes a non-playable MP4 `ftyp` fixture marked `isMockFixture` |
| `gemini` | `veo-3.0-fast-generate-001` | Yes (`VIDEO_API_KEY`) | Official `@google/genai` image-to-video: `models.generateVideos` + `operations.getVideosOperation` |

Default is `VIDEO_PROVIDER=mock`. Real providers never silently fall back to mock.

**Verified API compatibility (Gemini/Veo):**
- SDK: `@google/genai` `generateVideos({ model, prompt, image: { imageBytes, mimeType }, config })`
- Async poll: `operations.getVideosOperation({ operation })`
- Output: `videoBytes` or downloadable `uri`
- Image-to-video input is supported via the `image` field
- Prefer GA-style model ids such as `veo-3.0-fast-generate-001` / `veo-2.0-generate-001`
- Veo 3.1 *preview* ids on the Gemini API were shut down; do not rely on preview-only model names without re-checking docs
- Real paid generation is **not** exercised in automated tests

### Environment

```env
VIDEO_PROVIDER=mock
VIDEO_MODEL=mock-video-v1
VIDEO_API_KEY=
VIDEO_TIMEOUT_MS=300000
VIDEO_POLL_INTERVAL_MS=5000
VIDEO_MAX_RETRIES=2
VIDEO_DEFAULT_DURATION_SECONDS=5
VIDEO_DEFAULT_ASPECT_RATIO=9:16
VIDEO_DEFAULT_RESOLUTION=
VIDEO_MAX_FILE_BYTES=104857600
```

Never commit real API keys.

### Video prompt templates

- `src/prompts/general/video.prompt.ts`
- `src/prompts/dental-asmr/video.prompt.ts`

### Workflow integration

- General: `generate_scene_videos` after `generate_scene_images`
- Dental ASMR: `generate_dental_scene_videos` after `generate_dental_scene_images`
- One video per scene image; `sourceImageAssetId` stored in metadata
- Resume reuses completed scene video assets
- Cancellation is checked between scenes
- Legacy jobs receive missing steps via `initializeJobSteps` sync

### Storage and assets

- Files: `STORAGE_DIR/{projectId}/{jobId}/videos/scene-{n}-{uuid}.mp4`
- Validate MP4 `ftyp`, max size, no overwrite, path traversal blocked
- Partial temp files cleaned on failure
- Metadata includes provider/model/prompt/scene/source image/duration/dimensions/operation id/`isMockFixture`

### Asset API

Existing endpoints serve videos:

- `GET /api/assets/:assetId`
- `GET /api/assets/:assetId/file` (`Content-Type: video/mp4`)

### Testing video generation

```bash
npm test
```

Automated tests use the mock video provider only (no paid API calls).

## Phase 7 FFmpeg video assembly

Architecture:

```
scene video assets (ordered by scene_number)
  → validate (ownership, format, mock-fixture rejection, ffprobe)
  → normalize to common H.264/yuv420p/fps/size (fit policy: contain|cover)
  → concat demuxer hard cuts
  → validate final MP4 (ftyp + ffprobe)
  → STORAGE_DIR/{projectId}/{jobId}/final/
  → assets metadata (assetRole=final_video)
```

### FFmpeg integration

- Node integration via `execa` with argv arrays (no shell interpolation)
- Availability probed with `ffmpeg -version` / `ffprobe -version`
- Configurable `FFMPEG_PATH` / `FFPROBE_PATH` (empty = PATH lookup)
- Process timeouts, stderr capture, exit-code handling, AbortSignal cancellation
- Concurrency default = 1
- Temp work dirs cleaned after success/failure

### Installation requirements

Install FFmpeg + FFprobe and ensure they are on `PATH`, or set absolute paths in env.

Startup does **not** fail solely because FFmpeg is missing. Assembly steps fail clearly when executed without FFmpeg.

### Environment

```env
FFMPEG_PATH=
FFPROBE_PATH=
FFMPEG_TIMEOUT_MS=600000
FFMPEG_MAX_CONCURRENT_JOBS=1
VIDEO_ASSEMBLY_DEFAULT_FORMAT=mp4
VIDEO_ASSEMBLY_DEFAULT_CODEC=libx264
VIDEO_ASSEMBLY_DEFAULT_PRESET=medium
VIDEO_ASSEMBLY_DEFAULT_CRF=23
VIDEO_ASSEMBLY_DEFAULT_FPS=30
VIDEO_ASSEMBLY_DEFAULT_ASPECT_RATIO=9:16
VIDEO_ASSEMBLY_FIT_POLICY=contain
VIDEO_ASSEMBLY_MAX_OUTPUT_BYTES=524288000
```

### Workflow integration

- General: `assemble_final_video` after `generate_scene_videos`
- Dental: `assemble_dental_final_video` after `generate_dental_scene_videos`
- Rejects `isMockFixture=true` clips
- Reuses existing `assetRole=final_video` on resume
- Original scene clips are never overwritten

When `VIDEO_PROVIDER=mock` and FFmpeg is installed, the mock video provider emits short local solid-color H.264 clips (`isMockFixture=false`) so the pipeline can assemble. Non-playable fixtures remain available via `__FORCE_MOCK_FIXTURE__` and are rejected by assembly.

### API

- `GET /api/health` includes boolean FFmpeg readiness checks (no executable paths)
- `GET /api/media/assembly/status` — assembly config + readiness (no paths)
- Existing `GET /api/assets/:assetId` and `/file` serve final videos

### Testing

```bash
npm test
```

Phase 7 includes mocked runner tests (timeout/failure/ordering) and real FFmpeg integration tests that generate tiny clips when FFmpeg/FFprobe are available.

## Notes

- Media binaries are stored on disk under `STORAGE_DIR`; SQLite stores metadata only.
- API keys are never written to the database or returned by APIs.
## Phase 8 audio, voiceover & subtitles

Architecture:

```
script + scene plan
  → voiceover text prep / subtitle service
  → ttsProviderService (mock | openai | gemini)
  → audio validation + STORAGE_DIR/.../audio/voiceovers/
  → subtitle SRT/VTT + STORAGE_DIR/.../subtitles/
  → licensed music upload → .../audio/music/
```

No muxing into the final MP4 in this phase (Phase 9).

### Supported TTS providers

| Provider | Default model | Key | Notes |
|---|---|---|---|
| `mock` | `mock-tts-v1` | No | Silent WAV fixture (`isMockFixture`) — not real speech |
| `openai` | `gpt-4o-mini-tts` | `TTS_API_KEY` | Official `openai.audio.speech.create` |
| `gemini` | `gemini-2.5-flash-preview-tts` | `TTS_API_KEY` | Official `@google/genai` `generateContent` + `Modality.AUDIO` / `speechConfig` |

Default is `TTS_PROVIDER=mock`. No silent real→mock fallback.

**Verified APIs (not exercised with paid calls in tests):**
- OpenAI: `client.audio.speech.create({ model, voice, input, response_format, speed })`
- Gemini: `models.generateContent` with `responseModalities: [AUDIO]` and `speechConfig.voiceConfig.prebuiltVoiceConfig`
- Newer Gemini 3.8 Interactions TTS may require a newer `@google/genai` than currently pinned

### Environment

```env
TTS_PROVIDER=mock
TTS_MODEL=mock-tts-v1
TTS_API_KEY=
TTS_TIMEOUT_MS=120000
TTS_MAX_RETRIES=2
TTS_DEFAULT_LANGUAGE=en-US
TTS_DEFAULT_FORMAT=mp3
TTS_DEFAULT_SPEED=1
TTS_DEFAULT_VOICE=alloy
TTS_MAX_TEXT_LENGTH=4096
TTS_MAX_AUDIO_FILE_BYTES=26214400
SUBTITLE_MAX_CHARS_PER_CUE=84
SUBTITLE_WORDS_PER_MINUTE=160
```

### Workflow integration

- General: `generate_scene_voiceovers`, `generate_subtitles` after `assemble_final_video`
- Dental: `generate_dental_scene_voiceovers`, `generate_dental_subtitles`
- Voiceover can be disabled via `settings.voiceoverEnabled=false` or dental `silentAsmr=true` (step marked skipped)
- Subtitles work independently of TTS
- Resume reuses completed voiceover/subtitle assets

### Background music

- `POST /api/audio/music` accepts base64 audio + license metadata (no remote URL fetch)
- Stores under `{projectId}/{jobId}/audio/music/`
- `licenseVerified` remains `false` unless independently verified

### Subtitle formats

- SRT and WebVTT
- Sentence/chunk timing estimated from scene durations (not word-level alignment)

### API

- `GET /api/tts/providers`
- `GET /api/tts/status`
- `POST /api/audio/music`
- Existing `GET /api/assets/:assetId` and `/file`

### Testing

```bash
npm test
```

Automated tests use mock TTS only (no paid API calls).

## Phase 9 final composition & rendering

Architecture:

```
final_video + voiceover segments (+ optional music) (+ optional SRT/VTT)
  → composition config (Zod)
  → voiceover assembly / sync
  → music prepare (loop/trim/fade) + optional ducking
  → subtitle burn | embed | omit
  → FFmpeg final encode (reuse FfmpegRunner)
  → validate MP4
  → STORAGE_DIR/{projectId}/{jobId}/rendered/
  → assetRole=rendered_video
```

### Environment

```env
COMPOSITION_DEFAULT_VOICEOVER_VOLUME=1
COMPOSITION_DEFAULT_MUSIC_VOLUME=0.18
COMPOSITION_MUSIC_FADE_IN_SECONDS=1
COMPOSITION_MUSIC_FADE_OUT_SECONDS=2
COMPOSITION_AUDIO_DUCKING_ENABLED=true
COMPOSITION_SUBTITLE_MODE=burn
COMPOSITION_SUBTITLE_FONT_FILE=
COMPOSITION_SUBTITLE_FONT_SIZE=28
COMPOSITION_MAX_OUTPUT_BYTES=524288000
COMPOSITION_OUTPUT_QUALITY=standard
```

Bangla burn-in requires `COMPOSITION_SUBTITLE_FONT_FILE` pointing at a font with Bengali glyphs.

### Workflow

- General: `render_final_video` after `generate_subtitles`
- Dental: `render_final_dental_video` after `generate_dental_subtitles`
- Music/subtitles/voiceover remain optional
- Resume reuses `assetRole=rendered_video`
- Legacy jobs sync the new step via `initializeJobSteps`

### API

- `GET /api/media/composition/status` — public config + FFmpeg readiness (no paths)
- `GET /api/jobs/:jobId/composition` — composition readiness + rendered metadata
- Existing `GET /api/assets/:assetId/file` streams rendered MP4

### Testing

Phase 9 tests include unit validation plus **real FFmpeg integration** tests that generate short synthetic video/audio/SRT fixtures. Mocked runner failures are not counted as integration coverage. No paid TTS/API calls.

## Phase 10 content review & approval

Editorial review is **separate from job execution status**. A successful render does **not** mean the content is approved.

### Lifecycle

```
render_final_video / render_final_dental_video
  → ensure pending content_review (idempotent)
  → human review package
  → approve | reject | request-revision
  → (revision) manual workflow retry → new render → new review version
```

### Statuses

| Status | Meaning |
|---|---|
| `pending_review` | Awaiting editorial decision |
| `approved` | Terminal for that version |
| `rejected` | Terminal for that version |
| `revision_requested` | Notes stored; no auto-regeneration |
| `superseded` | Replaced by a newer render version |

Allowed transitions: `pending_review` → `approved` | `rejected` | `revision_requested` | `superseded`; `revision_requested` → `superseded`. Approved/rejected/superseded cannot be changed.

### Versioning

- Each distinct `rendered_video` asset gets at most one review row (idempotent on resume).
- A new rendered asset creates `version = max+1` and supersedes open `pending_review` / `revision_requested` rows.
- Prior history is append-only and never rewritten.

### API

- `GET /api/reviews?projectId=&jobId=&status=&limit=&offset=`
- `GET /api/reviews/:reviewId` — review + package + history + rendered asset file URL
- `GET /api/reviews/:reviewId/history`
- `POST /api/reviews/:reviewId/approve` — optional `{ notes }` (requires auth; `actorId` ignored)
- `POST /api/reviews/:reviewId/reject` — required `{ notes }`
- `POST /api/reviews/:reviewId/request-revision` — required `{ notes }`, optional `revisionInstructions`
- `GET /api/jobs/:jobId/review` — editorial summary (separate from job status)
- Video bytes: existing `GET /api/assets/:assetId/file` (authenticated)

Example approve:

```bash
curl -X POST http://localhost:3000/api/reviews/<REVIEW_ID>/approve ^
  -H "content-type: application/json" ^
  -H "authorization: Bearer <TOKEN>" ^
  -d "{\"notes\":\"Looks good\"}"
```

Human approval is an editorial decision only — not legal, medical, copyright, or platform-policy certification.

### Workflow integration

After final render (and on render reuse/resume), the composition step calls `reviewService.tryEnsureReviewForRenderedAsset`. Render success is preserved even if review creation fails (logged as `content_review_ensure_failed`). Mock fixtures cannot enter review.

## Phase 11 authentication & authorization

### Architecture

- **Passwords:** Node.js `crypto.scrypt` (Argon2 avoided to keep zero native addons on Windows).
- **Sessions:** Opaque Bearer tokens (`Authorization: Bearer …`). Only SHA-256 token hashes are stored in `auth_sessions`. TTL via `AUTH_SESSION_TTL_SECONDS`. Logout revokes the session. Tokens in query strings are rejected.
- **Identity:** `requireAuth` middleware attaches verified `req.auth` (never from request body).
- **Authorization:** `project_members` roles (`owner` | `editor` | `reviewer`) gate project/job/asset/review access. Cross-tenant IDs return **404**.

### Public routes

- `GET /api/health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout` (idempotent; Bearer optional)

All other `/api/*` routes require authentication.

### Auth API

```bash
curl -X POST http://localhost:3000/api/auth/register -H "content-type: application/json" -d "{\"email\":\"you@example.com\",\"password\":\"Password1ab\",\"displayName\":\"You\"}"
curl -X POST http://localhost:3000/api/auth/login -H "content-type: application/json" -d "{\"email\":\"you@example.com\",\"password\":\"Password1ab\"}"
curl http://localhost:3000/api/auth/me -H "authorization: Bearer <TOKEN>"
```

### Roles

| Permission | owner | editor | reviewer |
|---|---|---|---|
| Manage project / members | yes | no | no |
| Manage jobs / workflow | yes | yes | no |
| Read assets / reviews | yes | yes | yes |
| Approve / reject | yes | no | yes |
| Request revision | yes | yes | yes |

### Legacy projects

Existing projects keep `owner_user_id = NULL` until claimed. They are **not** silently assigned. With `AUTH_ALLOW_LEGACY_CLAIM=true` (forbidden in production), `POST /api/auth/legacy/claim-projects` assigns unowned projects to the authenticated user as owner.

### Environment

```env
AUTH_SESSION_TTL_SECONDS=86400
AUTH_PASSWORD_MIN_LENGTH=10
AUTH_LOGIN_RATE_LIMIT_WINDOW_MS=60000
AUTH_LOGIN_RATE_LIMIT_MAX=20
AUTH_REGISTER_RATE_LIMIT_WINDOW_MS=60000
AUTH_REGISTER_RATE_LIMIT_MAX=10
AUTH_ALLOW_LEGACY_CLAIM=false
```

### Limitations

- No password reset / email delivery
- No OAuth / SSO
- No cookie+CSRF mode (Bearer API tokens only)
- Background workers do not use HTTP auth (by design)

## Phase 12 web dashboard

Separate Next.js app in `dashboard/` (React + TypeScript + Tailwind CSS v4).

### Architecture

- App Router pages under `dashboard/app`
- Modular folders: `components/`, `lib/api/`, `lib/auth/`, `hooks/`
- Calls the real Phase 1–11 `/api/*` backend (no mock business data)
- Bearer token kept **in memory only** (never `localStorage` / URL / logs)
- Authenticated media uses blob object URLs because `<video>`/`<img>` cannot send `Authorization`

### Run

```bash
# terminal 1 — API
npm run dev

# terminal 2 — dashboard (port 3001)
cp dashboard/.env.example dashboard/.env.local
npm run dashboard:dev
```

```bash
npm run dashboard:typecheck
npm run dashboard:test
npm run dashboard:build
```

### Environment

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
NEXT_PUBLIC_JOB_POLL_INTERVAL_MS=2500
```

### Features

- Register / login / logout + protected routes
- Dashboard metrics derived from projects, jobs, and reviews
- Project list/create/detail, members (owners), settings
- Job create/list/detail with polling, cancel, retry
- Asset gallery with mock-fixture badges
- Review Center filters + package detail + approve/reject/revision

### Role-based UI

Mirrors backend permissions: owners manage project/members; editors manage jobs and can request revision; reviewers can approve/reject/request revision. Controls are hidden when unauthorized — backend still enforces access.

### Known limitations

- Full page reload clears the in-memory token (re-login required)
- No refresh tokens / secure cookie sessions yet
- No social publishing, analytics, OAuth, or password reset
- Job progress uses polling (no WebSockets)

## Phase 14 japanese-vocab + own-video upload

Bundai-style 9:16 vocab reels from **user-owned uploaded MP4s**. Existing pipelines (`general`, `dental_asmr`, `custom`) are unchanged. Providers stay **mock** unless `VIDEO_PROVIDER=gemini` (and related env) is set. Keys are read only from `.env`.

### Endpoints

- `POST /api/videos/upload` — multipart field `video` (MP4, max `VIDEO_UPLOAD_MAX_BYTES`, default 100MB) plus `projectId`. FFprobe must confirm a real video. Mock fixtures are rejected. Stored at `{STORAGE_DIR}/{projectId}/uploads/` with asset `role=source_video`.
- `GET /api/projects/:id/videos` — list uploaded source videos for the project.

### Pipeline `japanese-vocab`

Steps: `validate_input` → `ingest_uploaded_clips` → `build_subtitle_index` → `rank_candidates` → `guardrail_check` → `render_bundai_template` → `assemble` → `compose` → `review`.

- Subtitle index is stored in `subtitle_segments` from **job cues or an SRT you uploaded**. Third-party anime subs are not fetched or bundled.
- Ranking: heuristic top 50, then mock/LLM re-rank to 5.
- Guardrail: the target word form must appear in the clip text or the clip is rejected and logged. Wrong clips are never used silently.
- Template: 1080×1920 30fps H.264 yuv420p, mint vocab card, clip, black subtitle bar, ~17s, 5 clips max. Assembly/composition reuse Phases 7 and 9 (`isMockFixture` still rejected).

### Run one job from the dashboard (:3001)

1. `npm run db:migrate` then `npm run dev` (API :3000) and `npm run dashboard:dev` (:3001).
2. Sign in → create a project with pipeline **Japanese vocab (Bundai)**.
3. On the project page, **Upload Video** (owned MP4).
4. New job → pipeline japanese-vocab → target word / romaji / meaning / cues JSON that actually contains that word → create.
5. Watch job progress; Review Center shows the rendered reel.

```env
VIDEO_PROVIDER=mock
VIDEO_UPLOAD_MAX_BYTES=104857600
COMPOSITION_SUBTITLE_FONT_FILE=
```
