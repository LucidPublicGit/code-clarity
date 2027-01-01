# Security Policy

## Local-First Security Model

Code Clarity is designed as a **local-first** briefing studio and CLI tool. By default, the local tools server binds exclusively to `127.0.0.1:4318`.

Key built-in safeguards:

- **DNS Rebinding & CSRF Protection:** All `/api/*` endpoints enforce strict `Host`, `Origin`, and `Sec-Fetch-Site` validation, require `Content-Type: application/json` on mutating requests, and send `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`.
- **SSRF & Redirect Defense:** External AI provider and GitHub PR fetches block private/link-local/CGNAT/metadata IPv4 & IPv6 addresses, pin resolved DNS addresses on outbound sockets, disable arbitrary redirects, and strip `Authorization` / `Cookie` headers on cross-origin allowlisted GitHub redirects. For self-hosted enterprise gateways inside a private VPC/VPN, operators can explicitly opt in with `CLARITY_ALLOW_PRIVATE_GATEWAY=true` scoped strictly to `TRUEFOUNDRY_BASE_URL` or `CLARITY_ALLOWED_GATEWAY_ORIGINS` (cloud metadata `169.254.169.254`, link-local, and unconfigured hosts remain strictly blocked).
- **No Shell Injection:** All Git, Perforce, GitHub CLI, and local AI CLI invocations use `execFile`/`spawn` with `shell: false`, strict ref/option validation, and read-only execution modes (`--permission-mode plan`, `--sandbox read-only`, `--approval-mode plan`).
- **Filesystem Isolation:** Bundle storage, static asset serving, and working directory validation reject traversal, escaping symlinks, and restricted system/credential directories (`~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/.config/gh`, etc.). Set `CLARITY_ALLOWED_ROOTS` to further confine VCS/CLI working directories to specific repository roots.
- **XSS-Safe Rendering & Export:** Markdown renders through a pure-React parser (`src/lib/markdown.tsx`), Mermaid SVGs and embedded CSS are sanitized via DOMParser/CSS allowlists (`shared/mermaidSanitizer.ts`, `shared/mermaidCssSanitizer.ts`), and standalone `.clarity.html` exports escape embedded JSON safely.
- **Credential Handling:** Browser API keys stay in `sessionStorage` by default (cleared when the tab closes) unless you explicitly opt into persistent `localStorage`. Server-side `TRUEFOUNDRY_API_KEY` is only sent to trusted/configured gateway origins.

## Reporting a Vulnerability

If you discover a security vulnerability in Code Clarity, please report it privately via GitHub Security Advisories on this repository rather than opening a public issue.
