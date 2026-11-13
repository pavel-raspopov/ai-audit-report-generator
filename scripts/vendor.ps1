# Re-vendor the skill packs from upstream repositories into this template.
# Usage: .\scripts\vendor.ps1   (pinned revisions live in the $Pins hashtable)
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$TemplateDir = Split-Path -Parent $PSScriptRoot
$VendorDir = Join-Path ([System.IO.Path]::GetTempPath()) 'ai-setup-vendor'
New-Item -ItemType Directory -Force -Path $VendorDir | Out-Null

$Pins = @{
  'andrej-karpathy-skills' = '2c60614'  # https://github.com/multica-ai/andrej-karpathy-skills
  'agent-skills'           = 'aeac41d'  # https://github.com/addyosmani/agent-skills
  'strix'                  = '4bf353f'  # https://github.com/usestrix/strix
  'context7'               = 'd956160'  # https://github.com/upstash/context7
  'graphify'               = 'dac0634'  # https://github.com/Graphify-Labs/graphify
}
$ReaPin = '8423c5c'  # https://github.com/morluto/rea (sparse: .agents/skills)

function Clone-Vendor([string]$Name, [string]$Url, [string]$Pin, [string[]]$Sparse = @()) {
  $dir = Join-Path $VendorDir $Name
  if (-not (Test-Path (Join-Path $dir '.git'))) {
    if ($Sparse.Count -gt 0) {
      git clone --depth 1 --filter=blob:none --sparse $Url $dir
      git -C $dir sparse-checkout set @Sparse
    } else {
      git clone --depth 1 $Url $dir
    }
  }
  git -C $dir fetch --depth 1 origin $Pin
  git -C $dir checkout --detach FETCH_HEAD | Out-Null
}

Set-Location $TemplateDir
foreach ($name in $Pins.Keys) {
  $url = switch ($name) {
    'andrej-karpathy-skills' { 'https://github.com/multica-ai/andrej-karpathy-skills' }
    'agent-skills'           { 'https://github.com/addyosmani/agent-skills' }
    'strix'                  { 'https://github.com/usestrix/strix' }
    'context7'               { 'https://github.com/upstash/context7' }
    'graphify'               { 'https://github.com/Graphify-Labs/graphify' }
  }
  $sparse = if ($name -eq 'graphify') { @('graphify') } else { @() }
  Clone-Vendor $name $url $Pins[$name] $sparse
}
Clone-Vendor 'rea' 'https://github.com/morluto/rea' $ReaPin @('.agents/skills')

# --- copy packs -------------------------------------------------------------
$skills = Join-Path $TemplateDir '.agents/skills'
Remove-Item -Recurse -Force $skills -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $skills | Out-Null
Copy-Item -Recurse (Join-Path $VendorDir 'agent-skills/skills/*') $skills
Copy-Item -Recurse (Join-Path $VendorDir 'strix/skills/*') $skills
Copy-Item -Recurse (Join-Path $VendorDir 'rea/.agents/skills/reverse-engineer-anything') $skills
$kg = Join-Path $skills 'karpathy-guidelines'; New-Item -ItemType Directory -Force -Path $kg | Out-Null
Copy-Item (Join-Path $VendorDir 'andrej-karpathy-skills/skills/karpathy-guidelines/*') $kg
Copy-Item (Join-Path $VendorDir 'andrej-karpathy-skills/.cursor/rules/karpathy-guidelines.mdc') (Join-Path $TemplateDir '.cursor/rules/')
$gf = Join-Path $skills 'graphify'; New-Item -ItemType Directory -Force -Path $gf | Out-Null
Copy-Item (Join-Path $VendorDir 'graphify/graphify/skill.md') (Join-Path $gf 'SKILL.md')
Copy-Item -Recurse (Join-Path $VendorDir 'graphify/graphify/skills/opencode/references') (Join-Path $gf 'references')
foreach ($n in 'context7-cli', 'context7-mcp', 'find-docs') {
  $d = Join-Path $skills $n; New-Item -ItemType Directory -Force -Path $d | Out-Null
  Copy-Item (Join-Path $VendorDir "context7/skills/$n/*") $d -ErrorAction SilentlyContinue
  Copy-Item -Recurse (Join-Path $VendorDir "context7/skills/$n/references") $d -ErrorAction SilentlyContinue
}
foreach ($pair in @(@('agent-skills/agents', 'agents'), @('agent-skills/references', 'references'))) {
  $dst = Join-Path $TemplateDir $pair[1]
  Remove-Item -Recurse -Force $dst -ErrorAction SilentlyContinue
  Copy-Item -Recurse (Join-Path $VendorDir $pair[0]) $dst
}
$cc = Join-Path $TemplateDir '.claude/commands'; Remove-Item -Force (Join-Path $cc '*.md') -ErrorAction SilentlyContinue
Copy-Item (Join-Path $VendorDir 'agent-skills/.claude/commands/*.md') $cc
$gc = Join-Path $TemplateDir '.gemini/commands'; New-Item -ItemType Directory -Force -Path $gc | Out-Null
Copy-Item (Join-Path $VendorDir 'agent-skills/.gemini/commands/*') $gc -ErrorAction SilentlyContinue

Write-Host "Vendored. Skills: $((Get-ChildItem $skills -Directory).Count)"
