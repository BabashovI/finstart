/* Supported currencies and fixed reference conversion rates (CZK per unit). */
import { HttpError } from "./validation.js";

export const SUPPORTED_CURRENCIES = ["CZK", "EUR", "USD"];
export const DEFAULT_CURRENCY = "CZK";

const DEFAULT_RATES = { EUR: 25, USD: 23 };

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

/**
 * Reference rates expressed as CZK per 1 unit of the currency.
 * Override with EUR_RATE_CZK / USD_RATE_CZK, or pass { EUR, USD } in tests.
 * CZK itself is always 1 because amounts are stored in whole CZK as the base unit.
 */
export function resolveRates(overrides = {}) {
  const eur = positiveNumber(overrides.EUR, positiveNumber(process.env.EUR_RATE_CZK, DEFAULT_RATES.EUR));
  const usd = positiveNumber(overrides.USD, positiveNumber(process.env.USD_RATE_CZK, DEFAULT_RATES.USD));
  return { CZK: 1, EUR: eur, USD: usd };
}

export function normalizeCurrency(value, fallback = DEFAULT_CURRENCY) {
  const code = String(value ?? "").trim().toUpperCase();
  return SUPPORTED_CURRENCIES.includes(code) ? code : fallback;
}

export function sanitizeCurrency(value) {
  const code = String(value ?? "").trim().toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(code)) {
    throw new HttpError(400, "Currency must be CZK, EUR or USD.");
  }
  return code;
}
