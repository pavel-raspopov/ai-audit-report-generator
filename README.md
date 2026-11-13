# ai-setup — AI development workflow template

A reusable template that turns any repository into a fully wired AI coding workspace: behavioral guidelines, a 38-skill lifecycle pack, reviewer personas, slash commands, and MCP tool connections — quickly and consistently, for OpenCode, Claude Code, Codex, Cursor, and Gemini CLI.

## What's inside

| Path | What it is |
| --- | --- |
| `AGENTS.md` | Master instructions: Karpathy behavioral guidelines, skill routing, tool routing. Read by OpenCode/Codex/Cursor/Gemini; imported by `CLAUDE.md` for Claude Code. |
| `CLAUDE.md` | Claude Code entry point (`@AGENTS.md` import). |
| `.agents/skills/` | 38 vendored skills — the canonical, copy-once pack (25 addyosmani lifecycle skills, 9 Strix security skills, Karpathy guidelines, Context7 docs trio, Graphify, REA). |
| `agents/`, `references/` | 4 reviewer personas and 7 shared checklists used by the skills. |
| `.claude/commands/`, `.opencode/commands/`, `.gemini/commands/` | 9 lifecycle slash commands per harness: `/spec /plan /build /test /constraints /review /code-simplify /webperf /ship`. |
| `.claude/agents/`, `.opencode/agents/` | Persona subagents: code-reviewer, test-engineer, security-auditor, web-performance-auditor. |
| `.cursor/rules/` | Always-on rules mirroring AGENTS.md routing. |
| `opencode.json`, `.mcp.json`, `.cursor/mcp.json` | MCP server connections (Context7 live; 21st.dev opt-in). |
| `tooling/` | Per-tool setup/usage docs: `context7.md`, `graphify.md`, `21st-dev.md`, `strix.md`, `rea.md`. |
| `scripts/vendor.*` | Re-vendor skill packs from upstream at pinned revisions. |
| `scripts/init-project.*` | Bootstrap a new project from this template. |

## Quick start — init a new project

```sh
# from this template directory
bash scripts/init-project.sh -t C:/path/to/new-project          # Git Bash
 .\scripts\init-project.ps1 -Target C:\path\to\new-project      # PowerShell
```

Non-destructive: existing files are skipped unless `--force`. Trim the bundle with `--no-claude`, `--no-cursor`, `--no-opencode`, `--no-commands`, `--no-personas`, `--no-tooling`.

After init, extend `AGENTS.md` → *Project-Specific Guidelines* with the stack, test command, and style rules for the project.

## The toolset

| Tool | Role | Status |
| --- | --- | --- |
| [Karpathy guidelines](https://github.com/multica-ai/andrej-karpathy-skills) | Think before coding, simplicity first, surgical changes, goal-driven execution | Baked into `AGENTS.md` + skill |
| [Agent Skills](https://github.com/addyosmani/agent-skills) | 25 lifecycle skills (spec → plan → build → verify → review → ship) + 4 personas | Always on |
| [Context7](https://github.com/upstash/context7) | Up-to-date library docs (`resolve-library-id` → `query-docs`) | MCP pre-configured |
| [Graphify](https://github.com/Graphify-Labs/graphify) | Queryable codebase knowledge graph (`/graphify`, `graphify query/path/explain`) | Skill vendored; CLI: `uv tool install graphifyy` |
| [21st.dev](https://21st.dev/mcp) | 12k+ React components MCP | Opt-in (`TWENTYFIRST_API_KEY`) |
| [Strix](https://github.com/usestrix/strix) | Autonomous AI pentesting (9 skills) | Opt-in, authorized targets only |
| [REA](https://github.com/morluto/rea) | Reverse engineer anything | Opt-in, authorized targets only |

## Credentials & keys

All via environment variables, never committed:

- `CONTEXT7_API_KEY` — optional, [free key](https://context7.com/dashboard) for higher rate limits.
- `TWENTYFIRST_API_KEY` — [21st.dev plan key](https://21st.dev/mcp); also flip `"disabled": false` for `mcp.servers.twentyfirst` in `opencode.json`.
- `STRIX_LLM` + `LLM_API_KEY` — only for Strix.

## Updating the vendor pack

```sh
# bump the pins (revision SHAs) at the top of the script, then:
./scripts/vendor.ps1          # or bash scripts/vendor.sh
```

Pinned revisions of the week this template was cut: see `scripts/vendor.ps1` and `THIRD_PARTY_NOTICES.md`. After re-vendoring, review upstream changes and update `AGENTS.md` routing if skill names changed.

## Licenses

- Template scripts and authored docs: MIT (see `LICENSE`).
- Vendored content keeps its upstream license — see `THIRD_PARTY_NOTICES.md`.
