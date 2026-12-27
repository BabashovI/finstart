# AGENTS.md — FinStart

Guidance for agents working in this repository. Read this before changing code.

## What this is

FinStart is a full-stack personal-finance learning app:

- **8 lessons + 16 quiz questions** (11 lesson quick-checks + 5-question final review)
- **My money**: plan (income, needs, wants, emergency fund, credit card), monthly spending tracker, per-month budgets
- **Your plan**: live dashboard, emergency-fund projection, payoff roadmap, debt priority grid, next actions
- **Multi-currency**: CZK (base), EUR, USD
- **Languages**: English and Czech (Čeština)
- Accounts, plans, expenses, budgets and progress live in SQLite on the server

The project is a git repository hosted on GitHub (`BabashovI/finstart`) and has **no frontend build step**. Keep the existing vanilla stack. `data/`, `node_modules/` and `.env` are git-ignored — never commit the database, dependencies or secrets.

## Stack

- Node.js 24 (requires ≥ 22.5 for `node:sqlite`), ES modules
- Express 5
- `node:sqlite` (`DatabaseSync`) — do not add `better-sqlite3` or another native SQLite module
- Vanilla HTML/CSS/JS frontend in `public/` (single IIFE in `public/app.js`, no bundler)
- Docker + Docker Compose for deployment

## Commands

```bash
npm install
npm start          # production-style local server on http://127.0.0.1:3000
npm run dev        # auto-reload (node --watch)
npm test           # node --test tests/*.test.mjs (offline; no external network)
docker compose up -d --build
docker compose ps
docker compose logs -f app
docker compose down        # keeps volume finstart_data
docker compose down -v     # DESTROYS volume/accounts
```

## File map

| Path | Responsibility |
|---|---|
| `server.js` | Entry point. Awaits the first live FX fetch (`ratesReady`) before listening; logs live/fallback rates; stops timer on shutdown. |
| `src/app.js` | Express app: security headers, JSON parsing, API-origin/CSRF check, auth (scrypt + hashed session tokens), demo account, currency conversion, all `/api/*` routes. |
| `src/db.js` | SQLite schema and lightweight startup migrations (notably `users.currency`). |
| `src/currency.js` | Supported currencies (`CZK`, `EUR`, `USD`), `sanitizeCurrency`, env fallback rates (`EUR_RATE_CZK`, `USD_RATE_CZK`). |
| `src/rates.js` | Live rates: CNB daily fixing → Frankfurter (ECB) → env fallback; 6-hour refresh; in-memory rates + `ratesInfo`. |
| `src/validation.js` | Input validation/normalization; currency-aware error messages; `HttpError`. |
| `public/index.html` | Auth screen, app shell, all lesson copy (English is the source text), language switches. |
| `public/i18n.js` | **Large runtime translation bundle**: `en`/`cs` strings, static DOM translation catalog, Czech quiz/attribute/demo-note translations, language API (`window.FinStartI18n`). Loaded before `app.js`. |
| `public/app.js` | API client, auth UI, language/theme/currency state, quizzes, dashboard/lessons/plan/roadmap, tracker, budgets, CSV, print, mobile nav. |
| `public/styles.css` | Design tokens, light/dark themes, responsive + print styles. |
| `tests/api.test.mjs` | API integration tests (offline, `liveRates: false`). |
| `tests/rates.test.mjs` | FX parser, provider fallback, live/fallback API tests using fake fetchers. |
| `Dockerfile`, `compose.yaml` | Production image and single-service deployment (`finstart:latest`, port 3000, volume `finstart_data`). |

## Core invariants — do not break these

### Money storage & currency

- **All monetary amounts are stored in whole CZK** in SQLite (`plans`, `transactions`, `budgets`). API input/output uses the account's currency (`users.currency`) and converts via `toBaseAmount` / `fromBaseAmount` in `src/app.js`.
- `users.currency` is `CZK` | `EUR` | `USD`, default `CZK`. `src/db.js` auto-adds the column on older databases.
- Conversion uses live rates when available (`CNB` → `Frankfurter`), else env fallback (`EUR_RATE_CZK=25`, `USD_RATE_CZK=23`). `RATES_LIVE=0` forces env fallback.
- `GET /api/state` returns `{ user, currency, rates, ratesInfo, plan, transactions, budgets, progress }`. `rates` is CZK per 1 unit; `ratesInfo` has `source`, `sourceLabel`, `live`, `asOf`, `fetchedAt`.
- If a background refresh fails after a live success, **keep last live rates**; if no live fetch has ever succeeded, use env rates.
- All API/test helpers must keep tests offline: `tests/api.test.mjs` `startServer` passes `liveRates: false`. Never let `npm test` depend on the internet.
- Whole-unit rounding is intentional; switching currencies back and forth may shift a value by a unit or two. Do not "fix" this by storing fractional floats without a deliberate migration.

### Auth & security

- Passwords: `scrypt` with per-user salt (`scrypt$salt$hash`). Session tokens: random 32 bytes, stored as SHA-256 hash in `sessions`, cookie `finstart_session` (`HttpOnly`, `SameSite=Lax`, optional `Secure` via `COOKIE_SECURE=1`).
- All mutations under `/api` pass through the origin check in `src/app.js` (rejects cross-site `Origin` / `Sec-Fetch-Site: cross-site`). New mutation routes mounted elsewhere must keep this protection.
- All user-data SQL must be scoped by `user_id`; use prepared statements only. Never interpolate user input into SQL.
- Auth endpoints are rate-limited in memory; keep 401 messages generic.
- Error handler must not leak stack traces. API 404s return JSON.

### Frontend

- CSP is strict: `script-src 'self'` — no inline scripts, no CDN scripts. New JS must be local files loaded with `<script src="...">`.
- `public/app.js` is an IIFE; all DOM IDs and data attributes used by it must stay stable. Current key hooks: `data-currency-select`, `data-currency-label`, `data-currency-unit` (values `nom`/`dat`), `data-czk`, `data-set-lang`, `data-lang-switch`, `data-lang-toggle`, `data-auth-tab`, `data-quiz`, `data-qid`, `data-check`, `data-theme-toggle`.
- Currency selects exist in the sidebar and in **My money → Monthly plan**; both share `[data-currency-select]` and are synced in `applyCurrencyUI()`.
- Currency UI placeholders come from `FIELD_PLACEHOLDER_VALUES` + `t("form.example", …)`; don't hardcode `e.g.` in `app.js`.
- Number/percent/date formatting depends on the active language via `locale()` and `formatPct()`; English output must stay byte-for-byte compatible with the existing assertions (e.g., `20,749 CZK`, `24.1%`, `3 of 8 lessons complete`).

### i18n (English + Czech)

- Default language: saved `localStorage["finstart-lang"]`, otherwise browser `navigator.languages[0]` starting with `cs` → `cs`, else `en`. `document.documentElement.lang` is kept in sync.
- Switching language: `setLanguage()` in `public/app.js` calls `I18n.setLanguage()`, updates controls, then re-renders dynamic UI (`renderAll()` or `setAuthMode()`). Static DOM is translated by `I18n.applyStatic()`.
- **Static HTML** stays English in `public/index.html`. `public/i18n.js` contains `DATA.staticPairs` (`[englishInnerHTML, czechInnerHTML]`). At boot, `I18n` builds a catalog by matching each element's trimmed `innerHTML` top-down; switching back restores the English original. Consequences:
  - If you change visible English copy in `index.html`, you must update the matching English key in `DATA.staticPairs` (otherwise Czech silently stays English / stops matching).
  - Czech HTML values must preserve dynamic IDs, `data-*` attributes and markup required by JS (e.g., `<span data-czk="12000">`, `<span data-currency-label="">`, `data-currency-unit="dat"`).
  - Elements with `select` options are translated explicitly in `DATA.staticPairs` (currency names + expense categories).
- **Dynamic strings**: `t("key", vars)` for plain strings, `tCount("key", count, vars)` for count-dependent strings. English and Czech keys live in `DATA.en` / `DATA.cs` inside `public/i18n.js` (the readable source used to generate this bundle is not kept in the repo). Every key must exist in both languages.
  - English plural entries are `{ one, other }`; Czech entries are `{ one, few, other }` (use `Intl.PluralRules("cs-CZ")`: 1 = one, 2–4 = few, 0/5+ = other). `tCount` falls back safely but prefers all three forms.
  - When adding a new dynamic string, add the key to both dictionaries and use `t()` in `app.js`; verify English output is unchanged.
- **Quiz translations**: `DATA.quizzesCs` keyed by question id (`l1-q1`, …, `review-q5`). Keep money placeholders as `[[10000]]`, `[[60000]]`, etc.; `localizeText()` converts them using current currency/rates. Correct option indices are shared with `QUIZZES` in `app.js` — never reorder options without updating `correct`.
- **Static UI attributes** (`aria-label`, `title`, `placeholder`, `alt`): `DATA.attrsCs` maps English values to Czech. Dynamic `aria-label`s built in JS must use `t()`.
- **Server errors**: API returns English; the client maps known messages via `I18n.serverError()`. Add new server error messages to `DATA.serverErrorsCs` or the regex fallbacks in `i18n.js` so Czech users don't see raw English.
- **Demo notes** (e.g. `"Groceries"`, `"Home insurance"`) are generated in English on the server; Czech display translates known demo notes through `I18n.demoNote()` (`DATA.demoNotesCs`) in tracker/CSV. User-typed notes stay as entered.
- Czech copy uses **tykání** (2nd person singular: „Zadej…“, „Tvoje mzda…“). Keep tone consistent. Use `RPSN` for APR, `Nouzový fond` for emergency fund, `Čisté jmění` for net worth.
- Do not translate: brand `FinStart`, currency codes `CZK`/`EUR`/`USD`, `CZK` rate notation, file names.

## Testing & verification

- `npm test` runs both test files. Tests must pass offline and must not mutate production data.
- API tests use `createApp({ dbPath, liveRates: false, ... })`. For live-rate tests, pass `liveRates: true` with a fake `fetcher` and `await bundle.ratesReady`.
- New API behavior needs tests in `tests/*.test.mjs`; keep existing assertions for English strings/numbers intact unless intentionally changing behavior.
- Frontend changes have no automated repo test; verify in a real browser:
  - **EN and CS**, light and dark themes, desktop (~1440×1000) and mobile (~390×844)
  - auth screen (login/register), demo login, plan load/save, expense + budget + CSV, quiz answer/retry, language switch (both directions), currency switch, reload persistence
  - check console errors, horizontal overflow, and `i18n` leftovers in Czech
  - axe-core / accessible-name checks were used previously; keep `0` axe violations and keyboard-accessible controls
- Static checks used: `node --check public/app.js`, `node --check public/i18n.js`, `node --check src/*.js`, `docker compose config --quiet`.
- After Docker changes: `docker compose up -d --build`, confirm `healthy` and check logs for live FX line or env fallback.

## Environment variables

`PORT`, `HOST`, `DB_PATH`, `DEMO_ENABLED`, `SESSION_DAYS`, `COOKIE_SECURE`, `TRUST_PROXY`, `RATES_LIVE`, `EUR_RATE_CZK`, `USD_RATE_CZK`, `APP_PORT` (Compose host port only). Compose overrides `HOST=0.0.0.0`, `PORT=3000`, `DB_PATH=/app/data/finstart.db` inside the container. See `.env.example` and `README.md`.

## Conventions & pitfalls

- Keep the existing design system: CSS variables in `:root` / `[data-theme="dark"]`, `--muted: #5a675f` in light mode (contrast-tested), pill badges, `.panel` cards, `.btn` variants.
- Use `t()` for every user-visible dynamic string; don't add raw English strings in `app.js` or raw Czech/English constants in HTML unless they are covered by `i18n.js`.
- `data-currency-unit` spans exist only in lesson 2; `applyCurrencyUI()` sets them from `I18n.unit(currency, form)` (`nom`/`dat`). Czech needs dative forms for „Dej úkol i koruně/euru/dolaru.“
- `monthLabel()`/`shortDate()`/`formatRateDate()` are locale-aware; don't hardcode `"en-US"`/`"en-GB"` for display.
- CSV exports are UTF-8 with BOM, Czech headers when UI is Czech, and convert demo notes via `localizedDemoNote()`.
- Budget switching warns via `window.confirm(t("currency.unsavedConfirm"))` when the plan/budget form is dirty; keep that protection if you change the money forms.
- Demo login regenerates randomized data in a **random supported currency** (or optional `currency` body); do not rely on fixed demo values in tests.
- Don't commit `data/`, `.env`, `node_modules/`, or temp files. `.dockerignore` excludes them from the image.
- When behavior, env vars, API routes or setup change, update `README.md` in the same change.
