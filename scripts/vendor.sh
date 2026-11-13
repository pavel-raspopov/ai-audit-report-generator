# Re-vendor the skill packs from upstream repositories into this template.
# Usage: bash scripts/vendor.sh [--no-clone]   (reuses an existing vendor checkout)
set -euo pipefail

TEMPLATE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR_DIR="${VENDOR_DIR:-${TMPDIR:-/tmp}/ai-setup-vendor}"
mkdir -p "$VENDOR_DIR"

# Pin: upstream repo -> vendored revision
declare -A PINS=(
  [andrej-karpathy-skills]=2c60614
  [agent-skills]=aeac41d
  [strix]=4bf353f
  [context7]=d956160
  [graphify]=dac0634
)
REA_URL="https://github.com/morluto/rea"; REA_PIN=8423c5c   # sparse: .agents/skills + graphify package handled below
declare -A URLS=(
  [andrej-karpathy-skills]=https://github.com/multica-ai/andrej-karpathy-skills
  [agent-skills]=https://github.com/addyosmani/agent-skills
  [strix]=https://github.com/usestrix/strix
  [context7]=https://github.com/upstash/context7
  [graphify]=https://github.com/Graphify-Labs/graphify
)

clone() { # name url pin [sparse dirs...]
  local name="$1" url="$2" pin="$3"; shift 3
  if [ ! -d "$VENDOR_DIR/$name/.git" ]; then
    if [ "$#" -gt 0 ]; then
      git clone --depth 1 --filter=blob:none --sparse "$url" "$VENDOR_DIR/$name"
      ( cd "$VENDOR_DIR/$name" && git sparse-checkout set "$@" )
    else
      git clone --depth 1 "$url" "$VENDOR_DIR/$name"
    fi
  fi
  ( cd "$VENDOR_DIR/$name" && git fetch --depth 1 origin "$pin" && git checkout --detach FETCH_HEAD >/dev/null )
}

cd "$TEMPLATE_DIR"
for name in "${!URLS[@]}"; do clone "$name" "${URLS[$name]}" "${PINS[$name]}"; done
clone rea "$REA_URL" "$REA_PIN" .agents/skills
clone graphify "${URLS[graphify]}" "${PINS[graphify]}" graphify  # add the package dir for the skill files

# --- copy packs -------------------------------------------------------------
# agent-skills: replace wholesale to stay faithful to the pinned revision
rm -rf .agents/skills && mkdir -p .agents/skills
cp -r "$VENDOR_DIR/agent-skills/skills/." .agents/skills/
cp -r "$VENDOR_DIR/strix/skills/." .agents/skills/
cp -r "$VENDOR_DIR/rea/.agents/skills/reverse-engineer-anything" .agents/skills/
mkdir -p .agents/skills/karpathy-guidelines
cp -r "$VENDOR_DIR/andrej-karpathy-skills/skills/karpathy-guidelines/." .agents/skills/karpathy-guidelines/
cp -r "$VENDOR_DIR/andrej-karpathy-skills/.cursor/rules/karpathy-guidelines.mdc" .cursor/rules/
mkdir -p .agents/skills/graphify
cp "$VENDOR_DIR/graphify/graphify/skill.md" .agents/skills/graphify/SKILL.md
cp -r "$VENDOR_DIR/graphify/graphify/skills/opencode/references" .agents/skills/graphify/references
mkdir -p .agents/skills/context7-cli .agents/skills/context7-mcp .agents/skills/find-docs
cp -r "$VENDOR_DIR/context7/skills/context7-cli/." .agents/skills/context7-cli/
cp -r "$VENDOR_DIR/context7/skills/context7-mcp/." .agents/skills/context7-mcp/
cp -r "$VENDOR_DIR/context7/skills/find-docs/." .agents/skills/find-docs/
rm -rf agents references && cp -r "$VENDOR_DIR/agent-skills/agents" "$VENDOR_DIR/agent-skills/references" .
rm -rf .claude/commands .gemini/commands && mkdir -p .claude/commands .gemini/commands
cp "$VENDOR_DIR/agent-skills/.claude/commands/"*.md .claude/commands/
cp "$VENDOR_DIR/agent-skills/.gemini/commands/"* .gemini/commands/

echo "Vendored from pins: ${PINS[*]} rea=$REA_PIN"
echo "Skills: $(ls .agents/skills | wc -l)"
