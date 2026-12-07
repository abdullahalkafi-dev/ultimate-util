# Changelog and command log

## 2026-11-19
- User pasted master feature spec (34 tools) and asked for suggestions; agent gave summary, DOCX feasibility, extra feature ideas.
- User command: keep project docs (AGENT.md + docs/) recording every change and command.
- User command: skip URL shortener, uptime monitor, currency rates.
- User command: clean light minimal style; card grid home with bookmarks bar from localStorage; mockup home page only, 3 variants to choose from.
- Created AGENT.md and docs/ (README, 00-context, 01-feature-spec, 02-decisions, 03-changelog, 04-ui-design).
- Built home page mockup artifact with 3 variants (A, B, C).
- User command: chose design A; colors look normal and boring, wanted more contrast.
- Built `design/home-a.html`: high-contrast variant A with 3 palette options. Updated 04-ui-design.md.
- User decision: palette = Ink + Electric Blue; design approved.
- User command: research every feature and write one spec doc per feature (use cases, edge cases, UX flow, components, outputs), extensible for future features; then audit and fix. Created `docs/features/` with README index, template, `_shared/` docs and 5 Documents specs.
- User command: use multiple agents to finish the remaining specs and for the audit. Launched 6 writing agents (media, design, developer, everyday, cloud, platform).
- Research round done (DOCX, PDF encryption, background removal licensing, ffmpeg.wasm isolation, Wake Lock/Fullscreen, PDF to DOCX limits). Findings in `features/_shared/research-notes.md`.
- Wrote 38 feature specs (33 tools + 5 platform) with 6 writing agents; audited and corrected them with 4 audit agents; final consistency pass (titles, links, guest-local rules, registry fields, shared components).
- Created `features/_shared/open-questions.md` (owner decisions needed before coding).
- Audit highlights: fixed wrong cron/EventBridge/Kubernetes rules, JWT/WebCrypto facts, F-007 vs F-011 GIF ownership, EXIF orientation contradiction, softbox range mismatch between F-012 and F-031, guest-local data rules, command palette never indexes encrypted notes/2FA by default.
- Build progress: backend, frontend foundation, Docker and Word Counter pushed. Agent-built tools stopped by a usage limit; state recorded in docs/handoff/2026-11-19-status-and-next-steps.md.
- Audit 1: all 33 tools have a screen and are registered live. Fixed lint (vendor files ignored, about 30 real errors), committed each tool separately. Details in docs/handoff/2026-11-19-audit-1.md.

## 2026-11-26
- Audit 2: production build fixed (webpack build, CSS and node-module fixes), Docker stack builds and runs, all 33 tools tested end to end in a real browser, 12 bugs fixed. Details in docs/handoff/2026-11-26-audit-2.md.

## 2026-12-07
- Removed per-account item-count quotas across backend routes (`snippets`, `totp`, `notes`, `palettes`, `habits`, `clipboard`) and matching frontend guards while preserving safe single-document byte limits (10 MB clipboard file, 50 KB note, 100 KB snippet).
- Fixed the 3 remaining Audit-2 tool bugs with unit tests: JSON->XML tag sanitization (`@id`, leading digits), Tailwind v4 palette `--color-` prefix deduplication, and Saved Palettes import deduplication.
- Closed all items in `docs/features/_shared/open-questions.md`, updated `docs/features/README.md` statuses to `shipped`, recorded owner deployment/auth decisions in `docs/02-decisions.md`, and added `docs/deploy-vps.md` for `ultimate-util.joura.info`.
- Updated `/privacy` and `/terms` copy for production, hardened `docker-compose.yml` (loopback port defaults + `restart: unless-stopped`), and deployed live on `https://ultimate-util.joura.info`.
- Upgraded `F-011` into a unified GPU/CPU Video Editor, Trimmer & GIF Maker (`mediabunny` WebCodecs + `ffmpeg.wasm` fallback) with Eco/Balanced/Turbo performance modes, RAM/ETA estimates, multi-segment cuts, freeform interactive drag/edge-strip crop (`Cut bottom/top/left/right`) + aspect presets, color themes, and meme/tutorial overlays; upgraded `F-008` Image Editor with Meme & GIF mode (`gifenc`, Impact outlined captions, header bars, color themes).
