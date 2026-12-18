# PureAir Life

**GenAI-powered environmental assistant for families navigating winter smog and urban air pollution across India.**

[![CI](https://github.com/anubhav9236/PureAir-Life/actions/workflows/ci.yml/badge.svg)](https://github.com/anubhav9236/PureAir-Life/actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/tests-350%20passing-16a34a)](https://github.com/anubhav9236/PureAir-Life)
[![Coverage](https://img.shields.io/badge/coverage-92.8%25%20statements-16a34a)](https://github.com/anubhav9236/PureAir-Life)
[![Type check](https://img.shields.io/badge/type%20check-tsc-0%20errors-16a34a)](https://github.com/anubhav9236/PureAir-Life)
[![Lint](https://img.shields.io/badge/lint-0%20errors%20%200%20warnings-16a34a)](https://github.com/anubhav9236/PureAir-Life)
[![License: MIT](https://img.shields.io/badge/license-MIT-16a34a)](LICENSE)

PureAir Life turns a city's air-quality profile into practical daily decisions: low-emission
routines, indoor air-quality fixes, sustainable alternatives, and a clear explanation of what
each choice does to your health and your neighbourhood's emissions. It speaks **English and
Hindi**.

---

## What it does

| Workspace               | Purpose                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Smog Shield**         | City baseline, hourly inversion curve, and the physiology of your most at-risk family members.                                   |
| **AI Smog-Armor**       | A personalised hour-by-hour low-emission routine built from your household profile (commute, heating, cooking, vulnerabilities). |
| **Room Vision Auditor** | Upload a room photo to find particulate leak paths, airflow bottlenecks and budget DIY fixes.                                    |
| **DIY Hack Lab**        | Corsi-Rosenthal box CADR/ACH simulator plus a single-zone indoor concentration model grounded in your city's baseline.           |
| **Family Impact**       | Berkeley Earth cigarette-equivalent avoidance, CO₂/soot savings, and pledges that actually change the numbers.                   |
| **Clean Air AI**        | Conversational assistant with multi-turn context, bilingual, and honest about its own provenance.                                |

---

## Security model

The Google Gemini API key **never reaches the browser**.

```
browser ──POST /api/gemini──▶  Node server (server/geminiProxy.js)  ──▶  Google Gemini
          (no credential)      holds GEMINI_API_KEY, validates,
                                rate-limits, fails over, redacts
```

- The key is read from the `GEMINI_API_KEY` environment variable.
- The Vite dev server mounts the same proxy handler, so `npm run dev` behaves
  exactly like production.
- The proxy enforces a request body limit, a per-IP rate limit, a hard timeout
  budget (8 s per model, 20 s for the whole failover chain), model failover and
  generic error messages (no stack traces, no provider internals).
- `tests/unit/security.test.js` fails the build if a key-shaped string ever
  reappears in the source tree or in `dist/`.
- If the provider is unreachable, the app falls back to a bundled offline
  clean-air guide and **says so** - it never fabricates an AI answer.
- The header badge tracks reality: it shows **AI live** only while the provider
  is reachable _and_ the last answer came from the model. As soon as an answer
  falls back, the badge switches to **Local guide**.

### Static hosting without a server

Deploying `dist/` alone works; the assistant then runs on the offline guide and
shows an **"AI offline"** badge. Users can paste their own Google AI Studio key
from the header badge - it is kept in `sessionStorage` for that tab only.

> Never place a key in a `VITE_*` variable for a public deployment: Vite inlines
> `VITE_*` values into the JavaScript bundle.

---

## Deploying to Vercel

The repo deploys as a **static Vite build plus one serverless function**.

```
api/gemini.js        ->  Vercel Function  ->  /api/gemini
src/                 ->  static build      ->  dist/
```

| Request            | Handling                                                        |
| ------------------ | --------------------------------------------------------------- |
| `GET /api/gemini`  | Provider status: `{ configured, models }`                       |
| `POST /api/gemini` | `{ prompt, systemInstruction, history, imageBase64 }` -> Gemini |

`api/gemini.js` is a thin adapter: it delegates to the **same**
`server/geminiProxy.js` handler used by the Node server and the Vite dev
server, so validation, rate limiting, timeouts, failover and error redaction
behave identically on every host.

### 1. Set the environment variable

Vercel dashboard -> **PureAir-Life** -> **Settings** -> **Environment
Variables**:

| Name             | Value                     | Scope                               |
| ---------------- | ------------------------- | ----------------------------------- |
| `GEMINI_API_KEY` | your Google AI Studio key | Production (and Preview, if wanted) |

Use a **plain** name. A `VITE_`-prefixed variable is inlined into the client
bundle and would publish the key.

### 2. Push and deploy

`vercel.json` pins the framework, build command and output directory, and
rewrites the legacy `GET /api/gemini/status` path onto the function:

```json
{
  "framework": "vite",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "rewrites": [{ "source": "/api/gemini/status", "destination": "/api/gemini" }]
}
```

### Vercel platform limits, and how the app respects them

| Limit                   | Value                        | How PureAir Life stays inside it                                                                                                                                                                             |
| ----------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Request / response body | 4.5 MB                       | The browser downscales room photos to a 1280 px JPEG before upload; the proxy caps the body at 4 MB and answers `413` itself rather than letting the platform return an opaque `FUNCTION_PAYLOAD_TOO_LARGE`. |
| Function duration       | 300 s (Hobby, Fluid Compute) | The proxy budgets 8 s per model and 20 s for the whole failover chain, then returns a clean error so the client falls back to the local guide.                                                               |
| Function memory         | 2 GB (Hobby)                 | The function has **no third-party dependencies** - Node standard library only.                                                                                                                               |

### Deploying the Node server instead

`npm start` serves `dist/` and the proxy from one process on port 8787. It is
not used by Vercel (which runs the serverless function), but it is the
simplest way to self-host the same behaviour.

---

## Getting started

```bash
npm install

# Live AI (recommended)
cp .env.example .env          # then set GEMINI_API_KEY
set GEMINI_API_KEY=your_key   # PowerShell
npm run build
npm start                     # http://127.0.0.1:8787

# Development (Vite dev server + the same API proxy)
set GEMINI_API_KEY=your_key
npm run dev                   # http://localhost:5173
```

### Scripts

| Command                     | Purpose                                                                    |
| --------------------------- | -------------------------------------------------------------------------- |
| `npm run dev`               | Vite dev server with the Gemini proxy mounted.                             |
| `npm run build`             | Production build into `dist/` (Tailwind compiled, code-split).             |
| `npm start`                 | Serves `dist/` with security headers and the Gemini proxy.                 |
| `npm run preview`           | Vite's own preview server.                                                 |
| `npm test`                  | Vitest unit, integration, component and accessibility suite.               |
| `npm run test:coverage`     | Same suite with a coverage report and enforced thresholds.                 |
| `npm run test:e2e`          | Playwright journeys in a real browser against the production build.        |
| `npm run lint`              | oxlint - configured to report zero errors _and_ zero warnings.             |
| `npm run typecheck`         | `tsc --noEmit` over the whole `src/` tree (JSDoc types).                   |
| `npm run format`            | Prettier - rewrites every file in the canonical style.                     |
| `npm run format:check`      | Prettier - verifies the canonical style without changing anything.         |
| `npm run check`             | The full gate: format + lint + typecheck + coverage + build + audits.      |
| `npm run audit:i18n`        | Checks every catalogue string has a Hindi translation.                     |
| `npm run audit:city`        | Regenerates city AQI from PM2.5 using the EPA breakpoint table.            |
| `npm run audit:dist`        | Scans the built bundle for secrets, CDN links, inline scripts and the CSP. |
| `npm run report:catalogue`  | Catalogue inventory: AQI/PM2.5 consistency + translation coverage.         |
| `npm run diagnose:provider` | Live-provider connectivity diagnostic (no key required).                   |

### Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request to `main`, and
mirrors `npm run check` exactly:

| Job                | What it proves                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality-gate`     | The formatting, the lint rules, the type checker, the whole test suite with its coverage floors, the production build and the three audits all pass. |
| `end-to-end`       | The Playwright journeys pass in a real Chromium against the production build. It only starts once the quality gate is green.                         |
| `dependency-audit` | `npm audit --audit-level=high` reports nothing.                                                                                                      |

### Quality gate

`npm run check` is the single command that must stay green. It runs, in order:

| Step               | Gate                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `format:check`     | Prettier reports no file out of style.                                                                                             |
| `lint`             | oxlint reports no error and no warning.                                                                                            |
| `typecheck`        | `tsc` reports no type error across `src/`.                                                                                         |
| `test:coverage`    | 350 tests pass and coverage stays above the floors in `vitest.config.js` (88% statements, 80% branches, 84% functions, 90% lines). |
| `build`            | The production Vite build succeeds.                                                                                                |
| `audit:dist`       | The built bundle contains no key, no CDN script and no inline script, and the enforced CSP header is present.                      |
| `audit:i18n`       | Every catalogue string has a Hindi translation.                                                                                    |
| `report:catalogue` | Every city's stored AQI matches its PM2.5, and every catalogue string is translated.                                               |

The maintenance scripts **import** the application modules rather than parsing
the source text, so a report can never drift from the running code.

---

## Architecture

```
src/
  App.jsx                     shell, lazy tab routing, state that survives tab switches
  components/                 Navbar, Dashboard, Planner, Scanner, HackLab, ImpactLedger,
                              AssistantChat, Modal, Provenance, ErrorBoundary
  types.d.ts                  shared domain types (CityRecord, Routine, VisionAudit, ...)
  i18n/
    strings.js                facade over the per-domain UI string table (EN/HI)
    strings/                  app, nav, ai, dash, planner, scanner, hacklab, impact, chat
    phrases.js                Hindi translations for the catalogue's descriptive data
    LanguageProvider.jsx      language state, <html lang>, persistence
    languageContext.js        context + storage helpers
  services/
    geminiService.js          facade over the Gemini modules
    gemini/                   sessionKey, sanitize, transport, validation, workflows
    localGuide.js             bilingual offline knowledge base
    telemetryService.js       facade over the telemetry modules
    telemetry/                cityCatalogue, aqi, vulnerableProfiles
    iaqCalculatorService.js   CR-box CADR/ACH, Berkeley Earth model, mass balance
  utils/confetti.js           dependency-free canvas confetti
api/
  gemini.js                   Vercel serverless function -> /api/gemini
server/
  geminiProxy.js              validation, rate limiting, failover, redaction
  index.js                    static server + security headers + proxy
scripts/
  realign-city-aqi.mjs        regenerates city AQI/status from PM2.5
  audit-i18n.mjs              reports catalogue strings with no Hindi translation
  audit-dist.mjs              scans the built bundle for secrets, CDN links, inline
                              scripts and the enforced Content-Security-Policy
  report-catalogue.mjs        catalogue inventory and consistency report
  diagnose-provider.mjs       live-provider connectivity diagnostic (never prints a key)
tests/
  unit/                       pure logic, security, deployment guard
  components/                 user journeys through the real components
  accessibility/              axe-core audits + the WCAG contrast and motion guards
  e2e/                        Playwright journeys against the production build
.github/workflows/ci.yml      the quality gate, the E2E suite and the dependency audit
playwright.config.js          E2E configuration (local preview server, or a deployment URL)
vercel.json                   Vercel build, rewrite and security-header configuration
```

- **Large modules are split behind stable facades.** `telemetryService.js`,
  `geminiService.js` and `strings.js` stay the public entry points; the
  implementation lives in focused sub-modules. Every call site keeps working,
  and `tests/unit/deploy.test.js` fails the build if a module under `src/` is
  ever left unreferenced - dead code cannot creep back in.
- **The source tree is type-checked.** The app is plain JavaScript with JSDoc
  annotations, and `jsconfig.json` turns on `checkJs` so `npm run typecheck`
  runs `tsc --noEmit` over all of `src/`. The shared domain shapes live in
  `src/types.d.ts` and are imported from the components with
  `import('../types').CityRecord`, so a change to the city catalogue or the
  routine schema is caught everywhere it is used instead of drifting.
- **Tailwind CSS is compiled at build time** - no runtime CDN, no flash of
  unstyled content, and a strict Content-Security-Policy without
  `unsafe-inline` for scripts.
- **Workspaces are code-split**; the dashboard ships in the initial bundle and
  each other workspace loads on demand.
- **Visited workspaces stay mounted**, so switching tabs never loses a
  generated routine or an uploaded photo.

---

## Bilingual (English / हिन्दी)

The language switch in the header swaps the entire interface, not just the
headings:

- `src/i18n/strings/` holds the UI chrome, one module per domain (`app`,
  `nav`, `ai`, `dash`, `planner`, `scanner`, `hacklab`, `impact`, `chat`);
  `src/i18n/strings.js` is the facade that merges them. Every key carries both
  an English and a Hindi value, and an unknown key degrades to English rather
  than rendering blank.
- `src/i18n/phrases.js` holds the Hindi translations for the _data_ strings the
  catalogue ships with: haze descriptors, inversion physics, AQI category
  guidance, the diurnal action hints and the vulnerable-group profiles. A
  missing entry falls back to the English source instead of blanking the UI.
- The choice is stored in `localStorage` and applied to `<html lang>` so screen
  readers announce the right language.
- `npm run audit:i18n` fails if a newly added city or profile ships without a
  Hindi translation.

---

## Data honesty

PureAir Life distinguishes four kinds of information, and labels every one of
them in the UI:

- **Reference baseline** - the shipped per-city winter-episode values. These
  are modelled reference figures, _not_ a live monitoring feed.
- **Estimated** - values computed by a documented model (CADR/ACH, Berkeley
  Earth, single-zone mass balance).
- **Advisory** - general guidance that is not tied to any measurement.
- **Live** - only ever a genuine model response from the provider.

Each city's AQI is derived from its PM2.5 using the published US EPA
breakpoint table, so the two numbers shown side by side always agree. The
catalogue can be regenerated with `npm run audit:city`.

Health guidance is written responsibly: it points people to a doctor for
symptoms such as breathlessness, chest pain or asthma attacks, and it never
invents live readings or statistics.

---

## Testing

```bash
npm test          # 350 unit / integration / component / accessibility tests
npm run test:e2e  # 6 end-to-end journeys in a real browser
```

The Vitest suite is 350 tests across 25 files and covers telemetry and EPA
breakpoint maths, the CR-box and Berkeley Earth models, the indoor mass-balance
model, input sanitisation (including that Devanagari survives), model-response
schema validation, provider failover and fallbacks, the proxy's validation,
routing and rate limiting, secret scanning of both source and `dist/`, bilingual
coverage of the catalogue, the language provider's switching and persistence,
and component-level user journeys (navigation, language switching, city search,
pledges, chat).

**Nothing is mocked below the network boundary.** Component and journey tests
stub `global.fetch` and let the real transport, the real JSON parser, the real
schema validator and the real components run - so a test fails when the
application is broken, not when a mock is stale. `tests/components/AppWorkflows.test.jsx`
drives the whole shell: the dashboard call-to-action into the planner, the
generated routine crediting the household's avoided cigarettes and CO2, a pledge
crediting resilience points, and visited workspaces staying mounted so the user
never loses their work.

**The end-to-end suite runs in a real browser.** `tests/e2e/journey.spec.js`
(Playwright + Chromium) drives the _production_ build - real CSS, real layout,
real lazy-loaded chunks, a real network stack - and asserts that the dashboard
renders with the honest reference baseline, that there is exactly one `h1`, that
the skip link works, that the workspace tablist behaves, that the dashboard
call-to-action opens the planner, that the whole interface switches to Hindi,
and that **the page logs no console error at all**. Set `E2E_BASE_URL` to run
the same suite against a deployed build:

```bash
E2E_BASE_URL=https://your-deployment.vercel.app npm run test:e2e
```

The suite contains **zero skipped tests**, and coverage is a hard gate
(`vitest.config.js`) rather than a report nobody reads:

| Metric     | Floor | Actual |
| ---------- | ----- | ------ |
| Statements | 88%   | 92.8%  |
| Branches   | 80%   | 85.1%  |
| Functions  | 84%   | 89.0%  |
| Lines      | 90%   | 95.1%  |

`tests/unit/deploy.test.js` is the deployment guard. It fails the build when
the repository would break a host:

- a required module (`src/main.jsx`, `server/geminiProxy.js`, `api/gemini.js`,
  `vercel.json`, ...) is missing;
- `index.html` points at an entry module that does not exist;
- a file imports a package that is not declared in `package.json`, or a
  package that cannot be resolved;
- a `node <file>` npm script points at a file that does not exist;
- `vercel.json` is misconfigured;
- `.gitignore` would exclude `src`, `server`, `api`, `tests` or `scripts` -
  the mistake that produced an empty repository and a _"Module not found"_
  build failure;
- a key-shaped string appears anywhere in the source tree;
- a module under `src/` is not reachable from `src/main.jsx` - dead code is a
  build failure.

### Manual intervention required

The live AI path needs a credential that is **not** stored in the repository:

```powershell
$env:GEMINI_API_KEY = "<your Google AI Studio key>"
npm start
```

Without it the app is fully functional on the offline clean-air guide and
states that plainly. Anyone who previously ran a version with a key committed
to the source should **rotate that key** in Google AI Studio.

---

## Accessibility

Built to WCAG 2.2 AA: semantic landmarks, a skip link, labelled form
controls, an ARIA tablist with arrow-key navigation and roving tabindex,
`aria-pressed` toggles, visible focus rings, a live region for the
conversation, text alternatives for the chart, colour contrast raised to
AA-compliant levels, and a `prefers-reduced-motion` block that disables the
transform animations.

Accessibility is **verified, not asserted**:

- `tests/accessibility/workspaces.test.js` runs **axe-core** against every one
  of the six workspaces and the application shell, and fails on any violation.
  A companion test proves the harness really detects a deliberate violation,
  so the suite cannot pass vacuously.
- `tests/accessibility/contrast.test.js` computes the WCAG contrast ratio for
  the colour pairs the interface uses, because jsdom has no layout engine and
  cannot evaluate colour contrast. It also fails the build if white text is
  ever placed back on `teal-600` or on a translucent white chip - the two
  combinations that used to miss AA.
- `tests/accessibility/motion.test.js` guards the `prefers-reduced-motion`
  block in the shipped stylesheet (WCAG 2.3.3): animations, transitions and
  hover transforms must all be neutralised for users who ask for less motion.
- The same axe-core audit was run against the built application in a real
  browser, at every scroll position of every workspace, and reports **zero**
  violations - including colour contrast, which only a real browser can check.
- `label-content-name-mismatch` is handled properly: each control's accessible
  name contains its visible label, so a screen-reader user hears the same words
  a sighted user reads.
- Scrollable regions are keyboard reachable, and the modal traps focus while
  it is open.

---

## Winter Hacks 2026 Upgrade (WeMakeDevs x AWS Builder Center)

### Problem Statement

North Indian winters combine severe particulate trapping (thermal inversions, crop-residue/biomass burning, vehicular soot) with dense radiation fog. Families rarely have a single trustworthy view that distinguishes **live sensor observations** from **modelled estimates**, warns against **stale monitoring stations**, explains **fog vs air quality risk**, and recommends safe outdoor windows.

### New Winter Shield Features (Addition-Only)

1. **All-India Dynamic Location Search (28 States & 8 UTs)** — Search any Indian state, district, city, town, village, or locality (e.g., `Kalyanpur, Kanpur`, `Kannauj`, `Khudlapur`, `Jalalabad`) via OpenStreetMap Nominatim (`namedetails=1` for Hindi + English names) + Open-Meteo Geocoding + curated rural Uttar Pradesh directory, plus geolocation detection, state/district/nearby filters, recent searches, and an **Interactive India AQI & Station Map**.
2. **Live CPCB NAQI Monitoring & Source Reliability System** — Computes official **Indian CPCB NAQI** (`0–50 Good`, `51–100 Satisfactory`, `101–200 Moderate`, `201–300 Poor`, `301–400 Very Poor`, `401–500 Severe`) from live PM2.5, PM10, NO2, O3, SO2, and CO breakpoints (`src/services/telemetry/cpcbAqi.js`). Prioritizes **Official CPCB (`data.gov.in`) > OpenAQ v3 Physical Stations > Open-Meteo CAMS 11 km Model Estimates**, tags every reading with a reliability status (`VERIFIED STATION DATA`, `THIRD-PARTY STATION DATA`, `SATELLITE/MODEL ESTIMATE`, `NEARBY STATION DATA`, `STALE DATA`, `DATA UNAVAILABLE`), displays `US EPA AQI` strictly on its own separate comparison card without ever mixing scales, and shows `"Verified AQI data currently unavailable."` when verified readings are absent or offline.
3. **Fog & Visibility Tracker** — Live visibility (`km`), temperature, humidity, Magnus-Tetens dew point, WMO weather condition, and explicit separation of directly measured visibility vs dew-point fog estimates.
4. **Winter Safety Score** — Explainable 0–100 score combining AQI/PM2.5 (55%), visibility/fog (20%), cold-inversion stress (15%), and humidity trapping (10%), listing measured vs estimated inputs.
5. **Smart Outdoor Activity Planner** — Individual risk assessments, precautions, optimal time windows, and medical/traffic safety disclaimers for **Walking**, **Jogging**, **Cycling**, and **Outdoor Sports**.
6. **Clear Air Window** — Multi-station comparison showing Haversine distance (`km`), latest reporting timestamp, age, and strict `fresh` vs `stale` (> 3 h) / `missing` / `unreliable` gating so outdated readings are never used to declare air safe.
7. **Smart Winter Recommendations** — Household-focus selector (Family, Children, Seniors, Commuters) generating indoor alternatives and practical winter protection tips.
8. **Smart Notifications & AWS Sync** — Configurable AQI threshold, fog visibility threshold, cooldown-based duplicate suppression, browser notification opt-in, and optional AWS SNS/DynamoDB/S3 sync.

### Technology Stack

- **Frontend**: React 19, Vite 8, Tailwind CSS v4, Lucide Icons, bilingual EN/HI i18n
- **Backend / Edge**: Node.js 22 HTTP server (`server/index.js`, `server/winterApi.js`, `server/geminiProxy.js`), Vercel Serverless Functions (`api/gemini.js`, `api/winter.js`)
- **Live Telemetry**: Open-Meteo Air Quality & Weather APIs (free, no key required) + optional OpenAQ v3
- **AWS Cloud**: AWS SAM (`aws/template.yaml`), Amazon API Gateway (HTTP API), AWS Lambda (Node.js 22, arm64), Amazon DynamoDB (On-Demand + TTL), Amazon SNS, Amazon S3 (AES-256, public access blocked), `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-sns`, `@aws-sdk/client-s3`

### AWS Serverless Architecture

```text
Browser (Vercel SPA)
  ├── /api/gemini  ──▶ Gemini Proxy (server/geminiProxy.js) ──▶ Google Gemini
  └── /api/winter* ──▶ Winter API (server/winterApi.js)
                         ├── Open-Meteo / OpenAQ v3 (live telemetry + stations)
                         └── server/awsClient.js (no AWS creds in browser)
                               ├── Amazon API Gateway HTTP API (aws/template.yaml)
                               │     ├── Lambda: telemetry.mjs   ──▶ DynamoDB (PureAirWinterHistory, TTL)
                               │     ├── Lambda: preferences.mjs ──▶ DynamoDB (PureAirAlertPreferences) + SNS
                               │     └── Lambda: reports.mjs     ──▶ Amazon S3 (Private AES-256 Bucket)
                               └── Graceful local-only fallback when AWS env vars are unset
```

### Winter API Endpoints

| Endpoint                          | Method         | Purpose                                                                       |
| --------------------------------- | -------------- | ----------------------------------------------------------------------------- |
| `/api/winter?cityId=&lat=&lon=`   | `GET`          | Live AQI, PM2.5, PM10, NO2/O3/SO2/CO, visibility, weather, nearby stations    |
| `/api/winter/locations?q=&state=` | `GET`          | All-India dynamic geocoding (Nominatim + Open-Meteo + 28-State/8-UT fallback) |
| `/api/winter/reverse?lat=&lon=`   | `GET`          | Reverse geocode GPS coordinates to Indian state/district/locality             |
| `/api/winter/aws-status`          | `GET`          | Boolean status of AWS integrations (no secrets/ARNs exposed)                  |
| `/api/winter/preferences`         | `GET` / `POST` | Read or save alert thresholds and cooldown settings                           |
| `/api/winter/alerts`              | `POST`         | Evaluate and optionally publish opt-in alert to Amazon SNS                    |
| `/api/winter/reports`             | `POST`         | Archive JSON winter safety summary report to Amazon S3                        |

### Environment Variables

See `.env.example` for full details:

- `GEMINI_API_KEY` — Server-side Google AI Studio key (optional; offline guide works without it)
- `DATA_GOV_IN_API_KEY` — Optional official CPCB (`data.gov.in`) CAAQMS station feed key (free government data portal key)
- `OPENAQ_API_KEY` — Optional OpenAQ v3 key for physical ground stations
- `AWS_API_GATEWAY_URL` / `AWS_API_GATEWAY_TOKEN` — Deployed API Gateway HTTP API URL (Option A)
- `AWS_REGION`, `DYNAMODB_HISTORY_TABLE`, `DYNAMODB_PREFS_TABLE`, `SNS_TOPIC_ARN`, `S3_REPORTS_BUCKET` — Direct AWS SDK v3 config (Option B)

### AWS SAM Deployment Instructions

1. Install dependencies inside `aws/lambdas/`:
   ```bash
   cd aws/lambdas && npm install && cd ../..
   ```
2. Build and deploy the least-privilege SAM stack (requires CloudFormation, IAM, Lambda, API Gateway, DynamoDB, SNS, and S3 permissions):
   ```bash
   sam build --template-file aws/template.yaml
   sam deploy --guided
   ```
3. Copy the stack outputs (`ApiGatewayUrl`, `HistoryTableName`, `PreferencesTableName`, `AlertsTopicArn`, `ReportsBucketName`) into Vercel Project Settings or your server `.env` file (never prefix with `VITE_`).

### Testing the Upgraded App

```bash
npm run format
npm run check       # Prettier + oxlint + tsc + Vitest coverage + Vite build + dist/i18n/catalogue audits
npm run test:e2e    # Optional Playwright real-browser E2E tests
```
