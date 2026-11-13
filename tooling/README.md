# Tooling

External AI tooling configured in this template. Credentials come from environment variables — never commit keys.

| Tool | Purpose | Active by default | Env key |
| --- | --- | --- | --- |
| [Context7](context7.md) | Up-to-date library docs for agents | Yes (MCP, anonymous rate limit) | `CONTEXT7_API_KEY` (recommended) |
| [Graphify](graphify.md) | Knowledge graph for codebase Q&A | Skill + CLI (install once) | `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / etc. (only for docs/media pages) |
| [21st.dev](21st-dev.md) | UI component catalog MCP | Opt-in (needs plan key) | `TWENTYFIRST_API_KEY` |
| [Strix](strix.md) | Autonomous AI pentesting | Opt-in | `STRIX_LLM` + `LLM_API_KEY` |
| [REA](rea.md) | Reverse engineering agents | Opt-in | none (uses local tooling) |
| [Agent Skills](./) | 25 lifecycle engineering skills + 4 reviewer personas | Always on (vendored in `.agents/skills/`) | — |

## Verifying MCP connections

OpenCode: `opencode mcp list` (or `/mcps` in the TUI).
Claude Code: `claude mcp list`. Cursor: MCP panel in settings.

## Enabling the 21st.dev server

It ships `disabled: true` in `opencode.json` because it requires a plan API key. Flip `"disabled": false` and set `TWENTYFIRST_API_KEY` (key from https://21st.dev/mcp). Verification: the server's tools appear in the agent's tool list after reload.

## Enabling Strix / REA (opt-in security tooling)

Skills are vendored but stay dormant. To install the actual tools, follow `strix.md` / `rea.md`. Only ever point these tools at systems you own or are authorized to test.
