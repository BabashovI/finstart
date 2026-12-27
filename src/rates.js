/* Live CZK exchange rates from the web, with environment fallback. */
import { resolveRates } from "./currency.js";

const CNB_URL =
  "https://www.cnb.cz/en/financial-markets/foreign-exchange-market/central-bank-exchange-rate-fixing/central-bank-exchange-rate-fixing/daily.txt";
const FRANKFURTER_URL = "https://api.frankfurter.app/latest?from=CZK&to=EUR,USD";

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_REFRESH_MS = 6 * 60 * 60 * 1000; // 6 hours

const MONTHS = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  Jun: "06",
  Jul: "07",
  Aug: "08",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12"
};

function roundRate(value) {
  return Math.round(Number(value) * 1e6) / 1e6;
}

function hasEurAndUsd(value) {
  return Boolean(
    value &&
      Number.isFinite(Number(value.EUR)) &&
      Number(value.EUR) > 0 &&
      Number.isFinite(Number(value.USD)) &&
      Number(value.USD) > 0
  );
}

/* Czech National Bank daily fixing: CZK per Amount units of each currency. */
export function parseCnbRates(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 3) throw new Error("CNB response is empty or malformed.");

  let asOf = null;
  const header = lines[0].split(/\s+/);
  const day = header[0];
  const month = MONTHS[header[1]];
  const year = header[2];
  if (/^\d{1,2}$/.test(day || "") && month && /^\d{4}$/.test(year || "")) {
    asOf = `${year}-${month}-${String(day).padStart(2, "0")}`;
  }

  const found = {};
  for (const line of lines.slice(1)) {
    const parts = line.split("|");
    if (parts.length < 5) continue;
    const code = parts[3].trim().toUpperCase();
    if (code !== "EUR" && code !== "USD") continue;
    const amount = Number(parts[2].replace(",", "."));
    const rate = Number(parts[4].replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(rate) || rate <= 0) continue;
    found[code] = rate / amount;
  }
  if (!hasEurAndUsd(found)) throw new Error("CNB response did not contain EUR and USD rates.");
  return { EUR: roundRate(found.EUR), USD: roundRate(found.USD), asOf };
}

/* Frankfurter (ECB reference rates) is quoted as foreign currency per 1 CZK, so invert it. */
export function parseFrankfurterRates(text) {
  let data;
  try {
    data = JSON.parse(String(text || ""));
  } catch (error) {
    throw new Error("Frankfurter response is not valid JSON.");
  }
  const eurPerCzk = Number(data?.rates?.EUR);
  const usdPerCzk = Number(data?.rates?.USD);
  if (!Number.isFinite(eurPerCzk) || eurPerCzk <= 0 || !Number.isFinite(usdPerCzk) || usdPerCzk <= 0) {
    throw new Error("Frankfurter response did not contain EUR and USD rates.");
  }
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(String(data?.date || "")) ? data.date : null;
  return { EUR: roundRate(1 / eurPerCzk), USD: roundRate(1 / usdPerCzk), asOf };
}

export const RATE_PROVIDERS = [
  {
    name: "cnb",
    label: "Czech National Bank (CNB)",
    url: CNB_URL,
    headers: { Accept: "text/plain" },
    parse: parseCnbRates
  },
  {
    name: "frankfurter",
    label: "Frankfurter (ECB reference rates)",
    url: FRANKFURTER_URL,
    headers: { Accept: "application/json" },
    parse: parseFrankfurterRates
  }
];

/**
 * Keeps CZK-per-EUR and CZK-per-USD rates in memory.
 * Startup refresh runs synchronously (await ratesReady in server.js); later refreshes run on an interval.
 * If every web provider fails, the environment rates are used until a live fetch succeeds.
 */
export function createRateService(options = {}) {
  const fallback = resolveRates(options.envRates || {});
  const fetcher = options.fetcher || globalThis.fetch?.bind(globalThis);
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const refreshMs = Number(options.refreshMs) > 0 ? Number(options.refreshMs) : DEFAULT_REFRESH_MS;
  const liveEnabled = options.live !== false;
  const providers = Array.isArray(options.providers) && options.providers.length ? options.providers : RATE_PROVIDERS;

  let currentRates = { ...fallback };
  let info = {
    source: "env",
    sourceLabel: "Environment fallback",
    live: false,
    asOf: null,
    fetchedAt: null
  };
  let lastError = null;
  let inFlight = null;
  let timer = null;

  function getRates() {
    return { ...currentRates };
  }

  function getInfo() {
    return { ...info };
  }

  function useFallback() {
    currentRates = { ...fallback };
    info = {
      source: "env",
      sourceLabel: "Environment fallback",
      live: false,
      asOf: null,
      fetchedAt: null
    };
  }

  async function refresh() {
    if (!liveEnabled || typeof fetcher !== "function") {
      useFallback();
      lastError = "Live rates are disabled.";
      return { ok: false, source: "env", error: lastError };
    }
    if (inFlight) return inFlight;

    inFlight = (async () => {
      let error = null;
      for (const provider of providers) {
        try {
          const response = await fetcher(provider.url, {
            headers: { "User-Agent": "FinStart/2.0", ...(provider.headers || {}) },
            signal: AbortSignal.timeout(timeoutMs)
          });
          if (!response || !response.ok) {
            throw new Error(`HTTP ${response ? response.status : "error"}`);
          }
          const parsed = provider.parse(await response.text());
          if (!hasEurAndUsd(parsed)) throw new Error("Provider returned invalid rates.");
          currentRates = { CZK: 1, EUR: roundRate(parsed.EUR), USD: roundRate(parsed.USD) };
          info = {
            source: provider.name,
            sourceLabel: provider.label,
            live: true,
            asOf: parsed.asOf || null,
            fetchedAt: new Date().toISOString()
          };
          lastError = null;
          return { ok: true, source: provider.name };
        } catch (providerError) {
          error = providerError;
        }
      }

      lastError = error ? String(error.message || error) : "No rate providers succeeded.";
      // Keep the last known live rates if a refresh fails after a previous success.
      // If no live fetch ever succeeded, fall back to the environment rates.
      if (!info.live) useFallback();
      return { ok: false, source: info.source, error: lastError };
    })().finally(() => {
      inFlight = null;
    });

    return inFlight;
  }

  function start() {
    if (timer || !liveEnabled) return;
    timer = setInterval(() => {
      refresh().catch(() => {});
    }, refreshMs);
    if (typeof timer.unref === "function") timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    refresh,
    start,
    stop,
    getRates,
    getInfo,
    fallback: { ...fallback },
    get lastError() {
      return lastError;
    }
  };
}
