# CONTEXT.md — current project context

> Snapshot for humans and agents. For decisions/history see `MEMORY.md`; for
> task state see `PROGRESS.md`.

## What this repo is

Foundation for an **AI Audit Report Generator** built with NestJS 12 using an
asynchronous request-reply flow:

```
Client ──POST /api/reports/generate──▶ ReportsController
                                          │
                                          ├─ validate body (Zod)
                                          ├─ save AuditReportJob (PENDING)
                                          └─ send { jobId, merchantId } to SQS
                                                     │
                                          ┌──────────▼──────────┐
                                          │  ReportWorkerService │
                                          │  PROCESSING → PDF    │
                                          │  upload to S3        │
                                          │  COMPLETED + s3Url   │
                                          └──────────┬──────────┘
                                                     │
Client ──GET /api/reports/:jobId/status (SSE)◀───────┘
```

Tasks 1–3 are implemented: the trigger, the SSE status stream and the worker
pipeline (SQS poll → mock PDF → S3 → COMPLETED).

## File map

```
src/
  main.ts                         # /api prefix, Zod pipe, ConfigService PORT
  app.module.ts                   # Config + JWT + Throttler + Reports
  auth/
    jwt-auth.guard.ts             # Bearer token + reports:write scope
  common/
    common.module.ts              # global providers (REDIS_CLIENT)
    providers/redis.provider.ts   # REDIS_CLIENT token + ioredis factory
    throttling/redis-throttler.storage.ts # Redis-backed counters
  reports/
    reports.module.ts
    reports.controller.ts         # POST generate (202), @Sse status
    reports.service.ts            # trigger + SSE status stream implemented
    report-worker.service.ts      # @Interval poller, mock PDF, S3 upload
    reports.repository.ts         # abstract contract + in-memory impl (tests)
    dynamodb-reports.repository.ts # DynamoDB impl (runtime)
    idempotency.repository.ts     # idempotency contract + in-memory impl
    dynamodb-idempotency.repository.ts # DynamoDB idempotency keys
    providers/
      sqs.provider.ts             # SQS_CLIENT token + SQSClient factory
      s3.provider.ts              # S3_CLIENT token + S3Client factory
      dynamodb.provider.ts        # DYNAMODB_CLIENT token + DynamoDBClient
    dto/
      generate-report.dto.ts      # Zod schema + inferred type
      generate-report.dto.spec.ts # real validation tests
      report-job-message.schema.ts # SQS message contract (Zod + inferred type)
    interfaces/
      report.interface.ts         # JobStatus, AuditReportJob, ReportJobPatch
    *.spec.ts                     # unit tests (34 passed)
test/
  app.e2e-spec.ts                 # auth, idempotency, 202/400/404 + SSE (9 tests)
  throttle.e2e-spec.ts            # 429 past the limit (1 test)
```

## API contracts

### `POST /api/reports/generate`

Body (validated by `generateReportSchema`, unknown keys rejected):

```json
{
  "merchantId": "550e8400-e29b-41d4-a716-446655440000",
  "dateRange": {
    "from": "2026-01-01T00:00:00.000Z",
    "to": "2026-01-31T23:59:59.999Z"
  }
}
```

- Success: **202 Accepted** + `AuditReportJob` with `status: "PENDING"`.
- Auth: `Authorization: Bearer <jwt>` with the `reports:write` scope. Missing or
  invalid token → **401**; a valid token without the scope → **401** too. The
  token is verified against `JWT_SECRET` (HS256), plus `JWT_ISSUER` /
  `JWT_AUDIENCE` when set, so a token minted for another service is rejected.
- Rate limit: **429** past `THROTTLE_LIMIT` per `THROTTLE_TTL_SECONDS`, counted
  in Redis (`THROTTLE_STORAGE=redis`) or in memory for tests.
- Idempotency: optional `Idempotency-Key` header. The first request claims the
  key atomically and its job is replayed for repeats (same `jobId`, no second
  SQS message). The same key with a different body → **409**; a key whose first
  request is still running → **409**. A failed first attempt releases the key.
- Invalid body: **400**.
- SQS enqueue failure: **503**, and the job is marked `FAILED` with
  `errorReason: "SQS_ENQUEUE_FAILED"`.
- Verified against LocalStack 3.8.1 on 2026-11-13: 202 + exact message body;
  unreachable endpoint → 503.

### `GET /api/reports/:jobId/status`

- Server-Sent Events (`@Sse`), emits `MessageEvent` objects with
  `data: AuditReportJob`.
- Unknown `jobId`: **404**. `streamJobStatus` is `async`, so the existence
  check runs before the first write and Nest can still set the status code.
- The current snapshot is emitted **immediately** on connect, before polling.
- While PENDING/PROCESSING: poll `ReportsRepository` every 2s
  (`interval` + `switchMap`). This is the chosen mechanism; do not add
  `EventEmitter2` wiring for Task 2.
- COMPLETED/FAILED: emit the terminal snapshot, then complete the stream.
  If the job is already terminal on connect, emit once and complete without
  creating a poll timer.
- Client contract: the browser's `EventSource` reconnects automatically when
  the server closes the stream, so the client must call `eventSource.close()`
  after a terminal status.
- Events are deduped: only a changed `status`/`updatedAt` is emitted, so an
  unchanged job no longer produces an event every 2s.
- A heartbeat is sent as a named SSE event (`event: heartbeat`, data
  `{ type: "heartbeat" }`) every `SSE_HEARTBEAT_MS`; clients must ignore it and
  listen for job data separately.
- Past `SSE_MAX_STREAMS` concurrent streams the endpoint answers **503**; the
  slot is released when the stream completes or the client disconnects.
- Client disconnect: RxJS teardown must stop the interval/subscription.
- Implemented 2026-11-18: 404, immediate snapshot, 2s polling, terminal
  completion, already-terminal fast path, and teardown on disconnect.

### Domain model (`src/reports/interfaces/report.interface.ts`)

```ts
enum JobStatus { PENDING, PROCESSING, COMPLETED, FAILED }

interface ReportDateRange {
  from: string;
  to: string;
}

interface AuditReportJob {
  jobId: string;
  merchantId: string;
  dateRange: ReportDateRange;
  status: JobStatus;
  s3Url?: string;
  errorReason?: string;
  createdAt: string;
  updatedAt: string;
}
```

### SQS message

```json
{ "jobId": "uuid", "merchantId": "uuid" }
```

Only identifiers are sent. The worker loads the job (including `dateRange`) by
`jobId`. This is intentional: the database is the source of truth, and SQS is
at-least-once.

The contract is `reportJobMessageSchema` (Zod) in
`src/reports/dto/report-job-message.schema.ts`, with `ReportJobMessage`
inferred from it. The consumer validates every body with `safeParse` and drops
a message that does not match; a producer-side change to the message shape must
update that schema.

## Environment variables

Wired through `ConfigModule.forRoot({ isGlobal: true, validationSchema })` in
`src/app.module.ts`. See `.env.example`.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default 3000; read via `ConfigService`) |
| `AWS_REGION` | AWS SDK region (default `us-east-1`) |
| `REPORT_QUEUE_URL` | SQS queue URL (required) |
| `AWS_ENDPOINT_URL` | Optional custom endpoint for LocalStack |
| `REPORT_BUCKET` | S3 bucket for generated PDFs |
| `S3_PUBLIC_BASE_URL` | Optional CDN/base URL used to build `s3Url` |
| `REPORT_TABLE_NAME` | DynamoDB table holding job state (required) |
| `IDEMPOTENCY_TABLE_NAME` | DynamoDB table for idempotency keys (required) |
| `JWT_SECRET` | HS256 secret used to verify access tokens (min 32 chars) |
| `JWT_ISSUER` | Optional: reject tokens issued by anyone else |
| `JWT_AUDIENCE` | Optional: reject tokens minted for another API |
| `REDIS_URL` | Redis used for rate-limit counters |
| `THROTTLE_STORAGE` | `redis` (default) or `memory` (tests) |
| `THROTTLE_LIMIT` / `THROTTLE_TTL_SECONDS` | Requests per window for the trigger |
| `SSE_HEARTBEAT_MS` | Heartbeat interval for status streams (default 15000) |
| `SSE_MAX_STREAMS` | Concurrent status streams per process (default 100) |

Use the default AWS credential chain (env, profile, IAM role); do not hardcode
keys. For LocalStack, use dummy `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`.

## Local SQS, S3 and DynamoDB

Pin LocalStack **3.8.1**. The 2026.x `latest` image requires a
`LOCALSTACK_AUTH_TOKEN` and exits with code 55 otherwise.

```bash
# Everything local dev needs (LocalStack resources + Redis), idempotent:
bash scripts/dev-infra.sh

# Or just one of them:
bash scripts/localstack-init.sh   # queue, buckets, tables, bucket policy
bash scripts/redis-start.sh       # Redis for the rate limiter
```

`localstack-init.sh` starts `reports-localstack`
(`localstack/localstack:3.8.1`, port 4566) and creates the SQS queue, the S3
bucket, the `reports-jobs` and `reports-idempotency` tables (the latter with
DynamoDB TTL on `expiresAt`), and a **public-read bucket policy** on
`reports/*` so `s3Url` works without presigning. Names can be overridden with
`REPORT_QUEUE_NAME` / `REPORT_BUCKET` / `REPORT_TABLE_NAME` /
`IDEMPOTENCY_TABLE_NAME`.

Everything is stateful inside the container but **not persisted to a volume**:
`docker stop`/`start` loses the queue, buckets, tables and policy. Re-run the
script whenever the container is recycled.

Use:

```dotenv
REPORT_QUEUE_URL=http://localhost:4566/000000000000/reports
AWS_ENDPOINT_URL=http://localhost:4566
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_REGION=us-east-1
```

Do not use `docker run --rm` while debugging: if the container exits, Docker
deletes it and `docker exec` fails with `No such container`.

## Conventions

- ESM: relative imports end with `.js`.
- Type-only imports for types (`import type`).
- Zod schemas live beside DTO types; infer types with `z.infer`.
- Keep controllers thin; services own orchestration.
- All job-state access goes through `ReportsRepository` (abstract class):
  `DynamoDbReportsRepository` at runtime, `InMemoryReportsRepository` in tests.
- Tasks 1–3 are implemented; do not rewrite `createReportJob`,
  `streamJobStatus` or `ReportWorkerService`.
- Worker policy: delete an SQS message only after `processJob` resolves; a body
  that fails Zod validation is dropped (logged); an infrastructure failure
  before the job reaches a terminal state leaves the message for redelivery.
- Auth: every write route carries `JwtAuthGuard`; the required scope lives in
  one constant (`REQUIRED_SCOPE`). The SSE route is deliberately open: the
  browser's `EventSource` cannot send an Authorization header.
- Rate limit: the guard is per route via `@UseGuards(ThrottlerGuard, ...)`; the
  limits come from config, counters from Redis (memory in tests).
- Idempotency keys are claimed with a conditional write, never read-then-write,
  and released when the first attempt fails.
- Tests: Vitest, Jest-compatible API. Unit tests use the real in-memory
  repository and fake `SQS_CLIENT` / `S3_CLIENT` / `DYNAMODB_CLIENT` values;
  the e2e suite overrides `SQS_CLIENT` and the repository provider, so it never
  needs LocalStack.

## Tooling available

- Harness skills in `.agents/skills/` (load via `skill` tool).
- Context7 MCP for current library docs.
- `AGENTS.md` for routing rules; `references/` for checklists.
- Graphify/Strix/REA are opt-in; not configured for this repo yet.

## Next session start

1. Read `MEMORY.md` → `PROGRESS.md` → this file.
2. Run `npm test`, `npm run test:e2e`, and `npm run build` to confirm the
   baseline.
3. Pick the next unchecked item in `PROGRESS.md`.
