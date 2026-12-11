# CloudSweep

A MERN dashboard for tracking cloud resource **records** and their **estimated monthly costs** — with expiry alerts, cost recommendations, budget monitoring, activity history, and safe CSV exports.

> **Scope, stated plainly:** CloudSweep manages records you enter (name, owner, environment, estimated monthly cost in USD, optional expiry date) in MongoDB. It does **not** call AWS, Azure, or GCP APIs, and it does not create, modify, deploy, or delete real cloud infrastructure. Costs are user-entered monthly estimates, not billed amounts from a provider.

![Version](https://img.shields.io/badge/version-1.0.0-blue) ![License](https://img.shields.io/badge/license-ISC-lightgrey) ![Node](https://img.shields.io/badge/Node-tested%20v26.15.0-brightgreen)

![CloudSweep dashboard overview](docs/screenshots/dashboard-overview.png)

*The overview brings resource status, expiry alerts, estimated spend, and owner costs together in one dashboard.*

## Table of Contents

- [Problem Statement](#problem-statement)
- [Key Features & Unique Selling Points](#key-features--unique-selling-points)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Installation & Local Setup](#installation--local-setup)
- [Environment Variables](#environment-variables)
- [API Endpoints](#api-endpoints)
- [Production Resource Deletion Safeguards](#production-resource-deletion-safeguards)
- [Smart Cost Recommendations & Budget Logic](#smart-cost-recommendations--budget-logic)
- [CSV Export Safety](#csv-export-safety)
- [Testing](#testing)
- [Screenshots](#screenshots)
- [Demo Video](#demo-video)
- [AI-Assisted Development & CodeZero Experience](#ai-assisted-development--codezero-experience)
- [Known Limitations & Future Improvements](#known-limitations--future-improvements)

## Problem Statement

Small teams and solo developers increasingly rent cloud resources across dev, staging, and production — then track them in spreadsheets, chat threads, and memory. The typical failure modes are mundane but expensive:

- **Forgotten resources keep costing money.** A staging database or test VM created for a sprint is never switched off; the monthly bill quietly includes it forever.
- **No single view of estimated spend.** Nobody can answer “what do we *think* this estate costs per month, who owns what, and how much is already expired?” without manual spreadsheet work.
- **Expiry surprises.** Resources with a planned end date lapse unnoticed — or, worse, someone deletes the wrong production record while cleaning up.
- **No change history.** When a cost jumps or a record disappears, there is no reliable record of what changed, from what, to what.
- **Unsafe exports.** Cost data exported to spreadsheets can smuggle formulas (`=`, `+`, `-`, `@`) that execute when a colleague opens the file.

CloudSweep addresses these as a focused records-and-insight tool: a single MongoDB-backed inventory with UTC expiry classification, per-owner cost breakdown, rule-based cleanup/optimisation recommendations, a persisted monthly budget with utilisation warnings, an append-only activity history with before/after snapshots, record-level production safeguards, and spreadsheet-safe CSV exports — all in one dark dashboard that refreshes itself every minute.

## Key Features & Unique Selling Points

- **Real inventory, no mock data.** Every number on the dashboard comes from MongoDB via the REST API. There is no seed/demo dataset in the application code.
- **UTC expiry engine.** Expiry is computed per response (never stored): whole UTC days remaining → `expired` (< 0), `expiring-soon` (0–7 days inclusive), or `active` (8+ days, or no expiry date). A notification bell surfaces expiring-soon and expired resources with quick navigation.
- **Cost-by-owner breakdown.** Active vs expired vs total estimated cost per owner (prototype-safe aggregation — owners named `__proto__` or `constructor` aggregate correctly instead of corrupting objects).
- **Smart Cost Recommendations.** One prioritised recommendation per resource by transparent precedence rules (see [logic](#smart-cost-recommendations--budget-logic)): expired non-production cleanup savings, expired-production manual review at $0, high-cost and watchlist reviews. Production resources **never** contribute to potential savings, and savings are never double-counted.
- **Monthly Budget Monitoring.** A single persisted monthly budget (MongoDB singleton) with current estimated spend, remaining/over amount, utilisation percentage, and `under-budget` / `warning` (≥80%) / `exceeded` (≥100%) states — including an honest “not configured” state instead of misleading zeroes.
- **Persistent Activity Logs.** Successful creates, updates, and deletions are recorded with resource name, action, environment, timestamp, and full before/after snapshots (allow-listed fields only). History survives deletion of the resource itself. If logging ever fails, the operation still succeeds, the API flags `activityRecorded: false`, and the dashboard shows a visible warning.
- **Six CSV exports from live data.** Resources (all / filtered), expired only, expiring-soon only, owner cost summary, and recommendations — generated in the browser from already-loaded API data with formula-injection neutralisation, proper quoting, CRLF line endings, and a UTF-8 BOM.
- **Production safeguards by design.** Atomic conditional deletes, a production-environment downgrade block, conditional updates with conflict detection, and strict no-coercion validation (see [safeguards](#production-resource-deletion-safeguards)). These are record-level safeguards inside this application — there is no authentication, so they protect against accidents and races, not against a malicious authenticated user (there are none).
- **Connection-aware dashboard.** Loading, disconnected, and last-known-data states instead of blank screens; background refresh every 60 seconds; per-panel error handling so one failing endpoint never blanks the whole page.
- **Credential-safe logging.** Server errors are logged through a redactor that scrubs MongoDB URIs and sensitive keys; API clients only ever receive generic messages.

**Why it stands out:** most portfolio cloud dashboards either call real providers (needs accounts/keys) or render static mock data. CloudSweep takes the honest middle path — a CRUD + insight service over *records*, with careful record-level safety engineering (atomicity, race handling, injection-safe exports, redacted logs) that is usually skipped, and a test suite that proves the rules instead of asserting adjectives.

## Technology Stack

| Layer | Technology | Version (as declared) | Role |
|---|---|---|---|
| Runtime | Node.js | **Node.js 24 LTS recommended; developed and tested on v26.15.0** | Server + test runner |
| Backend | Express | `^5.3.0` | HTTP API, routing, JSON |
| Backend | Mongoose | `^9.13.4` | MongoDB models & queries |
| Backend | cors | `^2.8.6` | Cross-origin requests from the dev frontend |
| Backend | dotenv | `^18.0.10` | Loads `.env` (working-directory relative; see Setup) |
| Frontend | React + React DOM | `^19.3.1` | Dashboard UI (single-page, hook-based) |
| Frontend | Vite | `^8.4.0` | Dev server & production build |
| Frontend | `@vitejs/plugin-react` | `^6.3.0` | React Fast Refresh / JSX transform |
| Tooling | ESLint | `^10.15.0` (+ react-hooks, react-refresh) | Linting (flat config) |
| Testing | Node built-in test runner (`node --test`) | bundled with Node | 172 automated tests, zero extra test dependencies |

> **Node version note:** the locked dependencies are compatible with Node.js 24: Vite and `@vitejs/plugin-react` require `^20.19.0 || >=22.12.0`, while ESLint's stricter range is `^20.19.0 || ^22.13.0 || >=24`. Node.js **24 LTS is recommended**. Development and testing were performed using **Node.js v26.15.0** (npm 11.21.3).

Database: **MongoDB** (local instance or Atlas cluster) with three collections — `resources`, `budgets`, `activities`. No other runtime services are required.

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser — React SPA (Vite)"]
        UI["Dashboard UI<br/>App.jsx panels, bell, charts"]
        CSV["CSV builder<br/>csvExport.js (BOM + Blob download)"]
        UI --> CSV
    end

    subgraph Backend["Backend — Express 5 (port 5000)"]
        APP["index.js<br/>CORS · JSON · simple query parser<br/>/api/health · notFound · errorHandler"]
        R1["Resource routes<br/>/resources · /expired-resources<br/>/costs/grouped-by-owner · /costs/recommendations"]
        R2["Budget routes<br/>/budget"]
        R3["Activity routes<br/>/activities"]
        MW["Validation middleware<br/>validateResource · validateBudget<br/>validateActivityQuery · productionDeleteConfirmation"]
        C["Controllers<br/>resource · budget · activity"]
        U["Utilities<br/>expiry (UTC) · recommendations<br/>budgetStatus · activity snapshots<br/>csv (canonical mirror) · logger (redacting)"]
        APP --> R1 & R2 & R3
        R1 & R2 & R3 --> MW --> C --> U
    end

    subgraph Data["MongoDB"]
        COL[("collections<br/>resources · budgets · activities")]
    end

    M["Mongoose models<br/>Resource · Budget · Activity"]
    U --> M --> COL
    C --> M
    UI -- "fetch JSON<br/>http://localhost:5000/api" --> APP
```

Key architectural points:

- The frontend calls the backend at the hardcoded absolute URL `http://localhost:5000/api` (no Vite proxy, no frontend env variable). Backend CORS is open for local development.
- The backend must connect to MongoDB **before** it starts listening; without `MONGODB_URI` it exits immediately, and an unreachable database fails fast (~5s) instead of hanging.
- CSV files are built **in the browser** from API data the dashboard has already loaded. `backend/src/utils/csv.js` contains the same canonical rules as a tested mirror — it is not a download endpoint.
- Expiry status is computed at read time by a shared UTC utility; it is never persisted, so statuses can never go stale in storage.
- Activity records are written **after** a successful mutation, in a separate collection, so history outlives the resource documents.

## Project Structure

```
CloudSweep/
├── README.md                  ← you are here
├── docs/                      ← currently empty (screenshot/video placeholders point here)
├── backend/
│   ├── .env.example           ← safe placeholder config (copy to .env; never commit .env)
│   ├── index.js               ← Express app: Mongo connect, routers, /api/health, error handling
│   ├── package.json           ← deps: express, mongoose, cors, dotenv · script: test
│   └── src/
│       ├── config/
│       │   └── env.js         ← PORT (default 5000), MONGODB_URI (required)
│       ├── models/
│       │   ├── Resource.js    ← name, owner, environment, cost, expiryDate
│       │   ├── Budget.js      ← singleton monthly budget (key: "monthly")
│       │   └── Activity.js    ← action, resourceId/Name, environment, before/after snapshots
│       ├── routes/
│       │   ├── resourceRoutes.js   ← 8 resource/cost routes
│       │   ├── budgetRoutes.js     ← GET/PUT /api/budget
│       │   └── activityRoutes.js   ← GET /api/activities
│       ├── controllers/
│       │   ├── resourceController.js (+ .test.js)  ← CRUD, expiry, grouped costs, recommendations
│       │   ├── budgetController.js   (+ .test.js)
│       │   └── activityController.js (+ .test.js)
│       ├── middleware/
│       │   ├── validateResource.js (+ .test.js)    ← strict no-coercion validation
│       │   ├── validateBudget.js     (+ .test.js)
│       │   ├── validateActivityQuery.js
│       │   ├── productionDeleteConfirmation.js     ← prod-delete pre-flight (fast path)
│       │   └── errorHandler.js                     ← { error } shape, 404/500 handlers
│       └── utils/
│           ├── expiry.js (+ .test.js)              ← UTC days-remaining engine
│           ├── recommendations.js (+ .test.js)     ← $250/$100 rules, savings summary
│           ├── budgetStatus.js (+ .test.js)        ← under/warning/exceeded mapping
│           ├── activity.js (+ .test.js)            ← allow-listed snapshots, recording
│           ├── csv.js (+ .test.js)                 ← canonical CSV rules (tested mirror)
│           └── logger.js (+ .test.js)              ← credential-redacting error logger
└── frontend/
    ├── package.json           ← deps: react, react-dom · scripts: dev, build, lint, test
    ├── vite.config.js         ← React plugin only (dev-server defaults otherwise)
    ├── eslint.config.js       ← flat ESLint config (react-hooks + react-refresh)
    ├── README.md              ← pointer stub to this file
    └── src/
        ├── main.jsx           ← React root, StrictMode
        ├── App.jsx            ← entire dashboard: panels, bell, modals, API loading
        ├── App.css            ← dark dashboard styling (existing design system)
        ├── index.css          ← base styles
        └── utils/
            ├── csvExport.js        ← browser CSV builder + Blob download
            └── csvExport.test.js   ← direct tests of the actual frontend utility
```

Tests are colocated with the code they cover (`*.test.js` next to each module) and run with Node’s built-in test runner — no test framework dependency.

## Installation & Local Setup

**Prerequisites**

- Node.js **24 LTS** is recommended based on dependency compatibility; development and testing were performed using **Node.js v26.15.0** (see the version note under [Technology Stack](#technology-stack)). npm is also required.
- A MongoDB instance: either a local `mongod` or a free Atlas cluster. You need its connection string for `MONGODB_URI`.

**Steps**

```bash
# 1. Clone and install (Windows PowerShell/cmd spellings shown; POSIX shells: drop ".cmd")
git clone <your-fork-url> cloudsweep
cd cloudsweep
npm.cmd --prefix backend install
npm.cmd --prefix frontend install

# 2. Create backend/.env with your real values (never commit this file).
#    Copy the template backend/.env.example and fill in your own values.
#
#    IMPORTANT — working directory: dotenv loads ".env" relative to the
#    process working directory (backend/src/config/env.js calls
#    dotenv.config() with no explicit path). Start the backend from the
#    backend directory, so place the file at backend/.env:
#      PowerShell: Copy-Item backend/.env.example backend/.env   (then edit it)
#      bash:       cp backend/.env.example backend/.env          (then edit it)
#
# 3. Start the backend (terminal 1) — there is no "start" script:
cd backend
node index.js
#    → "MongoDB connected" / "Server running on port 5000"

# 4. In a second terminal, from the repository root, start the frontend
npm.cmd --prefix frontend run dev
#    → Vite prints a local URL (default http://localhost:5173)

# 5. Verify the API
curl http://localhost:5000/api/health
#    → {"status":"ok","timestamp":"..."}
```

Then open the Vite URL in your browser. The dashboard loads real data from MongoDB; with an empty database it starts empty — add a resource via **Add Resource** to see expiry status, cost totals, recommendations, and activity entries appear.

> The frontend expects the backend at `http://localhost:5000/api`. If you change `PORT`, update `API_URL` in `frontend/src/App.jsx` to match.

## Environment Variables

Configuration is read in `backend/src/config/env.js` via dotenv. **Only placeholders are shown here — never commit a real `.env` file** (`.gitignore` already ignores `.env`/`.env.*` except the placeholder template `backend/.env.example`).

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `5000` | Port the Express server listens on. |
| `MONGODB_URI` | **Yes** | — | MongoDB connection string. The server exits immediately at startup when unset. Example (fake): `mongodb://<username>:<password>@<host>:<port>/<database>` |

Create `backend/.env` by copying the committed template `backend/.env.example` and filling in your own values (the template contains only safe placeholders — never commit your filled-in `.env`):

```dotenv
PORT=5000
MONGODB_URI=mongodb://<username>:<password>@<host>:<port>/<database>
```

The frontend has **no** environment variables — its API base URL is hardcoded (see [Architecture](#system-architecture)).

## API Endpoints

All routes are under `/api`. Requests and responses are JSON. Errors always use one shape: `{ "error": "<message>" }`. Validation is strict and **never coerces** values: wrong types (string numbers, nulls, booleans, arrays, objects) are rejected with `400`; repeated query params (`?owner=a&owner=b`) and bracket/operator syntax (`?owner[$ne]=x`) are rejected before they can reach a query (the app also uses Express’s `simple` query parser as defence in depth). Unknown routes return `404` JSON; unexpected failures return a generic `500` (details are logged server-side through the redacting logger, never sent to the client).

| # | Method | Path | Description | Notes |
|---|---|---|---|---|
| 1 | GET | `/api/health` | Liveness + database readiness | `200 {"status":"ok",...}`; `503` with `database:"disconnected"` when Mongo is down |
| 2 | GET | `/api/resources` | List resources, newest first | Optional `environment` (`dev`/`staging`/`prod`) and `owner` (string) filters; each item gains computed `isExpired`, `expiryStatus`, `daysRemaining` |
| 3 | GET | `/api/resources/:id` | Single resource | `404` when missing; malformed id → `400` |
| 4 | POST | `/api/resources` | Create resource | Body: `name`, `owner` (required, ≤120 chars), `environment` (required enum), `cost` (required number ≥ 0), `expiryDate` (optional date string). Returns `201`; on activity-logging failure the body adds `"activityRecorded": false` |
| 5 | PUT | `/api/resources/:id` | Partial update | All fields optional; `null` rejected for name/owner/environment/cost, `expiryDate: null` clears expiry. Prod→non-prod downgrade → `403`; lost concurrent-write race → `409` |
| 6 | DELETE | `/api/resources/:id` | Delete resource | Production records require header `X-Confirm-Delete: true` (else `403`). `404` missing, `409` raced, malformed id `400`. Success may carry `"activityRecorded": false` (see above) |
| 7 | GET | `/api/expired-resources` | Only expired resources | Same computed expiry fields; newest first |
| 8 | GET | `/api/costs/grouped-by-owner` | Cost per owner | `[{ owner, active, expired, total }]`; optional `owner` filter; prototype-safe aggregation |
| 9 | GET | `/api/costs/recommendations` | Smart cost recommendations | `{ currency, generatedAt, highCostThresholdUsd, summary, recommendations[] }` — see [logic](#smart-cost-recommendations--budget-logic) |
| 10 | GET | `/api/budget` | Budget status | Always `200`, even unconfigured (`configured:false`, budget fields `null`, current spend still reported) |
| 11 | PUT | `/api/budget` | Set monthly budget | Body `{ "monthlyBudgetUsd": <number > 0> }` (strict JSON number, no coercion); upserts the singleton and returns recalculated status |
| 12 | GET | `/api/activities` | Activity history, newest first | Query: `action` (`created`/`updated`/`deleted`), `resourceName` (case-insensitive substring, regex-escaped, ≤120 chars), `page` (default 1, max 10000), `limit` (default 10, max 100). Returns `{ activities, page, limit, total, totalPages }` |

**Example — create a resource**

```bash
curl -X POST http://localhost:5000/api/resources \
  -H "Content-Type: application/json" \
  -d '{"name":"Staging cache","owner":"team-a","environment":"staging","cost":85,"expiryDate":"2026-12-31"}'
```

**Example — delete a production record (confirmation header required)**

```bash
curl -X DELETE http://localhost:5000/api/resources/<id> \
  -H "X-Confirm-Delete: true"
```

## Production Resource Deletion Safeguards

Deleting production records is the one irreversible action in CloudSweep, so it is protected in depth at the record level — every layer is independently tested. (These safeguards protect records inside this application against accidents and races. The app has no authentication and makes no network-level security claims; see [Limitations](#known-limitations--future-improvements).)

1. **Pre-flight middleware (fast path only).** `productionDeleteConfirmation` returns early `404` (missing), `400` (malformed id), or `403` (production record without `X-Confirm-Delete: true`). Its own code documents that it is **not trusted for safety** — it exists for clear, immediate errors.
2. **Atomic conditional delete (the actual guarantee).** The controller re-derives confirmation from the header itself and issues a **single** `findOneAndDelete`. Without confirmation the filter is `{ _id, environment: { $ne: 'prod' } }` — a production document can never match, so it is never deleted (and never needs “restoring” after a race). An environment flip racing the middleware therefore cannot sneak an unconfirmed production delete through. Outcomes are distinguished precisely: `404` missing vs `403` protected-production vs `409` concurrent modification.
3. **Downgrade + race protection on update.** A production record can never be re-labelled to `dev`/`staging` via PUT (`403` — this closes the classic bypass where you downgrade first, then delete without confirmation). Updates use a conditional write `{ _id, environment: <as-read> }`; losing the race yields `409` instead of silently overwriting.

In the UI, production deletion additionally requires an explicit confirmation modal in the dashboard before the `X-Confirm-Delete: true` header is sent. Blocked, missing, and conflicted operations record **no** activity entry — only successful mutations are logged.

## Smart Cost Recommendations & Budget Logic

### Recommendations (`GET /api/costs/recommendations`)

Rule-based only — inputs are expiry date, environment, owner, and monthly cost. There is no utilisation, billing, tag, or account data, so recommendations are **advisory**: they never claim a resource is idle, and nothing is ever auto-deleted. At most **one** recommendation is produced **per eligible resource**, by precedence (first match wins), which guarantees savings are never double-counted:

| Precedence | Condition | Category | Priority | Potential saving |
|---|---|---|---|---|
| 1 | Expired, `dev`/`staging` | `expired-resource` | High | **Full monthly cost** (annual = monthly × 12) |
| 2 | Expired, `prod` | `expired-production-review` | Medium | $0 — manual review only |
| 3 | Not expired, `dev`/`staging`, cost **≥ $250/mo** | `high-cost-non-production` | Medium | $0 (review ≠ proven saving) |
| 4 | Not expired, `dev`/`staging`, **$100–$249.99/mo** | `watchlist-non-production` | Low | $0 |

Details that matter:

- **Production never contributes savings** — expired prod is flagged for manual owner/team review at $0, and active prod is never flagged by the cost rules at any price.
- **Thresholds classify on the raw cost**, not the rounded display value: `$249.996` displays as `$250.00` but is watchlist, not high-cost (likewise `$99.996` earns no recommendation). The raw value is stripped before the API responds.
- Sorted by priority (High → Medium → Low), then potential monthly saving desc, monthly cost desc, then name. The summary includes total count, per-priority counts, total monthly/annual potential savings (expired non-production only), the thresholds, and `generatedAt`.

### Budget (`GET`/`PUT /api/budget`)

- **Spend** = sum of *all* persisted resource costs (including expired records until they are removed — consistent with the dashboard total). Potential recommendation savings are **not** auto-deducted.
- **Unconfigured** (no budget saved yet): `configured:false`, `monthlyBudgetUsd`/`remainingBudgetUsd`/`percentageUsed`/`excessAmountUsd` are `null` (not misleading zeroes), `status:"unconfigured"`; current spend is still reported. `GET` returns `200` in this state.
- **Configured:** `remainingBudgetUsd` may go negative past 100%; `excessAmountUsd` = spend − budget when positive, else `0`.

| Utilisation (unrounded %) | Status | Dashboard |
|---|---|---|
| < 80% | `under-budget` | Green bar |
| 80% to < 100% | `warning` | Amber bar — approaching budget |
| ≥ 100% | `exceeded` | Red bar — over-budget amount shown |

Threshold decisions use the **unrounded** percentage; the displayed percentage is floored to two decimals so it can never cross a threshold the status hasn’t (e.g. 79.996% displays `79.99%` under-budget, never a misleading `80%`). Currency values display rounded to cents. `PUT` accepts only a finite JSON number `> 0` (strings/booleans/null/zero/negatives are `400`), upserts the single `monthly` budget document, and returns the recalculated status.

### Activity logging (failure behaviour)

Activity is recorded **after** a successful mutation (create → after-snapshot; update → before+after; delete → before-snapshot). If persistence fails, the completed operation is **never rolled back**: the server logs the failure through the redacting logger, the response gains `"activityRecorded": false`, and the dashboard shows a visible, dismissible warning that the history entry is missing. Snapshots are allow-listed to safe resource fields (`_id`, name, owner, environment, cost, expiryDate, timestamps) — headers, bodies, credentials, and connection strings are never stored.

## CSV Export Safety

Six exports are generated in the browser from live API data: resources (all), resources (filtered), expired only, expiring-soon only, owner cost summary, and recommendations. Filenames follow `cloudsweep-<dataset>-YYYY-MM-DD.csv` (UTC date). Buttons disable when the dataset is empty or the dashboard is disconnected with no loaded data.

Shared escaping rules (canonical implementation in `backend/src/utils/csv.js`, mirrored in `frontend/src/utils/csvExport.js`, **both directly test-covered**):

- `null`/`undefined` → empty cell; numbers/booleans are plain text and are **never** formula-prefixed (a numeric `-5` is data); dates render as ISO strings.
- String cells whose first non-whitespace character is one of `=`, `+`, `-`, `@`, `|` — after stripping **any** leading whitespace (spaces, tabs, CR, LF) for the check — are prefixed with a single quote `'` so spreadsheet apps treat them as text, not formulas.
- Cells containing a comma, double quote, CR, or LF are wrapped in double quotes with embedded quotes doubled; rows are joined with CRLF and the file ends with CRLF; an empty row set yields a headers-only file.
- Downloads use `text/csv;charset=utf-8` with a UTF-8 BOM so spreadsheet apps detect encoding correctly.

## Testing

Run everything with the project’s own commands (Windows spellings; POSIX shells drop `.cmd`):

```bash
npm.cmd --prefix backend test     # backend suite (Node built-in test runner)
npm.cmd --prefix frontend test    # frontend CSV utility suite
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```

### Automated tests (what the numbers mean)

Last verified during development on 2026-12-11, and re-verified for this README on 2026-12-11:

- **Backend: 151 passed / 0 failed** across 11 test files — strict validation (no coercion anywhere), UTC expiry engine, credential-redacting logger, resource controller (including production-delete atomicity, downgrade block, conditional-update conflicts, grouped-cost prototype safety, recommendations endpoint, and activity recording incl. failure-flag paths), recommendation rules and boundaries, budget status/validation/controller (incl. upsert options), activity snapshots/query/controller, and CSV rules.
- **Frontend: 21 passed / 0 failed** — direct tests of the actual browser utility in `frontend/src/utils/csvExport.js`: commas, quote doubling, embedded CR/LF/CRLF, tab/newline-only cells, leading tabs/spaces **and** CR/LF before formula prefixes, formula injection for each of `= + - @ |`, numbers never prefixed, empty-row headers-only output, and a DOM-stubbed `downloadCsv` (BOM, anchor click, URL revocation).
- **Lint:** clean. **Production build:** succeeds.
- **Dependency audit:** `npm.cmd --prefix backend audit` and `npm.cmd --prefix frontend audit` both report **zero vulnerabilities** (0 info / low / moderate / high / critical), verified 2026-12-11. Re-run anytime with those commands; results reflect the installed lockfiles at audit time.

Honest scope note: controller tests **stub the Mongoose models** (in-memory fakes with real filter/sort/page semantics), and the frontend download test stubs Blob/URL/document. These suites prove logic, query construction, and edge-case behaviour — they are **not** live-database or real-browser integration tests.

### Manual verification (separate from automated tests)

**Developer-performed browser tests (live backend + MongoDB):** the developer exercised the running application in the browser and confirmed:

- **Resource CRUD:** creation, editing, and deletion work end-to-end (dashboard reflects changes without a page reload).
- **Search & filtering:** text search and environment/status filters narrow the resource table as expected.
- **Validation:** creating a resource with missing required fields is rejected, and a negative cost is rejected (matching the API’s strict no-coercion rules).
- **Production safeguards in the UI:** attempting to downgrade a production resource’s environment is rejected, and deleting a production resource requires the explicit confirmation step.
- **Expiry notifications:** expired and expiring-soon resources surface in the notification bell, and the expiring-soon filter shows expiring-soon resources.
- **Cost recommendations:** with suitable seeded data the panel showed **$300/month and $3,600/year** potential savings (expired non-production cleanup savings, annualised ×12; production excluded).
- **Budget monitoring:** budgets of **$3,000, $2,000, and $1,500** were configured in turn, producing the green (under-budget), amber (warning), and red (exceeded) states respectively.
- **Activity history:** creation, update, and deletion entries appear with the correct resource name, action, environment, and timestamp, including changed-field summaries for edits.
- **CSV exports opened in Excel:** exports for all resources, filtered resources, expired resources, expiring-soon resources, and recommendations were downloaded and opened in Excel, rendering as readable tables (formula-prefixed/hostile values neutralised rather than executed).

**Still pending / not claimed:** no statement is made that *all* live scenarios passed. The following remain explicitly unverified in this pass and are **pending**: budget persistence across a backend restart at the boundary percentages (exactly 80% / exactly 100%), activity-history survival after deletion verified directly in MongoDB, blocked production attempts leaving no activity trace (covered by automated tests, not re-verified live), the activity-logging-failure warning path (requires simulating a logging failure against the live backend), disconnected-dashboard behaviour against a stopped backend, and owner-cost CSV / empty-dataset export edge cases in a spreadsheet. Steps for an assessor to reproduce the pending items: start both servers per [Setup](#installation--local-setup) with a real `MONGODB_URI`, seed throwaway `dev` resources (one expired, one ≥ $250/mo, one with a comma/quote/`=`-prefixed name), exercise each flow above, restart the backend to check budget persistence, clean up via the UI.

## Screenshots

### Resource inventory

![Resource inventory](docs/screenshots/resource-inventory.png)

*Search and filter tracked cloud resource records by environment and status, with key ownership and cost details at a glance.*

### Cost insights

![Cost insights](docs/screenshots/cost-insights.png)

*Compare estimated active, expired, and total monthly costs across owners and environments.*

### Expiry alerts

![Expiry alerts](docs/screenshots/expiry-alerts.png)

*The alert panel surfaces expired and soon-to-expire resources with their owner, environment, and monthly cost.*

### Cost recommendations

![Cost recommendations](docs/screenshots/cost-recommendations.png)

*Prioritized, rule-based recommendations highlight potential non-production savings while keeping production resources review-only.*

### Budget monitoring

![Budget monitoring](docs/screenshots/budget-monitoring.png)

*Track estimated spend against the configured monthly budget and see the current utilization state.*

### Activity history

![Activity history](docs/screenshots/activity-history.png)

*Review recent resource creation, updates, and deletions, including changed-field summaries and timestamps.*

### Production deletion safeguards

![Production deletion safeguard](docs/screenshots/production-safeguard.png)

*Production deletion presents an explicit confirmation step and warns that the action cannot be undone.*

### Automated test results

![Backend test results](docs/screenshots/backend-test-results.png)

*Backend automated test run: 151 tests passed with no failures.*

![Frontend test results](docs/screenshots/frontend-test-results.png)

*Frontend automated test run: 21 tests passed with no failures.*

## Demo Video

> **TODO — demo video not yet recorded.** Suggested flow (2–3 minutes, no claims about an existing recording): add a resource → watch the expiry bell/status update → open Recommendations (expired dev saving vs expired prod review-only) → set a monthly budget and cross the 80% warning → edit + delete a resource and check Activity history persists → export the owner CSV and open it in a spreadsheet. Link the finished recording here (e.g. unlisted video URL or `docs/demo.mp4`) and remove this TODO.

## AI-Assisted Development & CodeZero Experience

CloudSweep was built with two AI assistants at different stages. They are documented separately and honestly below; final responsibility for requirements, decisions, approvals, and verification rests with the developer. Nothing in this section claims manual or live verification that was not performed.

### GitHub Copilot — initial React dashboard

GitHub Copilot assisted with the **initial React dashboard implementation**: UI styling, charts, navigation, and the resource-management interface (create/edit/delete flows and table presentation).

**Independent verification by the developer:** browser testing of the dashboard, CRUD operations, filters, validation behaviour, lint, and the production build. No Copilot-generated test counts or metrics are claimed (none were recorded in this workspace); the automated suites described under [Testing](#testing) were built later, in the CodeZero phase.

### CodeZero — architecture, hardening, advanced features, testing, documentation

CodeZero (the CodeZero agent environment used for this project) was used for architecture planning, backend security review and hardening, advanced-feature implementation, automated testing, and documentation. Five specific, verifiable activities:

1. **Advanced-features implementation (recommendations, budget, activity logs, CSV export).**
   *How CodeZero helped:* worked from a saved, user-approved plan with recorded decisions (e.g. $250/$100 thresholds over an alternative $500 proposal; full before/after activity snapshots over minimal fields), implemented sequentially against the real MongoDB models on the existing port-5000 backend, and added automated tests per feature.
   *Independent verification:* the developer confirmed the pre-existing baseline first (63/63 backend tests passing, clean tree), gated progression through plan approvals and recorded answers, and required the declared commands to be re-run and reported (backend tests, frontend tests, lint, production build).
   *Actual outcome:* 151 backend + 21 frontend tests passing, lint clean, production build succeeding; committed by the developer as `23636bc` — “Add expiry alerts, cost recommendations, budget monitoring, activity history and CSV exports”. *Caveat kept visible:* parts of the live-Mongo/browser checklist (budget persistence across restart, activity survival verified in MongoDB, activity-failure warning) remain pending — see [Manual verification](#manual-verification-separate-from-automated-tests).

2. **Independent PR review and fixes.**
   *How CodeZero helped:* its PR Reviewer agent reviewed the uncommitted diff read-only and reported **no blocking issues**, plus six minor findings (raw-cost vs rounded-cost classification, floored budget-percentage display, Budget model minimum vs middleware mismatch, unbounded activity page, CSV leading-whitespace hardening, and a frontend activity-reload race).
   *Independent verification:* each finding was checked against the code, fixed, and covered by a new/extended test; the full declared verification set was then re-run.
   *Actual outcome:* all six addressed; suites returned to 151/21 passing with lint clean and a successful build before commit.

3. **JSX savings-label bug fix.**
   *How CodeZero helped:* diagnosed that the recommendations panel rendered the literal text `{formatCost(...)}` inside a template string, applied the one-character `${ }` interpolation fix, and re-ran frontend lint and the production build (both passed).
   *Independent verification:* the developer requested the exact fix (label must show e.g. `Save $180.00/mo`) and confirmed the corrected line by inspection.
   *Actual outcome:* the label now interpolates the formatted savings value; calculations, conditions, and styling untouched; lint clean, build succeeded. Left uncommitted for the developer, per instructions.

4. **Backend security review and hardening.**
   *How CodeZero helped:* reviewed the backend for credential leakage, injection, and unsafe-query risks and hardened it — credential-redacting error logger (MongoDB URIs and sensitive keys scrubbed from every log line), strict no-coercion body/query validation (arrays, bracket-operator objects, and string-numbers rejected before reaching queries), a `simple` query parser so bracket syntax can never become nested NoSQL operators, prototype-safe cost aggregation (`Map`, so `__proto__`/`constructor` owner names cannot pollute objects), generic client-facing error messages, and dependency audits showing **zero vulnerabilities** in both backend and frontend. (Scope is deliberately stated as record/API-level hardening for a local, unauthenticated app — no network-security or compliance claims are made.)
   *Independent verification:* the developer required the hardening to be proven by tests rather than asserted — logger redaction tests (URI scrubbing, key masking, circular structures), validation rejection tests for every coercion/injection shape, prototype-pollution regression tests, and re-runs of both dependency audits; all passing as reported under [Testing](#testing).
   *Actual outcome:* hardening landed in the committed backend (see `014b2e3` “Harden backend validation and production safeguards…” and the advanced-features commit), with audits reporting 0 vulnerabilities in both packages (verified 2026-12-11).

5. **This README.**
   *How CodeZero helped:* reviewed the actual implementation (routers, models, manifests, controllers, dashboard code) and drafted this assessment documentation from verified facts only — including a route-by-route endpoint recount (12), an engines check across every installed dependency, and a working-directory check for dotenv loading.
   *Independent verification:* every factual claim was gated behind a user-approved plan; the declared test/lint/build commands were re-run for this documentation pass and the numbers above updated to the actual outputs.
   *Actual outcome:* this root `README.md`, a `backend/.env.example` template with safe placeholders, and a pointer stub replacing the leftover Vite template text in `frontend/README.md`. No application code was changed for documentation.

**Boundaries:** CodeZero and Copilot produced drafts and code; the developer set requirements and thresholds, answered design questions, approved plans, verified results (including the manual browser tests above), and made the commits. Automated-test success is never presented in this project as a substitute for the pending live verifications.

## Known Limitations & Future Improvements

**Current limitations (honest list):**

- **No authentication/authorisation.** CloudSweep assumes a trusted, single-workspace operator. Activity history is therefore *operational history only* — explicitly **not** an authenticated or tamper-proof audit trail (no actor identity exists to sign records).
- **No cloud-provider integration.** Costs and expiry dates are user-entered records/estimates. There is no AWS/Azure/GCP sync, no billed-cost reconciliation, and no utilisation telemetry — recommendations cannot (and do not) claim a resource is idle.
- **Hardcoded frontend API URL** (`http://localhost:5000/api`, no env override or dev proxy). Changing the backend port requires editing `App.jsx`.
- **Single global budget.** One monthly USD budget for the whole workspace — no per-owner, per-environment, or per-user budgets.
- **Budget total includes expired records** until they are deleted (by design, consistent with the dashboard total; recommendation savings are not auto-deducted).
- **Rule-based recommendations only** ($250/$100 thresholds, expiry-driven). No ML, no usage-based sizing advice, no tag/billing analysis.
- **CSV rules duplicated front/back** (no shared full-stack package): the backend copy is a tested canonical mirror, the frontend copy is what actually downloads — both are directly test-covered, but they must be kept in sync manually.
- **No live-database integration suite.** Controller tests stub Mongoose models; real-Mongo behaviour (unique indexes, `$regex` options, upsert validators under load) is covered only by manual verification, which is pending for the advanced features (see [Testing](#manual-verification-separate-from-automated-tests)).
- **Resource lists are unpaginated** (activities are paginated; resources are not). Fine at portfolio scale, worth bounding at real scale.
- **`backend/.env.example` ships safe placeholders only** (template values, never real credentials) — copy it to `backend/.env` and fill in your own values; never commit the filled file. There is still no CI pipeline.

**Future improvements (roadmap):**

- Authentication + per-user workspaces and budgets; signed, tamper-evident activity records if audit requirements appear.
- Optional cloud-provider sync (read-only cost/resource import) behind the same record model, keeping estimated-vs-billed clearly labelled.
- Utilisation-aware recommendations when telemetry exists; configurable thresholds per environment.
- Paginated/filtered resource listing API; CI running the four declared commands on every push.
- Scheduled expiry/budget digests (email/webhook) building on the existing bell data model.
- Captured screenshots + short demo video replacing the TODO sections.

## Disclaimer

CloudSweep is a records and estimation tool built for learning and assessment purposes. It does not control real cloud infrastructure, does not access any cloud provider account, and its cost figures are user-entered monthly estimates in USD — not provider bills. Production-deletion safeguards protect *records in this application’s database* against accidents and races; they are not a substitute for provider-side safeguards (deletion protection, backups, IAM least-privilege) on real infrastructure, and the unauthenticated app makes no network-security claims.
