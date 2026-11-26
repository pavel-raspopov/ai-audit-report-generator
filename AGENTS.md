# AI Development Workflow

This project is configured with a reusable AI development harness. Instructions in this file are mandatory for every change in this repository.

## Behavioral Guidelines (Karpathy)

Derived from the `multica-ai/andrej-karpathy-skills` guidelines. Full skill: `karpathy-guidelines`.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them — don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked; no abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

- Don't "improve" adjacent code, comments, or formatting; don't refactor what isn't broken.
- Match existing style, even if you'd do it differently.
- Remove only the orphans YOUR changes created (unused imports/variables/functions).
- Every changed line should trace directly to the user's request.

### 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan: `1. [Step] → verify: [check]`.

## Skill Routing

Skills live in `.agents/skills/<name>/SKILL.md`. Check for a matching skill before acting; load it with the `skill` tool and follow its workflow strictly (never partially).

| Intent | Skill |
| --- | --- |
| Underspecified ask / requirements unclear | `interview-me` → `idea-refine` |
| New project, feature, or significant change | `spec-driven-development` → `constraint-driven-development` |
| Breaking a spec into tasks | `planning-and-task-breakdown` |
| Implementation (multi-file change) | `incremental-implementation` + `test-driven-development` |
| Any code change (always) | `git-workflow-and-versioning` |
| Tests fail / build breaks / unexpected behavior | `debugging-and-error-recovery` |
| API or interface design | `api-and-interface-design` |
| UI work | `frontend-ui-engineering` |
| Pre-merge review | `code-review-and-quality` |
| Simplification | `code-simplification` |
| Security review (preventive, no external tooling) | `security-and-hardening` |
| Performance work | `performance-optimization` |
| Browser/runtime testing | `browser-testing-with-devtools` |
| CI/CD setup | `ci-cd-and-automation` |
| Removing/migrating systems | `deprecation-and-migration` |
| Architecture decisions / docs | `documentation-and-adrs` |
| Telemetry / production visibility | `observability-and-instrumentation` |
| Preparing to deploy | `shipping-and-launch` |
| Framework/library implementation decisions | `source-driven-development` |
| High-stakes decisions / adversarial review | `doubt-driven-development` |
| Session start / choosing a skill | `using-agent-skills` |
| Implementation tutoring / post-task topic summary | `socratic-tutor` |

Lifecycle slash commands are available too: `/spec`, `/plan`, `/build`, `/test`, `/constraints`, `/review`, `/code-simplify`, `/webperf`, `/ship`.

## Tool Routing

External tools are configured via MCP servers and local CLIs. Prefer them over guessing, reading files one by one, or relying on training data.

| Need | Tool | How |
| --- | --- | --- |
| Library/API docs, up-to-date code examples | **Context7** | MCP tools (`resolve-library-id` → `query-docs`) or the `find-docs` skill. Always use for framework/library questions, even when you "know" the answer. |
| Codebase questions (architecture, "where is X", how things connect) | **Graphify** | `graphify query "<question>"`, `graphify path A B`, `graphify explain <node>` against `graphify-out/`. Build first with `/graphify .` when the graph is missing or stale. |
| React/UI components, design, themes | **21st.dev** | MCP tools: `search` (free), `get_component`, `get_inspiration`. Use when building UI matching a design. |
| Adversarial pentest / real exploit validation | **Strix** (opt-in) | See `tooling/strix.md`. Only when explicitly requested. |
| Reverse engineering binaries/apps | **REA** (opt-in) | See `tooling/rea.md`. Only when explicitly requested. |

Rules:

- When a question involves a library, framework, SDK, or API, use Context7 first — do not answer from training data.
- Don't grep/read the whole codebase when a graphify graph exists; query it instead.
- Never fetch UI component code from 21st.dev's paid endpoints (`get_component`, `generate`) without user confirmation.
- Setup details, credentials, and install commands for every tool: `tooling/README.md`.

## Opt-In Security Tooling

Strix (pentesting) and REA (reverse engineering) skills are vendored in `.agents/skills/` but are **not** to be loaded unless the user explicitly asks for security testing, exploit validation, or reverse engineering. Both tools act on live targets — only use on systems the user owns or is explicitly authorized to test.

## Project-Specific Guidelines

**Project:** AI Audit Report Generator — asynchronous request-reply with
NestJS 12, AWS SQS, S3, and SSE. Start every session with `MEMORY.md`,
`CONTEXT.md`, and `PROGRESS.md`.

### Stack

- NestJS 12 + Express, **ESM** (`"type": "module"`, `module: nodenext`).
  Relative imports **must** end in `.js` (e.g. `./reports.service.js`).
- Validation: **Zod 4** via `@Body({ schema })` and the global
  `StandardSchemaValidationPipe` in `src/main.ts`. Do not add `class-validator`,
  `class-transformer`, or `ValidationPipe`.
- Tests: **Vitest 4** (Nest 12 default). Specs use the Jest-compatible
  `describe` / `it` / `it.todo` / `expect` API and plain stubs — do not add a
  parallel Jest setup or use `jest.fn()`.
- IDs: `randomUUID()` from `node:crypto` in production; `uuid` is dev-only
  (tests use `validate()` / `version()`).
- Local SQS: pin `localstack/localstack:3.8.1`. The 2026.x `latest` image
  requires `LOCALSTACK_AUTH_TOKEN` and exits with code 55 without it.
- Lint/format: `oxlint` + Prettier.
- All routes live under `/api`.

### Commands

```bash
npm run start:dev   # http://localhost:3000/api/...
npm run build
npm test            # unit specs
npm run test:e2e
npm run lint
npm run format
```

### Boundaries

- **Tasks 1–3 are implemented — do not rewrite `createReportJob`,
  `streamJobStatus` or `ReportWorkerService`.** The owner wrote the worker
  logic for practice: treat it as reviewable code, not scaffolding.
- Do not add AWS SDK calls, database drivers, PDF renderers, or RxJS stream
  logic beyond the existing Task 1 SQS producer as "helpful" extras.
- Keep job-state access behind `ReportsRepository` (abstract): the DynamoDB
  implementation is the runtime one, the in-memory one is for tests. Never
  read or write job state around it.
- Do not run both SQS consumption strategies (`sqs-consumer` and the
  `@Interval` poller). Pick one when implementing.
- Auth: write routes carry `JwtAuthGuard` and the `reports:write` scope. Do not
  weaken the guard, drop the scope check, or make the SSE route authenticated
  without solving `EventSource`'s inability to send headers (token in the query
  string is a decision, not a quick fix).
- Rate limiting: limits live in config, never hardcoded, and the storage is
  chosen by `THROTTLE_STORAGE` so tests stay hermetic. New write routes get the
  guard too.
- Idempotency: claim keys with a conditional write and release them on failure.
  Never read-then-write; that reopens the duplicate-job bug.
- Update `PROGRESS.md` (task state) and `MEMORY.md` (decisions) after
  non-trivial work.
- Do not overwrite the harness `AGENTS.md` with generated Nest content.
