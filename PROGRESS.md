# PROGRESS.md — engineering log

Dated milestones and the current state. Design rationale lives in `MEMORY.md`,
current contracts in `CONTEXT.md`.

## Milestones

| Date | Change |
| --- | --- |
| 2026-11-10 | Harness + NestJS 12 scaffold (ESM, Vitest, oxlint), domain model (`AuditReportJob`, `JobStatus`), in-memory repository |
| 2026-11-13 | Async trigger: `POST /api/reports/generate` → 202 + `PENDING`, SQS publish, 503 + `FAILED` when publishing fails; LocalStack pinned to 3.8.1 |
| 2026-11-18 | SSE status stream: async 404 before headers, snapshot-first, 2s poll, terminal event + completion, disconnect teardown |
| 2026-11-23 | Worker: SQS receive, Zod-validated body, `PROCESSING` → mock PDF → S3 upload → `COMPLETED` + `s3Url`, delete only after a terminal state, `FAILED` path |
| 2026-11-26 | DynamoDB persistence: `ReportsRepository` as an abstract class, DynamoDB implementation at runtime, in-memory one for tests |
| 2026-11-26 | Auth and limits: `JwtAuthGuard` with `reports:write`, throttler with Redis-backed counters, `Idempotency-Key` claimed with a conditional write |
| 2026-11-27 | SSE hardening: dedupe of unchanged snapshots, named `heartbeat` event, per-process stream cap |
| 2026-11-27 | Dependency audit: `@nestjs/mau` dropped, `npm audit` clean; token-issuance design documented |
| 2026-11-27 | Public release prep: project README, GitHub Actions CI, `npm run token`, MIT licence |

## Current state

```bash
npm test            # 37 unit tests
npm run test:e2e    # 10 HTTP-level tests, hermetic (no LocalStack, no Redis)
npm run lint        # oxlint, type-aware
npx tsc --noEmit    # Vitest does not typecheck; run this separately
npm run build
```

Local infrastructure: `bash scripts/dev-infra.sh` starts LocalStack
(queue, buckets, DynamoDB tables, bucket policy) and Redis. LocalStack has no
persistent volume here, so the script is idempotent and safe to re-run.

## Next

Known gaps with their production answer are listed in `MEMORY.md` →
*Known gaps / risks*. The short version: dead-letter queue and a retry counter,
presigned report links (deferred by decision), authentication and a shared cap
for the SSE route, and token issuance with RS256/JWKS.

## Notes worth keeping

- Vitest transpiles without typechecking, so a broken build can sit behind a
  green test run — always run `tsc --noEmit` too.
- SQS is at-least-once: every consumer path must be idempotent, and job state
  is the only thing that makes that decidable.
- The DynamoDB conditional write (`attribute_not_exists`) is what makes the
  idempotency claim atomic; read-then-write reopens the duplicate-job bug.
