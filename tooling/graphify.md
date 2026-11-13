# Graphify — codebase knowledge graph

Source: https://github.com/Graphify-Labs/graphify (Apache-2.0 + MIT) · https://docs.graphify.com

Vendored skill: `graphify` (SKILL.md + `references/`).

## What it does

`/graphify .` maps a codebase (code, docs, SQL, configs, PDFs) into a queryable knowledge graph: `graphify-out/graph.html`, `GRAPH_REPORT.md`, `graph.json`. Code parsing is local tree-sitter AST — no LLM, deterministic; every edge is tagged `EXTRACTED` or `INFERRED`.

## Install (once per machine)

Requires Python 3.10+ and uv:

```sh
uv tool install graphifyy        # note the double-y; PyPI package name
graphify install --project       # registers the skill into this repo (idempotent)
```

## Use

```
/graphify .                                    # build/refresh the graph for this repo
graphify query "what connects auth to the database?"
graphify path "UserService" "DatabasePool"
graphify explain "RateLimiter"
graphify . --update                            # incremental: only changed files
```

## Rules (also in AGENTS.md)

- When `graphify-out/` exists, treat codebase questions as graphify queries first — don't grep or bulk-read source files.
- Rebuild (`/graphify . --update`) after large merges or before relying on it.
- Commit `GRAPH_REPORT.md` for team context; `.graphifyrc` for project-wide settings; `graphify hook install` rebuilds on commits.

## Notes

- Code-only corpora need no API key. Docs/PDFs/images use the session model via the skill, or headless backends (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, Ollama, Bedrock...). `GRAPHIFY_BACKEND=none` keeps it code-only.
- Query/path/explain exit codes for scripts: 0 = answer, 3 = ambiguous name, 4 = no match.
