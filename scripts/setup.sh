#!/usr/bin/env bash
set -euo pipefail

# Code Clarity — One-Command Setup (macOS / Linux)
# Installs npm dependencies, verifies Node >= 20, optionally installs AI CLIs,
# Desktop launcher, and global coding-agent skills.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "=================================================="
echo "  Code Clarity — Guided Setup (macOS / Linux)"
echo "=================================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "✗ Node.js (>= 20) is required but was not found on PATH."
  if command -v brew >/dev/null 2>&1; then
    echo "  Install via Homebrew: brew install node"
  else
    echo "  Download Node.js LTS: https://nodejs.org/"
  fi
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "✗ Node.js v20+ is required (found v$(node -v)). Please upgrade Node.js."
  exit 1
fi
echo "✓ Node.js $(node -v)"

cd "$PROJECT_DIR"
echo ""
echo "→ Installing dependencies..."
npm install

echo ""
echo "Optional: Subscription OAuth CLIs (skip any you don't use; Direct API / TrueFoundry / Ollama need zero CLIs)"

read -r -p "Install Google Gemini CLI (Google subscription OAuth)? [y/N] " INSTALL_GEMINI
if [[ "${INSTALL_GEMINI:-}" =~ ^[Yy]$ ]]; then
  npm install -g @google/gemini-cli
fi

read -r -p "Install OpenAI Codex CLI (ChatGPT/OpenAI OAuth)? [y/N] " INSTALL_CODEX
if [[ "${INSTALL_CODEX:-}" =~ ^[Yy]$ ]]; then
  npm install -g @openai/codex
fi

read -r -p "Install Claude Code CLI (Anthropic subscription)? [y/N] " INSTALL_CLAUDE
if [[ "${INSTALL_CLAUDE:-}" =~ ^[Yy]$ ]]; then
  npm install -g @anthropic-ai/claude-code
fi

if [[ "$(uname -s)" == "Darwin" ]]; then
  read -r -p "Create Desktop launcher ('Start Code Clarity.command')? [Y/n] " MAKE_LAUNCHER
  if [[ ! "${MAKE_LAUNCHER:-Y}" =~ ^[Nn]$ ]]; then
    LAUNCHER="$HOME/Desktop/Start Code Clarity.command"
    printf -v ESCAPED_PROJECT_DIR '%q' "$PROJECT_DIR"
    {
      cat <<'EOF'
#!/usr/bin/env zsh
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
EOF
      printf 'cd %s || exit 1\n' "$ESCAPED_PROJECT_DIR"
      cat <<'EOF'
URL="http://localhost:5178"
clear
echo "Code Clarity running at $URL — close this window or press Ctrl+C to stop."
( for _ in {1..30}; do curl -sSf "$URL" >/dev/null 2>&1 && open "$URL" && break; sleep 0.5; done ) &
OPEN_PID=$!
trap 'kill "$OPEN_PID" 2>/dev/null || true; kill 0 2>/dev/null || true' INT TERM HUP
npm run dev
EOF
    } > "$LAUNCHER"
    chmod +x "$LAUNCHER"
    echo "✓ Created Desktop launcher: $LAUNCHER"
  fi
fi

read -r -p "Install 'code-clarity-brief' skill globally for Antigravity & Claude Code? [Y/n] " INSTALL_SKILL
if [[ ! "${INSTALL_SKILL:-Y}" =~ ^[Nn]$ ]]; then
  mkdir -p "$HOME/.gemini/antigravity/skills/code-clarity-brief"
  cp "$PROJECT_DIR/.agents/skills/code-clarity-brief/SKILL.md" "$HOME/.gemini/antigravity/skills/code-clarity-brief/SKILL.md"
  mkdir -p "$HOME/.claude/skills/code-clarity-brief"
  cp "$PROJECT_DIR/.agents/skills/code-clarity-brief/SKILL.md" "$HOME/.claude/skills/code-clarity-brief/SKILL.md"
  echo "✓ Installed global skill for Antigravity & Claude Code"
fi

echo ""
npm run doctor
