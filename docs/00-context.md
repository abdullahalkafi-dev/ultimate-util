# Current context

_Last updated: 2026-12-07_

## Status
Ready for VPS deployment (`https://ultimate-util.joura.info`). Specs, design, backend (MongoDB + Fastify + Google OAuth), frontend and all 33 tools are built, committed and pushed. Per-account item-count quotas were removed (keeping single-document byte limits), open owner questions in `features/_shared/open-questions.md` are resolved, and the remaining Audit-2 minor tool bugs (`@id` XML conversion, Tailwind v4 `--color-` prefixing, palette import deduplication) are fixed.

**Latest reports:** [deploy-vps.md](deploy-vps.md) · [handoff/2026-11-26-audit-2.md](handoff/2026-11-26-audit-2.md).

## Next steps
1. Deploy Docker Compose stack on the owner's VPS behind HTTPS reverse proxy and test real Google Sign-In (`AUTH_MODE=google`) on `https://ultimate-util.joura.info`.
2. Publish the Google OAuth consent screen under Audience when ready for users beyond listed test users.
3. Optional cross-browser verification on Firefox, Safari and real phones (items noted in Audit 2).

## Key facts
- Monorepo: `frontend/` (Next.js 16, Redux Toolkit + RTK Query), `backend/` (Fastify + Mongoose), `shared/` (zod schemas). pnpm 12, Docker Compose with local MongoDB.
- Production builds use webpack (`next build --webpack`); Turbopack hangs on this codebase.
- Mock login for local testing; real Google login is written but untested (no credentials yet).
- No GitHub CI/CD for now. Commits are authored as the owner with no AI attribution.
- Removed from scope: URL shortener, uptime/SSL monitor, currency rates.
