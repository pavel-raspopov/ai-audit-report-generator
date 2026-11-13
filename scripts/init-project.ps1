# Bootstrap a target project with this AI development harness.
# Usage: .\scripts\init-project.ps1 -Target C:\path\to\project [-Force] [-NoClaude] [-NoCursor] [-NoOpencode] [-NoCommands] [-NoPersonas] [-NoTooling]
[CmdletBinding()]
param(
  [string]$Target,
  [switch]$Force,
  [switch]$NoClaude,
  [switch]$NoCursor,
  [switch]$NoOpencode,
  [switch]$NoCommands,
  [switch]$NoPersonas,
  [switch]$NoTooling
)
$ErrorActionPreference = 'Stop'
$TemplateDir = Split-Path -Parent $PSScriptRoot
if (-not $Target) { Write-Error "usage: .\scripts\init-project.ps1 -Target <path> [-Force] [-NoClaude] ..." }
$Target = [System.IO.Path]::GetFullPath((Join-Path $PWD $Target))
if (-not (Test-Path $Target)) { New-Item -ItemType Directory -Path $Target | Out-Null; Write-Host "created $Target" }

function Copy-Into([string]$Src, [string]$Dest, [switch]$OnlyIfMissing) {
  $srcPath = Join-Path $TemplateDir $Src
  $destPath = Join-Path $Target $Dest
  if (-not (Test-Path $srcPath)) { Write-Host "skip missing: $Src"; return }
  if (Test-Path $destPath) { Write-Host "exists, not overwriting (use -Force): $Dest"; return }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destPath) | Out-Null
  Copy-Item -Recurse -Force:$Force.IsPresent -Path $srcPath -Destination $destPath
  Write-Host "wrote $Dest"
}

Copy-Into 'AGENTS.md' 'AGENTS.md'
Copy-Into 'CLAUDE.md' 'CLAUDE.md'
Copy-Into 'THIRD_PARTY_NOTICES.md' 'THIRD_PARTY_NOTICES.md'
Copy-Into '.agents/skills' '.agents/skills'

if (-not $NoClaude) {
  Copy-Into '.agents/skills' '.claude/skills' -OnlyIfMissing   # Claude Code reads .claude/skills natively
  Copy-Into '.claude/commands' '.claude/commands'
  Copy-Into '.mcp.json' '.mcp.json'
  Copy-Into '.claude/agents' '.claude/agents'
}
if (-not $NoCursor) { Copy-Into '.cursor/rules' '.cursor/rules'; Copy-Into '.cursor/mcp.json' '.cursor/mcp.json' }
if (-not $NoOpencode) {
  Copy-Into 'opencode.json' 'opencode.json'
  if (-not $NoCommands) { Copy-Into '.opencode/commands' '.opencode/commands' }
  if (-not $NoPersonas) { Copy-Into '.opencode/agents' '.opencode/agents' }
}
if (-not $NoPersonas) { Copy-Into 'agents' 'agents' }
if (-not $NoTooling) { Copy-Into 'tooling' 'tooling' }

Write-Host ""
Write-Host "Next steps in $Target :"
Write-Host "  1. Extend AGENTS.md 'Project-Specific Guidelines' with stack/test/style rules."
Write-Host "  2. Optional: uv tool install graphifyy; graphify install --project   # knowledge-graph onboarding"
Write-Host "  3. Optional: npx ctx7 setup (API key) / enable 'twentyfirst' in opencode.json"
Write-Host "  4. Optional security tooling (authorized targets only): tooling/strix.md, tooling/rea.md"
