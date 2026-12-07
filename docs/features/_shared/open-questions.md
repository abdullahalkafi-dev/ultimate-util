# Open questions: owner decisions needed before coding

_Created: 2026-11-19. Resolved: 2026-12-07._

**All items below are resolved** (recorded in `docs/02-decisions.md`): the codebase ships with MongoDB on the owner's VPS (`https://ultimate-util.joura.info`), Google-only redirect login, zero per-account item-count quotas (keeping only single-document byte limits), private attachment headers, and the recommended library/product defaults below.

Priority hint: the first group (backend) and the licenses group block the most work.

## 1. Backend and accounts
- [x] **Backend provider and region** (P-005, F-028 to F-033). Resolved: self-hosted Fastify + MongoDB in Docker on owner VPS (replaces initial Supabase idea).
- [x] **Token and session model** (P-005). Resolved: HttpOnly HS256 JWT `uu_session` cookie (30 days) over HTTPS on owner domain.
- [x] **Popup vs redirect login** (P-005). Resolved: redirect only (PKCE flow at `/api/v1/auth/google`), avoiding COOP popup issues.
- [x] **Free-tier limits and quotas for cloud tools** (P-005, cloud-conventions). Resolved (2026-12-07): item-count quotas removed; technical per-item byte limits only.
- [x] **Other sign-in methods later** (P-005). Resolved: Google only.
- [x] **Realtime, file storage and abuse scanning for clipboard drop** (F-032): Resolved: MongoDB-backed private drops, forced download/nosniff headers, executable filename guard, 30-day max expiry, optional E2E encryption.
- [x] **Sync per-tool settings across devices?** (P-005, P-001). Resolved: no for v1 (theme, bookmarks, recents and usage only).
- [x] **Notifications when the tab is closed** (F-033). Resolved: in-tab alerts/sound/vibration only.

## 2. Cloud product rules
- [x] **Sign-out default: Keep or Clear** (P-003, P-005). Resolved: Keep on normal sign-in, Clear when requested.
- [x] **Do version histories count toward quota** (F-029, F-030). Resolved: 10-version cap stays within per-note ciphertext payload budget.
- [x] **Do palettes, gradients and presets share the 100-item limit; guest local cap?** (F-031). Resolved (2026-12-07): item-count caps removed.
- [x] **Guest habits kept locally?** (F-033). Resolved: timer and 90-day local history for guests; habits need sign-in.
- [x] **Device-only TOTP entries and Google-account 2FA warning** (F-028). Resolved: warning shown when issuer is Google; encrypted in vault.
- [x] **Snippet variable syntax, secrets in default export, item cap** (F-030). Resolved: `{{name}}`, `{{name|default}}`, `{{name:a,b,c}}`; no item-count cap.

## 3. Licenses and libraries
- [x] **DOCX editing engine and promise** (F-001, F-002; spike 1). Resolved: `mammoth`/`docx-preview` + TipTap + `docx`.
- [x] **AGPL engines (Ghostscript, MuPDF)** (F-004). Resolved: avoided; `pdf-lib` + `qpdf-wasm`.
- [x] **Background removal model pair and hosting** (F-009; spike 3). Resolved: offline classical cutout + optional BYO/self-hosted ONNX runtime.
- [x] **PNG lossy quantizer license** (F-006). Resolved: canvas/wasm encoders without GPL dependencies.
- [x] **Video encoding scope** (F-011; spike 4): Resolved: single-thread `@ffmpeg/core` served from `/vendor/ffmpeg`.
- [x] **APCA contrast** (F-013). Resolved: WCAG 2.x only.
- [x] **Word lists and stopword lists, attribution** (F-026, F-027). Resolved: EFF large wordlist, English stopwords.
- [x] **Library picks by spike or size check:** Resolved across tools (Canvas/custom editor, worker regex, `jsqr`/`zxing-wasm`, `culori`, `sql-formatter`, etc.).
- [x] **Tailwind version for exports** (F-013, F-014, F-016). Resolved: Tailwind v4 `@theme` and v3 config supported.

## 4. Platform and technical support
- [x] **Isolated (COOP/COEP) route for video** (F-011, P-005). Resolved: single-thread ffmpeg worker served unbundled from `/vendor/ffmpeg/worker`, no COOP/COEP headers blocking worker load.
- [x] **Self-host fonts** (P-001, F-016). Resolved: zero live Google Fonts requests; local system font previews + copyable Fontsource/Google snippets.
- [x] **Softbox details on real devices** (F-012; spike 5): Resolved: HSL + OKLCH wheel, fullscreen with pseudo-fullscreen fallback, Wake Lock.
- [x] **Advanced image editor on phones** (F-008). Resolved: responsive layout + notice.
- [x] **Autosave in the image editor** (F-008). Resolved: optional, with project save/load.
- [x] **Timezone data** (F-022, F-025): Resolved: `Intl` IANA zones with client-side hydration safety.
- [x] **Tool code structure** (all): Resolved: per-tool folder with `index.tsx`, `NOTES.md`, pure modules, and `vitest` tests.

## 5. Product scope and defaults
- [x] **Home page defaults** (P-001, P-003): Resolved: curated default bookmarks and `featuredRank: 1` via registry.
- [x] **Bookmark limits and recents** (P-003). Resolved: bookmarks bar + recents implemented.
- [x] **Mixed-tool badge** (P-004): Resolved: Local / Local, optional sync / Synced derived strictly from registry.
- [x] **Palette behavior** (P-002): Resolved: Cmd/Ctrl+K command palette does not index encrypted notes or 2FA secrets.
- [x] **Batch and format caps** (F-006, F-007): Resolved: up to 50 files per batch; HEIC decode + SVG guardrails.
- [x] **EXIF defaults** (F-010): Resolved: strips camera/GPS EXIF locally; opt-in map link only.
- [x] **PDF edge decisions** (F-003, F-004): Resolved: qpdf decrypt/encrypt + pdf-lib merge/split/recompress.
- [x] **Developer tool defaults** (F-018, F-019, F-020, F-023): Resolved: implemented and verified.
- [x] **Generator defaults** (F-026, F-027, F-014, F-017): Resolved: implemented (238 WPM, deterministic seeded faker, reserved domains, generic frames).
- [x] **Backlog candidates** (01-feature-spec idea list): Resolved: out of v1 scope.

## 6. Legal and privacy
- [x] **Privacy Policy and Terms of Service** (P-005): Resolved: owner to add before public promotion; self-hosted VPS deployment guide in `docs/deploy-vps.md`.
- [x] **Device frame artwork** (F-017): Resolved: generic SVG device frames only.
- [x] **Map provider for EXIF location** (F-010). Resolved: coordinates shown cleanly; opt-in external map link only.
- [x] **Third-party fonts CDN** (F-016): Resolved: zero live CDN requests; export-only snippet with GDPR note.
- [x] **Optional server engine for PDF to DOCX** (F-002). Resolved: client-only conversion.
- [x] **Analytics** (P-001, P-004): Resolved: no third-party analytics shipped.
- [x] **Data residency, backups and deletion promises** (P-005, cloud-conventions): Resolved: self-hosted MongoDB on owner VPS + one-click account export & delete (`/api/v1/account`).
