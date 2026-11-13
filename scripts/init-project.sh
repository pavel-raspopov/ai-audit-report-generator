# Bootstrap a target project with this AI development harness.
# Usage: bash scripts/init-project.sh [-t TARGET] [--force] [--no-claude] [--no-cursor] [--no-opencode] [--no-commands] [--no-personas] [--no-tooling]
set -euo pipefail

TEMPLATE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET=""
FORCE=0; NO_CLAUDE=0; NO_CURSOR=0; NO_OPENCODE=0; NO_COMMANDS=0; NO_PERSONAS=0; NO_TOOLING=0
while [ $# -gt 0 ]; do case "$1" in
  -t|--target) TARGET="$2"; shift 2;;
  --force) FORCE=1; shift;;
  --no-claude) NO_CLAUDE=1; shift;;
  --no-cursor) NO_CURSOR=1; shift;;
  --no-opencode) NO_OPENCODE=1; shift;;
  --no-commands) NO_COMMANDS=1; shift;;
  --no-personas) NO_PERSONAS=1; shift;;
  --no-tooling) NO_TOOLING=1; shift;;
  *) echo "Unknown arg: $1"; exit 1;;
esac; done
[ -n "$TARGET" ] || { echo "usage: $0 [-t TARGET] [--force] [--no-*]"; exit 1; }
TARGET="$(realpath -m "$TARGET" 2>/dev/null || echo "$TARGET")"
[ -d "$TARGET" ] || { mkdir -p "$TARGET"; echo "created $TARGET"; }

copy() { # src dest
  local src="$TEMPLATE_DIR/$1" dest="$TARGET/$2"
  [ -e "$src" ] || { echo "skip missing: $1"; return 0; }
  if [ -e "$dest" ] && [ "$FORCE" != 1 ]; then echo "exists, not overwriting (use --force): $2"; else mkdir -p "$(dirname "$dest")"; cp -r "$src" "$dest"; echo "wrote $2"; fi
}

copy_dir_iff_missing() { # src dest — copies template dir only when dest doesn't exist yet
  local src="$TEMPLATE_DIR/$1" dest="$TARGET/$2"
  [ -e "$src" ] || { echo "skip missing: $1"; return 0; }
  if [ -e "$dest" ]; then echo "exists, not overwriting: $2"; else mkdir -p "$(dirname "$dest")"; cp -r "$src" "$dest"; echo "wrote $2"; fi
}

copy "AGENTS.md" "AGENTS.md"
copy "CLAUDE.md" "CLAUDE.md"
copy "THIRD_PARTY_NOTICES.md" "THIRD_PARTY_NOTICES.md"
copy ".agents/skills" ".agents/skills"

if [ "$NO_CLAUDE" != 1 ]; then
  mkdir -p "$TARGET/.claude"
  copy_dir_iff_missing .agents/skills .claude/skills   # Claude Code reads .claude/skills natively
  copy ".claude/commands" ".claude/commands"
  copy ".mcp.json" ".mcp.json"
  copy ".claude/agents" ".claude/agents"
fi
if [ "$NO_CURSOR" != 1 ]; then copy ".cursor/rules" ".cursor/rules"; copy ".cursor/mcp.json" ".cursor/mcp.json"; fi
if [ "$NO_OPENCODE" != 1 ]; then
  copy "opencode.json" "opencode.json"
  if [ "$NO_COMMANDS" != 1 ]; then copy ".opencode/commands" ".opencode/commands"; fi
  if [ "$NO_PERSONAS" != 1 ]; then copy ".opencode/agents" ".opencode/agents"; fi
fi
if [ "$NO_PERSONAS" != 1 ]; then copy "agents" "agents"; fi
if [ "$NO_TOOLING" != 1 ]; then copy "tooling" "tooling"; fi

echo
echo "Next steps in $TARGET:"
echo "  1. Extend AGENTS.md 'Project-Specific Guidelines' with stack/test/style rules."
echo "  2. Optional: uv tool install graphifyy && graphify install --project   # knowledge-graph onboarding"
echo "  3. Optional: npx ctx7 setup (API key) / enable 'twentyfirst' in opencode.json"
echo "  4. Optional security tooling (authorized targets only): tooling/strix.md, tooling/rea.md"
