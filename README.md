# AI Audit Report Generator

[![CI](https://github.com/pavel-raspopov/ai-audit-report-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/pavel-raspopov/ai-audit-report-generator/actions/workflows/ci.yml)

An asynchronous report-generation service built with **NestJS 12**: the client asks for a report over HTTP, the work happens in a queue-backed worker, and the status streams back over **Server-Sent Events** until the PDF is ready in S3.

The point of the project is the *plumbing*, not the PDF: request/reply over a queue, at-least-once delivery, idempotent consumers, durable job state, authenticated and rate-limited writes, and a status stream a browser can actually consume.

```
Client ──POST /api/reports/generate──▶ ReportsController
                                          │  validate (Zod) · auth (JWT) · throttle · idempotency
                                          ├─ save job (PENDING) to DynamoDB
                                          └─ publish { jobId, merchantId } to SQS
                                                     │
                                          ┌──────────▼───────────┐
                                          │ ReportWorkerService  │  @Interval poller
                                          │ PROCESSING → PDF     │  1 message per poll
                                          │ upload to S3         │
                                          │ COMPLETED + s3Url    │
                                          └──────────┬───────────┘
                                                     │  DynamoDB is the source of truth
Client ──GET /api/reports/:jobId/status (SSE)◀───────┘  2s poll · deduped · heartbeats
```

## Stack

| Area | Choice |
| --- | --- |
| Framework | NestJS 12 (ESM, TypeScript, `module: nodenext`) |
| Validation | Zod 4 through Nest 12's `StandardSchemaValidationPipe` |
| Queue | AWS SQS (`@aws-sdk/client-sqs`) |
| Storage | S3 for PDFs, DynamoDB for job state and idempotency keys |
| Status stream | Server-Sent Events via `@Sse` + RxJS |
| Auth | JWT bearer tokens, `reports:write` scope |
| Rate limiting | `@nestjs/throttler` with a Redis-backed storage |
| Tests | Vitest 4 (unit + hermetic e2e) |
| Lint / format | oxlint (type-aware) + Prettier |
| Local infrastructure | LocalStack 3.8.1 + Redis 7 in Docker |

## Quick start

Prerequisites: Node 22+, Docker, Git Bash or any POSIX shell.

```bash
# 1. Local infrastructure: SQS queue, S3 bucket, DynamoDB tables, bucket policy, Redis
bash scripts/dev-infra.sh

# 2. Configuration
cp .env.example .env
# set JWT_SECRET to any 32+ character string
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

# 3. Install and run
npm ci
npm run start:dev          # http://localhost:3000/api/...
```

## Try it

Every write needs a token. For local development, mint one with the same secret the app reads:

```bash
TOKEN=$(npm run -s token)
```

Create a report:

```bash
curl -s -X POST http://localhost:3000/api/reports/generate \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-1" \
  -d '{
    "merchantId": "550e8400-e29b-41d4-a716-446655440000",
    "dateRange": {
      "from": "2026-11-01T00:00:00.000Z",
      "to": "2026-11-30T23:59:59.999Z"
    }
  }'
```

```json
{
  "jobId": "9c1c3f0e-...",
  "merchantId": "550e8400-...",
  "status": "PENDING",
  "createdAt": "2026-11-27T10:00:00.000Z",
  "updatedAt": "2026-11-27T10:00:00.000Z"
}
```

Watch it finish (the stream is unauthenticated on purpose — `EventSource` cannot send headers):

```bash
curl -N http://localhost:3000/api/reports/<jobId>/status
```

```
id: 1
data: {"jobId":"9c1c…","status":"PENDING",…}

id: 2
data: {"jobId":"9c1c…","status":"PROCESSING",…}

event: heartbeat
data: {"type":"heartbeat"}

id: 3
data: {"jobId":"9c1c…","status":"COMPLETED","s3Url":"http://localhost:4566/reports-local/reports/9c1c….pdf"}
```

Send the same request again with the same `Idempotency-Key`: the same `jobId` comes back and **no** second job or PDF is created. Change the body while keeping the key and you get `409`.

## API

### `POST /api/reports/generate`

| | |
| --- | --- |
| Auth | `Authorization: Bearer <jwt>` with scope `reports:write` |
| Rate limit | `THROTTLE_LIMIT` requests per `THROTTLE_TTL_SECONDS`, counted in Redis |
| Idempotency | optional `Idempotency-Key` header |

| Status | When |
| --- | --- |
| `202` | job persisted and queued; body is the `PENDING` job |
| `400` | body fails the Zod schema |
| `401` | missing/invalid token, or token without `reports:write` |
| `409` | `Idempotency-Key` reused with a different body, or its first request is still running |
| `429` | rate limit exceeded |
| `503` | SQS publish failed; the job is marked `FAILED` with `SQS_ENQUEUE_FAILED` |

### `GET /api/reports/:jobId/status`

SSE stream of `AuditReportJob` snapshots: the current state immediately, then only **changed** states, plus `event: heartbeat` every `SSE_HEARTBEAT_MS`. Terminal states (`COMPLETED` / `FAILED`) end the stream, so the browser must call `eventSource.close()` — `EventSource` reconnects automatically otherwise. Unknown id → `404`; past `SSE_MAX_STREAMS` concurrent streams → `503`.

## Design decisions

- **Queue instead of a synchronous request.** PDF generation takes seconds to minutes; an HTTP request would time out and a retry would duplicate work. SQS decouples them and absorbs bursts.
- **At-least-once delivery, so the consumer is idempotent.** A job that is already terminal is skipped; a redelivered message cannot re-upload or rewrite it.
- **The database is the source of truth; the message carries ids only.** `{ jobId, merchantId }` keeps the message small and lets the worker load the current state, including the requested date range.
- **Delete the message only after `processJob` resolves.** A crash mid-processing means redelivery, not a lost job. Pipeline failures are marked `FAILED` and swallowed, so a poison message cannot loop forever; infrastructure failures leave the message for redelivery.
- **DynamoDB conditional writes.** `updateStatus` only writes to an existing item, and an idempotency key is claimed with `attribute_not_exists` — the atomic primitive that stops two concurrent retries from both creating a job.
- **SSE polling, not WebSockets.** The server owns the poll (2s), the client stays dumb, and idle connections are kept alive by heartbeats instead of a socket protocol.
- **Verify-only JWT.** Tokens come from an identity provider; this service never mints them. HS256 with a shared secret is enough while one service verifies — see *Known limitations* for the RS256/JWKS path.
- **Rate limits in Redis, not in memory.** Job state is in DynamoDB, so several instances can run; per-process counters would give each one its own budget.

## Testing

```bash
npm test            # unit: services, repositories, guards, contracts
npm run test:e2e    # HTTP-level: auth, idempotency, SSE transport, throttling
npm run lint
npx tsc --noEmit
```

The e2e suite overrides every external client (SQS, DynamoDB, Redis/Throttler), so it runs with **LocalStack and Redis stopped** — that is deliberate and is what CI relies on.

## Known limitations

Deliberate simplifications for a reference implementation, with the production answer:

| Limitation | Production answer |
| --- | --- |
| PDF content is a mock string, not a rendered report | a real renderer behind `renderMockPdf` |
| No DLQ and no retry counter: a `FAILED` job's message is deleted | dead-letter queue + `maxReceiveCount`, plus a retry counter on the job |
| `s3Url` is a permanent public URL (bucket policy) | presigned GET URLs minted at read time; private bucket |
| The SSE route is unauthenticated (anyone with the job id can watch) | short-lived stream tokens in the query string, or an authenticated gateway |
| Stream cap is per process | shared counter in Redis |
| Throttler is fail-closed: Redis down means `500` on the trigger | fail-open with an alert, or a local fallback bucket |
| Token issuance, rotation and revocation are out of scope | IdP with RS256 + JWKS, short-lived access tokens |
| `findAll` ignores DynamoDB `Scan` pagination | cursor-based pagination |

## Repository layout

```
src/
  reports/            controller, service, worker, repositories (DynamoDB + in-memory)
  auth/               JwtAuthGuard (bearer + scope)
  common/             Redis client, Redis-backed throttler storage
test/                 HTTP-level e2e specs (hermetic)
scripts/              dev infrastructure, JWT minting, harness bootstrap
AGENTS.md             AI workflow: behavioural rules, skill routing, tool routing
CONTEXT.md            current-state snapshot and API contracts
MEMORY.md             decisions and known gaps (the "why")
PROGRESS.md           session log and task state
```

## AI-assisted workflow

The repository is developed with an AI harness: `AGENTS.md` defines behavioural rules, skill routing and tool routing, and `.agents/skills/` vendors 40 reusable skills (planning, TDD, debugging, code review, security). `CONTEXT.md`, `MEMORY.md` and `PROGRESS.md` are the shared state an agent reads at the start of a session — and they double as the design log for a human reviewer.

## License

MIT — see [LICENSE](LICENSE). The AI workflow scaffolding under `.agents/` comes from the `ai-setup` harness template (MIT).
