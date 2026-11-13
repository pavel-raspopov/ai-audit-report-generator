# MEMORY.md — durable project facts

> Read this first in a new session. Keep it short: decisions and facts that are
> expensive to rediscover. Update it when a decision changes.

## Project

- **Name:** `nestjs-project` — AI Audit Report Generator.
- **Goal:** asynchronous report generation using the request-reply pattern:
  HTTP `POST` → SQS → worker → S3 → SSE status stream.
- **Working dir:** `S:\web\ai-project\nestjs-project` (Git repo, branch `main`;
  initial commit 2026-11-13).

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
| Queue/Storage | `@aws-sdk/client-sqs`, `@aws-sdk/client-s3` (v3) |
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
4. **Mock persistence only.** `ReportsRepository` is an in-memory `Map`.
   Replace it behind the same interface; no DB driver was added. State is
   per-process, so a separate worker process will not see API-created jobs.
5. **Task 1 is implemented; Tasks 2 and 3 are not.** `createReportJob` is done
   and tested. Do not rewrite it. The SSE stream (`streamJobStatus`) and
   `ReportWorkerService` still contain `TODO: [Human]` blocks; do not implement
   them unless explicitly asked.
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
# Pin 3.8.1. The 2026.x "latest" image requires a LOCALSTACK_AUTH_TOKEN
# and exits with code 55 ("License activation failed") without one.
docker run -d --name reports-localstack -p 4566:4566 \
  localstack/localstack:3.8.1

docker exec reports-localstack awslocal sqs create-queue --queue-name reports
# → http://sqs.us-east-1.localhost.localstack.cloud:4566/000000000000/reports
```

The app uses `REPORT_QUEUE_URL=http://localhost:4566/000000000000/reports`
plus `AWS_ENDPOINT_URL=http://localhost:4566` and dummy credentials; this works
against the pinned image.

**Docker gotcha:** `docker run --rm ...` deletes the container when it exits.
If LocalStack fails to start, `docker exec` then reports
`No such container: reports-localstack`. Omit `--rm` while troubleshooting and
read `docker logs reports-localstack`.

## Verification (last run: 2026-11-13)

| Check | Result |
| --- | --- |
| `npm run build` | ✅ |
| `npm test` | ✅ 4 files, 11 passed, 15 todo |
| `npm run test:e2e` | ✅ 1 file, 2 passed, 1 todo |
| `npm run lint` | ✅ |
| Manual smoke (LocalStack 3.8.1) | ✅ 202 + exact SQS body; 503 on unreachable endpoint |

## Known gaps / risks

- Task 2 (SSE) is an empty Observable; the endpoint stays open and emits
  nothing.
- Task 3 (worker) is a no-op; no SQS consumption, PDF generation, or S3 upload.
- No auth, authorization, rate limiting, or idempotency key on the trigger.
- No real database; the in-memory repository is per-process.
- `npm audit` reports 5 vulnerabilities (2 low, 1 moderate, 2 high). Not
  triaged; the only fix is a breaking `@nestjs/mau` downgrade.
- No real PDF generation, S3 bucket, or production SQS queue provisioned.
