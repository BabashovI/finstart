import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../src/app.js";

let ctx;
let base;
let demoCtx;

async function startServer(dbPath, options = {}) {
  // Tests are offline unless they explicitly opt into live rates with a fake fetcher.
  const bundle = createApp({ dbPath, liveRates: false, ...options });
  const server = await new Promise((resolve) => {
    const listener = bundle.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  return { bundle, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopServer(target) {
  try {
    target.bundle.rateService?.stop();
  } catch (error) {}
  await new Promise((resolve) => target.server.close(resolve));
  try {
    target.bundle.db.close();
  } catch (error) {}
}

function sessionCookie(response) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const match = cookies.find((value) => value.startsWith("finstart_session="));
  return match ? match.split(";")[0] : null;
}

async function request(targetBase, { method = "GET", path: urlPath, cookie, body, rawBody, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (cookie) requestHeaders.Cookie = cookie;
  let payload;
  if (rawBody !== undefined) {
    requestHeaders["Content-Type"] = requestHeaders["Content-Type"] || "application/json";
    payload = rawBody;
  } else if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${targetBase}${urlPath}`, { method, headers: requestHeaders, body: payload });
  const text = await response.text();
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      parsed = text;
    }
  }
  return { response, status: response.status, body: parsed, headers: response.headers, cookie: sessionCookie(response) };
}

async function registerUser(targetBase, name, email, password = "password123", currency) {
  const body = { name, email, password };
  if (currency) body.currency = currency;
  const result = await request(targetBase, { method: "POST", path: "/api/auth/register", body });
  assert.equal(result.status, 201, `register failed: ${JSON.stringify(result.body)}`);
  assert.ok(result.cookie, "expected session cookie");
  return { cookie: result.cookie, user: result.body.user };
}

before(async () => {
  ctx = await startServer(":memory:", { demoEnabled: true });
  base = ctx.base;
});

after(async () => {
  await stopServer(ctx);
  if (demoCtx) await stopServer(demoCtx);
});

/* ------------------------------------------------------------------ */
test("serves the frontend, health check, security headers and JSON errors", async () => {
  const health = await request(base, { path: "/api/health" });
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const page = await request(base, { path: "/" });
  assert.equal(page.status, 200);
  assert.match(String(page.body), /FinStart/);
  assert.match(String(page.body), /id="auth-screen"/);
  assert.match(String(page.body), /<script src="i18n\.js"><\/script>\s*<script src="app\.js"><\/script>/);
  assert.match(String(page.body), /data-set-lang="cs"/);
  assert.match(String(page.body), /data-lang-toggle/);

  const i18nAsset = await request(base, { path: "/i18n.js" });
  assert.equal(i18nAsset.status, 200);
  assert.match(String(i18nAsset.body), /FinStartI18n/);
  assert.match(String(i18nAsset.body), /"cs":/);

  const csp = page.headers.get("content-security-policy") || "";
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal(page.headers.get("referrer-policy"), "same-origin");
  assert.equal(page.headers.get("x-powered-by"), null);

  const missing = await request(base, { path: "/api/does-not-exist" });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, "API route not found.");

  const badJson = await request(base, { method: "POST", path: "/api/auth/login", rawBody: "{not json" });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error, "Invalid JSON body.");
});

/* ------------------------------------------------------------------ */
test("registration validates input, hashes passwords, sets a safe cookie and enforces unique emails", async () => {
  const noName = await request(base, { method: "POST", path: "/api/auth/register", body: { name: "", email: "a@example.com", password: "password123" } });
  assert.equal(noName.status, 400);
  assert.match(noName.body.error, /Name is required/);

  const badEmail = await request(base, { method: "POST", path: "/api/auth/register", body: { name: "A", email: "not-an-email", password: "password123" } });
  assert.equal(badEmail.status, 400);
  assert.match(badEmail.body.error, /valid email/);

  const shortPassword = await request(base, { method: "POST", path: "/api/auth/register", body: { name: "A", email: "short@example.com", password: "short" } });
  assert.equal(shortPassword.status, 400);
  assert.match(shortPassword.body.error, /at least 8/);

  const reservedEmail = await request(base, { method: "POST", path: "/api/auth/register", body: { name: "Fake Demo", email: "demo@finstart.local", password: "password123" } });
  assert.equal(reservedEmail.status, 400);
  assert.match(reservedEmail.body.error, /reserved/);

  const created = await request(base, {
    method: "POST",
    path: "/api/auth/register",
    body: { name: "  Alice   Example  ", email: "Alice@Example.com", password: "correct-horse-1" }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.user.name, "Alice Example");
  assert.equal(created.body.user.email, "alice@example.com");
  assert.equal(created.body.user.password_hash, undefined);
  assert.equal(created.body.user.password, undefined);
  assert.ok(created.cookie.startsWith("finstart_session="));
  const rawCookie = created.headers.getSetCookie().find((value) => value.startsWith("finstart_session="));
  assert.match(rawCookie, /HttpOnly/i);
  assert.match(rawCookie, /SameSite=Lax/i);
  assert.match(rawCookie, /Path=\//i);

  // Password must not be stored in plaintext.
  const row = ctx.bundle.db.prepare("SELECT password_hash FROM users WHERE email = ?").get("alice@example.com");
  assert.match(row.password_hash, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.ok(!row.password_hash.includes("correct-horse-1"));

  const duplicate = await request(base, { method: "POST", path: "/api/auth/register", body: { name: "Other", email: "ALICE@example.com", password: "anotherpass1" } });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.body.error, /already exists/);
});

test("login, me, logout and session invalidation", async () => {
  const alice = (await request(base, { method: "POST", path: "/api/auth/login", body: { email: "alice@example.com", password: "correct-horse-1" } }));
  assert.equal(alice.status, 200);
  assert.equal(alice.body.user.email, "alice@example.com");
  assert.ok(alice.cookie);

  const me = await request(base, { path: "/api/auth/me", cookie: alice.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.name, "Alice Example");

  const sessionProbe = await request(base, { path: "/api/auth/session", cookie: alice.cookie });
  assert.equal(sessionProbe.status, 200);
  assert.equal(sessionProbe.body.authenticated, true);
  assert.equal(sessionProbe.body.user.email, "alice@example.com");

  const anonymousProbe = await request(base, { path: "/api/auth/session" });
  assert.equal(anonymousProbe.status, 200);
  assert.equal(anonymousProbe.body.authenticated, false);
  assert.equal(anonymousProbe.body.user, null);

  const noAuth = await request(base, { path: "/api/auth/me" });
  assert.equal(noAuth.status, 401);

  const upperEmail = await request(base, { method: "POST", path: "/api/auth/login", body: { email: "ALICE@EXAMPLE.COM", password: "correct-horse-1" } });
  assert.equal(upperEmail.status, 200);

  const wrongPassword = await request(base, { method: "POST", path: "/api/auth/login", body: { email: "alice@example.com", password: "wrong-password" } });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.error, "Incorrect email or password.");

  const unknownEmail = await request(base, { method: "POST", path: "/api/auth/login", body: { email: "nobody@example.com", password: "whatever123" } });
  assert.equal(unknownEmail.status, 401);
  assert.equal(unknownEmail.body.error, "Incorrect email or password.");

  const loggedOut = await request(base, { method: "POST", path: "/api/auth/logout", cookie: alice.cookie });
  assert.equal(loggedOut.status, 200);
  assert.equal(loggedOut.body.ok, true);

  const afterLogout = await request(base, { path: "/api/auth/me", cookie: alice.cookie });
  assert.equal(afterLogout.status, 401);
  const stateAfterLogout = await request(base, { path: "/api/state", cookie: alice.cookie });
  assert.equal(stateAfterLogout.status, 401);
});

/* ------------------------------------------------------------------ */
test("new accounts start empty and the plan endpoint validates and saves data", async () => {
  const bob = await registerUser(base, "Bob", "bob@example.com");

  const initial = await request(base, { path: "/api/state", cookie: bob.cookie });
  assert.equal(initial.status, 200);
  assert.equal(initial.body.user.email, "bob@example.com");
  assert.deepEqual(initial.body.plan, { income: 0, needs: 0, wants: 0, emergencyFund: 0, creditCard: 0, creditLimit: 0 });
  assert.deepEqual(initial.body.transactions, []);
  assert.deepEqual(initial.body.budgets, {});
  assert.deepEqual(initial.body.progress, { completed: [], answers: {}, checklist: {} });

  const unauthenticated = await request(base, { method: "PUT", path: "/api/plan", body: { income: 1 } });
  assert.equal(unauthenticated.status, 401);

  const zeroIncome = await request(base, { method: "PUT", path: "/api/plan", cookie: bob.cookie, body: { income: 0, needs: 100, wants: 0 } });
  assert.equal(zeroIncome.status, 400);
  assert.match(zeroIncome.body.error, /above 0/);

  const negativeNeeds = await request(base, { method: "PUT", path: "/api/plan", cookie: bob.cookie, body: { income: 50000, needs: -1, wants: 0 } });
  assert.equal(negativeNeeds.status, 400);
  assert.match(negativeNeeds.body.error, /cannot be negative/);

  const badType = await request(base, { method: "PUT", path: "/api/plan", cookie: bob.cookie, body: { income: "abc", needs: 0, wants: 0 } });
  assert.equal(badType.status, 400);

  const plan = { income: 60000, needs: 30000, wants: 10000, emergencyFund: 20000, creditCard: 5000, creditLimit: 20000 };
  const saved = await request(base, { method: "PUT", path: "/api/plan", cookie: bob.cookie, body: plan });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.plan, plan);

  const state = await request(base, { path: "/api/state", cookie: bob.cookie });
  assert.deepEqual(state.body.plan, plan);
});

/* ------------------------------------------------------------------ */
test("transactions validate, filter by month, delete and stay isolated per user", async () => {
  const bobLogin = await request(base, { method: "POST", path: "/api/auth/login", body: { email: "bob@example.com", password: "password123" } });
  const bob = bobLogin.cookie;
  const carol = (await registerUser(base, "Carol", "carol@example.com")).cookie;

  const invalid = [
    [{ date: "2026-03-05", category: "food", amount: 0, note: "" }, /at least 1 CZK/],
    [{ date: "2026-03-05", category: "food", amount: -50, note: "" }, /at least 1 CZK/],
    [{ date: "2026-03-05", category: "crypto", amount: 100, note: "" }, /valid expense category/],
    [{ date: "2026-02-31", category: "food", amount: 100, note: "" }, /valid date/],
    [{ date: "2026-03-05", category: "food", amount: "abc", note: "" }, /must be a number/]
  ];
  for (const [body, pattern] of invalid) {
    const result = await request(base, { method: "POST", path: "/api/transactions", cookie: bob, body });
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.match(result.body.error, pattern);
  }

  const longNote = "x".repeat(100);
  const first = await request(base, { method: "POST", path: "/api/transactions", cookie: bob, body: { date: "2026-03-05", category: "food", amount: 500, note: "  Lidl   groceries  " } });
  assert.equal(first.status, 201);
  assert.match(first.body.transaction.id, /^tx_/);
  assert.equal(first.body.transaction.note, "Lidl groceries");
  assert.equal(first.body.transaction.amount, 500);

  const longResult = await request(base, { method: "POST", path: "/api/transactions", cookie: bob, body: { date: "2026-03-01", category: "housing", amount: 10000.4, note: longNote } });
  assert.equal(longResult.status, 201);
  assert.equal(longResult.body.transaction.amount, 10000);
  assert.equal(longResult.body.transaction.note.length, 60);

  const april = await request(base, { method: "POST", path: "/api/transactions", cookie: bob, body: { date: "2026-04-12", category: "fun", amount: 300, note: "" } });
  assert.equal(april.status, 201);

  const march = await request(base, { path: "/api/transactions?month=2026-03", cookie: bob });
  assert.equal(march.status, 200);
  assert.equal(march.body.transactions.length, 2);
  assert.equal(march.body.transactions[0].date, "2026-03-05");
  assert.equal(march.body.transactions[1].date, "2026-03-01");

  const all = await request(base, { path: "/api/transactions", cookie: bob });
  assert.equal(all.body.transactions.length, 3);

  const badMonth = await request(base, { path: "/api/transactions?month=2026-13", cookie: bob });
  assert.equal(badMonth.status, 400);

  // Carol cannot see or delete Bob's transactions.
  const carolState = await request(base, { path: "/api/state", cookie: carol });
  assert.deepEqual(carolState.body.transactions, []);
  const stolenDelete = await request(base, { method: "DELETE", path: `/api/transactions/${first.body.transaction.id}`, cookie: carol });
  assert.equal(stolenDelete.status, 404);

  const deleted = await request(base, { method: "DELETE", path: `/api/transactions/${first.body.transaction.id}`, cookie: bob });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.ok, true);
  const deleteAgain = await request(base, { method: "DELETE", path: `/api/transactions/${first.body.transaction.id}`, cookie: bob });
  assert.equal(deleteAgain.status, 404);

  const bobState = await request(base, { path: "/api/state", cookie: bob });
  assert.equal(bobState.body.transactions.length, 2);
  assert.ok(!bobState.body.transactions.some((tx) => tx.id === first.body.transaction.id));

  // Unauthenticated access is refused.
  const noAuth = await request(base, { path: "/api/transactions" });
  assert.equal(noAuth.status, 401);
});

/* ------------------------------------------------------------------ */
test("monthly budgets validate, upsert, delete, isolate per user and persist in state", async () => {
  const bob = (await request(base, { method: "POST", path: "/api/auth/login", body: { email: "bob@example.com", password: "password123" } })).cookie;
  const carol = (await request(base, { method: "POST", path: "/api/auth/login", body: { email: "carol@example.com", password: "password123" } })).cookie;

  const badMonth = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-13", total: 100 } });
  assert.equal(badMonth.status, 400);
  assert.match(badMonth.body.error, /YYYY-MM/);

  const unknownCategory = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-03", total: 1000, categories: { crypto: 500 } } });
  assert.equal(unknownCategory.status, 400);
  assert.match(unknownCategory.body.error, /Unknown budget category/);

  const negativeTotal = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-03", total: -1, categories: {} } });
  assert.equal(negativeTotal.status, 400);

  const saved = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-03", total: 50000, categories: { food: 8000, housing: 20000, fun: 0 } } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.budget, { month: "2026-03", total: 50000, categories: { food: 8000, housing: 20000 } });

  const zeroTotal = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-04", total: 0, categories: { food: 5000 } } });
  assert.equal(zeroTotal.status, 200);
  assert.deepEqual(zeroTotal.body.budget, { month: "2026-04", total: 0, categories: { food: 5000 } });

  const empty = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-05", total: 0, categories: {} } });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.budget, { month: "2026-05", total: 0, categories: {} });

  const state = await request(base, { path: "/api/state", cookie: bob });
  assert.deepEqual(state.body.budgets, {
    "2026-03": { total: 50000, categories: { food: 8000, housing: 20000 } },
    "2026-04": { total: 0, categories: { food: 5000 } }
  });

  // Upsert replaces the month.
  const updated = await request(base, { method: "PUT", path: "/api/budgets", cookie: bob, body: { month: "2026-03", total: 55000, categories: { food: 9000 } } });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.body.budget, { month: "2026-03", total: 55000, categories: { food: 9000 } });

  // Carol's budgets are separate.
  await request(base, { method: "PUT", path: "/api/budgets", cookie: carol, body: { month: "2026-03", total: 10000, categories: { food: 2000 } } });
  const carolState = await request(base, { path: "/api/state", cookie: carol });
  assert.deepEqual(carolState.body.budgets, { "2026-03": { total: 10000, categories: { food: 2000 } } });
  const bobState = await request(base, { path: "/api/state", cookie: bob });
  assert.equal(bobState.body.budgets["2026-03"].total, 55000);

  const removed = await request(base, { method: "DELETE", path: "/api/budgets/2026-03", cookie: bob });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.month, "2026-03");
  const afterDelete = await request(base, { path: "/api/state", cookie: bob });
  assert.equal(afterDelete.body.budgets["2026-03"], undefined);

  const badDelete = await request(base, { method: "DELETE", path: "/api/budgets/2026-99", cookie: bob });
  assert.equal(badDelete.status, 400);
});

/* ------------------------------------------------------------------ */
test("learning progress validates, normalizes, persists and stays isolated per user", async () => {
  await registerUser(base, "Dave", "dave@example.com");
  await registerUser(base, "Eve", "eve@example.com");
  const dave = (await request(base, { method: "POST", path: "/api/auth/login", body: { email: "dave@example.com", password: "password123" } })).cookie;
  const eve = (await request(base, { method: "POST", path: "/api/auth/login", body: { email: "eve@example.com", password: "password123" } })).cookie;

  const badCompleted = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [9], answers: {}, checklist: {} } });
  assert.equal(badCompleted.status, 400);
  const boolCompleted = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [true], answers: {}, checklist: {} } });
  assert.equal(boolCompleted.status, 400);
  const boolAnswer = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [], answers: { "l1-q1": true }, checklist: {} } });
  assert.equal(boolAnswer.status, 400);
  const falseAnswer = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [], answers: { "l1-q1": false }, checklist: {} } });
  assert.equal(falseAnswer.status, 400);
  const badAnswerKey = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [], answers: { "bad key!": 1 }, checklist: {} } });
  assert.equal(badAnswerKey.status, 400);
  const badChecklist = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [], answers: {}, checklist: [] } });
  assert.equal(badChecklist.status, 400);

  const saved = await request(base, {
    method: "PUT",
    path: "/api/progress",
    cookie: dave,
    body: {
      completed: [2, 1, 2],
      answers: { "l1-q1": 1, "l2-q1": 0 },
      checklist: { "gather-card": true, "not-done": false }
    }
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.progress, {
    completed: [1, 2],
    answers: { "l1-q1": 1, "l2-q1": 0 },
    checklist: { "gather-card": true }
  });

  const daveState = await request(base, { path: "/api/state", cookie: dave });
  assert.deepEqual(daveState.body.progress.completed, [1, 2]);
  assert.equal(daveState.body.progress.answers["l1-q1"], 1);
  assert.equal(daveState.body.progress.checklist["gather-card"], true);

  const eveState = await request(base, { path: "/api/state", cookie: eve });
  assert.deepEqual(eveState.body.progress, { completed: [], answers: {}, checklist: {} });

  // Replacing progress replaces the previous state for that user only.
  const replaced = await request(base, { method: "PUT", path: "/api/progress", cookie: dave, body: { completed: [3], answers: {}, checklist: {} } });
  assert.equal(replaced.status, 200);
  const afterReplace = await request(base, { path: "/api/state", cookie: dave });
  assert.deepEqual(afterReplace.body.progress, { completed: [3], answers: {}, checklist: {} });
  const eveAgain = await request(base, { path: "/api/state", cookie: eve });
  assert.deepEqual(eveAgain.body.progress, { completed: [], answers: {}, checklist: {} });
});

/* ------------------------------------------------------------------ */
test("cross-site mutation requests are blocked by the origin check", async () => {
  const bob = (await request(base, { method: "POST", path: "/api/auth/login", body: { email: "bob@example.com", password: "password123" } })).cookie;
  const plan = { income: 60000, needs: 30000, wants: 10000, emergencyFund: 20000, creditCard: 5000, creditLimit: 20000 };

  const evil = await request(base, { method: "PUT", path: "/api/plan", cookie: bob, body: plan, headers: { Origin: "http://evil.example" } });
  assert.equal(evil.status, 403);
  assert.match(evil.body.error, /origin/i);

  const sameOrigin = await request(base, { method: "PUT", path: "/api/plan", cookie: bob, body: plan, headers: { Origin: base } });
  assert.equal(sameOrigin.status, 200);

  const evilLogin = await request(base, { method: "POST", path: "/api/auth/login", body: { email: "bob@example.com", password: "password123" }, headers: { Origin: "http://evil.example" } });
  assert.equal(evilLogin.status, 403);

  const crossSiteFetch = await request(base, { method: "PUT", path: "/api/plan", cookie: bob, body: plan, headers: { "Sec-Fetch-Site": "cross-site" } });
  assert.equal(crossSiteFetch.status, 403);

  // Safe methods are not blocked by origin.
  const read = await request(base, { path: "/api/health", headers: { Origin: "http://evil.example" } });
  assert.equal(read.status, 200);
});

/* ------------------------------------------------------------------ */
test("demo account gets fresh randomized values in a random supported currency on every login", async () => {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const validCategories = ["housing", "utilities", "food", "transport", "debt", "insurance", "phone", "fun", "shopping", "other"];
  const supported = ["CZK", "EUR", "USD"];
  const fingerprint = (state) =>
    JSON.stringify({
      currency: state.currency,
      plan: state.plan,
      transactions: state.transactions.map((tx) => [tx.date, tx.category, tx.amount, tx.note]),
      budgets: state.budgets,
      progress: state.progress
    });

  const assertPlausibleDemo = (state) => {
    assert.ok(supported.includes(state.currency), `unexpected demo currency: ${state.currency}`);
    assert.equal(state.user.currency, state.currency);
    assert.equal(state.rates.CZK, 1);
    const rate = state.rates[state.currency];
    assert.ok(Number.isFinite(rate) && rate > 0, "state should include conversion rates");
    const base = (value) => value * rate;
    const inRange = (value, min, max) => value >= min - rate && value <= max + rate;

    const p = state.plan;
    assert.ok(Number.isInteger(p.income) && inRange(base(p.income), 48000, 112000), `demo income out of range: ${p.income} ${state.currency}`);
    if (state.currency === "CZK") assert.equal(p.income % 500, 0, "CZK demo income should use 500 CZK steps");
    assert.ok(p.needs > 0 && p.wants > 0, "needs and wants should be positive");
    const spending = base(p.needs) + base(p.wants);
    assert.ok(inRange(base(p.emergencyFund), 0, 3.5 * spending + 1000), `demo emergency fund out of range: ${p.emergencyFund} ${state.currency}`);
    assert.ok(inRange(base(p.creditCard), 0, 40000), `demo card balance out of range: ${p.creditCard} ${state.currency}`);
    assert.ok(base(p.creditLimit) >= base(p.creditCard) - rate && inRange(base(p.creditLimit), 15000, 120000), "credit limit should cover the card balance");
    if (state.currency === "CZK") assert.equal(p.creditLimit % 5000, 0, "CZK credit limit should be a multiple of 5,000");

    assert.ok(state.transactions.length >= 6 && state.transactions.length <= 11, `demo transaction count: ${state.transactions.length}`);
    assert.ok(state.transactions.every((tx) => tx.date.startsWith(month) && tx.amount > 0 && validCategories.includes(tx.category)), "demo transactions should be valid and in the current month");
    assert.ok(state.transactions.every((tx) => tx.id.startsWith("demo_")), "demo transactions should have demo ids");
    assert.equal(new Set(state.transactions.map((tx) => tx.id)).size, state.transactions.length, "demo transaction ids should be unique");
    assert.ok(state.transactions.every((tx) => Number(tx.date.slice(8, 10)) <= Math.max(1, now.getDate())), "demo dates should not be in the future");

    const budget = state.budgets[month];
    assert.ok(budget, "demo should have a budget for the current month");
    assert.deepEqual(Object.keys(state.budgets), [month], "demo should only have the current month budget");
    assert.ok(budget.total === 0 || inRange(base(budget.total), 1000, Infinity), "demo total budget should be zero or a real limit");
    const budgetKeys = Object.keys(budget.categories);
    assert.ok(budgetKeys.length >= 5 && budgetKeys.length <= 7, `demo category budget count: ${budgetKeys.length}`);
    assert.ok(budgetKeys.every((key) => validCategories.includes(key) && inRange(base(budget.categories[key]), 500, Infinity)), "demo category budgets should be valid");

    assert.ok(Array.isArray(state.progress.completed) && state.progress.completed.length <= 4);
    assert.ok(state.progress.completed.every((n) => Number.isInteger(n) && n >= 1 && n <= 8));
    assert.ok(Object.keys(state.progress.answers).length <= 8);
    assert.ok(Object.keys(state.progress.checklist).length <= 3);
  };

  const demo = await request(base, { method: "POST", path: "/api/auth/demo" });
  assert.equal(demo.status, 200);
  assert.equal(demo.body.user.name, "Demo Learner");
  assert.equal(demo.body.user.email, "demo@finstart.local");
  assert.equal(demo.body.user.id, "demo");
  assert.ok(supported.includes(demo.body.user.currency));
  assert.equal(demo.body.randomized, true);
  assert.ok(demo.cookie);

  const firstState = await request(base, { path: "/api/state", cookie: demo.cookie });
  assert.equal(firstState.status, 200);
  assertPlausibleDemo(firstState.body);

  // A second demo login resets the demo account with different random data.
  const again = await request(base, { method: "POST", path: "/api/auth/demo" });
  assert.equal(again.status, 200);
  assert.equal(again.body.user.id, "demo");
  assert.ok(again.cookie);
  const secondState = await request(base, { path: "/api/state", cookie: again.cookie });
  assert.equal(secondState.status, 200);
  assertPlausibleDemo(secondState.body);
  assert.notEqual(fingerprint(secondState.body), fingerprint(firstState.body), "consecutive demo logins should generate different data");

  // Old transactions/budgets are replaced rather than accumulated.
  const oldIds = new Set(firstState.body.transactions.map((tx) => tx.id));
  assert.ok(secondState.body.transactions.every((tx) => !oldIds.has(tx.id)), "previous demo transactions should be gone");
  assert.ok(!("2026-03" in secondState.body.budgets), "unrelated months should not appear in demo budgets");

  // Every supported currency can be requested explicitly.
  for (const code of supported) {
    const chosen = await request(base, { method: "POST", path: "/api/auth/demo", body: { currency: code } });
    assert.equal(chosen.status, 200);
    assert.equal(chosen.body.user.currency, code);
    const chosenState = await request(base, { path: "/api/state", cookie: chosen.cookie });
    assert.equal(chosenState.body.currency, code);
    assertPlausibleDemo(chosenState.body);
  }

  const badCurrency = await request(base, { method: "POST", path: "/api/auth/demo", body: { currency: "GBP" } });
  assert.equal(badCurrency.status, 400);
  assert.match(badCurrency.body.error, /CZK, EUR or USD/);

  // Repeated random demo logins produce a variety of plan shapes over a small sample.
  const seen = new Set([fingerprint(firstState.body), fingerprint(secondState.body)]);
  for (let i = 0; i < 2; i += 1) {
    const next = await request(base, { method: "POST", path: "/api/auth/demo" });
    assert.equal(next.status, 200);
    const nextState = await request(base, { path: "/api/state", cookie: next.cookie });
    assertPlausibleDemo(nextState.body);
    seen.add(fingerprint(nextState.body));
  }
  assert.ok(seen.size >= 2, "demo data should vary between logins");
});

test("demo endpoint is disabled when DEMO_ENABLED=0", async () => {
  demoCtx = await startServer(":memory:", { demoEnabled: false });
  const demo = await request(demoCtx.base, { method: "POST", path: "/api/auth/demo" });
  assert.equal(demo.status, 403);
  assert.match(demo.body.error, /disabled/);
});

/* ------------------------------------------------------------------ */
test("multi-currency accounts choose, convert, switch and validate currency", async () => {
  const registered = await request(base, {
    method: "POST",
    path: "/api/auth/register",
    body: { name: "Euro User", email: "euro@example.com", password: "password123", currency: "eur" }
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.currency, "EUR");
  const cookie = registered.cookie;
  const userId = registered.body.user.id;

  const badRegister = await request(base, {
    method: "POST",
    path: "/api/auth/register",
    body: { name: "Bad Currency", email: "gbp@example.com", password: "password123", currency: "GBP" }
  });
  assert.equal(badRegister.status, 400);
  assert.match(badRegister.body.error, /CZK, EUR or USD/);

  const initial = await request(base, { path: "/api/state", cookie });
  assert.equal(initial.status, 200);
  assert.equal(initial.body.currency, "EUR");
  assert.equal(initial.body.user.currency, "EUR");
  assert.equal(initial.body.rates.CZK, 1);
  assert.ok(initial.body.rates.EUR > 0 && initial.body.rates.USD > 0);
  assert.deepEqual(initial.body.plan, { income: 0, needs: 0, wants: 0, emergencyFund: 0, creditCard: 0, creditLimit: 0 });
  const eurRate = initial.body.rates.EUR;
  const usdRate = initial.body.rates.USD;

  // Currency updates require auth and a supported code.
  const noAuth = await request(base, { method: "PUT", path: "/api/currency", body: { currency: "USD" } });
  assert.equal(noAuth.status, 401);
  const invalidSwitch = await request(base, { method: "PUT", path: "/api/currency", cookie, body: { currency: "GBP" } });
  assert.equal(invalidSwitch.status, 400);
  assert.match(invalidSwitch.body.error, /CZK, EUR or USD/);
  assert.equal((await request(base, { path: "/api/state", cookie })).body.currency, "EUR");

  // Validation errors use the account currency.
  const zeroIncome = await request(base, { method: "PUT", path: "/api/plan", cookie, body: { income: 0, needs: 100, wants: 0 } });
  assert.equal(zeroIncome.status, 400);
  assert.match(zeroIncome.body.error, /above 0 EUR/);
  const badExpense = await request(base, { method: "POST", path: "/api/transactions", cookie, body: { date: "2026-07-05", category: "food", amount: 0, note: "" } });
  assert.equal(badExpense.status, 400);
  assert.match(badExpense.body.error, /at least 1 EUR/);

  // Plan, expense and budget are sent and returned in EUR, but stored in whole CZK.
  const planEur = { income: 3000, needs: 1500, wants: 500, emergencyFund: 1000, creditCard: 200, creditLimit: 1000 };
  const savedPlan = await request(base, { method: "PUT", path: "/api/plan", cookie, body: planEur });
  assert.equal(savedPlan.status, 200);
  assert.deepEqual(savedPlan.body.plan, planEur);

  const txEur = await request(base, { method: "POST", path: "/api/transactions", cookie, body: { date: "2026-07-05", category: "food", amount: 40, note: "Lunch" } });
  assert.equal(txEur.status, 201);
  assert.equal(txEur.body.transaction.amount, 40);

  const budgetEur = { month: "2026-07", total: 2000, categories: { food: 300, housing: 900 } };
  const savedBudget = await request(base, { method: "PUT", path: "/api/budgets", cookie, body: budgetEur });
  assert.equal(savedBudget.status, 200);
  assert.deepEqual(savedBudget.body.budget, budgetEur);

  const rawPlan = ctx.bundle.db.prepare("SELECT income, needs, wants, emergency_fund, credit_card, credit_limit FROM plans WHERE user_id = ?").get(userId);
  assert.equal(Number(rawPlan.income), Math.round(3000 * eurRate));
  assert.equal(Number(rawPlan.needs), Math.round(1500 * eurRate));
  assert.equal(Number(rawPlan.credit_limit), Math.round(1000 * eurRate));
  const rawTx = ctx.bundle.db.prepare("SELECT amount FROM transactions WHERE id = ?").get(txEur.body.transaction.id);
  assert.equal(Number(rawTx.amount), Math.round(40 * eurRate));
  const rawBudget = ctx.bundle.db.prepare("SELECT total, categories_json FROM budgets WHERE user_id = ? AND month = ?").get(userId, "2026-07");
  assert.equal(Number(rawBudget.total), Math.round(2000 * eurRate));
  assert.deepEqual(JSON.parse(rawBudget.categories_json), { food: Math.round(300 * eurRate), housing: Math.round(900 * eurRate) });

  const stateEur = await request(base, { path: "/api/state", cookie });
  assert.deepEqual(stateEur.body.plan, planEur);
  assert.equal(stateEur.body.transactions.length, 1);
  assert.equal(stateEur.body.transactions[0].amount, 40);
  assert.deepEqual(stateEur.body.budgets, { "2026-07": { total: 2000, categories: { food: 300, housing: 900 } } });
  const listEur = await request(base, { path: "/api/transactions?month=2026-07", cookie });
  assert.equal(listEur.body.transactions[0].amount, 40);

  // Switching to USD converts the stored values without drifting or losing data.
  const switched = await request(base, { path: "/api/currency", method: "PUT", cookie, body: { currency: "usd" } });
  assert.equal(switched.status, 200);
  assert.equal(switched.body.currency, "USD");
  assert.equal(switched.body.user.currency, "USD");
  const toUsd = (displayEur) => Math.max(1, Math.round((displayEur * eurRate) / usdRate));
  const usdState = await request(base, { path: "/api/state", cookie });
  assert.equal(usdState.body.currency, "USD");
  assert.equal(usdState.body.user.currency, "USD");
  assert.deepEqual(usdState.body.plan, {
    income: toUsd(3000),
    needs: toUsd(1500),
    wants: toUsd(500),
    emergencyFund: toUsd(1000),
    creditCard: toUsd(200),
    creditLimit: toUsd(1000)
  });
  assert.equal(usdState.body.transactions.length, 1);
  assert.equal(usdState.body.transactions[0].amount, toUsd(40));
  assert.equal(usdState.body.transactions[0].note, "Lunch");
  assert.deepEqual(usdState.body.budgets, {
    "2026-07": { total: toUsd(2000), categories: { food: toUsd(300), housing: toUsd(900) } }
  });

  const me = await request(base, { path: "/api/auth/me", cookie });
  assert.equal(me.body.user.currency, "USD");
  const sessionProbe = await request(base, { path: "/api/auth/session", cookie });
  assert.equal(sessionProbe.body.user.currency, "USD");

  // New writes in USD come back exactly as saved.
  const planUsd = { income: 4000, needs: 2000, wants: 700, emergencyFund: 1500, creditCard: 300, creditLimit: 1500 };
  assert.equal((await request(base, { method: "PUT", path: "/api/plan", cookie, body: planUsd })).status, 200);
  const txUsd = await request(base, { method: "POST", path: "/api/transactions", cookie, body: { date: "2026-07-09", category: "fun", amount: 25, note: "Cinema" } });
  assert.equal(txUsd.status, 201);
  assert.equal(txUsd.body.transaction.amount, 25);
  const stateUsd = await request(base, { path: "/api/state", cookie });
  assert.deepEqual(stateUsd.body.plan, planUsd);
  assert.equal(stateUsd.body.transactions.length, 2);
  assert.equal(stateUsd.body.transactions.find((tx) => tx.id === txUsd.body.transaction.id).amount, 25);

  // Other users stay in their own currency.
  const czkUser = await registerUser(base, "CZK User", "czk-currency@example.com", "password123");
  assert.equal(czkUser.user.currency, "CZK");
  const czkState = await request(base, { path: "/api/state", cookie: czkUser.cookie });
  assert.equal(czkState.body.currency, "CZK");
  assert.deepEqual(czkState.body.transactions, []);
  assert.deepEqual(czkState.body.budgets, {});

  const login = await request(base, { method: "POST", path: "/api/auth/login", body: { email: "euro@example.com", password: "password123" } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.currency, "USD");
});

test("legacy database without a currency column is migrated automatically", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "finstart-legacy-"));
  const dbFile = path.join(tempDir, "finstart.db");
  let legacy;
  try {
    legacy = new DatabaseSync(dbFile);
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    legacy.close();
    legacy = null;

    const server = await startServer(dbFile, { demoEnabled: false });
    try {
      const columns = server.bundle.db.prepare("PRAGMA table_info(users)").all().map((column) => column.name);
      assert.ok(columns.includes("currency"));
      const created = await registerUser(server.base, "Legacy User", "legacy@example.com", "legacy-pass-1");
      assert.equal(created.user.currency, "CZK");
      const state = await request(server.base, { path: "/api/state", cookie: created.cookie });
      assert.equal(state.status, 200);
      assert.equal(state.body.currency, "CZK");
    } finally {
      await stopServer(server);
    }
  } finally {
    try {
      legacy?.close();
    } catch (error) {}
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ */
test("SQLite persistence: accounts, plan, transactions, budgets and progress survive a restart", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "finstart-test-"));
  const dbFile = path.join(tempDir, "finstart.db");
  const first = await startServer(dbFile, { demoEnabled: false });
  let second;
  let third;
  try {
    const created = await registerUser(first.base, "Persistent User", "persist@example.com", "persist-pass-1");
    const plan = { income: 70000, needs: 35000, wants: 12000, emergencyFund: 25000, creditCard: 3000, creditLimit: 15000 };
    assert.equal((await request(first.base, { method: "PUT", path: "/api/plan", cookie: created.cookie, body: plan })).status, 200);
    assert.equal((await request(first.base, { method: "POST", path: "/api/transactions", cookie: created.cookie, body: { date: "2026-06-10", category: "food", amount: 650, note: "Market" } })).status, 201);
    assert.equal((await request(first.base, { method: "PUT", path: "/api/budgets", cookie: created.cookie, body: { month: "2026-06", total: 40000, categories: { food: 8000 } } })).status, 200);
    assert.equal((await request(first.base, { method: "PUT", path: "/api/progress", cookie: created.cookie, body: { completed: [1], answers: { "l1-q1": 1 }, checklist: { "gather-card": true } } })).status, 200);

    await stopServer(first);

    second = await startServer(dbFile, { demoEnabled: false });
    const login = await request(second.base, { method: "POST", path: "/api/auth/login", body: { email: "persist@example.com", password: "persist-pass-1" } });
    assert.equal(login.status, 200);
    const state = await request(second.base, { path: "/api/state", cookie: login.cookie });
    assert.equal(state.status, 200);
    assert.deepEqual(state.body.plan, plan);
    assert.equal(state.body.transactions.length, 1);
    assert.equal(state.body.transactions[0].note, "Market");
    assert.deepEqual(state.body.budgets, { "2026-06": { total: 40000, categories: { food: 8000 } } });
    assert.deepEqual(state.body.progress, { completed: [1], answers: { "l1-q1": 1 }, checklist: { "gather-card": true } });
    assert.equal(state.body.currency, "CZK");
    assert.equal(state.body.user.currency, "CZK");
    const eurRate = state.body.rates.EUR;

    // Switching currency is persisted too, and the stored CZK values convert on read.
    const switched = await request(second.base, { method: "PUT", path: "/api/currency", cookie: login.cookie, body: { currency: "EUR" } });
    assert.equal(switched.status, 200);
    await stopServer(second);
    second = null;

    third = await startServer(dbFile, { demoEnabled: false });
    const loginAgain = await request(third.base, { method: "POST", path: "/api/auth/login", body: { email: "persist@example.com", password: "persist-pass-1" } });
    assert.equal(loginAgain.status, 200);
    assert.equal(loginAgain.body.user.currency, "EUR");
    const eurState = await request(third.base, { path: "/api/state", cookie: loginAgain.cookie });
    assert.equal(eurState.status, 200);
    assert.equal(eurState.body.currency, "EUR");
    const toEur = (czk) => Math.max(1, Math.round(czk / eurRate));
    assert.deepEqual(eurState.body.plan, {
      income: toEur(70000),
      needs: toEur(35000),
      wants: toEur(12000),
      emergencyFund: toEur(25000),
      creditCard: toEur(3000),
      creditLimit: toEur(15000)
    });
    assert.equal(eurState.body.transactions.length, 1);
    assert.equal(eurState.body.transactions[0].amount, toEur(650));
    assert.deepEqual(eurState.body.budgets, { "2026-06": { total: toEur(40000), categories: { food: toEur(8000) } } });
    assert.deepEqual(eurState.body.progress, { completed: [1], answers: { "l1-q1": 1 }, checklist: { "gather-card": true } });
  } finally {
    for (const target of [first, second, third]) {
      if (!target) continue;
      try {
        await stopServer(target);
      } catch (error) {}
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
