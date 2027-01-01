# Code Clarity — One-Command Setup (Windows PowerShell)
# Run from the repository root: .\scripts\setup.ps1

$ErrorActionPreference = "Stop"
$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  Code Clarity — Guided Setup (Windows)" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host ""

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host "Node.js (>= 20) is required but was not found on PATH." -ForegroundColor Red
  Write-Host "Install via winget: winget install OpenJS.NodeJS.LTS" -ForegroundColor Yellow
  Write-Host "Or download from:   https://nodejs.org/" -ForegroundColor Yellow
  exit 1
}

$nodeMajor = [int]((node -p "process.versions.node.split('.')[0]").Trim())
if ($nodeMajor -lt 20) {
  Write-Host "Node.js v20+ is required (found $(node -v)). Please upgrade Node.js." -ForegroundColor Red
  exit 1
}
Write-Host "OK: Node.js $(node -v)" -ForegroundColor Green

Set-Location $ProjectDir
Write-Host ""
Write-Host "Installing npm dependencies..." -ForegroundColor Cyan
npm install

Write-Host ""
Write-Host "Optional: Subscription OAuth CLIs (skip any you don't use; TrueFoundry / Direct API / Ollama need zero CLIs)" -ForegroundColor Gray

if ((Read-Host "Install Google Gemini CLI (Google OAuth)? [y/N]") -match '^[Yy]') {
  npm install -g @google/gemini-cli
}
if ((Read-Host "Install OpenAI Codex CLI (ChatGPT/OpenAI OAuth)? [y/N]") -match '^[Yy]') {
  npm install -g @openai/codex
}
if ((Read-Host "Install Claude Code CLI (Anthropic subscription)? [y/N]") -match '^[Yy]') {
  npm install -g @anthropic-ai/claude-code
}

$makeLauncher = Read-Host "Create Desktop launcher ('Start Code Clarity.bat')? [Y/n]"
if ($makeLauncher -notmatch '^[Nn]') {
  $desktop = [Environment]::GetFolderPath("Desktop")
  $launcherPath = Join-Path $desktop "Start Code Clarity.bat"
  $batContent = @"
@echo off
title Code Clarity Server (Close window to stop)
cd /d "$ProjectDir"
echo ==================================================
echo   Code Clarity - http://localhost:5178
echo   Close this window or press Ctrl+C to stop.
echo ==================================================
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "`$u='http://localhost:5178'; for(`$i=0; `$i -lt 60; `$i++){ try { Invoke-WebRequest -Uri `$u -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process `$u; break } catch { Start-Sleep -Milliseconds 500 } }"
npm run dev
"@
  Set-Content -Path $launcherPath -Value $batContent -Encoding ASCII
  Write-Host "Created Desktop launcher: $launcherPath" -ForegroundColor Green
}

$installSkill = Read-Host "Install 'code-clarity-brief' skill globally for Antigravity & Claude Code? [Y/n]"
if ($installSkill -notmatch '^[Nn]') {
  $srcSkill = Join-Path $ProjectDir ".agents\skills\code-clarity-brief\SKILL.md"
  foreach ($dest in @(
    (Join-Path $HOME ".gemini\antigravity\skills\code-clarity-brief"),
    (Join-Path $HOME ".claude\skills\code-clarity-brief")
  )) {
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -Force $srcSkill (Join-Path $dest "SKILL.md")
  }
  Write-Host "Installed global skill for Antigravity & Claude Code." -ForegroundColor Green
}

Write-Host ""
npm run doctor
