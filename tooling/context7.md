# Context7 — Up-to-date docs for AI agents

Source: https://github.com/upstash/context7 (MIT) · https://context7.com

Vendored skills: `find-docs`, `context7-mcp`, `context7-cli`.

## What it does

Fetches current, version-specific library documentation and code examples into agent context — no hallucinated APIs, no stale training data.

## Configuration (already set up)

- `opencode.json` → `mcp.servers.context7`: remote `https://mcp.context7.com/mcp` (OAuth-capable, anonymous access is rate-limited)
- `.mcp.json` / `.cursor/mcp.json` → same endpoint for Claude Code / Cursor

## Recommended: add a free API key

Get a key at https://context7.com/dashboard, then either:

- Re-register with header auth:
  - OpenCode: `opencode mcp add context7 --url https://mcp.context7.com/mcp --header 'CONTEXT7_API_KEY={env:CONTEXT7_API_KEY}'`
  - Replacing `"headers"` in `opencode.json` with `{"CONTEXT7_API_KEY": "{env:CONTEXT7_API_KEY}"}` and `"oauth": false`
- Or use the CLI skill instead of MCP: `npx ctx7 setup` (Node ≥ 22.13) → skills guide the agent to call `ctx7 library <name> <query>` and `ctx7 docs <libraryId> <query>`.

## MCP tools

| Tool | Notes |
| --- | --- |
| `resolve-library-id` | library name + question → Context7 ID `/org/project` |
| `query-docs` | libraryId + question (+ optional `language`) → docs & examples |

## Usage rules (also in AGENTS.md)

- Always use for library/API/config/migration questions, even when you think you know the answer.
- Ask one concept per query; give a real question, not keywords.
- Prefer exact `/org/project` IDs when known (skips the resolve step).
- Mention a version in the prompt for version-specific docs.
