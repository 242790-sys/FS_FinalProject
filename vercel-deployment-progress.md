# Vercel deployment progress

Branch `feat/vercel-hosting` (from main 832a831). Not pushed, not merged, nothing deployed.
Your files `ai-service/models/metadata.json` and `ai-service/reports/evaluation.md` stay modified and unstaged.

## Stage 1: sonder-ai (done)
Commits: 18e3592, 1ec3852, feeeea2.
- AI pytest: 93 passed.
- A clean runtime-only install (~280 MB) answered as expected: /health ok, /docs 404, 401 without the token, classify ok with the token.
- Only the sample-trained model (`ai-service/models-sample/`) is committed. `models/` and `data/` are excluded by `.vercelignore` and `vercel.json`.

## Stage 2: sonder-api (done)
Commits: 0b8b0fb (waitUntil from @vercel/functions 4.0.6), 90f5ad0 (DATABASE_POOL_MAX).
- Lock-file backup (byte-for-byte, sha256 2e358d3e…): `C:\Users\Haris Mobeen\Documents\sonder-backups\backend-package-lock.original.json`. Kept until you approve its removal.
- The lock file changes only by the dependency tree of @vercel/functions: @vercel/oidc, @vercel/cli-config, @vercel/cli-exec, xdg-app-paths, xdg-portable, os-paths and zod 4.6.7. execa and 9 of its dependencies lose `dev: true`.
- Checks:
  - unit tests 343/343
  - e2e 376/376
  - `tsc --noEmit` passes
  - ESLint passes
  - the build passes

## Stage 3: web app and docs (done, except the API address)
Commits: 50345c1 (4 MB cover limit), a7efe06 (secrets script), efbd73f (docs).
- Frontend checks:
  - vitest 369/369 (with `--maxWorkers=2`; a default parallel run had 2 timing-related timeouts that pass on re-run and are unrelated to this change)
  - tsc passes
  - ESLint passes
  - the build passes
- Docs: `docs/10-deployment.md` §7 (three projects, environment variables, transaction pooler, sample model, limits, checks, deploys and rollback); `docs/02`, `docs/04`, `docs/08` and `frontend/README.md` now give the new limit.
- `scripts/new-vercel-secrets.ps1` creates AI_SERVICE_TOKEN, JWT_ACCESS_SECRET and JWT_REFRESH_SECRET and copies each to the clipboard. It never prints or saves them.

## Decisions needing your approval
1. **`UPLOAD_MAX_BYTES=4194304` instead of `4000000`.** The server measures and reports megabytes in binary units (1 MB = 1,048,576 bytes), and the web app's limit is exactly 4 MB in those units. With 4000000, a 3.9 MB file would pass the browser check and then be refused with "The limit is 3.8 MB". 4194304 plus the multipart overhead still fits under Vercel's 4.5 MB limit.
2. Push `feat/vercel-hosting`.
3. Authorise Vercel on GitHub, then deploy sonder-ai, sonder-api and sonder in that order.

## To verify during deployment
- Whether Vercel's Python runtime runs the FastAPI lifespan. If it doesn't, the model must load lazily; that is a code change, reported before it is made.
- The TRUST_PROXY value through the cross-project rewrite (start at 1).
- The transaction pooler (6543) with the CA certificate.
- `frontend/vercel.json` `/api` destination: set it to the real sonder-api address once that project exists, then commit (this needs push approval).

## Env for Vercel
See `docs/10-deployment.md` §7.1–7.3. Values marked Sensitive are entered by you directly in Vercel. sonder has no environment variables.
