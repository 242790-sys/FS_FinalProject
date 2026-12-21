# Vercel deployment progress

Branch `feat/vercel-hosting` (from main 832a831). Not pushed, not merged, nothing deployed.

## Stage 1 — sonder-ai: done
Commits: 18e3592, 1ec3852, feeeea2. AI pytest: 93 passed. Clean runtime-only install (~280 MB): /health ok, /docs 404, 401 without token, classify ok with token. Only the sample-trained model (`ai-service/models-sample/`) is committed; `models/` and `data/` are excluded by `.vercelignore` and `vercel.json`.

## Stage 2 — sonder-api: code done, e2e not yet run
Commits: 0b8b0fb (waitUntil via @vercel/functions 4.0.6), 90f5ad0 (DATABASE_POOL_MAX).
- Lock-file backup (byte-for-byte, sha256 2e358d3e…): `C:\Users\Haris Mobeen\Documents\sonder-backups\backend-package-lock.original.json`. Keep until the user approves removal.
- The lock file changes only by @vercel/functions' dependency tree: @vercel/oidc, @vercel/cli-config, @vercel/cli-exec, xdg-app-paths, xdg-portable, os-paths, zod 4.6.7. execa and 9 of its dependencies lose `dev: true`.
- Checks: unit tests 343/343 passed; `tsc --noEmit` ok; lint ok; build ok (compiled to the scratchpad so the running dev server's dist/ is untouched).
- Not run yet: `npm run test:e2e` (needs the local test database).

## Next actions
1. Run backend e2e tests.
2. Stage 3: frontend 4 MB cover limit (`frontend/src/lib/articles.ts`, `ArticleEditorPage.tsx` lines 406 and 883, tests), docs (`docs/10` §7.2–7.3, `docs/02` env, mentions of 5 MB), and a local script that generates secrets without printing them.
3. `frontend/vercel.json` API URL: only after the sonder-api project exists (don't guess it).
4. Needs user approval: push the branch; Vercel GitHub authorization; deploys.

## Env for Vercel (values entered by the user, marked Sensitive)
- sonder-ai: AI_SERVICE_TOKEN, GROQ_API_KEY (optional). Plain: AI_ENV=production, MODEL_DIR=models-sample.
- sonder-api: DATABASE_URL (transaction pooler :6543), DATABASE_CA_CERT, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, SUPABASE_URL, SUPABASE_SECRET_KEY, AI_SERVICE_TOKEN. Plain: NODE_ENV=production, DATABASE_POOL_MAX=3, CORS_ORIGIN, TRUST_PROXY (to test), UPLOAD_STORAGE=supabase, SUPABASE_BUCKET=uploads, AI_SERVICE_URL, AI_LOW_CONFIDENCE=0.7, AI_TIMEOUT_MS=10000, AI_REINDEX_ON_START=false, UPLOAD_MAX_BYTES=4000000.
- sonder: none.
