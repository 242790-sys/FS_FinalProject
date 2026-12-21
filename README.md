# Sonder — Smart Content Publishing & Creator Platform

READ • WRITE • DISCOVER

A content publishing platform where writers draft articles with AI help, editors review and publish them, and readers find, read and discuss them.

- **Writers** draft in a focused editor, get optional AI suggestions for category, tags and related reading, and submit for review.
- **Editors** work a review queue: approve, request changes or reject, then publish.
- **Readers** browse a clean editorial feed, search and filter, comment and like.
- **Admins** manage users, roles, categories, and watch platform analytics and the activity log.

Every status change follows a server-enforced workflow: Draft → Under Review → (Changes Requested → Draft) → Approved → Published, or Rejected.

## Stack

| Layer | Technology |
|-------|------------|
| Frontend | React + TypeScript (Vite), React Router, Context API, Recharts, TipTap |
| Backend | NestJS, TypeORM, PostgreSQL, JWT + bcrypt, Multer |
| AI | Python, FastAPI, scikit-learn (TF-IDF + calibrated Logistic Regression) |
| CI | GitHub Actions (lint, unit, e2e against PostgreSQL, build, pytest) |

## Documentation

| Doc | Contents |
|-----|----------|
| [01 Product requirements](docs/01-product-requirements.md) | Roles, FR-01–FR-12 and NFR-01–NFR-10 with acceptance criteria |
| [02 Architecture](docs/02-architecture.md) | System diagram, folder structure, key flows, config, deployment |
| [03 Database](docs/03-database.md) | ER diagram, tables, constraints, indexes, transactions, seeds |
| [04 API](docs/04-api.md) | REST endpoints with roles, error format, AI service contract |
| [05 Editorial workflow](docs/05-editorial-workflow.md) | State machine, transition table, rules that must be tested |
| [06 AI component](docs/06-ai-component.md) | Model, dataset, tags, related articles, evaluation plan |
| [07 UI specification](docs/07-ui-spec.md) | Brand, tokens, app shell, screens per role, components, accessibility |
| [08 Security & quality](docs/08-security-and-quality.md) | Auth, validation, uploads, reliability, testing, checklists |
| [09 Roadmap](docs/09-roadmap.md) | Milestones, traceability matrix, demo script |
| [10 Deployment](docs/10-deployment.md) | Free hosting on Vercel, Render and Supabase |
| [DESIGN.md](DESIGN.md) | Visual design system |
| [backend/SECURITY-CHECKLIST.md](backend/SECURITY-CHECKLIST.md) | Security checklist with evidence |
| [frontend/UI-CHECKLIST.md](frontend/UI-CHECKLIST.md) | UI, responsive and accessibility checklist |
| [ai-service/reports/evaluation.md](ai-service/reports/evaluation.md) | AI model evaluation on the BBC News dataset |
| [docs/postman](docs/postman) | Postman collection and environment |

## Getting started

Requirements: Node.js 24, PostgreSQL 16+ (with the `citext` extension), Python 3.15.

### 1. Database

Create the `sonder` role and the `sonder` + `sonder_test` databases (prompts for the `postgres` superuser password):

```powershell
copy backend\.env.example backend\.env   # then edit the values
powershell -ExecutionPolicy Bypass -File scripts/setup-local-db.ps1
```

### 2. Backend (NestJS, port 3000)

```powershell
cd backend
npm install
npm run migration:run
npm run seed          # demo users, stories, comments, views (dev only)
npm run start:dev
```

### 3. AI service (FastAPI, port 8000)

```powershell
cd ai-service
py -3.15 -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt   # service + training/evaluation/tests
copy .env.example .env                                         # set AI_SERVICE_TOKEN to the backend value
.venv\Scripts\python training\download_data.py --accept-licence   # BBC News dataset (research use only)
.venv\Scripts\python training\train.py
.venv\Scripts\python training\evaluate.py
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Optional: for article summaries in the review workspace, put a free Groq key in `GROQ_API_KEY` in `ai-service/.env`, restart the service and test it with `.venv\Scripts\python check_groq.py`. Without a key only that helper is off ([docs/06 §10](docs/06-ai-component.md#10-optional-article-summary-for-editors)).

Without the dataset, `train.py` falls back to the small sample corpus in `ai-service/data/sample/`.

### 4. Frontend (React + Vite, port 5173)

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` to the backend.

## Tests

```powershell
cd backend;    npm run lint; npm test; npm run test:e2e
cd frontend;   npm run lint; npm test; npm run build
cd ai-service; .venv\Scripts\python -m pytest
```

The same checks run on every push and pull request in GitHub Actions (`.github/workflows/ci.yml`).

## Backups

```powershell
powershell -ExecutionPolicy Bypass -File scripts/backup-db.ps1
powershell -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -File backups\<file>.dump
```
