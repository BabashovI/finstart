/* Server-side input validation and normalization. */

export const TOTAL_LESSONS = 8;

export const CATEGORY_IDS = [
  "housing",
  "utilities",
  "food",
  "transport",
  "debt",
  "insurance",
  "phone",
  "fun",
  "shopping",
  "other"
];
const CATEGORY_SET = new Set(CATEGORY_IDS);

const MAX_AMOUNT = 1_000_000_000_000; // 1 trillion units — plenty for personal finance
const KEY_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function strictInteger(value) {
  if (typeof value === "boolean" || value === null || value === "" || typeof value === "object") return NaN;
  if (typeof value !== "number" && typeof value !== "string") return NaN;
  const number = Number(value);
  return Number.isInteger(number) ? number : NaN;
}

export function normalizeEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  return email;
}

export function normalizeName(value, { max = 40, label = "Name" } = {}) {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new HttpError(400, `${label} is required.`);
  if (name.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return name;
}

export function validatePassword(value) {
  if (typeof value !== "string" || value.length < 8) {
    throw new HttpError(400, "Password must be at least 8 characters.");
  }
  if (value.length > 200) {
    throw new HttpError(400, "Password is too long.");
  }
  return value;
}

export function isValidMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value ?? ""));
}

export function sanitizeMonth(value, label = "Month") {
  const month = String(value ?? "").trim();
  if (!isValidMonth(month)) throw new HttpError(400, `${label} must use the YYYY-MM format.`);
  return month;
}

export function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ""))) return false;
  const parts = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2];
}

function amount(value, { label = "Amount", min = 0, max = MAX_AMOUNT, optional = false, currency = "CZK" } = {}) {
  if (value === undefined || value === null || value === "") {
    if (optional) return 0;
    throw new HttpError(400, `${label} is required.`);
  }
  const raw = typeof value === "string" ? value.replace(",", ".").trim() : value;
  const number = typeof raw === "number" ? raw : Number(raw);
  if (typeof raw === "boolean" || !Number.isFinite(number)) {
    throw new HttpError(400, `${label} must be a number.`);
  }
  const rounded = Math.round(number);
  if (rounded < min) {
    throw new HttpError(400, min > 0 ? `${label} must be at least ${min} ${currency}.` : `${label} cannot be negative.`);
  }
  if (rounded > max) throw new HttpError(400, `${label} is too large.`);
  return rounded;
}

export function sanitizePlanInput(raw, { currency = "CZK" } = {}) {
  if (!isPlainObject(raw)) throw new HttpError(400, "Plan data is required.");
  const income = amount(raw.income, { label: "Monthly net salary", currency });
  if (income <= 0) throw new HttpError(400, `Monthly net salary must be above 0 ${currency}.`);
  return {
    income,
    needs: amount(raw.needs, { label: "Needs & obligations", currency }),
    wants: amount(raw.wants, { label: "Life & wants", currency }),
    emergencyFund: amount(raw.emergencyFund, { label: "Emergency fund", optional: true, currency }),
    creditCard: amount(raw.creditCard, { label: "Credit card balance", optional: true, currency }),
    creditLimit: amount(raw.creditLimit, { label: "Credit card limit", optional: true, currency })
  };
}

export function sanitizeTransactionInput(raw, { currency = "CZK" } = {}) {
  if (!isPlainObject(raw)) throw new HttpError(400, "Expense data is required.");
  const date = String(raw.date ?? "").trim();
  if (!isValidDate(date)) throw new HttpError(400, "Choose a valid date for this expense.");
  const category = String(raw.category ?? "").trim();
  if (!CATEGORY_SET.has(category)) throw new HttpError(400, "Choose a valid expense category.");
  const amountValue = amount(raw.amount, { label: "Expense amount", min: 1, currency });
  const note = String(raw.note ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  return { date, category, amount: amountValue, note };
}

export function sanitizeProgressInput(raw) {
  if (!isPlainObject(raw)) throw new HttpError(400, "Progress data is required.");

  const completedSource = raw.completed ?? [];
  if (!Array.isArray(completedSource)) throw new HttpError(400, "Completed lessons must be a list.");
  const completed = Array.from(
    new Set(
      completedSource.map((value) => {
        const number = strictInteger(value);
        if (!Number.isInteger(number) || number < 1 || number > TOTAL_LESSONS) {
          throw new HttpError(400, "Completed lessons contain an invalid lesson number.");
        }
        return number;
      })
    )
  ).sort((a, b) => a - b);

  const answersSource = raw.answers ?? {};
  if (!isPlainObject(answersSource)) throw new HttpError(400, "Quiz answers must be an object.");
  const answers = {};
  const answerEntries = Object.entries(answersSource);
  if (answerEntries.length > 100) throw new HttpError(400, "Too many quiz answers.");
  for (const [key, value] of answerEntries) {
    const option = strictInteger(value);
    if (!KEY_PATTERN.test(key) || !Number.isInteger(option) || option < 0 || option > 9) {
      throw new HttpError(400, "Quiz answers contain an invalid value.");
    }
    answers[key] = option;
  }

  const checklistSource = raw.checklist ?? {};
  if (!isPlainObject(checklistSource)) throw new HttpError(400, "Checklist must be an object.");
  const checklist = {};
  const checklistEntries = Object.entries(checklistSource);
  if (checklistEntries.length > 100) throw new HttpError(400, "Too many checklist items.");
  for (const [key, value] of checklistEntries) {
    if (!KEY_PATTERN.test(key)) throw new HttpError(400, "Checklist contains an invalid key.");
    if (value === true) checklist[key] = true;
  }

  return { completed, answers, checklist };
}

export function sanitizeBudgetsInput(raw, { currency = "CZK" } = {}) {
  if (!isPlainObject(raw)) throw new HttpError(400, "Budget data is required.");
  const month = sanitizeMonth(raw.month);
  const total = amount(raw.total, { label: "Total spending limit", optional: true, currency });

  const categoriesSource = raw.categories ?? {};
  if (!isPlainObject(categoriesSource)) throw new HttpError(400, "Category budgets must be an object.");
  const categories = {};
  for (const [key, value] of Object.entries(categoriesSource)) {
    if (!CATEGORY_SET.has(key)) throw new HttpError(400, `Unknown budget category: ${key}`);
    const limit = amount(value, { label: "Category budget", optional: true, currency });
    if (limit > 0) categories[key] = limit;
  }

  return { month, total, categories };
}

export function sanitizeProgressRow(row) {
  const empty = { completed: [], answers: {}, checklist: {} };
  if (!row) return empty;
  const parse = (text, fallback) => {
    try {
      const value = JSON.parse(text);
      return value && typeof value === "object" ? value : fallback;
    } catch (error) {
      return fallback;
    }
  };
  return {
    completed: parse(row.completed_json, []),
    answers: parse(row.answers_json, {}),
    checklist: parse(row.checklist_json, {})
  };
}

export function sanitizeBudgetRow(row) {
  if (!row) return { month: "", total: 0, categories: {} };
  let categories = {};
  try {
    const parsed = JSON.parse(row.categories_json);
    if (isPlainObject(parsed)) categories = parsed;
  } catch (error) {
    categories = {};
  }
  return {
    month: String(row.month),
    total: Number(row.total) || 0,
    categories
  };
}
