# FinStart — full-stack financial literacy & monthly spending tracker

FinStart is a full-stack learning app: **8 lessons + 16 quiz questions**, a salary/spending plan, and a **month-by-month spending tracker with budgets** — in **CZK, EUR or USD** and in **English or Czech (Čeština)**. Accounts, plans, expenses, budgets and learning progress are stored in SQLite on the server, so each user's data is private and survives reloads, restarts and different browsers.

**Stack:** Node.js 24 · Express 5 · built-in `node:sqlite` · vanilla HTML/CSS/JS. No frontend build step and no native SQLite build step.

## Quick start

Requirements: **Node.js 22.5+** (tested on Node 24).

```bash
npm install
npm start
```

Open **http://127.0.0.1:3000**.

- Click **Explore the demo account** to get a freshly randomized demo profile: currency (CZK, EUR or USD), salary, spending, card balance, current-month transactions, category + total budgets and partial lesson/quiz progress. Every demo login resets the demo with different values.
- Or click **Create account** to register a fresh account and pick **CZK**, **EUR** or **USD** as its currency. New accounts start empty — use **My money → Load example** if you want to start from the course example plan (converted to your currency). Switch currency any time from the sidebar or the **My money** plan header.
- Switch the interface between **English** and **Čeština** with the **EN / CZ** control on the auth card or in the sidebar footer, or with the language button in the mobile top bar. The choice is remembered in the browser (`finstart-lang`); Czech is selected automatically when the browser language is Czech.
- To develop with auto-reload: `npm run dev`.
- To run the test suite: `npm test`.

## Deploy with Docker Compose

Requires Docker Engine / Docker Desktop with Compose v2.

```bash
# optional: copy and edit settings (Compose reads .env automatically)
cp .env.example .env

docker compose up -d --build
docker compose ps
docker compose logs -f app
```

Open **http://localhost:3000** (or `${APP_PORT}` if you changed it in `.env`).

- **Data persistence:** SQLite lives in the named volume `finstart_data` mounted at `/app/data`. It survives container recreation, upgrades and host reboots.
- **Health check:** the container is marked `healthy` when `GET /api/health` succeeds; `docker compose ps` shows the status.
- **Hardening in `compose.yaml`:** runs as the non-root `node` user, read-only root filesystem, `tmpfs` for `/tmp`, all Linux capabilities dropped, `no-new-privileges`, graceful shutdown (`stop_grace_period: 10s`), `init: true`, and log rotation (3 × 10 MB).
- **Update after code changes:** `docker compose up -d --build` (recreates the container; the volume and accounts are kept).
- **Live exchange rates:** the container fetches current EUR/USD rates over HTTPS on startup and every 6 hours. If outbound internet is blocked, it automatically falls back to `EUR_RATE_CZK` / `USD_RATE_CZK` from `.env` (defaults 25/23). Set `RATES_LIVE=0` to force offline env rates.
- **Stop:** `docker compose down` (keeps the volume). Add `-v` only if you intentionally want to delete all accounts and data.
- **npm shortcuts:** `npm run docker:up`, `npm run docker:down`, `npm run docker:logs`, `npm run docker:build`.

### Production checklist

1. Put the app behind an HTTPS reverse proxy (Caddy, Nginx, Traefik, etc.) and set `COOKIE_SECURE=1` in `.env`; set `TRUST_PROXY=1` if the proxy sets `X-Forwarded-For`/`X-Forwarded-Proto`.
2. Set `DEMO_ENABLED=0` unless you want the public demo login available; when disabled the demo button returns a clear error.
3. Change `APP_PORT` or bind the container only to `127.0.0.1` in your proxy/firewall; the container itself listens on `3000`.
4. Back up the named volume regularly. Stop the app for a consistent SQLite copy:
   ```bash
   docker compose stop app
   docker run --rm -v finstart_data:/data -v /path/to/backups:/backup alpine \
     tar czf /backup/finstart-$(date +%F).tar.gz -C /data .
   docker compose start app
   ```
   Restore by extracting a backup into the volume with the app stopped (clear `/data` first).

> `HOST`, `PORT` and `DB_PATH` values in `.env` are used for local `node` runs. Compose deliberately overrides them inside the container (`0.0.0.0:3000`, `/app/data/finstart.db`).

## Features

### Accounts & auth
- Email + password registration and login, logout, session restore on refresh.
- Passwords hashed with **scrypt** (unique salt per user); session tokens are random, stored hashed in SQLite, and sent in an `HttpOnly`, `SameSite=Lax` cookie.
- Each user has isolated plan, transactions, monthly budgets, learning progress and a currency preference.
- Demo account is optional and can be disabled in production. Every `POST /api/auth/demo` regenerates a fresh randomized profile — a random supported currency plus income equivalent to 48,000–112,000 CZK, randomized needs/wants, emergency fund, card balance, 6–11 current-month expenses, budgets and progress; the shared demo account is reset on each demo login, so don't store real data in it.

### Multi-currency (CZK · EUR · USD)
- Pick **CZK**, **EUR** or **USD** during registration, or switch at any time from the **sidebar currency picker** or the **My money → Monthly plan** header. The choice is saved to your account and restored on every login/device.
- Switching currency converts your plan, expenses, budgets, dashboard, lessons, roadmap, checklist, CSV export and quiz examples, so every figure in the app stays in one currency.
- Amounts are stored in whole CZK as the base unit and returned by the API in the account's currency, so switching never loses data. `users.currency` is added automatically to older SQLite databases on startup.
- Conversion uses **live CZK reference rates** fetched by the server from the web:
  - on startup (before the server accepts requests) and every 6 hours it requests the official **Czech National Bank (CNB)** daily fixing;
  - if CNB is unreachable or returns invalid data, it tries **Frankfurter** (ECB reference rates);
  - if both web sources fail (no internet, timeout, bad response), it uses the offline fallback from env: `EUR_RATE_CZK` and `USD_RATE_CZK` (defaults `25` and `23`);
  - set `RATES_LIVE=0` to always use the env fallback without calling the web.
  If a background refresh fails after a live fetch had already succeeded, the last known live rates stay active until the next successful refresh.
- The active source is returned in `GET /api/state` as `rates` and `ratesInfo`, and shown in **My money** next to the currency selector — e.g. `Live rates · Czech National Bank (CNB) · 23 Dec 2026: 1 EUR = 24.47 CZK · 1 USD = 22.915 CZK.` or `Offline — live rates unavailable; using fallback rates: ...`.
- Because amounts are rounded to whole units of the selected currency, switching back and forth can move a value by a unit or two.
- Course examples and quiz amounts written in CZK convert to the active currency using the same live/fallback rates.

### Languages — English & Čeština
- The whole app is available in **English** and **Czech**: auth screens, navigation, dashboard, all 8 lessons, all 16 quiz questions (prompts, options, explanations, review results), My money, budgets, spending tracker, roadmap, debt grid, “What next?” checklists, CSV export, print view, validation messages and toast notifications.
- **Switching:** **EN / CZ** segmented control on the auth card and in the sidebar footer, plus a compact language toggle in the mobile top bar. The choice is saved in `localStorage` (`finstart-lang`); without a saved choice, a Czech browser language selects Czech and everything else selects English.
- **Localized formatting:** numbers use Czech thousands/decimal separators (`57 500 CZK`, `24,7 %`), dates and month names are localized (`prosinec 2026`, `27. 12.`), and currency unit names inflect in Czech lesson text („Dej úkol i koruně / euru / dolaru“).
- **Server messages** are returned in English by the API and mapped to Czech on the client for known auth/validation errors; **demo transaction notes** (e.g. “Groceries”, “Home insurance”) are translated for display and CSV, while user-typed notes stay as entered.
- **Implementation:** `public/i18n.js` (loaded before `app.js`) holds both string dictionaries, a static-DOM translation catalog matched against the English source markup in `index.html`, Czech quiz translations and currency unit forms. English remains the default/source language in `index.html`.
- **Adding a string:** dynamic strings use `t("key", vars)` / `tCount("key", count, vars)` in `public/app.js`; add the key to both `en` and `cs` dictionaries in `public/i18n.js`. Czech plural entries use `{ one, few, other }`; quiz money placeholders use `[[10000]]` tokens. See `AGENTS.md` for the full checklist and pitfalls.

### My money — plan
Enter monthly net salary, needs & obligations, life & wants, emergency fund, card balance and card limit. A live preview shows surplus, savings rate and 3-month fund target before saving. **Load example**, **Save plan** and **Undo changes** buttons included.

### Monthly spending tracker + options
- **Add expenses**: amount, date, category and optional note.
- **Month navigation**: previous/next buttons + month picker.
- **Monthly stats**: logged this month, budget left, left from salary, largest category.
- **Category breakdown**: month share bars, plus spent vs. limit when a category budget is set; over-budget categories turn red.
- **Monthly budget options (saved per month)**:
  - total monthly spending limit, and/or per-category limits for all 10 categories;
  - live budget-left preview while typing;
  - **Copy last month** fills the form from the previous month's saved budgets;
  - **Clear budgets** removes a month's budgets;
  - if no total limit is set, the sum of category budgets is used as the effective total.
- **Export CSV** for the selected month (UTF-8 with BOM, ready for Excel).
- Delete individual expenses to fix mistakes.

### Learning & quizzes
- 8 lessons: money basics, budgeting, saving & emergency fund, debt & credit, banks & inflation, investing basics, taxes & insurance, goals & net worth.
- Personal numbers inside lessons, dashboard, plan, payoff roadmap, debt grid and “What next?” actions recalculate from the saved plan.
- 11 lesson quick-check questions with instant feedback and retry + 5-question final review with score.
- Completed lessons, quiz answers and “What next?” checklists are saved to the user's account.
- Handles empty starter plans, zero card balance, deficits and fully funded goals.

### Interface
- Bilingual English / Czech UI with a remembered language choice, light/dark theme toggle, responsive mobile layout with accessible off-canvas menu, keyboard-friendly controls, Print / Save as PDF, and a learning-progress reset that keeps plan, budgets and spending.
- Accessibility & UX polish: light/dark palettes meet WCAG AA contrast, form controls and icon buttons have accessible names, lesson tables are keyboard-scrollable regions, headings follow a logical order, over-budget categories carry a visible `OVER` tag (not color alone), and switching currency with unsaved My Money edits asks before reloading the saved plan/budgets.

## Environment variables

Copy `.env.example` to `.env` and run `node --env-file=.env server.js` if you prefer a file.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` to allow other devices on your network |
| `DB_PATH` | `data/finstart.db` | SQLite database file (created automatically) |
| `DEMO_ENABLED` | `1` | Set to `0` to disable the demo login and seeding |
| `SESSION_DAYS` | `30` | Session lifetime in days |
| `COOKIE_SECURE` | `0` | Set to `1` when serving over HTTPS so the cookie gets the `Secure` flag |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy (for correct client IPs) |
| `RATES_LIVE` | `1` | Set to `0` to disable web FX rate fetching and always use the env fallback rates |
| `EUR_RATE_CZK` | `25` | Offline fallback rate: CZK per 1 EUR, used when live web rates are unavailable |
| `USD_RATE_CZK` | `23` | Offline fallback rate: CZK per 1 USD, used when live web rates are unavailable |
| `APP_PORT` | `3000` | **Docker Compose only:** host port published to the container's port 3000 |

Example (PowerShell): `$env:PORT=8080; $env:DEMO_ENABLED='0'; npm start`

## Project structure

```
server.js              entry point — starts HTTP server
src/
  app.js               Express app: auth, API routes, security middleware, demo seed, currency conversion
  db.js                node:sqlite database + schema + lightweight migrations
  currency.js          supported currencies (CZK/EUR/USD) + env fallback rates
  rates.js             live FX rates from CNB → Frankfurter, env fallback, 6-hour refresh
  validation.js        server-side input validation/normalization
public/
  index.html           auth screen + full app markup and lesson content (English source text)
  styles.css           design system, responsive + print styles
  i18n.js              EN + CS runtime strings, static translation catalog, quizzes, language API
  app.js               API client, auth UI, language/currency/theme state, quizzes, dynamic plan, tracker, budgets
tests/
  api.test.mjs         Node test-runner API integration tests (13 tests)
  rates.test.mjs       live rate parsers, provider fallback and live-rate API tests (6 tests)
data/                  SQLite database lives here at runtime (git-ignored)
Dockerfile             production image (node:24-bookworm-slim, non-root user)
compose.yaml           single-service deployment with named volume + healthcheck
.dockerignore          keeps node_modules, data, tests and secrets out of the image
AGENTS.md              guide for future coding agents: invariants, i18n, testing, pitfalls
package.json
.env.example
```

## API overview

All `/api` routes return JSON. Mutations require the session cookie and are rejected when `Origin` or `Sec-Fetch-Site` indicates a cross-site request.

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | — | Health check |
| POST | `/api/auth/register` | — | Create account (optional `currency`: `CZK`/`EUR`/`USD`, default `CZK`), start session |
| POST | `/api/auth/login` | — | Log in |
| POST | `/api/auth/logout` | — | End session |
| GET | `/api/auth/session` | — | Session probe (`{authenticated, user}`); `user` includes `currency` |
| GET | `/api/auth/me` | ✓ | Current user (includes `currency`) |
| POST | `/api/auth/demo` | — | Log into randomized demo account (optional `currency`; otherwise a random supported currency) |
| GET | `/api/state` | ✓ | Full user state: `{user, currency, rates, ratesInfo, plan, transactions, budgets, progress}` — amounts in the account currency |
| PUT | `/api/currency` | ✓ | Switch account currency (`{currency}`) between `CZK`, `EUR`, `USD`; existing values convert |
| PUT | `/api/plan` | ✓ | Create/replace plan (amounts in the account currency) |
| GET | `/api/transactions?month=YYYY-MM` | ✓ | List transactions in the account currency (optionally one month) |
| POST | `/api/transactions` | ✓ | Add expense in the account currency |
| DELETE | `/api/transactions/:id` | ✓ | Delete own expense |
| PUT | `/api/progress` | ✓ | Save completed lessons, quiz answers, checklist |
| PUT | `/api/budgets` | ✓ | Save budgets for one month in the account currency |
| DELETE | `/api/budgets/:month` | ✓ | Clear budgets for one month |

Validation limits: amounts are rounded to whole units of the account currency, non-negative (expenses ≥ 1), note max 60 characters, month format `YYYY-MM`, valid calendar dates only, category IDs limited to the 10 tracker categories. Currency codes are limited to `CZK`, `EUR`, `USD`. Conversion rates are returned in `GET /api/state` as `rates` (CZK per 1 unit; `CZK` is always `1`) and `ratesInfo` (`{source, sourceLabel, live, asOf, fetchedAt}`, where `source` is `cnb`, `frankfurter` or `env`).

## Data & security notes

- SQLite file: `data/finstart.db` (WAL mode; created on first run). Tables: `users`, `sessions`, `plans`, `transactions`, `progress`, `budgets`.
- Monetary values are stored in whole CZK as the base unit; `users.currency` stores the display/account currency (`CZK`, `EUR` or `USD`, default `CZK`). Older databases without the `currency` column are migrated automatically on startup.
- Conversion rates come from the web when available: CNB daily fixing first, then Frankfurter (ECB reference rates). If both fail, the server falls back to `EUR_RATE_CZK` / `USD_RATE_CZK` from env (defaults 25/23). Rates refresh in memory every 6 hours; no external API key is needed. API input/output uses the account currency, while storage stays in CZK.
- All SQL uses prepared statements; every user data query is scoped by `user_id`.
- Auth endpoints have a basic in-memory rate limit (80 attempts per IP per 10 minutes).
- Security headers include CSP (`script-src 'self'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`.
- For an internet-facing deployment: serve over HTTPS, set `COOKIE_SECURE=1`, set `DEMO_ENABLED=0`, set a strong reverse-proxy setup (`TRUST_PROXY=1` if applicable), and back up your SQLite file.
- The previous browser-local version stored data in `localStorage`; that data is not automatically imported into server accounts. Use **Load example** or enter your plan in a new account.

## Tests

```bash
npm test
```

Covers health/static/CSP headers, registration/login/logout/session invalidation, plan validation, transaction CRUD + month filtering + cross-user isolation, budget upsert/delete/isolation, progress validation/isolation, origin checks, randomized demo data (including random/explicit currency) + reset-on-login + disable flag, multi-currency registration/conversion/switching/isolation, legacy database migration, and persistence of data + currency across app restarts with a real SQLite file. `rates.test.mjs` adds CNB/Frankfurter parsing, live CNB preference, CNB → Frankfurter → env fallback, keeping last live rates after a failed refresh, and live/fallback conversions through the API with fake fetchers (19 tests total, no external network needed).

Frontend and bilingual behavior are verified in a real browser (desktop + mobile, light + dark, EN + CS): auth, demo login, lessons/quizzes, expense/budget/CSV flows, currency switching, language switching in both directions, reload persistence, no horizontal overflow and no axe-core accessibility violations.

The site is general financial education, not individual financial advice.
