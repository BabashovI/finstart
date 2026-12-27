/* Express application: auth, plans, transactions, budgets, progress and static frontend. */
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { openDatabase } from "./db.js";
import {
  SUPPORTED_CURRENCIES,
  DEFAULT_CURRENCY,
  normalizeCurrency,
  sanitizeCurrency
} from "./currency.js";
import { createRateService } from "./rates.js";
import {
  HttpError,
  normalizeEmail,
  normalizeName,
  validatePassword,
  sanitizeMonth,
  sanitizePlanInput,
  sanitizeTransactionInput,
  sanitizeProgressInput,
  sanitizeBudgetsInput,
  sanitizeProgressRow,
  sanitizeBudgetRow
} from "./validation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const COOKIE_NAME = "finstart_session";
const scryptAsync = promisify(crypto.scrypt);

const DEMO_EMAIL = "demo@finstart.local";
const DEMO_NAME = "Demo Learner";
const DEMO_CHECKLIST_KEYS = [
  "gather-card",
  "gather-loans",
  "gather-mortgage",
  "gather-fees",
  "gather-limit",
  "action-card",
  "action-ef",
  "action-apr",
  "ritual-ef",
  "ritual-spend",
  "ritual-networth",
  "ritual-rates",
  "ritual-goal"
];
const DEMO_QUIZ = [
  { id: "l1-q1", correct: 1 },
  { id: "l1-q2", correct: 1 },
  { id: "l2-q1", correct: 0 },
  { id: "l3-q1", correct: 2 },
  { id: "l3-q2", correct: 2 },
  { id: "l4-q1", correct: 1 },
  { id: "l4-q2", correct: 2 },
  { id: "l5-q1", correct: 1 },
  { id: "l6-q1", correct: 1 },
  { id: "l7-q1", correct: 1 },
  { id: "l8-q1", correct: 1 }
];
const ZERO_PLAN = {
  income: 0,
  needs: 0,
  wants: 0,
  emergencyFund: 0,
  creditCard: 0,
  creditLimit: 0
};
const EMPTY_PROGRESS = { completed: [], answers: {}, checklist: {} };

const wrap = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function parseCookies(header) {
  const result = {};
  String(header || "")
    .split(";")
    .forEach((part) => {
      const index = part.indexOf("=");
      if (index < 0) return;
      const key = part.slice(0, index).trim();
      const raw = part.slice(index + 1).trim();
      if (!key) return;
      try {
        result[key] = decodeURIComponent(raw);
      } catch (error) {
        result[key] = raw;
      }
    });
  return result;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (!salt.length || !expected.length) return false;
  const derived = await scryptAsync(password, salt, expected.length);
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function currentMonthInfo() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return { month: `${year}-${month}`, day: now.getDate(), date: (day) => `${year}-${month}-${String(day).padStart(2, "0")}` };
}

/* ---------- Randomized demo data generator ---------- */
function randInt(min, maxInclusive) {
  return crypto.randomInt(min, maxInclusive + 1);
}

function pickOne(list) {
  return list[crypto.randomInt(0, list.length)];
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function roundTo(value, step) {
  return Math.round(value / step) * step;
}

function roundUpTo(value, step) {
  return Math.ceil(value / step) * step;
}

/**
 * Build a fresh, plausible, randomized demo profile:
 * salary, needs/wants split, emergency fund, card balance, monthly transactions,
 * category + total budgets and partial learning progress. Called on every demo login.
 */
function buildDemoData() {
  const { month, day } = currentMonthInfo();

  // Plan: salary 48,000–112,000 CZK in 500 CZK steps.
  const income = randInt(96, 224) * 500;
  const tight = crypto.randomInt(0, 100) < 14;
  const needs = roundTo(income * (tight ? 0.68 + Math.random() * 0.08 : 0.45 + Math.random() * 0.13), 100);
  const wants = roundTo(income * (tight ? 0.30 + Math.random() * 0.08 : 0.15 + Math.random() * 0.10), 100);
  const spending = needs + wants;

  // Emergency fund between ~0.3 and ~3.4 months of spending (3 months = target).
  const efFactor = pickOne([0.3, 0.6, 0.9, 1.4, 2.0, 2.8, 3.4]);
  const emergencyFund = Math.max(0, roundTo(spending * efFactor, 1000));

  // Most profiles carry a card balance; some are paid off.
  let creditCard = 0;
  if (crypto.randomInt(0, 100) < 78) {
    const maxCard = Math.max(1000, roundTo(income * (0.06 + Math.random() * 0.26), 500));
    creditCard = randInt(1, Math.max(1, Math.round(maxCard / 500))) * 500;
  }
  const creditLimit = creditCard > 0
    ? Math.max(15000, roundUpTo(creditCard * (1.7 + Math.random() * 1.3), 5000))
    : pickOne([15000, 20000, 25000, 30000, 40000, 50000]);

  const plan = { income, needs, wants, emergencyFund, creditCard, creditLimit };

  // Current-month transactions (days never in the future).
  const maxDay = Math.max(1, Math.min(day, 28));
  const randomDate = () => `${month}-${String(randInt(1, maxDay)).padStart(2, "0")}`;
  const entries = [];
  const add = (category, amount, note) => {
    entries.push({ date: randomDate(), category, amount: Math.max(1, Math.round(amount)), note });
  };

  add("housing", roundTo(income * (0.27 + Math.random() * 0.13), 100), pickOne(["Rent", "Mortgage", "Rent + building fund"]));
  add("utilities", roundTo(2200 + Math.random() * 5200, 100), pickOne(["Utilities", "Electricity & gas", "Energy + internet"]));

  const foodNotes = ["Groceries", "Lidl groceries", "Albert groceries", "Farmers market", "Supermarket run", "Rohlik order"];
  const foodCount = randInt(2, 4);
  for (let i = 0; i < foodCount; i += 1) {
    add("food", 350 + Math.round(Math.random() * 1450), pickOne(foodNotes));
  }

  add("transport", 500 + Math.round(Math.random() * 2600), pickOne(["Transport", "Fuel", "Public transport pass", "Train tickets"]));

  const funNotes = ["Eating out", "Cinema", "Streaming subscription", "Coffee with friends", "Concert tickets"];
  const funCount = randInt(1, 2);
  for (let i = 0; i < funCount; i += 1) {
    add("fun", 250 + Math.round(Math.random() * 2100), pickOne(funNotes));
  }

  if (crypto.randomInt(0, 2) === 0) {
    add("shopping", 400 + Math.round(Math.random() * 2900), pickOne(["Clothes", "Household items", "Bookshop", "Electronics"]));
  }
  if (crypto.randomInt(0, 4) === 0) {
    add("insurance", 600 + Math.round(Math.random() * 1900), pickOne(["Health insurance", "Home insurance", "Car insurance"]));
  }

  entries.sort((a, b) => a.date.localeCompare(b.date));
  const transactions = entries.map((tx, index) => ({
    ...tx,
    id: `demo_${crypto.randomUUID()}`,
    createdAt: Date.now() + index
  }));

  // Budgets derived from the generated spending: varied headroom, sometimes a category over budget.
  const categoryTotals = {};
  entries.forEach((tx) => {
    categoryTotals[tx.category] = (categoryTotals[tx.category] || 0) + tx.amount;
  });
  const categoryBudgets = {};
  Object.entries(categoryTotals).forEach(([category, total]) => {
    const factor = category === "housing" ? 1.04 + Math.random() * 0.12 : 0.88 + Math.random() * 0.55;
    categoryBudgets[category] = Math.max(500, roundUpTo(total * factor, 500));
  });
  const totalSpent = entries.reduce((sum, tx) => sum + tx.amount, 0);
  const sumCategoryBudgets = Object.values(categoryBudgets).reduce((sum, value) => sum + value, 0);
  const useTotalBudget = crypto.randomInt(0, 4) !== 0; // 75% set a total limit; 25% rely on the sum of category budgets
  const totalBudget = useTotalBudget
    ? Math.max(1000, roundUpTo(Math.max(sumCategoryBudgets, totalSpent) * (1.02 + Math.random() * 0.1), 1000))
    : 0;
  const budgets = { [month]: { total: totalBudget, categories: categoryBudgets } };

  // Partial learning progress.
  const completed = shuffle([1, 2, 3, 4, 5, 6, 7, 8]).slice(0, randInt(0, 4)).sort((a, b) => a - b);
  const answers = {};
  shuffle(DEMO_QUIZ).slice(0, randInt(0, 8)).forEach((question) => {
    const correct = crypto.randomInt(0, 100) < 75;
    answers[question.id] = correct ? question.correct : (question.correct + 1) % 4;
  });
  const checklist = {};
  shuffle(DEMO_CHECKLIST_KEYS).slice(0, randInt(0, 3)).forEach((key) => {
    checklist[key] = true;
  });

  return { plan, transactions, budgets, progress: { completed, answers, checklist }, month };
}

export function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.DB_PATH || path.join(__dirname, "..", "data", "finstart.db");
  const sessionDays = Number(process.env.SESSION_DAYS) > 0 ? Number(process.env.SESSION_DAYS) : 30;
  const sessionMs = sessionDays * 24 * 60 * 60 * 1000;
  const cookieSecure = process.env.COOKIE_SECURE === "1";
  const demoEnabled = options.demoEnabled ?? process.env.DEMO_ENABLED !== "0";
  const liveRates =
    options.liveRates !== undefined ? options.liveRates !== false : process.env.RATES_LIVE !== "0";
  const rateService = createRateService({
    envRates: options.rates || {},
    fetcher: options.fetcher,
    timeoutMs: options.ratesTimeoutMs,
    refreshMs: options.ratesRefreshMs,
    providers: options.rateProviders,
    live: liveRates
  });
  // Start the first fetch immediately; server.js awaits this before listening, so live rates are
  // ready for the first request when the internet is available. On failure this resolves to env rates.
  const ratesReady = rateService.refresh().then((result) => {
    rateService.start();
    return result;
  });

  const db = openDatabase(dbPath);
  const app = express();
  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

  /* ---------- Security headers, JSON parsing, CSRF origin check ---------- */
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"
    );
    next();
  });

  app.use(express.json({ limit: "100kb" }));

  app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    if (req.get("sec-fetch-site") === "cross-site") {
      return res.status(403).json({ error: "Request origin not allowed." });
    }
    const origin = req.get("origin");
    if (origin) {
      let allowed = false;
      try {
        allowed = new URL(origin).host === req.get("host");
      } catch (error) {
        allowed = false;
      }
      if (!allowed) return res.status(403).json({ error: "Request origin not allowed." });
    }
    next();
  });

  /* ---------- Helpers: users, sessions, data access ---------- */
  const q = {
    userByEmail: db.prepare("SELECT id, name, email, password_hash, currency, created_at FROM users WHERE email = ?"),
    userById: db.prepare("SELECT id, name, email, currency, created_at FROM users WHERE id = ?"),
    insertUser: db.prepare(
      "INSERT INTO users (id, name, email, password_hash, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ),
    updateUserCurrency: db.prepare("UPDATE users SET currency = ? WHERE id = ?"),
    insertPlan: db.prepare(
      "INSERT INTO plans (user_id, income, needs, wants, emergency_fund, credit_card, credit_limit, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ),
    upsertPlan: db.prepare(
      `INSERT INTO plans (user_id, income, needs, wants, emergency_fund, credit_card, credit_limit, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         income = excluded.income,
         needs = excluded.needs,
         wants = excluded.wants,
         emergency_fund = excluded.emergency_fund,
         credit_card = excluded.credit_card,
         credit_limit = excluded.credit_limit,
         updated_at = excluded.updated_at`
    ),
    planByUser: db.prepare(
      "SELECT income, needs, wants, emergency_fund, credit_card, credit_limit FROM plans WHERE user_id = ?"
    ),
    insertProgress: db.prepare(
      "INSERT INTO progress (user_id, completed_json, answers_json, checklist_json, updated_at) VALUES (?, ?, ?, ?, ?)"
    ),
    upsertProgress: db.prepare(
      `INSERT INTO progress (user_id, completed_json, answers_json, checklist_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         completed_json = excluded.completed_json,
         answers_json = excluded.answers_json,
         checklist_json = excluded.checklist_json,
         updated_at = excluded.updated_at`
    ),
    progressByUser: db.prepare("SELECT completed_json, answers_json, checklist_json FROM progress WHERE user_id = ?"),
    insertSession: db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"),
    sessionByHash: db.prepare(
      `SELECT s.token_hash, s.expires_at, u.id, u.name, u.email, u.currency
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    ),
    deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
    deleteExpiredSessions: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
    listTransactions: db.prepare(
      "SELECT id, date, category, amount, note, created_at FROM transactions WHERE user_id = ? ORDER BY date DESC, created_at DESC"
    ),
    listTransactionsByMonth: db.prepare(
      "SELECT id, date, category, amount, note, created_at FROM transactions WHERE user_id = ? AND substr(date, 1, 7) = ? ORDER BY date DESC, created_at DESC"
    ),
    insertTransaction: db.prepare(
      "INSERT INTO transactions (id, user_id, date, category, amount, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ),
    deleteTransaction: db.prepare("DELETE FROM transactions WHERE id = ? AND user_id = ?"),
    listBudgets: db.prepare("SELECT month, total, categories_json FROM budgets WHERE user_id = ? ORDER BY month"),
    upsertBudget: db.prepare(
      `INSERT INTO budgets (user_id, month, total, categories_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, month) DO UPDATE SET
         total = excluded.total,
         categories_json = excluded.categories_json,
         updated_at = excluded.updated_at`
    ),
    deleteBudget: db.prepare("DELETE FROM budgets WHERE user_id = ? AND month = ?"),
    deleteAllTransactions: db.prepare("DELETE FROM transactions WHERE user_id = ?"),
    deleteAllBudgets: db.prepare("DELETE FROM budgets WHERE user_id = ?")
  };

  /* ---------- Currency conversion (amounts are stored in whole CZK; API uses the user's currency) ---------- */
  const PLAN_MONEY_KEYS = ["income", "needs", "wants", "emergencyFund", "creditCard", "creditLimit"];

  function toBaseAmount(value, code = DEFAULT_CURRENCY) {
    const number = Number(value) || 0;
    if (number <= 0) return 0;
    const rate = rateService.getRates()[code] || 1;
    // Keep positive amounts at least 1 CZK so tiny display-currency values never round away.
    return Math.max(1, Math.round(number * rate));
  }

  function fromBaseAmount(value, code = DEFAULT_CURRENCY) {
    const base = Number(value) || 0;
    if (base <= 0) return 0;
    const rate = rateService.getRates()[code] || 1;
    if (rate === 1) return Math.round(base);
    return Math.max(1, Math.round(base / rate));
  }

  function convertPlan(plan, code, direction) {
    const convert = direction === "toBase" ? toBaseAmount : fromBaseAmount;
    const result = {};
    PLAN_MONEY_KEYS.forEach((key) => {
      result[key] = convert(plan?.[key] ?? 0, code);
    });
    return result;
  }

  function planFromRow(planRow, code) {
    if (!planRow) return { ...ZERO_PLAN };
    return convertPlan(
      {
        income: planRow.income,
        needs: planRow.needs,
        wants: planRow.wants,
        emergencyFund: planRow.emergency_fund,
        creditCard: planRow.credit_card,
        creditLimit: planRow.credit_limit
      },
      code,
      "fromBase"
    );
  }

  function budgetFromBase(row, code) {
    const budget = sanitizeBudgetRow(row);
    const categories = {};
    Object.entries(budget.categories).forEach(([key, value]) => {
      const converted = fromBaseAmount(value, code);
      if (converted > 0) categories[key] = converted;
    });
    return {
      month: budget.month,
      total: fromBaseAmount(budget.total, code),
      categories
    };
  }

  function budgetToBase(total, categories, code) {
    const baseCategories = {};
    Object.entries(categories || {}).forEach(([key, value]) => {
      const converted = toBaseAmount(value, code);
      if (converted > 0) baseCategories[key] = converted;
    });
    return { total: toBaseAmount(total, code), categories: baseCategories };
  }

  function publicUser(row) {
    return { id: row.id, name: row.name, email: row.email, currency: normalizeCurrency(row.currency) };
  }

  function mapTransaction(row, code = DEFAULT_CURRENCY) {
    return {
      id: row.id,
      date: row.date,
      category: row.category,
      amount: fromBaseAmount(row.amount, code),
      note: row.note,
      createdAt: Number(row.created_at)
    };
  }

  function getState(userId) {
    const userRow = q.userById.get(userId);
    if (!userRow) throw new HttpError(404, "Account not found.");
    const code = normalizeCurrency(userRow.currency);
    const plan = planFromRow(q.planByUser.get(userId), code);

    const transactions = q.listTransactions.all(userId).map((row) => mapTransaction(row, code));

    const budgets = {};
    q.listBudgets.all(userId).forEach((row) => {
      const budget = budgetFromBase(row, code);
      if (budget.total > 0 || Object.keys(budget.categories).length > 0) {
        budgets[budget.month] = { total: budget.total, categories: budget.categories };
      }
    });

    const progress = sanitizeProgressRow(q.progressByUser.get(userId));
    return {
      user: publicUser(userRow),
      currency: code,
      rates: rateService.getRates(),
      ratesInfo: rateService.getInfo(),
      plan,
      transactions,
      budgets,
      progress
    };
  }

  function createSession(res, userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256(token);
    const now = Date.now();
    const expiresAt = now + sessionMs;
    q.deleteExpiredSessions.run(now);
    q.insertSession.run(tokenHash, userId, expiresAt, now);
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: cookieSecure,
      path: "/",
      maxAge: sessionMs
    });
  }

  function getSessionUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (!token) return null;
    const row = q.sessionByHash.get(sha256(token));
    if (!row) return null;
    if (Number(row.expires_at) <= Date.now()) {
      q.deleteSession.run(row.token_hash);
      return null;
    }
    return { id: row.id, name: row.name, email: row.email, currency: normalizeCurrency(row.currency) };
  }

  function requireAuth(req, res, next) {
    const user = getSessionUser(req);
    if (!user) return res.status(401).json({ error: "Please log in to continue." });
    req.user = user;
    next();
  }

  /* ---------- Simple in-memory rate limit for auth attempts ---------- */
  const authAttempts = new Map();
  function rateLimitAuth(req, res, next) {
    const ip = req.ip || "local";
    const now = Date.now();
    const windowMs = 10 * 60 * 1000;
    const entry = authAttempts.get(ip);
    if (!entry || entry.resetAt <= now) {
      authAttempts.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > 80) {
      return res.status(429).json({ error: "Too many attempts. Please try again a little later." });
    }
    next();
  }

  /* ---------- Demo account (fresh randomized data on every demo login) ---------- */
  async function prepareDemoUser(requestedCurrency) {
    const before = q.userByEmail.get(DEMO_EMAIL);
    if (before && before.id !== "demo") throw new HttpError(500, "Demo account is unavailable.");

    // Hash only when the demo user does not exist yet (no need on resets).
    const passwordHash = before ? null : await hashPassword(crypto.randomBytes(24).toString("hex"));

    // Re-check after the async hash in case another request created it meanwhile.
    const existing = q.userByEmail.get(DEMO_EMAIL);
    if (existing && existing.id !== "demo") throw new HttpError(500, "Demo account is unavailable.");
    const userId = "demo";
    const demoCurrency = requestedCurrency || pickOne(SUPPORTED_CURRENCIES);
    const demo = buildDemoData();
    const now = Date.now();

    db.exec("BEGIN");
    try {
      if (!existing) {
        q.insertUser.run(userId, DEMO_NAME, DEMO_EMAIL, passwordHash, demoCurrency, now);
      } else {
        q.updateUserCurrency.run(demoCurrency, userId);
      }
      q.upsertPlan.run(
        userId,
        demo.plan.income,
        demo.plan.needs,
        demo.plan.wants,
        demo.plan.emergencyFund,
        demo.plan.creditCard,
        demo.plan.creditLimit,
        now
      );
      q.deleteAllTransactions.run(userId);
      q.deleteAllBudgets.run(userId);
      demo.transactions.forEach((tx) => {
        q.insertTransaction.run(tx.id, userId, tx.date, tx.category, tx.amount, tx.note, tx.createdAt);
      });
      const monthBudget = demo.budgets[demo.month];
      q.upsertBudget.run(userId, demo.month, monthBudget.total, JSON.stringify(monthBudget.categories), now);
      q.upsertProgress.run(
        userId,
        JSON.stringify(demo.progress.completed),
        JSON.stringify(demo.progress.answers),
        JSON.stringify(demo.progress.checklist),
        now
      );
      db.exec("COMMIT");
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {}
      throw error;
    }
    return q.userByEmail.get(DEMO_EMAIL);
  }

  /* =========================================================
     API routes
     ========================================================= */
  app.get("/api/health", (req, res) => {
    res.json({ ok: true, service: "finstart", time: new Date().toISOString() });
  });

  /* ---------- Auth ---------- */
  app.post(
    "/api/auth/register",
    rateLimitAuth,
    wrap(async (req, res) => {
      const name = normalizeName(req.body?.name, { max: 40, label: "Name" });
      const email = normalizeEmail(req.body?.email);
      const password = validatePassword(req.body?.password);
      const currency =
        req.body?.currency === undefined || req.body?.currency === null || req.body?.currency === ""
          ? DEFAULT_CURRENCY
          : sanitizeCurrency(req.body.currency);

      if (email === DEMO_EMAIL) {
        throw new HttpError(400, "This email address is reserved for the demo account.");
      }
      if (q.userByEmail.get(email)) {
        throw new HttpError(409, "An account with this email already exists.");
      }

      const userId = `u_${crypto.randomUUID()}`;
      const passwordHash = await hashPassword(password);
      const now = Date.now();
      try {
        db.exec("BEGIN");
        q.insertUser.run(userId, name, email, passwordHash, currency, now);
        q.insertPlan.run(userId, 0, 0, 0, 0, 0, 0, now);
        q.insertProgress.run(userId, "[]", "{}", "{}", now);
        db.exec("COMMIT");
      } catch (error) {
        try {
          db.exec("ROLLBACK");
        } catch (rollbackError) {}
        if (String(error?.message || "").includes("UNIQUE")) {
          throw new HttpError(409, "An account with this email already exists.");
        }
        throw error;
      }

      createSession(res, userId);
      res.status(201).json({ user: { id: userId, name, email, currency } });
    })
  );

  app.post(
    "/api/auth/login",
    rateLimitAuth,
    wrap(async (req, res) => {
      const emailRaw = String(req.body?.email ?? "").trim().toLowerCase();
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!emailRaw || !password) throw new HttpError(401, "Incorrect email or password.");

      const userRow = q.userByEmail.get(emailRaw);
      if (!userRow) {
        // Equalize timing a little so missing accounts are not obviously faster.
        await scryptAsync(password, Buffer.alloc(16, 0), 64);
        throw new HttpError(401, "Incorrect email or password.");
      }
      const ok = await verifyPassword(password, userRow.password_hash);
      if (!ok) throw new HttpError(401, "Incorrect email or password.");

      createSession(res, userRow.id);
      res.json({ user: publicUser(userRow) });
    })
  );

  app.post("/api/auth/logout", (req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (token) q.deleteSession.run(sha256(token));
    res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: "lax", secure: cookieSecure, path: "/" });
    res.json({ ok: true });
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // Public session probe for the frontend boot — returns 200 either way, so the browser console stays clean.
  app.get("/api/auth/session", (req, res) => {
    const user = getSessionUser(req);
    res.json({ authenticated: Boolean(user), user: user || null });
  });

  app.post(
    "/api/auth/demo",
    rateLimitAuth,
    wrap(async (req, res) => {
      if (!demoEnabled) throw new HttpError(403, "The demo account is disabled.");
      const requestedCurrency =
        req.body?.currency === undefined || req.body?.currency === null || req.body?.currency === ""
          ? undefined
          : sanitizeCurrency(req.body.currency);
      const demo = await prepareDemoUser(requestedCurrency);
      createSession(res, demo.id);
      res.json({ user: publicUser(demo), randomized: true });
    })
  );

  /* ---------- Full state bootstrap ---------- */
  app.get("/api/state", requireAuth, (req, res) => {
    res.json(getState(req.user.id));
  });

  /* ---------- Currency ---------- */
  app.put("/api/currency", requireAuth, (req, res) => {
    const currency = sanitizeCurrency(req.body?.currency);
    q.updateUserCurrency.run(currency, req.user.id);
    res.json({ currency, user: { ...req.user, currency } });
  });

  /* ---------- Plan ---------- */
  app.put("/api/plan", requireAuth, (req, res) => {
    const currency = req.user.currency;
    const plan = sanitizePlanInput(req.body, { currency });
    const base = convertPlan(plan, currency, "toBase");
    q.upsertPlan.run(
      req.user.id,
      base.income,
      base.needs,
      base.wants,
      base.emergencyFund,
      base.creditCard,
      base.creditLimit,
      Date.now()
    );
    res.json({ plan });
  });

  /* ---------- Transactions / monthly spending ---------- */
  app.get("/api/transactions", requireAuth, (req, res) => {
    const currency = req.user.currency;
    const month = req.query.month !== undefined ? sanitizeMonth(req.query.month) : null;
    const rows = month ? q.listTransactionsByMonth.all(req.user.id, month) : q.listTransactions.all(req.user.id);
    res.json({ transactions: rows.map((row) => mapTransaction(row, currency)) });
  });

  app.post("/api/transactions", requireAuth, (req, res) => {
    const currency = req.user.currency;
    const input = sanitizeTransactionInput(req.body, { currency });
    const transaction = {
      id: `tx_${crypto.randomUUID()}`,
      date: input.date,
      category: input.category,
      amount: input.amount,
      note: input.note,
      createdAt: Date.now()
    };
    q.insertTransaction.run(
      transaction.id,
      req.user.id,
      transaction.date,
      transaction.category,
      toBaseAmount(transaction.amount, currency),
      transaction.note,
      transaction.createdAt
    );
    res.status(201).json({ transaction });
  });

  app.delete("/api/transactions/:id", requireAuth, (req, res) => {
    const result = q.deleteTransaction.run(String(req.params.id), req.user.id);
    if (!result.changes) throw new HttpError(404, "Expense not found.");
    res.json({ ok: true });
  });

  /* ---------- Learning progress (lessons, quizzes, checklists) ---------- */
  app.put("/api/progress", requireAuth, (req, res) => {
    const progress = sanitizeProgressInput(req.body);
    q.upsertProgress.run(
      req.user.id,
      JSON.stringify(progress.completed),
      JSON.stringify(progress.answers),
      JSON.stringify(progress.checklist),
      Date.now()
    );
    res.json({ progress });
  });

  /* ---------- Monthly budgets ---------- */
  app.put("/api/budgets", requireAuth, (req, res) => {
    const currency = req.user.currency;
    const input = sanitizeBudgetsInput(req.body, { currency });
    const hasAny = input.total > 0 || Object.keys(input.categories).length > 0;
    if (!hasAny) {
      q.deleteBudget.run(req.user.id, input.month);
    } else {
      const base = budgetToBase(input.total, input.categories, currency);
      q.upsertBudget.run(req.user.id, input.month, base.total, JSON.stringify(base.categories), Date.now());
    }
    res.json({ budget: { month: input.month, total: input.total, categories: input.categories } });
  });

  app.delete("/api/budgets/:month", requireAuth, (req, res) => {
    const month = sanitizeMonth(req.params.month);
    q.deleteBudget.run(req.user.id, month);
    res.json({ ok: true, month });
  });

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  /* ---------- Static frontend ---------- */
  app.use(express.static(PUBLIC_DIR, { index: "index.html", etag: true }));

  /* ---------- Error handling ---------- */
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body." });
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "Request body is too large." });
    console.error("[finstart] Unhandled error:", err);
    res.status(500).json({ error: "Something went wrong on the server." });
  });

  return { app, db, rateService, ratesReady };
}
