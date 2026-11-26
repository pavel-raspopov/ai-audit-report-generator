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
  app.module.ts                   # Config + EventEmitter + Schedule + Reports
  reports/
    reports.module.ts
    reports.controller.ts         # POST generate (202), @Sse status
    reports.service.ts            # trigger + SSE status stream implemented
    report-worker.service.ts      # @Interval poller, mock PDF, S3 upload
    reports.repository.ts         # abstract contract + in-memory impl (tests)
    dynamodb-reports.repository.ts # DynamoDB impl (runtime)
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
    *.spec.ts                     # unit tests (32 passed, 4 todo)
test/
  app.e2e-spec.ts                 # 400 + 202 + SSE transport e2e (5 tests)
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

Use the default AWS credential chain (env, profile, IAM role); do not hardcode
keys. For LocalStack, use dummy `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`.

## Local SQS, S3 and DynamoDB

Pin LocalStack **3.8.1**. The 2026.x `latest` image requires a
`LOCALSTACK_AUTH_TOKEN` and exits with code 55 otherwise.

```bash
# Container + queue + bucket + table, idempotent and safe to re-run:
bash scripts/localstack-init.sh
```

It starts `reports-localstack` (`localstack/localstack:3.8.1`, port 4566) and
creates the SQS queue, the S3 bucket and the DynamoDB table used here; the
names can be overridden with `REPORT_QUEUE_NAME` / `REPORT_BUCKET` /
`REPORT_TABLE_NAME`.

Everything is stateful inside the container but **not persisted to a volume**:
`docker stop`/`start` loses the queue, bucket and table. Re-run the script
whenever the container is recycled.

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
