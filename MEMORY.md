# MEMORY.md — durable project facts

> Read this first in a new session. Keep it short: decisions and facts that are
> expensive to rediscover. Update it when a decision changes.

## Project

- **Name:** `nestjs-project` — AI Audit Report Generator.
- **Goal:** asynchronous report generation using the request-reply pattern:
  HTTP `POST` → SQS → worker → S3 → SSE status stream.
- **Working dir:** `S:\web\ai-project\nestjs-project` (Git repo, branch `main`;
  initial commit 2026-11-13).
- **Public presentation (2026-11-27):** project README, CI workflow
  (`.github/workflows/ci.yml`), MIT license in `package.json`, and
  `npm run token` for minting a local JWT. Portfolio scope: shown as a stack
  example, never deployed.

## Harness

- Forked from `../ai-setup` on 2026-11-10.
- Copied exactly: `AGENTS.md`, `CLAUDE.md`, `.agents/` (40 skills), `agents/`,
  `references/`, `.opencode/`, `.claude/`, `.gemini/`, `.cursor/`, `tooling/`,
  `scripts/`, `opencode.json`, `.mcp.json`, `.cursor/mcp.json`.
- Also copied: `.gitignore`, `.gitattributes`, `LICENSE`, `README.md`,
  `THIRD_PARTY_NOTICES.md`.
- `AGENTS.md` (harness) is authoritative; its project-specific section was
  extended for this repo. Do not overwrite it with a Nest-generated `AGENTS.md`.
- `.gitattributes` pins `* -text` (vendored files byte-identical).
- Added the `socratic-tutor` skill (from `janestreet/agent_skills`) on
  2026-11-18 for implementation tutoring and post-task topic summaries.
- Working mode with the owner (2026-11-20): he writes the implementation while
  the agent coordinates and points to exact files/functions; after a task the
  agent summarizes what changed, then asks Socratic questions in a relaxed
  style (no diagnostic, no skill map).

## Stack (installed versions)

| Area | Choice |
| --- | --- |
| Runtime | Node 26.3.0, npm 11.16.0 |
| Framework | NestJS 12.0.1 (`@nestjs/core`, `common`, `platform-express`) |
| Language | TypeScript 6.0.2, **ESM** (`"type": "module"`, `module: nodenext`) |
| Tests | **Vitest 4.1.12** (Nest 12 default), not Jest |
| Lint/format | oxlint 1.58 + Prettier 3 |
| Validation | Zod 4.6.7 + Nest 12 `StandardSchemaValidationPipe` |
| Config | `@nestjs/config` 12.1.1 + Zod `validationSchema` |
| Queue/Storage | `@aws-sdk/client-sqs`, `@aws-sdk/client-s3`, `@aws-sdk/client-dynamodb` (v3) |
| Scheduling | `@nestjs/schedule` 12.0.3 |
| Events | `@nestjs/event-emitter` 12.0.2 |
| IDs | `node:crypto.randomUUID()` (UUID v4); `uuid` 14 is dev-only |

## Decisions

1. **Vitest instead of Jest.** The Nest 12 scaffold ships Vitest and ESM.
   Specs use Jest-compatible `describe` / `it` / `it.todo` / `expect`, and
   plain stubs instead of `jest.fn()`. Do not add a parallel Jest setup.
2. **ESM import suffixes.** Relative imports must end in `.js`
   (e.g. `./reports.service.js`), even in `.ts` files.
3. **Zod-first validation.** Use `@Body({ schema })`; do **not** add
   `class-validator` / `class-transformer` / `ValidationPipe`. The global
   `StandardSchemaValidationPipe` is registered in `src/main.ts`.
4. **Persistence (2026-11-26).** `ReportsRepository` is an abstract class:
   `DynamoDbReportsRepository` at runtime, `InMemoryReportsRepository` in tests
   (the e2e suite overrides the provider). One item per job keyed by `jobId`,
   table from `REPORT_TABLE_NAME`. `updateStatus` is a conditional
   `UpdateItem` (`attribute_exists(jobId)`, `ReturnValues: 'ALL_NEW'`,
   `updatedAt` bumped inside the repository) — that condition is the hook for a
   future claim/lease. It replaced the in-memory `Map` without changing the
   interface.
5. **Tasks 1–3 are implemented.** `createReportJob`, `streamJobStatus` and
   `ReportWorkerService` are done and tested. Do not rewrite them.
6. **One worker strategy.** `ReportWorkerService` has an `@Interval` stub.
   The human must choose either `sqs-consumer` or scheduled long-polling, not
   both. `@nestjs/schedule` is already wired in `AppModule`.
7. **API prefix.** All routes are under `/api` (`setGlobalPrefix('api')`).
8. **Task 1 contract.** Persist `AuditReportJob` with `PENDING` first, then
   publish `{ jobId, merchantId }` to SQS. `dateRange` is persisted on the job
   (not sent in the message). If publish fails, mark the job `FAILED` with
   `errorReason: 'SQS_ENQUEUE_FAILED'` and return **503**.
9. **IDs.** Production uses `randomUUID()` from `node:crypto` (UUID v4).
   The `uuid` package is a dev dependency used only by tests for
   `validate()` / `version()`.
10. **Task 2 mechanism (decided 2026-11-16).** Poll `ReportsRepository` every
    2s with `interval` + `switchMap`; do not add `EventEmitter2` wiring.
    `streamJobStatus` is `async` and returns
    `Promise<Observable<MessageEvent>>` so an unknown id is a real 404 before
    the stream starts.
11. **SSE stream shape.** Emit the snapshot loaded during setup first, then
    poll; `takeWhile(job => !isTerminal(job.status), true)` emits the terminal
    event and completes. A job that is already terminal on connect emits once
    and completes without creating a timer.
12. **SSE client contract.** After a terminal event the server completes the
    stream; the browser's `EventSource` reconnects automatically, so the
    client must call `eventSource.close()` on COMPLETED/FAILED.
13. **Worker S3 URL (2026-11-20).** `S3_PUBLIC_BASE_URL` wins when set
    (LocalStack path-style, CDN or custom domain); otherwise the worker builds
    the AWS virtual-hosted-style URL
    `https://<bucket>.s3.<region>.amazonaws.com/<key>`. `S3_PUBLIC_BASE_URL`
    is optional, so it is read with `config.get`, never `getOrThrow`.
14. **Worker polling (2026-11-23).** `@Interval(5_000)` plus
    `ReceiveMessageCommand` with `MaxNumberOfMessages: 1` and
    `WaitTimeSeconds: 2`; `isPolling` guards re-entry because `@Interval` does
    not await the previous run. One message per poll: with a 3s render and the
    queue's 30s default visibility timeout, a batch of 10 would let the last
    message become visible while it was still being processed.
15. **Message validation and delete policy (2026-11-23).**
    `reportJobMessageSchema` (Zod) in `src/reports/dto/report-job-message.schema.ts`
    is the message contract, and `ReportJobMessage` is inferred from it;
    `JSON.parse` output is validated with `safeParse`.
    `DeleteMessage` runs only after `processJob` resolves. A message whose body
    fails validation is dropped (logged) because it cannot be attributed to a
    job; an infrastructure failure before `processJob` can mark the job
    terminal leaves the message on the queue for redelivery.
16. **Auth (2026-11-26).** HS256 `JWT_SECRET` (min 32 chars), verified with
    `JwtService.verifyAsync` plus optional `JWT_ISSUER` / `JWT_AUDIENCE`, and a
    `reports:write` scope required. Tokens are **not** minted here: the caller's
    identity provider issues them, and tests sign their own. The SSE route stays
    unauthenticated because `EventSource` cannot send an Authorization header.
17. **Rate limiting (2026-11-26).** `@nestjs/throttler` with a custom Redis
    storage (`RedisThrottlerStorage`, sorted set scored by expiry) so counters
    are shared across instances; `THROTTLE_STORAGE=memory` switches to the
    built-in storage for tests. Limits come from `THROTTLE_LIMIT` /
    `THROTTLE_TTL_SECONDS` (ttl is milliseconds in the library). Fixed-window
    approximation: two racing requests can slightly overshoot, documented in
    the class.
18. **Idempotency (2026-11-26).** `Idempotency-Key` is claimed with a
    conditional `PutItem` in `reports-idempotency` (PK `key`, TTL on
    `expiresAt`), plus a SHA-256 of the meaningful body. Replay returns the
    original job (same `jobId`, no second SQS message); same key + different
    body → 409; claimed but unfinished → 409. A failed attempt `release`s the
    key (REMOVE) so the client's retry can proceed.
20. **SSE hardening (2026-11-27).** The stream emits only changed job versions
    (`distinctUntilChanged` on `status` + `updatedAt`), sends a heartbeat as a
    named SSE event every `SSE_HEARTBEAT_MS` (Nest `@Sse` cannot emit a bare
    comment line), and fails fast with **503** past `SSE_MAX_STREAMS`
    concurrent streams per process, releasing the slot in the observable
    teardown. The heartbeat timer is cleared on teardown and `unref()`d.
19. **PDF access (2026-11-26).** The bucket gets a public-read policy on
    `reports/*`, so `s3Url` is a permanent unauthenticated link. **Confirmed
    2026-11-27** as the deliberate choice for this project's stage: a portfolio
    pet project with mock data, published on GitHub as a stack example, never
    deployed. Revisit before any real merchant data or an AWS deploy, where
    Block Public Access makes the policy fail and the link becomes an
    unrevocable leak.

## Commands

```bash
npm run start:dev   # watch mode, http://localhost:3000/api/...
npm run build       # nest build → dist/
npm test            # Vitest unit specs (src/**/*.spec.ts)
npm run test:e2e    # Vitest e2e (test/**/*.e2e-spec.ts)
npm run lint        # oxlint --type-aware src/ test/
npm run format      # Prettier
```

## Local SQS (LocalStack)

```bash
# Container + queue + bucket + table, idempotent and safe to re-run.
bash scripts/localstack-init.sh
```

The script starts `reports-localstack` (`localstack/localstack:3.8.1`, port
4566) and creates the queue, bucket and table. It does not read `.env`: the
names default to `reports` / `reports-local` / `reports-jobs` and can be
overridden with `REPORT_QUEUE_NAME` / `REPORT_BUCKET` / `REPORT_TABLE_NAME`.
Pin the image: the 2026.x `latest` needs `LOCALSTACK_AUTH_TOKEN` and exits with
code 55 without it.

The app uses `REPORT_QUEUE_URL=http://localhost:4566/000000000000/reports`
plus `AWS_ENDPOINT_URL=http://localhost:4566` and dummy credentials; this works
against the pinned image.

**LocalStack is not durable here.** Without a named volume, `docker stop` /
`docker start` (or a machine reboot) leaves the container running but empty:
the queue, bucket and table are gone. Re-run `scripts/localstack-init.sh`. This
bit us on 2026-11-26 — the app started fine and every write returned
`ResourceNotFoundException`.

**Docker gotcha:** `docker run --rm ...` deletes the container when it exits.
If LocalStack fails to start, `docker exec` then reports
`No such container: reports-localstack`. Omit `--rm` while troubleshooting and
read `docker logs reports-localstack`.

## Verification (last run: 2026-11-26, auth + rate limit + idempotency)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ |
| `npm run lint` | ✅ |
| `npx tsc --noEmit` | ✅ |
| `npm test` | ✅ 34 passed |
| `npm run test:e2e` | ✅ 2 files, 10 passed (LocalStack and Redis stopped — hermetic) |
| `npm audit` | ✅ 0 vulnerabilities (2026-11-27, after dropping unused `@nestjs/mau`) |
| Manual run (2026-11-26, auth) | ✅ no token → 401, wrong scope → 401, replay → same jobId with one SQS message, 5 allowed then 429, public `s3Url` fetched with 200 without credentials |
| Manual run (2026-11-26) | ✅ job created, app killed, restarted → job still there and completed; a second instance on another port read and completed the job created by the first; 2 objects in S3, 2 items in the table, queue drained |
| Manual smoke (LocalStack 3.8.1, 2026-11-23) | ✅ happy path `PENDING → PROCESSING → COMPLETED` + `s3Url`; failure path `FAILED` + `WORKER_PROCESSING_FAILED` |
| Manual smoke (LocalStack 3.8.1, 2026-11-20) | ✅ 202 + exact SQS body; SSE snapshot then 2s polls; 404 for unknown id |
| Failure path (2026-11-13) | ✅ unreachable SQS endpoint → 503, job `FAILED` |

## Token issuance (design, not implemented)

- This service only **verifies** tokens; it never mints them. Real tokens come
  from the caller's identity provider (Auth0 / Cognito / Keycloak / an internal
  auth service), and tests sign their own with the same secret.
- HS256 + one shared `JWT_SECRET` is acceptable while a single service verifies.
  The moment a second service verifies the same tokens, move to **RS256 +
  JWKS**: a shared HMAC secret lets every verifier *mint* tokens, and a public
  key cannot. That is the real reason for the migration, not key size.
- Pin `JWT_ISSUER` and `JWT_AUDIENCE` in production (both optional in dev), so a
  valid token minted for another service or tenant is rejected rather than
  accepted.
- Rotation: with RS256 the `kid` header lets verifiers pick the right JWKS key
  and roll keys with overlap. With HS256 you would have to accept two secrets
  at once — not implemented.
- Revocation: JWTs are stateless. Keep access tokens short (5-15 min) and add a
  denylist or token-version claim only if immediate revocation is required.
- Not implemented here: token endpoint, refresh tokens, key rotation, scope
  catalogue. The scope this API needs is `reports:write`.

## Known gaps / risks

- Task 3 has no dead-letter queue and no retry counter: a `FAILED` job's
  message is deleted, so a transient S3/database outage fails the job for
  good. Add a DLQ + `maxReceiveCount` before production.
- No real PDF generation or production SQS/S3/DynamoDB resources provisioned.
- `s3Url` is public and permanent by decision, not by accident (see decision
  19): fine for mock data on GitHub, must change before real merchant data or
  an AWS deploy.
- The SSE route is unauthenticated by design; anyone with a jobId can watch it.
- Rate-limit counters are a fixed window with a documented overshoot at the
  boundary (no Lua script), and the throttler is **fail-closed**: Redis down
  means the trigger answers 500, because the guard cannot count.
- No throttle on the SSE route, and the stream cap is per process, not shared:
  N instances allow N × `SSE_MAX_STREAMS`. The cap limits count, not the cost
  of one stream (each keeps a 2s poll).
- SSE dedupe compares `updatedAt` (millisecond resolution): two writes in the
  same millisecond would be treated as one version.
- Job state is durable in DynamoDB, but `findAll` ignores `Scan` pagination
  (`LastEvaluatedKey`); fine at this size, wrong at scale.
- LocalStack has no persistent volume here: recycling the container loses the
  queue, buckets, tables and policy (see the LocalStack section).
