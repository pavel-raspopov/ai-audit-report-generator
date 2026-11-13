# 21st.dev — UI components MCP

Source: https://21st.dev/mcp (service) — configure, don't vendor. Formerly "Magic MCP".

## What it does

Searches a catalog of 12,000+ React components/themes/templates and installs them directly into the project from the editor.

## Server

Remote MCP endpoint: `https://21st.dev/api/mcp`.

- Shipped in `opencode.json` as `mcp.servers.twentyfirst` — `disabled: true` (requires a plan API key).
- Key: create at https://21st.dev/mcp → set `TWENTYFIRST_API_KEY`, flip `"disabled": false`.
- Claude Code / Cursor: run `npx @21st-dev/cli@latest init --client <cursor|claude|codex|vscode|devin>` and it prints the correct config; or copy the opencode.json shape with the key your client expects.

## Core MCP tools

| Tool | Notes |
| --- | --- |
| `search` | free, metadata only |
| `get_component` | code retrieval (paid) |
| `get_inspiration` | reranked against project design context (paid) |
| `search_logo` | brand/UI SVG logos — free |
| `generate` | generate new UI from a prompt (paid on free tier) |

## Usage rules (also in AGENTS.md)

- Use `search`/`search_logo` freely when building UI that should match a design system.
- Confirm with the user before paid retrieval calls (`get_component`, `get_inspiration`, `generate`).
- Adapt installed components to project styling — don't paste verbatim around existing design tokens.
