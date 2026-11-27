# PROGRESS.md — execution log and task state

> Update this file at the end of every session. Keep it factual: what changed,
> what was verified, what is next.

## Session handoff (2026-11-18)

- **Current state:** Tasks 1 and 2 are complete and green. Task 2 (SSE) is
  implemented and tested, including disconnect/leak cleanup.
- **Next task:** Task 3 — implement `ReportWorkerService`.
- **Read first:** `MEMORY.md` → `CONTEXT.md` → this file.
- **Baseline check:** `npm run build`, `npm run lint`, `npm test`,
  `npm run test:e2e`.
- **Local SQS:** LocalStack `3.8.1` is pinned; see `CONTEXT.md` → “Local SQS”.
- **Do not rewrite:** `ReportsService.createReportJob` (Task 1) or
  `ReportsService.streamJobStatus` (Task 2).
- **SSE contract:** one `interval` per client; `EventSource` auto-reconnects,
  so the client must `close()` on COMPLETED/FAILED.

## Session 2026-11-10 — bootstrap

### Phase 1 — AI harness fork ✅

- [x] Copied from `../ai-setup` (excluding `.git`):
  - `AGENTS.md`, `CLAUDE.md`
  - `.agents/` (40 skills), `agents/`, `references/`
  - `.opencode/` (`commands/`, `agents/`)
  - `.claude/`, `.gemini/`, `.cursor/`
  - `opencode.json`, `.mcp.json`, `.cursor/mcp.json`
  - `tooling/`, `scripts/`
  - plus `.gitignore`, `.gitattributes`, `LICENSE`, `README.md`,
    `THIRD_PARTY_NOTICES.md`
- [x] Preserved the harness `AGENTS.md` (did not copy Nest's generated one).
- [x] Extended `AGENTS.md` with project-specific rules.

### Phase 2/3 — NestJS scaffold ✅

- [x] Scaffolded NestJS 12 (ESM, Vitest, oxlint) with `--skip-git --skip-install`.
- [x] Installed deps: `zod`, `uuid`, `@aws-sdk/client-s3`,
  `@aws-sdk/client-sqs`, `@nestjs/schedule`, `@nestjs/event-emitter`.
- [x] `src/main.ts`: `/api` global prefix + `StandardSchemaValidationPipe`.
- [x] `src/app.module.ts`: `EventEmitterModule.forRoot()`,
  `ScheduleModule.forRoot()`, `ReportsModule`.
- [x] Removed default `AppController` / `AppService` and their spec.
- [x] Added `JobStatus` + `AuditReportJob` + `ReportJobPatch`.
- [x] Added SQS `ReportJobMessage` contract.
- [x] Added Zod `generateReportSchema` / `GenerateReportDto`.
- [x] Added in-memory `ReportsRepository` (mock DB).
- [x] Added `ReportsService` with detailed `TODO: [Human]` flows.
- [x] Added `ReportsController` (`POST /generate` 202, `@Sse :jobId/status`).
- [x] Added `ReportWorkerService` (`@Interval` SQS stub + `processJob` TODOs).
- [x] Added unit specs (it.todo) + real DTO validation tests.
- [x] Added e2e spec (invalid-body 400 + it.todo).
- [x] Added `MEMORY.md`, `CONTEXT.md`, `PROGRESS.md`.

### Verification (2026-11-10)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ pass |
| `npm test` | ✅ 4 files, 8 passed, 18 todo |
| `npm run test:e2e` | ✅ 1 file, 1 passed, 2 todo |
| `npm run lint` | ✅ pass (no output) |
| `npm run format` | ✅ applied |

### Deviations / notes

- Test runner is **Vitest**, not Jest: Nest 12's scaffold default. Specs use
  Jest-compatible `it.todo`/`describe`/`expect` and plain stubs.
- The trigger initially returned **501** and SSE emitted nothing; Task 1 was
  implemented later.
- `npm audit` reports 5 vulnerabilities (2 low, 1 moderate, 2 high). Not triaged.

---

## Session 2026-11-13 — Task 1 implementation + review fixes

### Implemented / fixed

- [x] Persisted `dateRange` on `AuditReportJob` (worker can load it by `jobId`).
- [x] Implemented `ReportsService.createReportJob`:
  - UUID v4 via `randomUUID()`.
  - Save `PENDING` job before publishing.
  - Send `{ jobId, merchantId }` to SQS with `SendMessageCommand`.
  - On publish failure: mark `FAILED` + `SQS_ENQUEUE_FAILED`, return **503**.
- [x] Added `SQS_CLIENT` provider and registered it in `ReportsModule`.
- [x] Added `@nestjs/config` with a Zod `validationSchema`:
  `PORT`, `AWS_REGION`, `REPORT_QUEUE_URL`, optional `AWS_ENDPOINT_URL`.
- [x] `main.ts` reads the validated `PORT` via `ConfigService` and enables
  shutdown hooks.
- [x] Filled `.env.example` with LocalStack-oriented examples.
- [x] Unit tests now use the real in-memory repository, a per-test fake SQS,
  contract-valid fixtures, and assert the exact SQS queue/body.
- [x] Rewrote the failure test: asserts `ServiceUnavailableException`,
  `FAILED`, and `errorReason === 'SQS_ENQUEUE_FAILED'`.
- [x] E2E: added the 202 test, overrides `SQS_CLIENT`, resets repository and
  captured messages between tests.
- [x] Refactored imports: grouped and type-only where appropriate.
- [x] Added `ReportsRepository.findAll()` for test assertions.
- [x] Moved `uuid` to `devDependencies` (production uses `randomUUID`).

### LocalStack / Docker

- [x] Diagnosed `No such container: reports-localstack`.
  - Root cause: `localstack/localstack:latest` (2026.10.7) exits with code 55
    (“License activation failed”) without `LOCALSTACK_AUTH_TOKEN`.
  - The previous `--rm` flag removed the dead container, so `docker exec` had
    nothing to attach to.
- [x] Pinned `localstack/localstack:3.8.1`; container starts and the `reports`
  queue is created.
- [x] Verified `SendMessageCommand` + `ReceiveMessageCommand` against
  `http://localhost:4566` with dummy credentials.

### Verification (2026-11-13)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ pass |
| `npm test` | ✅ 4 files, 11 passed, 15 todo |
| `npm run test:e2e` | ✅ 1 file, 2 passed, 1 todo |
| `npm run lint` | ✅ pass |
| `npm run format` | ✅ applied |

### Step 6 — manual smoke ✅

- [x] Started the built app against LocalStack 3.8.1 with the queue from
  `.env`.
- [x] `POST /api/reports/generate` returned **202** with a `PENDING` job,
  UUID `jobId`, and the submitted `dateRange`.
- [x] `receive-message` showed the exact body:
  `{"jobId":"<same uuid>","merchantId":"<same uuid>"}`.
- [x] Failure path with an unreachable endpoint returned **503**
  (`Could not enqueue report job`).
- [x] Queue purged and test server processes stopped after verification.

Task 1 is signed off.

## Session 2026-11-16 — Task 2 test scaffolding + design

### Decisions

- Polling every 2s (`interval` + `switchMap`); one mechanism only, no
  `EventEmitter2`.
- Async `@Sse` setup (`Promise<Observable<MessageEvent>>`), so an unknown id
  is a real **404** before headers are committed.
- Snapshot-first: emit the job loaded during setup; no duplicate read at t=0.
- Terminal-on-connect emits once, completes, and never subscribes the poll.
- Client must call `eventSource.close()` after a terminal event, because
  `EventSource` reconnects when the server closes the stream.

### Implemented (tests + docs only)

- [x] Added `streamJobStatus` specs: 404, immediate snapshot, terminal
  COMPLETED, terminal FAILED, already-terminal.
- [x] Refactored specs: Nest `MessageEvent` type, `makeJob` helper,
  `toMatchObject` assertions, stream-error capture, lint-clean imports.
- [x] Fixed the FAILED spec: FAILED is a normal terminal event followed by
  `complete()`, not an Observable error.
- [x] Removed the stray `node:diagnostics_channel` import from the service.
- [x] Updated `CONTEXT.md` (SSE contract) and `MEMORY.md` (decisions).
- [ ] Implement the polling/terminal stream (human-owned).
- [ ] Fill the disconnect/leak `it.todo`s.

### Verification (2026-11-16)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ |
| `npm run lint` | ✅ |
| `npx tsc --noEmit` | ✅ |
| `npm run test:e2e` | ✅ 1 file, 2 passed, 1 todo |
| `npm test` | ⚠️ 13 passed, 3 failed, 13 todo — red by design |

## Session 2026-11-18 — Task 2 implementation + close

### Implemented

- [x] `streamJobStatus`: async 404, snapshot-first, 2s `interval` +
  `switchMap` polling, `filter(Boolean)`, `takeWhile(..., true)`,
  `map(job => ({ data: job }))`.
- [x] Terminal COMPLETED/FAILED emit and complete the stream; an
  already-terminal job completes before `poll$` is subscribed (no timer).
- [x] Disconnect spec: 2 calls + 1 timer before unsubscribe; 2 calls +
  0 timers after 10s.
- [x] No-leak spec: 5 open/close cycles → 10 calls, 0 timers.
- [x] Simplified `isTerminal` to accept `JobStatus`; documented the null-poll
  assumption in the service.
- [x] Added the `socratic-tutor` skill (from `janestreet/agent_skills`) and
  routed it in `AGENTS.md`; updated `MEMORY.md` and `CONTEXT.md`.

### Verification (2026-11-18)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ |
| `npm run lint` | ✅ |
| `npx tsc --noEmit` | ✅ |
| `npm test` | ✅ 18 passed, 11 todo |
| `npm run test:e2e` | ✅ 1 file, 2 passed, 1 todo |

Task 2 is signed off.

### Topic summary (for a cleared context)

- `@Sse` returns `Observable<MessageEvent>`; Nest JSON-serializes `data` and
  ends the response when the observable completes.
- An async `@Sse` setup lets the existence check throw a real 404 before
  headers are committed.
- `concat(of(snapshot), poll$)` emits current state first; `concat` is
  sequential (subscribe to the next source only after the previous completes),
  unlike `merge`.
- `takeWhile(pred, true)` includes the terminal value and completes; the
  completion unsubscribes upstream, tearing down the interval. Already-terminal
  therefore never subscribes `poll$`.
- `EventSource` auto-reconnects when the server closes; the client must call
  `close()` on COMPLETED/FAILED.
- Cleanup tests must assert a live timer before unsubscribe, then a frozen
  call count and zero timers after it; otherwise `of(snapshot)` and a leaking
  stream both pass.

## Session 2026-11-20 — SSE e2e transport spec

### Implemented

- [x] Added a real-socket SSE spec to `test/app.e2e-spec.ts`
  (`app.listen(0)` + `fetch` stream parser), so the assertions are on the
  wire, not on the observable:
  - 200 + `text/event-stream`; first event is the `PENDING` snapshot.
  - Flipping the job to `COMPLETED` mid-stream yields the terminal event with
    `s3Url`, and then the response **ends** (server closed the stream).
  - `FAILED` arrives as a normal terminal event, then the response ends.
  - Unknown `jobId` is a 404 JSON body, not a stream (no headers committed).
- [x] Hoisted the request payload to a file-level `const` (was duplicated).
- [x] The e2e app now listens on an ephemeral port; the two existing supertest
  tests are unchanged and still pass.

### Verification (2026-11-20)

| Check | Result |
| --- | --- |
| `npm run test:e2e` | ✅ 1 file, 5 passed |
| `npm test` | ✅ 18 passed, 11 todo |
| `npm run build` | ✅ |
| `npm run lint` | ✅ |
| `npx tsc --noEmit` | ✅ |
| `npx prettier --check test/app.e2e-spec.ts` | ✅ |

### Notes (open questions, not decided)

- The SSE stream re-emits the identical payload on every 2-second poll; a
  client gets ~30 unchanged `PENDING` events per minute. Deduping by
  `updatedAt` (or `distinctUntilChanged` on a key) is worth deciding before
  the worker starts flipping status.
- Manual end-to-end run against LocalStack 3.8.1 on 2026-11-20: 202 + exact
  SQS body, SSE snapshot then polls, 404 for an unknown id. The pipeline stops
  at the worker, as expected.

## Session 2026-11-23 — Task 3 implementation (worker)

### Implemented

- [x] S3 config and provider: `REPORT_BUCKET` / `S3_PUBLIC_BASE_URL` in the
  Zod validation schema, `.env.example`, `.env`, and the vitest e2e `env`
  block (so e2e does not depend on a local `.env`). `s3Provider` exposes
  `S3_CLIENT`; `forcePathStyle` is set only when a custom endpoint is used.
- [x] `processJob`: skip a missing job and a terminal job (duplicate
  delivery), `PROCESSING`, 3s mock PDF, `PutObjectCommand` for
  `reports/<jobId>.pdf` with `application/pdf`, then `COMPLETED` with
  `s3Url`. Failure marks `FAILED` with `WORKER_PROCESSING_FAILED` and is
  swallowed.
- [x] `s3Url`: `S3_PUBLIC_BASE_URL` (optional, read with `get`) or the AWS
  virtual-hosted-style fallback `https://<bucket>.s3.<region>.amazonaws.com/<key>`.
- [x] `pollQueue`: `@Interval(5_000)` plus `ReceiveMessageCommand` with
  `MaxNumberOfMessages: 1` and `WaitTimeSeconds: 2`, an `isPolling` re-entry
  guard, Zod-validated body, `DeleteMessageCommand` only after `processJob`
  resolves, invalid bodies dropped, and the message left on the queue when
  processing throws before the job reaches a terminal state.
- [x] SQS message contract moved to `dto/report-job-message.schema.ts`
  (Zod schema, `ReportJobMessage = z.infer<...>`); the old
  `interfaces/report-job-message.interface.ts` is removed.
- [x] Tests: 9 worker specs (happy path, AWS URL fallback, upload failure,
  duplicate delivery, poll receive→put→delete order, delete after `FAILED`,
  no delete when the job cannot be loaded, invalid body dropped).
- [x] `.editorconfig` with `end_of_line = lf` (Prettier rejects CRLF and
  `.gitattributes` pins `* -text`, so a CRLF file would be committed as-is).

### Verification (2026-11-23)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ |
| `npm run lint` | ✅ |
| `npx tsc --noEmit` | ✅ |
| `npm test` | ✅ 26 passed, 4 todo |
| `npm run test:e2e` | ✅ 1 file, 5 passed |
| `npx prettier --check` (touched files) | ✅ |

### Notes

- Vitest transpiles without typechecking: a broken build can sit behind a
  green `npm test` (happened twice here). Run `npx tsc --noEmit` too.
- `DeleteMessage` returns only `$metadata`: success is the promise resolving,
  and every failure rejects, so there is no payload to inspect.
- The worker spec takes ~18s because four tests await the 3s mock render.

### Manual end-to-end (2026-11-23, LocalStack 3.8.1)

- [x] Happy path: `POST /api/reports/generate` → 202 `PENDING`; SSE emitted
  `PENDING → PROCESSING → COMPLETED` with
  `s3Url=http://localhost:4566/reports-local/reports/<jobId>.pdf`, then the
  server ended the stream. Queue drained to 0/0 and the object was in the
  bucket (57 bytes, the mock PDF body).
- [x] Failure path: bucket deleted, then a new job → `PROCESSING → FAILED`
  with `errorReason: WORKER_PROCESSING_FAILED`; the app logged
  `NoSuchBucket`, the message was deleted (queue 0/0), and no object appeared.
- [x] Bucket recreated and the app stopped afterwards; LocalStack left running.

## Session 2026-11-26 — real persistence (DynamoDB)

### Implemented

- [x] Config: `REPORT_TABLE_NAME` required (Zod schema, `.env.example`,
  `.env`, e2e `env:` block); table `reports-jobs`, key `jobId`, on LocalStack.
- [x] `ReportsRepository` is an abstract class; `InMemoryReportsRepository`
  keeps the old `Map` behaviour for tests; `DynamoDbReportsRepository` is the
  runtime implementation provided in `ReportsModule`.
- [x] `dynamodb.provider.ts` (`DYNAMODB_CLIENT`), endpoint only for LocalStack.
- [x] DynamoDB mapping: scalars as `S`, `dateRange` as `M`, optional fields
  written only when set (DynamoDB rejects `undefined`). `save` = `PutItem`,
  `findById` = `GetItem` with `ConsistentRead`, `findAll` = `Scan`,
  `updateStatus` = `UpdateItem` with `SET` built from the patch,
  `attribute_exists(jobId)` condition, `ReturnValues: 'ALL_NEW'`, and
  `ConditionalCheckFailedException` mapped to `null`.
- [x] `clear()` collects keys across pages first, then deletes in batches of
  25 — deleting while paginating would skip items.
- [x] `@aws-sdk/client-dynamodb` added.
- [x] Contract spec (6 tests) with a command-recording fake client; e2e
  overrides `ReportsRepository` with the in-memory implementation, so the
  suite passes with LocalStack stopped.

### Verification (2026-11-26)

| Check | Result |
| --- | --- |
| `npm run build` / `tsc --noEmit` / `lint` / prettier | ✅ |
| `npm test` | ✅ 32 passed, 4 todo |
| `npm run test:e2e` | ✅ 5 passed **with LocalStack stopped** |
| Manual: kill app after POST, restart | ✅ job survived and completed |
| Manual: two instances on :3000 and :3001 | ✅ job created on :3000, streamed and completed via :3001 |
| LocalStack objects | ✅ 2 items in `reports-jobs`, 2 PDFs in `reports-local`, queue 0 |

### Notes

- LocalStack without a volume forgets the queue, bucket and table on container
  recycle; the first manual attempt failed with `ResourceNotFoundException`
  until the three `create` commands were re-run.
- `findAll` ignores `Scan` pagination; acceptable at this size, documented.

## Session 2026-11-26 — auth, rate limiting, idempotency

### Implemented

- [x] `JwtAuthGuard` (HS256 `JWT_SECRET`, optional issuer/audience) with a
  `reports:write` scope; applied to `POST /api/reports/generate` only.
- [x] `@nestjs/throttler` with `RedisThrottlerStorage` (sorted set per key,
  scored by expiry) behind `THROTTLE_STORAGE=redis|memory`; guard on the POST
  route, `@SkipThrottle()` on the SSE route.
- [x] `IdempotencyRepository` (abstract + in-memory) and
  `DynamoDbIdempotencyRepository`: conditional `PutItem` claim, SHA-256 of the
  meaningful body, `complete()` after enqueue, `release()` on failure, 409 for a
  different body or an unfinished claim, replay returns the original job.
- [x] Public-read bucket policy on `reports/*` in `scripts/localstack-init.sh`,
  plus the `reports-idempotency` table with TTL; `scripts/dev-infra.sh` and
  `scripts/redis-start.sh`.
- [x] Removed `reports.controller.spec.ts`: it only held `it.todo`s that the
  e2e suite covers, and it could no longer build without the throttler module.
- [x] Tests: 3 idempotency unit specs, 4 e2e auth/idempotency specs, and
  `test/throttle.e2e-spec.ts` (own app instance so counters do not leak).

### Verification (2026-11-26)

| Check | Result |
| --- | --- |
| `npm run build` / `tsc --noEmit` / `lint` / prettier | ✅ |
| `npm test` | ✅ 34 passed (no todos left) |
| `npm run test:e2e` | ✅ 2 files, 10 passed |
| Manual: no token / wrong scope | ✅ 401, 401 |
| Manual: same `Idempotency-Key` twice | ✅ same `jobId`, one SQS message |
| Manual: 11th request in the window | ✅ 429 (Redis counters present) |
| Manual: `s3Url` without credentials | ✅ 200, 57 bytes |

### Notes

- Tests sign their own JWTs; the service never mints tokens.
- `THROTTLE_STORAGE=memory` in `vitest.config.e2e.ts` is what keeps the e2e
  suite from needing Redis.
- Removed `reports.controller.spec.ts` rather than wiring Throttler + Jwt
  modules into a spec that only asserted "is defined".

## Session 2026-11-27 — SSE hardening

### Implemented

- [x] Dedupe: `distinctUntilChanged` on `status` + `updatedAt` after the
  snapshot, so an unchanged job no longer produces an event every 2s.
- [x] Heartbeat: `SSE_HEARTBEAT_MS` (default 15000), emitted as the named SSE
  event `heartbeat` from an explicit `setInterval` inside a wrapper
  `Observable`; teardown clears the timer and `unref()` keeps it from holding
  the process open.
- [x] Stream cap: `SSE_MAX_STREAMS` (default 100) per process, checked before
  the observable is returned so the answer is a real 503; the slot is released
  in teardown on completion or disconnect.
- [x] e2e SSE parser ignores `event: heartbeat`.

### Verification (2026-11-27)

| Check | Result |
| --- | --- |
| `npm run build` / `tsc --noEmit` / `lint` / prettier | ✅ |
| `npm test` | ✅ 37 passed |
| `npm run test:e2e` | ✅ 2 files, 10 passed |

### Notes

- The cap is per process: N instances allow N × limit, and it bounds the number
  of streams, not what one stream costs (each keeps its own 2s poll).
- The heartbeat is an event, not an SSE comment: Nest's `@Sse` only emits
  `MessageEvent` objects.

## Session 2026-11-27 — audit triage and token-issuance design

### Done

- [x] `npm audit`: all five advisories (2 low, 1 moderate, 2 high) came from the
  **dev-only** `@nestjs/mau` chain — `inquirer` → `external-editor`, and
  `undici`. Nothing in the repo (scripts, config, source) used it, so it was
  removed rather than downgraded to a breaking `0.0.6`. Result: **0
  vulnerabilities**, no code changes, build/tests unaffected.
- [x] Token issuance written down in `MEMORY.md`: this service only verifies;
  tokens come from an IdP; HS256 for one verifier, RS256 + JWKS as soon as a
  second service verifies (a shared HMAC secret lets any verifier mint tokens);
  pin issuer/audience; short-lived tokens + denylist for revocation. None of it
  is implemented, and that is deliberate.

### Verification (2026-11-27)

| Check | Result |
| --- | --- |
| `npm audit` | ✅ 0 vulnerabilities |
| `npm test` / `npm run test:e2e` | ✅ 37 / 10 passed |
| `npm run build` / `tsc --noEmit` / `lint` | ✅ |

## Session 2026-11-27 — portfolio preparation

### Done

- [x] `README.md` rewritten for the project (was the AI-harness template text):
  architecture diagram, stack, quick start, copy-paste demo with a real token,
  API table with every status code, design decisions, testing, known
  limitations with production answers, layout, AI-workflow note.
- [x] `scripts/dev-token.mjs` + `npm run token` — mints a local JWT from
  `JWT_SECRET` so a reviewer can try the API without an identity provider.
- [x] `.github/workflows/ci.yml`: `npm ci` → lint → `tsc --noEmit` → unit →
  build → e2e (hermetic, no services needed).
- [x] `package.json`: real name (`ai-audit-report-generator`), description,
  MIT license, `engines.node >= 22`, `token` script; lockfile synced.
- [x] Hygiene check: no `.env`, no secrets and no personal paths in tracked
  files; `dist/` and `node_modules/` ignored.

### Verification (2026-11-27)

| Check | Result |
| --- | --- |
| README demo, exactly as written | ✅ `npm run token`, POST, replay with the same key returned the same `jobId`, SSE reached `COMPLETED`, public PDF fetched 200 (57 bytes) |
| `npm test` / `npm run test:e2e` | ✅ 37 / 10 passed |
| `npm run lint` / `tsc --noEmit` / `build` / prettier | ✅ |

## Next up (human-owned)

- [x] Task 2: implement `ReportsService.streamJobStatus` (polling, terminal
  event + disconnect cleanup). Signed off 2026-11-18.
- [x] Optional: add an e2e SSE transport spec (`test/app.e2e-spec.ts`) —
  done 2026-11-20; no todos left in the e2e suite.
- [x] Task 3: implement `ReportWorkerService` (consume SQS, PROCESSING, mock
  PDF, S3 `PutObjectCommand`, COMPLETED + `s3Url`, delete message, FAILED path).
  Implemented 2026-11-23; manual LocalStack run passed the same day.
- [x] Manual end-to-end on LocalStack: happy path and deliberate failure both
  verified 2026-11-23 (see the session above).
- [x] One-line commit for Task 3 — `fb1a450`
  `feat(reports): complete task 3 report worker`, 2026-11-23.
- [x] Replace in-memory repository with real persistence — DynamoDB
  (`reports-jobs`), 2026-11-26. Verified across a restart and across two
  processes.
- [x] Add auth/rate limiting and an idempotency strategy before exposing the API —
  JWT + `reports:write`, Redis-countered throttle, `Idempotency-Key`, 2026-11-26.
- [x] SSE hardening — dedupe, heartbeat, stream cap, 2026-11-27.
- [x] Triage `npm audit` — 0 vulnerabilities after dropping the unused dev-only
  `@nestjs/mau`, 2026-11-27.
- [x] Public report links (`s3Url`): kept as a permanent public URL by
  decision — portfolio pet project, mock data, never deployed (MEMORY decision
  19). Revisit before real data or an AWS deploy.
- [x] `git init` + first commit (Task 1 snapshot).
