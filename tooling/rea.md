# REA — Reverse Engineer Anything (OPT-IN)

Source: https://github.com/morluto/rea (MIT) · https://rea.tools

Vendored skill: `reverse-engineer-anything`.

## What it does

One MCP + CLI for reverse engineering native binaries, JavaScript/Electron apps, .NET assemblies, Android APKs, firmware, websites, captures, and more — with evidence-backed findings and limitations.

## Install / register

```sh
npx rea-agents setup          # choose which agents to register; approves changes with backups
# CLI for regular use:
npm install --global rea-agents && rea --help
```

Setup registers the MCP server and matching workflow instructions itself — it's interactive; let the user run it rather than scripting it. Requires Node.js 22.x+.

- Native binary analysis additionally uses an existing Hopper/Ghidra/IDA installation (optional).
- Static JS/, .NET, package inspection needs nothing extra.
- Analysis runs locally; nothing is uploaded.

## When the agent may use it

- The user explicitly asks to reverse engineer, decompile, or explain how a shipped app/binary/feature works.
- Load the `reverse-engineer-anything` skill first and follow its workflow.
- Responsible use: lawful research, interoperability, preservation, and analysis of software you own or are authorized to examine.

## Do NOT

- Use REA for ordinary source-repository architecture analysis (use graphify).
- Circumvent licensing or negotiate rights you don't have (see upstream DISCLAIMER.md).
