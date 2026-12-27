import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { createRateService, parseCnbRates, parseFrankfurterRates, RATE_PROVIDERS } from "../src/rates.js";

const CNB_TEXT = `23 Dec 2026 #246
Country|Currency|Amount|Code|Rate
Australia|dollar|1|AUD|14.886
EMU|euro|1|EUR|24.470
Hungary|forint|100|HUF|6.675
USA|dollar|1|USD|22.915`;
const FRANKFURTER_TEXT = JSON.stringify({
  amount: 1,
  base: "CZK",
  date: "2026-12-24",
  rates: { EUR: 0.04, USD: 0.043 }
});

function fakeFetch({ cnb, frankfurter } = {}) {
  return async (url) => {
    if (url.includes("cnb.cz")) {
      if (cnb instanceof Error) throw cnb;
      if (typeof cnb !== "string") throw new Error("CNB unreachable");
      return { ok: true, status: 200, text: async () => cnb };
    }
    if (url.includes("frankfurter.app")) {
      if (frankfurter instanceof Error) throw frankfurter;
      if (typeof frankfurter !== "string") throw new Error("Frankfurter unreachable");
      return { ok: true, status: 200, text: async () => frankfurter };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
}

async function startApp(options) {
  const bundle = createApp({ dbPath: ":memory:", demoEnabled: false, ...options });
  const rateResult = await bundle.ratesReady;
  const server = await new Promise((resolve) => {
    const listener = bundle.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  return { bundle, server, rateResult, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopApp(target) {
  target.bundle.rateService?.stop();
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

async function jsonRequest(base, path, { method = "GET", body, cookie } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch (error) {}
  return { status: response.status, body: parsed, cookie: sessionCookie(response) };
}

/* ------------------------------------------------------------------ */
test("CNB and Frankfurter parsers return CZK per 1 EUR and 1 USD", () => {
  assert.deepEqual(parseCnbRates(CNB_TEXT), { EUR: 24.47, USD: 22.915, asOf: "2026-12-23" });
  const frankfurter = parseFrankfurterRates(FRANKFURTER_TEXT);
  assert.equal(frankfurter.EUR, 25);
  assert.equal(frankfurter.USD, 23.255814);
  assert.equal(frankfurter.asOf, "2026-12-24");

  // Amount columns are respected (e.g. rates quoted per 100 units), and malformed payloads throw.
  const per100 = parseCnbRates("1 Jan 2027 #1\nCountry|Currency|Amount|Code|Rate\nEMU|euro|1|EUR|25.000\nUSA|dollar|100|USD|2300.000");
  assert.deepEqual(per100, { EUR: 25, USD: 23, asOf: "2027-01-01" });
  assert.throws(() => parseCnbRates("garbage"), /malformed|did not contain/i);
  assert.throws(() => parseCnbRates("1 Jan 2027 #1\nEMU|euro|1|EUR|25.0"), /malformed|did not contain/i);
  assert.throws(() => parseCnbRates("1 Jan 2027 #1\nCountry|Currency|Amount|Code|Rate\nEMU|euro|1|EUR|25.0"), /did not contain/);
  assert.throws(() => parseFrankfurterRates("not json"), /not valid JSON/);
  assert.throws(() => parseFrankfurterRates(JSON.stringify({ rates: { EUR: 0.04 } })), /did not contain/);
});

test("rate service prefers the live CNB fixing and exposes source metadata", async () => {
  const service = createRateService({
    live: true,
    envRates: { EUR: 25, USD: 23 },
    fetcher: fakeFetch({ cnb: CNB_TEXT, frankfurter: FRANKFURTER_TEXT })
  });
  const result = await service.refresh();
  assert.deepEqual(result, { ok: true, source: "cnb" });
  assert.deepEqual(service.getRates(), { CZK: 1, EUR: 24.47, USD: 22.915 });
  const info = service.getInfo();
  assert.equal(info.source, "cnb");
  assert.match(info.sourceLabel, /Czech National Bank/);
  assert.equal(info.live, true);
  assert.equal(info.asOf, "2026-12-23");
  assert.ok(!Number.isNaN(Date.parse(info.fetchedAt)));
  assert.equal(service.lastError, null);
  service.stop();
});

test("rate service falls back from CNB to Frankfurter, then to environment rates when offline", async () => {
  const frankfurterFallback = createRateService({
    live: true,
    envRates: { EUR: 25, USD: 23 },
    fetcher: fakeFetch({ cnb: new Error("CNB timed out"), frankfurter: FRANKFURTER_TEXT })
  });
  const viaFrankfurter = await frankfurterFallback.refresh();
  assert.deepEqual(viaFrankfurter, { ok: true, source: "frankfurter" });
  assert.deepEqual(frankfurterFallback.getRates(), { CZK: 1, EUR: 25, USD: 23.255814 });
  assert.equal(frankfurterFallback.getInfo().source, "frankfurter");
  assert.match(frankfurterFallback.getInfo().sourceLabel, /Frankfurter/);
  assert.equal(frankfurterFallback.getInfo().live, true);
  assert.equal(frankfurterFallback.getInfo().asOf, "2026-12-24");
  frankfurterFallback.stop();

  const offline = createRateService({
    live: true,
    envRates: { EUR: 26.5, USD: 24.25 },
    fetcher: fakeFetch({ cnb: new Error("offline"), frankfurter: new Error("offline") })
  });
  const failed = await offline.refresh();
  assert.equal(failed.ok, false);
  assert.equal(failed.source, "env");
  assert.match(failed.error, /offline/);
  assert.deepEqual(offline.getRates(), { CZK: 1, EUR: 26.5, USD: 24.25 });
  const envInfo = offline.getInfo();
  assert.equal(envInfo.source, "env");
  assert.equal(envInfo.live, false);
  assert.equal(envInfo.asOf, null);
  offline.stop();
});

test("rate service keeps last known live rates when a later refresh fails", async () => {
  let online = true;
  const fetcher = async (url) => {
    if (!online) throw new Error("connection lost");
    return fakeFetch({ cnb: CNB_TEXT })(url);
  };
  const service = createRateService({
    live: true,
    envRates: { EUR: 25, USD: 23 },
    fetcher,
    providers: RATE_PROVIDERS
  });
  assert.equal((await service.refresh()).ok, true);
  assert.equal(service.getInfo().source, "cnb");

  online = false;
  const second = await service.refresh();
  assert.equal(second.ok, false);
  assert.equal(second.source, "cnb");
  assert.match(second.error, /connection lost/);
  assert.deepEqual(service.getRates(), { CZK: 1, EUR: 24.47, USD: 22.915 });
  assert.equal(service.getInfo().live, true);
  service.stop();
});

test("app fetches live rates at startup and uses them for currency conversion", async () => {
  const target = await startApp({
    liveRates: true,
    rates: { EUR: 25, USD: 23 },
    fetcher: fakeFetch({ cnb: CNB_TEXT, frankfurter: FRANKFURTER_TEXT })
  });
  try {
    assert.equal(target.rateResult.ok, true);
    const registered = await jsonRequest(target.base, "/api/auth/register", {
      method: "POST",
      body: { name: "Live User", email: "live-rates@example.com", password: "password123", currency: "EUR" }
    });
    assert.equal(registered.status, 201);
    const cookie = registered.cookie;

    const state = await jsonRequest(target.base, "/api/state", { cookie });
    assert.equal(state.status, 200);
    assert.deepEqual(state.body.rates, { CZK: 1, EUR: 24.47, USD: 22.915 });
    assert.equal(state.body.ratesInfo.source, "cnb");
    assert.equal(state.body.ratesInfo.live, true);
    assert.equal(state.body.ratesInfo.asOf, "2026-12-23");
    assert.match(state.body.ratesInfo.sourceLabel, /Czech National Bank/);

    // Saving in EUR is stored as whole CZK using the live EUR rate.
    const planEur = { income: 1000, needs: 500, wants: 100, emergencyFund: 200, creditCard: 50, creditLimit: 500 };
    const saved = await jsonRequest(target.base, "/api/plan", { method: "PUT", cookie, body: planEur });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.plan, planEur);
    const rawPlan = target.bundle.db.prepare("SELECT income, credit_limit FROM plans WHERE user_id = ?").get(registered.body.user.id);
    assert.equal(Number(rawPlan.income), Math.round(1000 * 24.47));
    assert.equal(Number(rawPlan.credit_limit), Math.round(500 * 24.47));

    // Switching to USD converts through the same live rates.
    const switched = await jsonRequest(target.base, "/api/currency", { method: "PUT", cookie, body: { currency: "USD" } });
    assert.equal(switched.status, 200);
    assert.equal(switched.body.currency, "USD");
    const usd = await jsonRequest(target.base, "/api/state", { cookie });
    assert.equal(usd.body.currency, "USD");
    assert.equal(usd.body.plan.income, Math.max(1, Math.round(Math.round(1000 * 24.47) / 22.915)));
    assert.equal(usd.body.plan.needs, Math.max(1, Math.round(Math.round(500 * 24.47) / 22.915)));

    // Transactions and budgets use live rates too.
    const tx = await jsonRequest(target.base, "/api/transactions", {
      method: "POST",
      cookie,
      body: { date: "2026-12-27", category: "food", amount: 10, note: "Lunch" }
    });
    assert.equal(tx.status, 201);
    const rawTx = target.bundle.db.prepare("SELECT amount FROM transactions WHERE id = ?").get(tx.body.transaction.id);
    assert.equal(Number(rawTx.amount), Math.round(10 * 22.915));
  } finally {
    await stopApp(target);
  }
});

test("app falls back to environment rates when both live providers are unavailable", async () => {
  const target = await startApp({
    liveRates: true,
    rates: { EUR: 26.5, USD: 24.25 },
    fetcher: fakeFetch({})
  });
  try {
    assert.equal(target.rateResult.ok, false);
    assert.equal(target.rateResult.source, "env");
    const registered = await jsonRequest(target.base, "/api/auth/register", {
      method: "POST",
      body: { name: "Offline User", email: "offline-rates@example.com", password: "password123", currency: "EUR" }
    });
    assert.equal(registered.status, 201);
    const state = await jsonRequest(target.base, "/api/state", { cookie: registered.cookie });
    assert.equal(state.status, 200);
    assert.deepEqual(state.body.rates, { CZK: 1, EUR: 26.5, USD: 24.25 });
    assert.equal(state.body.ratesInfo.source, "env");
    assert.equal(state.body.ratesInfo.live, false);
    assert.equal(state.body.ratesInfo.asOf, null);
    assert.equal(state.body.ratesInfo.fetchedAt, null);

    const saved = await jsonRequest(target.base, "/api/plan", {
      method: "PUT",
      cookie: registered.cookie,
      body: { income: 2000, needs: 800, wants: 200, emergencyFund: 1000, creditCard: 0, creditLimit: 0 }
    });
    assert.equal(saved.status, 200);
    const rawPlan = target.bundle.db.prepare("SELECT income FROM plans WHERE user_id = ?").get(registered.body.user.id);
    assert.equal(Number(rawPlan.income), Math.round(2000 * 26.5));
  } finally {
    await stopApp(target);
  }
});
