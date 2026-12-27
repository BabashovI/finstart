/* =========================================================
   FinStart — full-stack frontend
   - Accounts & sessions via /api/auth/* (server-side SQLite)
   - Plan, transactions, budgets and learning progress via /api/*
   - Lessons, quizzes, dashboard, roadmap & monthly spending tracker
   ========================================================= */
(() => {
  "use strict";

  const I18n = window.FinStartI18n;
  let lang = I18n ? I18n.current() : "en";
  const t = (key, vars) => (I18n ? I18n.t(key, vars) : key);
  const tCount = (key, count, vars) => (I18n ? I18n.tCount(key, count, vars) : key);
  const locale = () => (I18n ? I18n.locale() : "en-US");

  const TOTAL_LESSONS = 8;
  const THEME_KEY = "finstart-theme";
  const SUPPORTED_CURRENCIES = ["CZK", "EUR", "USD"];
  const DEFAULT_RATES = { CZK: 1, EUR: 25, USD: 23 };
  const CURRENCY_META = {
    CZK: { code: "CZK", step: 100 },
    EUR: { code: "EUR", step: 50 },
    USD: { code: "USD", step: 50 }
  };
  // Example values (in display currency) for the money input placeholders.
  const FIELD_PLACEHOLDER_VALUES = {
    "plan-income": { CZK: "50000", EUR: "2000", USD: "2200" },
    "plan-needs": { CZK: "25000", EUR: "1000", USD: "1100" },
    "plan-wants": { CZK: "10000", EUR: "400", USD: "450" },
    "plan-ef": { CZK: "40000", EUR: "1600", USD: "1700" },
    "plan-card": { CZK: "10000", EUR: "400", USD: "450" },
    "plan-limit": { CZK: "25000", EUR: "1000", USD: "1100" },
    "expense-amount": { CZK: "450", EUR: "20", USD: "20" },
    "budget-total-input": { CZK: "50000", EUR: "2000", USD: "2200" }
  };
  // Course example plan, stored in CZK as the reference base and converted for display.
  const DEFAULT_EXAMPLE_PLAN = {
    income: 86000,
    needs: 50251,
    wants: 15000,
    emergencyFund: 40000,
    creditCard: 11168,
    creditLimit: 25000
  };

  /* ---------- Expense categories (must match the server) ---------- */
  const EXPENSE_CATEGORIES = [
    { id: "housing", label: "Housing & rent", color: "#0f6048" },
    { id: "utilities", label: "Utilities", color: "#2f8a6d" },
    { id: "food", label: "Food & groceries", color: "#5ba888" },
    { id: "transport", label: "Transport", color: "#3d7ea6" },
    { id: "debt", label: "Loans & debt", color: "#b25b4b" },
    { id: "insurance", label: "Insurance & health", color: "#8a6fb0" },
    { id: "phone", label: "Phone & internet", color: "#6b8f9c" },
    { id: "fun", label: "Fun & eating out", color: "#d99a37" },
    { id: "shopping", label: "Shopping & wants", color: "#c77d5a" },
    { id: "other", label: "Other", color: "#8a9a92" }
  ];
  const CATEGORY_MAP = new Map(EXPENSE_CATEGORIES.map((category) => [category.id, category]));

  /* ---------- Quiz bank (16 questions) ---------- */
  const QUIZZES = {
    l1: {
      badge: "Quick check",
      title: "2 questions · instant feedback",
      questions: [
        {
          id: "l1-q1",
          prompt: "You take home 3,000, spend 2,100 on needs and 600 on wants, and save 300. What is your savings rate?",
          options: ["5%", "10%", "20%", "27%"],
          correct: 1,
          explain: "300 ÷ 3,000 = 10%. Your dashboard shows your own savings rate: monthly surplus ÷ take-home pay."
        },
        {
          id: "l1-q2",
          prompt: "What does “pay yourself first” mean?",
          options: [
            "Spend on yourself before paying bills",
            "Move money to savings as soon as income arrives, then spend the rest",
            "Pay off the mortgage before saving anything",
            "Only save what is left at the end of the month"
          ],
          correct: 1,
          explain: "Savings comes first, not last. On payday, move your savings out before spending."
        }
      ]
    },
    l2: {
      badge: "Quick check",
      title: "1 question · instant feedback",
      questions: [
        {
          id: "l2-q1",
          prompt: "Income drops to 3,200. Needs stay at 2,000, and you still want to save 1,000. How much is left for wants?",
          options: ["200", "500", "700", "1,000"],
          correct: 0,
          explain: "3,200 − 2,000 − 1,000 = 200. When income changes, something else has to change too."
        }
      ]
    },
    l3: {
      badge: "Quick check",
      title: "2 questions · instant feedback",
      questions: [
        {
          id: "l3-q1",
          prompt: "Where is the best place for an emergency fund?",
          options: [
            "Long-term stock portfolio",
            "Crypto",
            "Separate easy-access savings account",
            "Term deposit locked for 3 years"
          ],
          correct: 2,
          explain: "Safety plus access. A separate savings account keeps it protected from daily spending and available when you need it."
        },
        {
          id: "l3-q2",
          prompt: "Car repair of 600. Emergency fund 6,500. You normally save 1,000/month. Which is true?",
          options: [
            "Using the fund and saving 1,000 ends at 6,900",
            "Paying from income and saving 400 ends at 6,900",
            "Both options end at the same place",
            "Neither option is affordable"
          ],
          correct: 2,
          explain: "6,500 − 600 + 1,000 = 6,900, and 6,500 + 400 = 6,900. Either works — the fund matters most when the expense is bigger than your monthly savings."
        }
      ]
    },
    l4: {
      badge: "Quick check",
      title: "2 questions · instant feedback",
      questions: [
        {
          id: "l4-q1",
          prompt: "You have a 1,000 credit card balance at 24% APR. What is the smarter move?",
          options: [
            "Pay the minimum of 50 now",
            "Pay the full 1,000 before the due date",
            "Pay only the interest",
            "Skip this month and invest the 1,000"
          ],
          correct: 1,
          explain: "Paying the full statement balance by the due date means zero interest for that month. Minimum payments keep the balance — and the 24% cost — alive."
        },
        {
          id: "l4-q2",
          prompt: "You have [[10000]] extra and three debts. Which gets it first with the avalanche method?",
          options: [
            "Mortgage at 4%",
            "Loan at 9%",
            "Credit card at 24%",
            "Split it equally across all three"
          ],
          correct: 2,
          explain: "Avalanche = highest APR first. Paying off a 24% card is a guaranteed 24% return — hard to beat."
        }
      ]
    },
    l5: {
      badge: "Quick check",
      title: "1 question · instant feedback",
      questions: [
        {
          id: "l5-q1",
          prompt: "Your savings account pays 2% interest and inflation is 3%. What happens to your purchasing power?",
          options: [
            "Gains about 1% per year",
            "Loses about 1% per year",
            "Loses about 5% per year",
            "Stays the same"
          ],
          correct: 1,
          explain: "Real return ≈ 2% − 3% = −1%. You see more money, but each unit buys about 1% less per year."
        }
      ]
    },
    l6: {
      badge: "Quick check",
      title: "1 question · instant feedback",
      questions: [
        {
          id: "l6-q1",
          prompt: "You need [[60000]] for a car in 18 months. Where should that money go?",
          options: [
            "A diversified stock ETF",
            "A savings account or matching term deposit",
            "Individual tech stocks",
            "Crypto"
          ],
          correct: 1,
          explain: "Short-term money needs safety. Investing is for money you won’t touch for 5+ years — a stock ETF could be down right when you need the car."
        }
      ]
    },
    l7: {
      badge: "Quick check",
      title: "1 question · instant feedback",
      questions: [
        {
          id: "l7-q1",
          prompt: "Which one is usually worth insuring?",
          options: [
            "Losing [[500]] headphones",
            "Your apartment burning down",
            "A small phone scratch",
            "All of the above equally"
          ],
          correct: 1,
          explain: "Insure large, rare losses you couldn’t cover alone. Small stuff belongs in your emergency fund."
        }
      ]
    },
    l8: {
      badge: "Quick check",
      title: "1 question · instant feedback",
      questions: [
        {
          id: "l8-q1",
          prompt: "You own a car worth [[200000]], have [[40000]] in savings, and owe [[90000]] on a loan. What is your net worth?",
          options: ["[[110000]]", "[[150000]]", "[[240000]]", "[[330000]]"],
          correct: 1,
          explain: "[[200000]] + [[40000]] − [[90000]] = [[150000]]. Net worth = what you own − what you owe."
        }
      ]
    },
    review: {
      badge: "Final review",
      title: "5 mixed questions · score at the end",
      questions: [
        {
          id: "review-q1",
          prompt: "Income drops to 3,200. Needs stay at 2,000 and you still want to save 1,000. How much is left for wants?",
          options: ["200", "500", "700", "1,000"],
          correct: 0,
          explain: "3,200 − 2,000 − 1,000 = 200. When income changes, something else has to change too."
        },
        {
          id: "review-q2",
          prompt: "Where should your emergency fund live?",
          options: [
            "Long-term stock ETF",
            "Locked 3-year term deposit",
            "Separate easy-access savings account",
            "Crypto"
          ],
          correct: 2,
          explain: "Safe, separate and easy to access — so it’s there when you need it."
        },
        {
          id: "review-q3",
          prompt: "You have [[10000]] extra. Which debt gets it first with the avalanche method?",
          options: ["Mortgage at 4%", "Loan at 9%", "Credit card at 24%", "Split equally"],
          correct: 2,
          explain: "Highest APR first. Paying off a 24% card is a guaranteed 24% return."
        },
        {
          id: "review-q4",
          prompt: "A savings account pays 2%; inflation is 3%. What happens to your purchasing power?",
          options: [
            "Gains about 1% per year",
            "Loses about 1% per year",
            "Loses about 5% per year",
            "Stays the same"
          ],
          correct: 1,
          explain: "Real return ≈ 2% − 3% = −1%. More money, but each unit buys a little less."
        },
        {
          id: "review-q5",
          prompt: "You need [[60000]] in 18 months. Where should it go?",
          options: [
            "Diversified stock ETF",
            "Savings account or matching term deposit",
            "Individual tech stocks",
            "Crypto"
          ],
          correct: 1,
          explain: "Short-term money needs safety. Investing is for money you won’t touch for 5+ years."
        }
      ]
    }
  };

  const QUESTION_MAP = new Map();
  Object.values(QUIZZES).forEach((quiz) => {
    quiz.questions.forEach((question) => QUESTION_MAP.set(question.id, question));
  });
  const TOTAL_QUESTIONS = QUESTION_MAP.size;

  /* =========================================================
     App state (hydrated from the server)
     ========================================================= */
  let currentUser = null; // { id, name, email, currency }
  let currency = "CZK";
  let rates = { ...DEFAULT_RATES }; // CZK per 1 unit, supplied by the server state
  let ratesInfo = null; // { source, sourceLabel, live, asOf, fetchedAt }
  let plan = { income: 0, needs: 0, wants: 0, emergencyFund: 0, creditCard: 0, creditLimit: 0 };
  let transactions = []; // [{ id, date, category, amount, note, createdAt }]
  let budgets = {}; // { 'YYYY-MM': { total, categories: { food: 5000 } } }
  let state = { completed: [], answers: {}, checklist: {} };
  let trackerMonth = currentMonthISO();
  let currentMonthLabel = "";
  let authMode = "login";
  let appEventsBound = false;
  let scrollSpyObserver = null;
  let progressChain = Promise.resolve();
  let progressDirty = false;

  /* =========================================================
     Small helpers
     ========================================================= */
  function todayISO() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function currentMonthISO() {
    return todayISO().slice(0, 7);
  }

  function isValidMonth(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ""));
  }

  function shiftMonth(month, delta) {
    const parts = String(month).split("-").map(Number);
    if (parts.length !== 2 || !parts[0] || !parts[1]) return currentMonthISO();
    const date = new Date(parts[0], parts[1] - 1 + delta, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  function monthLabel(value) {
    const parts = String(value || "").split("-").map(Number);
    if (parts.length !== 2 || !parts[0] || !parts[1]) return "";
    return new Date(parts[0], parts[1] - 1, 1).toLocaleDateString(locale(), { month: "long", year: "numeric" });
  }

  function shortDate(value) {
    const parts = String(value || "").split("-").map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return String(value || "");
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString(locale(), { month: "short", day: "numeric" });
  }

  function isValidDateString(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
    const parts = value.split("-").map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date.getFullYear() === parts[0] && date.getMonth() === parts[1] - 1 && date.getDate() === parts[2];
  }

  function normalizeCurrencyCode(value) {
    const code = String(value || "").trim().toUpperCase();
    return SUPPORTED_CURRENCIES.includes(code) ? code : "CZK";
  }

  function normalizeRates(raw) {
    const next = { ...DEFAULT_RATES };
    if (raw && typeof raw === "object") {
      SUPPORTED_CURRENCIES.forEach((code) => {
        const number = Number(raw[code]);
        if (Number.isFinite(number) && number > 0) next[code] = number;
      });
    }
    next.CZK = 1;
    return next;
  }

  function normalizeRatesInfo(raw) {
    if (!raw || typeof raw !== "object") return null;
    return {
      source: String(raw.source || "env"),
      sourceLabel: String(raw.sourceLabel || "Environment fallback"),
      live: raw.live === true,
      asOf: typeof raw.asOf === "string" ? raw.asOf : null,
      fetchedAt: typeof raw.fetchedAt === "string" ? raw.fetchedAt : null
    };
  }

  function currencyMeta() {
    return CURRENCY_META[currency] || CURRENCY_META.CZK;
  }

  function currencyRate(code = currency) {
    const rate = Number(rates[code]);
    return Number.isFinite(rate) && rate > 0 ? rate : 1;
  }

  /* Number without currency: 86,000 (en) / 86 000 (cs) */
  function formatNumber(value) {
    const number = Math.round(Number(value) || 0);
    const sign = number < 0 ? "−" : "";
    return `${sign}${Math.abs(number).toLocaleString(locale())}`;
  }

  /* Number with the active currency code: 86,000 CZK / 3,440 EUR / 3,739 USD */
  function formatMoney(value) {
    return `${formatNumber(value)} ${currency}`;
  }

  function formatRateNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return "—";
    return number.toLocaleString(locale(), { maximumFractionDigits: 4 });
  }

  function formatRateDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return "";
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return "";
    return lang === "cs"
      ? date.toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" })
      : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  function rateSourceLabel() {
    const source = ratesInfo?.source || "env";
    if (source === "cnb" || source === "frankfurter" || source === "env") return t(`rates.source.${source}`);
    return ratesInfo?.sourceLabel || t("rates.source.env");
  }

  function updateRatesNote() {
    const el = document.getElementById("rates-note");
    if (!el) return;
    const eur = formatRateNumber(currencyRate("EUR"));
    const usd = formatRateNumber(currencyRate("USD"));
    const live = ratesInfo?.live === true;
    if (live) {
      const source = rateSourceLabel();
      const date = formatRateDate(ratesInfo?.asOf);
      el.textContent = date
        ? t("rates.liveWithDate", { source, date, eur, usd })
        : t("rates.live", { source, eur, usd });
    } else {
      el.textContent = t("rates.fallback", { eur, usd });
    }
    el.classList.toggle("is-live", live);
    el.classList.toggle("is-fallback", !live);
  }

  /* Convert a reference CZK amount (course examples) into the active currency. */
  function fromCzk(value) {
    return Math.round((Number(value) || 0) / currencyRate());
  }

  function formatFromCzk(value) {
    return formatMoney(fromCzk(value));
  }

  /* Quiz prompts/options/explanations use [[10000]] to mark reference CZK amounts. */
  function localizeText(text) {
    return String(text ?? "").replace(/\[\[(\d+)\]\]/g, (_, value) => formatFromCzk(Number(value)));
  }

  function formatPct(value, digits = 1) {
    const number = Number(value);
    if (!Number.isFinite(number)) return lang === "cs" ? "0 %" : "0%";
    const rounded = Number(number.toFixed(digits));
    const sign = rounded < 0 ? "−" : "";
    if (lang === "cs") {
      return `${sign}${Math.abs(rounded).toLocaleString("cs-CZ", { maximumFractionDigits: digits })} %`;
    }
    return `${sign}${Math.abs(rounded)}%`;
  }

  function parseAmount(value, allowEmpty = false) {
    const raw = String(value ?? "").replace(",", ".").trim();
    if (raw === "") return allowEmpty ? 0 : NaN;
    const number = Number(raw);
    if (!Number.isFinite(number) || number < 0) return NaN;
    return Math.round(number);
  }

  function safeInt(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
  }

  function initialFor(name) {
    const trimmed = String(name || "").trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function setHTML(id, html) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  }

  function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("is-visible"), 2600);
  }

  function showFormError(id, message) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function hideFormError(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = true;
    el.textContent = "";
  }

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = busy;
    button.classList.toggle("is-busy", busy);
    if (busy) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
  }

  function emptyProgress() {
    return { completed: [], answers: {}, checklist: {} };
  }

  function normalizePlan(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    return {
      income: safeInt(source.income),
      needs: safeInt(source.needs),
      wants: safeInt(source.wants),
      emergencyFund: safeInt(source.emergencyFund),
      creditCard: safeInt(source.creditCard),
      creditLimit: safeInt(source.creditLimit)
    };
  }

  function normalizeProgress(raw) {
    const base = emptyProgress();
    if (!raw || typeof raw !== "object") return base;
    if (Array.isArray(raw.completed)) {
      base.completed = Array.from(
        new Set(raw.completed.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= TOTAL_LESSONS))
      ).sort((a, b) => a - b);
    }
    if (raw.answers && typeof raw.answers === "object") {
      Object.entries(raw.answers).forEach(([key, value]) => {
        const question = QUESTION_MAP.get(key);
        const option = Number(value);
        if (question && Number.isInteger(option) && option >= 0 && option < question.options.length) {
          base.answers[key] = option;
        }
      });
    }
    if (raw.checklist && typeof raw.checklist === "object") {
      Object.entries(raw.checklist).forEach(([key, value]) => {
        if (value === true) base.checklist[key] = true;
      });
    }
    return base;
  }

  function normalizeTransactions(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((tx) => tx && typeof tx === "object" && tx.id && isValidDateString(tx.date) && Number(tx.amount) > 0)
      .map((tx) => ({
        id: String(tx.id),
        date: String(tx.date),
        category: CATEGORY_MAP.has(tx.category) ? tx.category : "other",
        amount: Math.round(Number(tx.amount)),
        note: String(tx.note || "").slice(0, 60),
        createdAt: Number(tx.createdAt) || 0
      }));
  }

  function normalizeBudgets(raw) {
    const result = {};
    if (!raw || typeof raw !== "object") return result;
    Object.entries(raw).forEach(([month, value]) => {
      if (!isValidMonth(month) || !value || typeof value !== "object") return;
      const total = safeInt(value.total);
      const categories = {};
      if (value.categories && typeof value.categories === "object") {
        Object.entries(value.categories).forEach(([key, amount]) => {
          if (!CATEGORY_MAP.has(key)) return;
          const limit = safeInt(amount);
          if (limit > 0) categories[key] = limit;
        });
      }
      if (total > 0 || Object.keys(categories).length > 0) result[month] = { total, categories };
    });
    return result;
  }

  function getMetrics(inputPlan) {
    const income = Math.max(0, Math.round(Number(inputPlan.income) || 0));
    const needs = Math.max(0, Math.round(Number(inputPlan.needs) || 0));
    const wants = Math.max(0, Math.round(Number(inputPlan.wants) || 0));
    const spending = needs + wants;
    const surplus = income - spending;
    const savingsRate = income > 0 ? (surplus / income) * 100 : 0;
    const ef = Math.max(0, Math.round(Number(inputPlan.emergencyFund) || 0));
    const card = Math.max(0, Math.round(Number(inputPlan.creditCard) || 0));
    const limit = Math.max(0, Math.round(Number(inputPlan.creditLimit) || 0));
    const efTarget = 3 * spending;
    const efProgress = efTarget > 0 ? Math.min(100, Math.max(0, (ef / efTarget) * 100)) : 0;
    const utilization = limit > 0 ? (card / limit) * 100 : 0;
    const surplusPos = Math.max(0, surplus);
    const afterCard = ef + Math.max(0, surplusPos - card);
    const totalNeeded = card + Math.max(0, efTarget - ef);

    let monthsShort = null;
    let goalPhrase = null;
    if (totalNeeded <= 0) {
      monthsShort = t("time.reached");
      goalPhrase = t("time.reached");
    } else if (surplusPos > 0) {
      const exact = totalNeeded / surplusPos;
      const low = Math.max(1, Math.floor(exact));
      const high = Math.ceil(exact);
      monthsShort = low === high ? tCount("time.aboutMonths", high, { count: high }) : tCount("time.aboutRange", high, { low, high });
      goalPhrase = t("time.in", { months: monthsShort });
    }

    return {
      income, needs, wants, spending, surplus, surplusPos, savingsRate,
      ef, card, limit, efTarget, efProgress, utilization, afterCard,
      totalNeeded, monthsShort, goalPhrase
    };
  }

  function correctAnswerCount(progress) {
    return Array.from(QUESTION_MAP.entries()).filter(([id, question]) => progress.answers[id] === question.correct).length;
  }

  /* =========================================================
     API client
     ========================================================= */
  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.name = "ApiError";
      this.status = status;
    }
  }

  async function api(path, { method = "GET", body, skipAuthRedirect = false } = {}) {
    const options = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (body !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await fetch(`/api${path}`, options);
    } catch (error) {
      throw new ApiError(t("api.networkError"), 0);
    }
    let data = null;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (error) {
        data = null;
      }
    }
    if (!response.ok) {
      const rawMessage = data && typeof data.error === "string" ? data.error : "";
      const message = rawMessage
        ? (I18n ? I18n.serverError(rawMessage) : rawMessage)
        : t("api.requestFailed", { status: response.status });
      if (response.status === 401 && !skipAuthRedirect) handleSessionLost();
      throw new ApiError(message, response.status);
    }
    return data;
  }

  /* =========================================================
     Auth / boot / session
     ========================================================= */
  function setAuthMode(mode, { focus = true } = {}) {
    const next = mode === "register" ? "register" : "login";
    authMode = next;
    const isLogin = next === "login";
    document.getElementById("login-form").hidden = !isLogin;
    document.getElementById("register-form").hidden = isLogin;
    const loginTab = document.getElementById("auth-tab-login");
    const registerTab = document.getElementById("auth-tab-register");
    if (loginTab) {
      loginTab.classList.toggle("is-active", isLogin);
      loginTab.setAttribute("aria-selected", String(isLogin));
      loginTab.tabIndex = isLogin ? 0 : -1;
    }
    if (registerTab) {
      registerTab.classList.toggle("is-active", !isLogin);
      registerTab.setAttribute("aria-selected", String(!isLogin));
      registerTab.tabIndex = isLogin ? -1 : 0;
    }
    setText("auth-form-title", isLogin ? t("auth.welcomeBack") : t("auth.createAccount"));
    setText("auth-form-sub", isLogin ? t("auth.loginSub") : t("auth.registerSub"));
    hideFormError("auth-error");
    const focusTarget = isLogin ? document.getElementById("login-email") : document.getElementById("register-name");
    if (focus && focusTarget) focusTarget.focus();
  }

  function showAuth(message = "") {
    const boot = document.getElementById("boot-screen");
    const auth = document.getElementById("auth-screen");
    const shell = document.getElementById("app-shell");
    if (boot) boot.hidden = true;
    if (shell) shell.hidden = true;
    if (auth) auth.hidden = false;
    document.body.classList.add("auth-mode");
    setAuthMode("login");
    if (message) showFormError("auth-error", message);
    const loginPassword = document.getElementById("login-password");
    const registerPassword = document.getElementById("register-password");
    if (loginPassword) loginPassword.value = "";
    if (registerPassword) registerPassword.value = "";
    document.getElementById("login-email")?.focus();
  }

  function resetMobileMenuForLogout() {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.querySelector("[data-backdrop]");
    const toggle = document.getElementById("menu-toggle");
    if (sidebar) {
      sidebar.classList.remove("is-open");
      sidebar.inert = window.matchMedia("(max-width: 1024px)").matches;
    }
    if (backdrop) backdrop.classList.remove("is-visible");
    document.body.classList.remove("nav-open");
    if (toggle) {
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", t("nav.open"));
    }
  }

  function handleSessionLost() {
    if (!currentUser) return;
    currentUser = null;
    currency = "CZK";
    rates = { ...DEFAULT_RATES };
    ratesInfo = null;
    resetMobileMenuForLogout();
    showAuth(t("auth.sessionExpired"));
  }

  function showApp() {
    const boot = document.getElementById("boot-screen");
    const auth = document.getElementById("auth-screen");
    const shell = document.getElementById("app-shell");
    if (boot) boot.hidden = true;
    if (auth) auth.hidden = true;
    if (shell) shell.hidden = false;
    document.body.classList.remove("auth-mode");
    hideFormError("auth-error");

    bindAppEventsOnce();
    renderAll();
    initScrollSpy();
    window.scrollTo(0, 0);
  }

  async function loadState() {
    const data = await api("/state", { skipAuthRedirect: true });
    currentUser = data.user;
    currency = normalizeCurrencyCode(data.user?.currency || data.currency);
    rates = normalizeRates(data.rates);
    ratesInfo = normalizeRatesInfo(data.ratesInfo);
    plan = normalizePlan(data.plan);
    transactions = normalizeTransactions(data.transactions);
    budgets = normalizeBudgets(data.budgets);
    state = normalizeProgress(data.progress);
    trackerMonth = currentMonthISO();
    progressDirty = false;
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    hideFormError("auth-error");
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    if (!email || !password) {
      showFormError("auth-error", t("auth.errEmailPassword"));
      return;
    }
    const button = document.getElementById("login-submit");
    setBusy(button, true);
    try {
      await api("/auth/login", { method: "POST", body: { email, password }, skipAuthRedirect: true });
      await loadState();
      document.getElementById("login-form").reset();
      showApp();
      showToast(t("toast.welcomeBack", { name: currentUser.name }));
    } catch (error) {
      showFormError("auth-error", error.message);
    } finally {
      setBusy(button, false);
    }
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();
    hideFormError("auth-error");
    const name = document.getElementById("register-name").value.trim();
    const email = document.getElementById("register-email").value.trim();
    const password = document.getElementById("register-password").value;
    const registerCurrency = normalizeCurrencyCode(document.getElementById("register-currency")?.value || "CZK");
    if (!name) {
      showFormError("auth-error", t("auth.errName"));
      document.getElementById("register-name")?.focus();
      return;
    }
    if (!email) {
      showFormError("auth-error", t("auth.errEmail"));
      document.getElementById("register-email")?.focus();
      return;
    }
    if (password.length < 8) {
      showFormError("auth-error", t("auth.errPassword"));
      document.getElementById("register-password")?.focus();
      return;
    }
    const button = document.getElementById("register-submit");
    setBusy(button, true);
    try {
      await api("/auth/register", { method: "POST", body: { name, email, password, currency: registerCurrency }, skipAuthRedirect: true });
      await loadState();
      document.getElementById("register-form").reset();
      showApp();
      showToast(t("toast.accountCreated", { name: currentUser.name }));
    } catch (error) {
      showFormError("auth-error", error.message);
    } finally {
      setBusy(button, false);
    }
  }

  async function handleDemoLogin() {
    hideFormError("auth-error");
    const button = document.getElementById("demo-login-btn");
    setBusy(button, true);
    try {
      await api("/auth/demo", { method: "POST", skipAuthRedirect: true });
      await loadState();
      showApp();
      showToast(t("toast.demo"));
    } catch (error) {
      showFormError("auth-error", error.message);
    } finally {
      setBusy(button, false);
    }
  }

  async function handleLogout() {
    try {
      await api("/auth/logout", { method: "POST", skipAuthRedirect: true });
    } catch (error) {
      /* Even if the request fails, clear the local view. */
    }
    currentUser = null;
    currency = "CZK";
    rates = { ...DEFAULT_RATES };
    ratesInfo = null;
    plan = normalizePlan(null);
    transactions = [];
    budgets = {};
    state = emptyProgress();
    progressDirty = false;
    resetMobileMenuForLogout();
    showAuth(t("auth.loggedOut"));
  }

  function bindAuthUI() {
    document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
      tab.addEventListener("click", () => setAuthMode(tab.dataset.authTab));
    });
    document.getElementById("login-form")?.addEventListener("submit", handleLoginSubmit);
    document.getElementById("register-form")?.addEventListener("submit", handleRegisterSubmit);
    document.getElementById("demo-login-btn")?.addEventListener("click", handleDemoLogin);
    document.querySelectorAll("[data-logout]").forEach((button) => {
      button.addEventListener("click", handleLogout);
    });
    document.querySelectorAll("#login-form input, #register-form input").forEach((input) => {
      input.addEventListener("input", () => hideFormError("auth-error"));
    });
  }

  async function boot() {
    lang = I18n ? I18n.init() : "en";
    updateLanguageUI();
    applyTheme(getPreferredTheme());
    bindLanguageSwitchers();
    bindThemeToggles();
    bindMobileNav();
    bindAuthUI();
    setAuthMode("login");
    try {
      const session = await api("/auth/session", { skipAuthRedirect: true });
      if (!session.authenticated) {
        currentUser = null;
        showAuth();
        return;
      }
      await loadState();
      showApp();
    } catch (error) {
      currentUser = null;
      if (error.status && error.status !== 401) {
        showAuth(t("auth.errConnect"));
      } else {
        showAuth();
      }
    }
  }

  /* =========================================================
     Progress persistence (server-side, serialized queue)
     ========================================================= */
  function saveProgress() {
    if (!currentUser) return Promise.resolve();
    progressDirty = true;
    progressChain = progressChain
      .then(async () => {
        if (!progressDirty || !currentUser) return;
        progressDirty = false;
        try {
          await api("/progress", {
            method: "PUT",
            body: { completed: state.completed, answers: state.answers, checklist: state.checklist }
          });
        } catch (error) {
          if (error.status === 401 || error.status === 0) return;
          showToast(t("toast.progressError"));
        }
      })
      .catch(() => {});
    return progressChain;
  }

  /* =========================================================
     Theme
     ========================================================= */
  function getPreferredTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch (error) {}
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const label = theme === "dark" ? t("theme.switchLight") : t("theme.switchDark");
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
    });
  }

  function bindThemeToggles() {
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch (error) {}
        applyTheme(next);
      });
    });
  }

  /* =========================================================
     Language
     ========================================================= */
  function updateLanguageUI() {
    document.querySelectorAll("[data-set-lang]").forEach((button) => {
      const code = button.dataset.setLang;
      const active = code === lang;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
      const label = t(`lang.${code}`);
      button.setAttribute("aria-label", label);
      button.title = label;
    });
    document.querySelectorAll("[data-lang-switch]").forEach((el) => {
      el.setAttribute("aria-label", t("lang.label"));
    });
    document.querySelectorAll("[data-lang-toggle]").forEach((button) => {
      const target = lang === "cs" ? "en" : "cs";
      const label = t("lang.switchTo", { language: t(`lang.${target}`) });
      button.textContent = target === "cs" ? "CZ" : "EN";
      button.setAttribute("aria-label", label);
      button.title = label;
    });
    const menuToggle = document.getElementById("menu-toggle");
    if (menuToggle) {
      const open = menuToggle.getAttribute("aria-expanded") === "true";
      menuToggle.setAttribute("aria-label", open ? t("nav.close") : t("nav.open"));
    }
  }

  function setLanguage(nextLang) {
    if (!I18n) return;
    lang = I18n.setLanguage(nextLang, { persist: true });
    updateLanguageUI();
    applyTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    if (currentUser) {
      renderAll();
      initScrollSpy();
    } else if (!document.getElementById("auth-screen")?.hidden) {
      setAuthMode(authMode, { focus: false });
    }
  }

  function bindLanguageSwitchers() {
    document.querySelectorAll("[data-set-lang]").forEach((button) => {
      button.addEventListener("click", () => {
        const target = button.dataset.setLang;
        if (target && target !== lang) setLanguage(target);
      });
    });
    document.querySelectorAll("[data-lang-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        setLanguage(lang === "cs" ? "en" : "cs");
      });
    });
  }

  function categoryLabel(id) {
    const key = `category.${id}`;
    const label = t(key);
    if (label !== key) return label;
    const category = CATEGORY_MAP.get(id);
    return category ? category.label : t("category.other");
  }

  function localizedDemoNote(note) {
    return I18n && typeof I18n.demoNote === "function" ? I18n.demoNote(note) : note;
  }

  /* =========================================================
     Quizzes
     ========================================================= */
  function renderAllQuizzes() {
    document.querySelectorAll("[data-quiz]").forEach((container) => {
      const quizId = container.dataset.quiz;
      if (QUIZZES[quizId]) renderQuiz(container, quizId);
    });
  }

  function localizedQuestion(question) {
    if (!I18n || lang !== "cs") return question;
    const local = I18n.quiz(question);
    return local ? { ...question, prompt: local.prompt, options: local.options, explain: local.explain } : question;
  }

  function renderQuiz(container, quizId) {
    const quiz = QUIZZES[quizId];
    if (!quiz) return;
    container.innerHTML = "";

    const head = document.createElement("div");
    head.className = "quiz-head";
    const badge = document.createElement("span");
    badge.className = "quiz-badge";
    badge.textContent = quizId === "review" ? t("quiz.finalReview") : t("quiz.quickCheck");
    const title = document.createElement("span");
    title.className = "quiz-title";
    title.textContent = t(`quiz.${quizId}.title`);
    head.append(badge, title);
    container.append(head);

    quiz.questions.forEach((question, index) => {
      container.append(buildQuestion(quizId, localizedQuestion(question), index));
    });
  }

  function buildQuestion(quizId, question, index) {
    const wrap = document.createElement("div");
    wrap.className = "quiz-q";
    wrap.dataset.qid = question.id;

    const prompt = document.createElement("p");
    prompt.className = "quiz-prompt";
    const number = document.createElement("span");
    number.className = "q-index";
    number.setAttribute("aria-hidden", "true");
    number.textContent = `${index + 1}.`;
    const promptText = document.createElement("span");
    promptText.textContent = localizeText(question.prompt);
    prompt.append(number, promptText);
    wrap.append(prompt);

    const options = document.createElement("div");
    options.className = "options";
    question.options.forEach((label, optionIndex) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "option";
      button.dataset.option = String(optionIndex);

      const letter = document.createElement("span");
      letter.className = "option-letter";
      letter.setAttribute("aria-hidden", "true");
      letter.textContent = String.fromCharCode(65 + optionIndex);

      const text = document.createElement("span");
      text.className = "option-label";
      text.textContent = localizeText(label);

      button.append(letter, text);
      button.addEventListener("click", () => chooseAnswer(quizId, question, optionIndex, wrap));
      options.append(button);
    });
    wrap.append(options);

    const feedback = document.createElement("div");
    feedback.className = "feedback";
    feedback.hidden = true;
    feedback.setAttribute("role", "status");
    wrap.append(feedback);

    syncQuestion(quizId, question, wrap);
    return wrap;
  }

  function chooseAnswer(quizId, question, optionIndex, wrap) {
    if (Number.isInteger(state.answers[question.id])) return;
    state.answers[question.id] = optionIndex;
    saveProgress();
    syncQuestion(quizId, question, wrap);
    updateProgress();
    updateReviewResult();
  }

  function syncQuestion(quizId, question, wrap) {
    const chosen = state.answers[question.id];
    const answered = Number.isInteger(chosen);

    wrap.querySelectorAll(".option").forEach((button, index) => {
      button.disabled = answered;
      button.classList.remove("is-correct", "is-wrong", "is-muted");
      if (answered) {
        if (index === question.correct) button.classList.add("is-correct");
        else if (index === chosen) button.classList.add("is-wrong");
        else button.classList.add("is-muted");
      }
    });

    const feedback = wrap.querySelector(".feedback");
    feedback.innerHTML = "";
    feedback.hidden = !answered;
    feedback.className = "feedback";
    if (!answered) return;

    const isCorrect = chosen === question.correct;
    feedback.classList.add(isCorrect ? "correct" : "wrong");

    const body = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = isCorrect ? t("quiz.correct") : t("quiz.wrong");
    const explain = document.createElement("p");
    explain.textContent = localizeText(question.explain);
    body.append(title, explain);
    feedback.append(body);

    // Lesson quizzes allow a retry of the individual question. The final review is retaken as a whole.
    if (quizId !== "review") {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "try-again";
      retry.textContent = t("quiz.tryAgain");
      retry.addEventListener("click", () => {
        delete state.answers[question.id];
        saveProgress();
        syncQuestion(quizId, question, wrap);
        const firstOption = wrap.querySelector(".option");
        if (firstOption) firstOption.focus();
        updateProgress();
      });
      feedback.append(retry);
    }
  }

  function updateReviewResult() {
    const result = document.getElementById("review-result");
    if (!result) return;

    const quiz = QUIZZES.review;
    const total = quiz.questions.length;
    const answered = quiz.questions.filter((q) => Number.isInteger(state.answers[q.id])).length;

    if (answered < total) {
      result.hidden = true;
      result.innerHTML = "";
      return;
    }

    const correct = quiz.questions.filter((q) => state.answers[q.id] === q.correct).length;
    let titleKey;
    let textKey;
    if (correct === total) {
      titleKey = "quiz.result.perfect.title";
      textKey = "quiz.result.perfect.text";
    } else if (correct === total - 1) {
      titleKey = "quiz.result.one.title";
      textKey = "quiz.result.one.text";
    } else if (correct >= 3) {
      titleKey = "quiz.result.good.title";
      textKey = "quiz.result.good.text";
    } else {
      titleKey = "quiz.result.low.title";
      textKey = "quiz.result.low.text";
    }
    const title = t(titleKey);
    const text = t(textKey);

    result.innerHTML = "";
    const eyebrow = document.createElement("span");
    eyebrow.className = "result-eyebrow";
    eyebrow.textContent = t("quiz.result.eyebrow");
    const score = document.createElement("strong");
    score.className = "score";
    score.textContent = `${correct} / ${total}`;
    const heading = document.createElement("h3");
    heading.className = "result-title";
    heading.textContent = title;
    const copy = document.createElement("p");
    copy.className = "result-text";
    copy.textContent = text;
    const retake = document.createElement("button");
    retake.type = "button";
    retake.className = "btn btn-primary btn-sm";
    retake.textContent = t("quiz.result.retake");
    retake.addEventListener("click", resetReview);
    result.append(eyebrow, score, heading, copy, retake);
    result.hidden = false;
  }

  function resetReview() {
    QUIZZES.review.questions.forEach((q) => delete state.answers[q.id]);
    saveProgress();
    const container = document.querySelector('[data-quiz="review"]');
    if (container) renderQuiz(container, "review");
    updateProgress();
    updateReviewResult();
    const firstOption = document.querySelector('[data-quiz="review"] .option');
    if (firstOption) firstOption.focus({ preventScroll: true });
  }

  /* =========================================================
     Lesson completion, checklists & progress UI
     ========================================================= */
  function updateProgress() {
    const completedCount = state.completed.length;
    const correctCount = correctAnswerCount(state);
    const pct = Math.round((completedCount / TOTAL_LESSONS) * 100);

    setText("side-progress-pct", `${pct}%`);
    setText("side-lessons-count", t("progress.lessonsCount", { done: completedCount, total: TOTAL_LESSONS }));
    setText("side-quiz-count", t("progress.quizCount", { correct: correctCount, total: TOTAL_QUESTIONS }));
    setText("hero-quiz-text", t("progress.quizCount", { correct: correctCount, total: TOTAL_QUESTIONS }));
    setText(
      "hero-progress-text",
      completedCount === TOTAL_LESSONS
        ? t("progress.allComplete")
        : t("progress.lessonsComplete", { done: completedCount, total: TOTAL_LESSONS })
    );

    ["side-progress-bar", "hero-progress-bar"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.width = `${pct}%`;
    });
    ["side-meter", "hero-meter"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.setAttribute("aria-valuenow", String(completedCount));
    });

    document.querySelectorAll("[data-complete-lesson]").forEach((button) => {
      const lessonNumber = Number(button.dataset.completeLesson);
      const done = state.completed.includes(lessonNumber);
      button.setAttribute("aria-pressed", String(done));
      const label = button.querySelector("span");
      if (label) label.textContent = done ? t("lesson.completed") : t("lesson.markComplete");
      const article = button.closest(".lesson");
      if (article) article.classList.toggle("is-complete", done);
      const navLink = document.querySelector(`[data-nav="lesson-${lessonNumber}"]`);
      if (navLink) navLink.classList.toggle("is-complete", done);
    });
  }

  function bindCompleteButtons() {
    document.querySelectorAll("[data-complete-lesson]").forEach((button) => {
      button.addEventListener("click", () => {
        const lessonNumber = Number(button.dataset.completeLesson);
        if (state.completed.includes(lessonNumber)) {
          state.completed = state.completed.filter((n) => n !== lessonNumber);
        } else {
          state.completed = [...state.completed, lessonNumber].sort((a, b) => a - b);
          if (state.completed.length === TOTAL_LESSONS) showToast(t("toast.allLessons"));
        }
        saveProgress();
        updateProgress();
      });
    });
  }

  function updateChecklistProgress() {
    document.querySelectorAll("[data-check-progress]").forEach((el) => {
      const group = el.dataset.checkProgress;
      const inputs = Array.from(document.querySelectorAll(`[data-check][data-group="${group}"]`));
      const done = inputs.filter((input) => input.checked).length;
      const key = group === "gather" ? "checklist.progressGather" : "checklist.progressDone";
      el.textContent = t(key, { done, total: inputs.length });
      el.classList.toggle("is-done", inputs.length > 0 && done === inputs.length);
    });
  }

  function renderChecklistUI() {
    document.querySelectorAll("[data-check]").forEach((input) => {
      const key = input.dataset.check;
      input.checked = state.checklist[key] === true;
      const item = input.closest(".check-item");
      if (item) item.classList.toggle("is-checked", input.checked);
    });
    updateChecklistProgress();
  }

  function bindChecklists() {
    document.querySelectorAll("[data-check]").forEach((input) => {
      const key = input.dataset.check;
      input.addEventListener("change", () => {
        if (input.checked) state.checklist[key] = true;
        else delete state.checklist[key];
        const item = input.closest(".check-item");
        if (item) item.classList.toggle("is-checked", input.checked);
        saveProgress();
        updateChecklistProgress();
      });
    });
  }

  /* =========================================================
     Dynamic content: hero, lessons, plan, what next
     ========================================================= */
  function applyCurrencyUI() {
    const meta = currencyMeta();
    document.querySelectorAll("[data-currency-select]").forEach((select) => {
      if (select.value !== currency) select.value = currency;
    });
    document.querySelectorAll("[data-currency-label]").forEach((el) => {
      el.textContent = currency;
    });
    document.querySelectorAll("[data-currency-unit]").forEach((el) => {
      const form = el.dataset.currencyUnit || "nom";
      el.textContent = I18n ? I18n.unit(currency, form) : (CURRENCY_META[currency]?.unit || "koruna");
    });
    document.querySelectorAll("[data-czk]").forEach((el) => {
      const value = Number(el.dataset.czk);
      if (Number.isFinite(value)) el.textContent = formatFromCzk(value);
    });
    Object.entries(FIELD_PLACEHOLDER_VALUES).forEach(([id, values]) => {
      const el = document.getElementById(id);
      if (el && values[currency]) el.placeholder = t("form.example", { value: values[currency] });
    });
    ["plan-income", "plan-needs", "plan-wants", "plan-ef", "plan-card", "plan-limit", "budget-total-input"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.step = String(meta.step);
    });
    updateRatesNote();
  }

  function isMoneyFormsDirty() {
    const rawPlan = readPlanForm();
    const planDirty = Object.keys(plan).some((key) => !Number.isFinite(rawPlan[key]) || rawPlan[key] !== plan[key]);
    if (planDirty) return true;
    const rawBudget = readBudgetForm();
    const saved = getMonthBudget(trackerMonth);
    if (!rawBudget.valid || rawBudget.total !== saved.total) return true;
    const keys = new Set([...Object.keys(rawBudget.categories), ...Object.keys(saved.categories)]);
    for (const key of keys) {
      if ((rawBudget.categories[key] || 0) !== (saved.categories[key] || 0)) return true;
    }
    return false;
  }

  async function handleCurrencyChange(event) {
    const next = normalizeCurrencyCode(event.target?.value);
    const previous = currency;
    if (next === previous) return;
    if (isMoneyFormsDirty() && !window.confirm(t("currency.unsavedConfirm"))) {
      event.target.value = previous;
      return;
    }
    const selects = Array.from(document.querySelectorAll("[data-currency-select]"));
    selects.forEach((select) => {
      select.disabled = true;
    });
    try {
      // Let any queued learning-progress save finish before reloading state.
      await progressChain.catch(() => {});
      await api("/currency", { method: "PUT", body: { currency: next } });
      const month = trackerMonth;
      await loadState();
      trackerMonth = isValidMonth(month) ? month : currentMonthISO();
      renderAll();
      showToast(t("toast.currencySwitched", { currency }));
    } catch (error) {
      selects.forEach((select) => {
        select.value = previous;
      });
      if (error.status !== 401) showToast(error.message || t("toast.currencyError"));
    } finally {
      selects.forEach((select) => {
        select.disabled = false;
      });
    }
  }

  function bindCurrencySwitchers() {
    document.querySelectorAll("[data-currency-select]").forEach((select) => {
      select.addEventListener("change", handleCurrencyChange);
    });
  }

  function renderAll() {
    applyCurrencyUI();
    renderAccountUI();
    renderDynamicContent();
    renderAllQuizzes();
    populatePlanForm();
    updatePlanPreview();
    renderBudgets();
    renderTracker();
    renderChecklistUI();
    updateProgress();
    updateReviewResult();
  }

  function renderAccountUI() {
    const name = currentUser?.name || t("account.defaultName");
    setText("profile-avatar", initialFor(name));
    setText("mobile-profile-avatar", initialFor(name));
    setText("profile-name", name);
    setText("profile-email", currentUser?.email || "");
    setText("money-plan-badge", t("money.account", { name }));
  }

  function renderDynamicContent() {
    const m = getMetrics(plan);
    renderHero(m);
    renderLessonNumbers(m);
    renderPlanSection(m);
    renderRoadmap(m);
    renderDebtGrid(m);
    renderNextSection(m);
  }

  function renderHero(m) {
    const circumference = 2 * Math.PI * 52;
    const ringValue = document.getElementById("snapshot-ring-value");
    const ringWrap = document.getElementById("snapshot-ring");

    setText("snapshot-ef", formatNumber(m.ef));
    if (m.efTarget <= 0) {
      setText("snapshot-ef-target", t("hero.setTarget"));
      setText("snapshot-ring-pct", "—");
      setText("snapshot-ring-label", t("hero.ringNoTargetLabel"));
      ringWrap?.setAttribute("aria-label", t("hero.ringNoTargetAria"));
    } else {
      const reached = m.ef >= m.efTarget;
      setText(
        "snapshot-ef-target",
        reached
          ? t("hero.targetReached", { target: formatMoney(m.efTarget) })
          : t("hero.target", { target: formatMoney(m.efTarget) })
      );
      setText("snapshot-ring-pct", formatPct(m.efProgress, 0));
      setText("snapshot-ring-label", t("hero.ringLabel"));
      ringWrap?.setAttribute(
        "aria-label",
        t("hero.ringAria", { ef: formatMoney(m.ef), target: formatMoney(m.efTarget), pct: formatPct(m.efProgress, 0) })
      );
    }
    if (ringValue) ringValue.style.strokeDashoffset = String(circumference * (1 - m.efProgress / 100));

    setText("snapshot-card", formatNumber(m.card));
    let cardNote;
    const cardMonths = m.card > 0 && m.surplus > 0 ? Math.ceil(m.card / m.surplus) : 0;
    if (m.card <= 0) cardNote = t("hero.cardPaidOff");
    else if (m.surplus <= 0) cardNote = t("hero.cardClearFirst");
    else if (m.surplus >= m.card) cardNote = t("hero.cardClearThisMonth");
    else cardNote = tCount("hero.cardClearInMonths", cardMonths, { count: cardMonths });
    setText("snapshot-card-note", cardNote);

    setText("snapshot-surplus", formatMoney(m.surplus));
    document.getElementById("snapshot-surplus")?.classList.toggle("is-negative", m.surplus < 0);
    setText("snapshot-rate", m.income > 0 ? formatPct(m.savingsRate) : "—");
    setText("snapshot-income", formatMoney(m.income));

    setText(
      "snapshot-status-text",
      m.income <= 0 ? t("hero.statusStart") : m.surplus < 0 ? t("hero.statusTweak") : t("hero.statusTrack")
    );

    const setupBanner = document.getElementById("setup-banner");
    if (setupBanner) setupBanner.hidden = m.income > 0;
  }

  function renderLessonNumbers(m) {
    // Lesson 1
    const l1 = document.getElementById("l1-plan-callout");
    if (l1) {
      if (m.income <= 0) {
        l1.textContent = t("l1.empty");
      } else if (m.surplus < 0) {
        l1.innerHTML = t("l1.negative", {
          income: formatMoney(m.income),
          spending: formatMoney(m.spending),
          gap: formatMoney(-m.surplus),
          rate: formatPct(Math.abs(m.savingsRate))
        });
      } else {
        l1.innerHTML = t("l1.positive", {
          income: formatMoney(m.income),
          spending: formatMoney(m.spending),
          surplus: formatMoney(m.surplus),
          rate: formatPct(m.savingsRate)
        });
      }
    }

    // Lesson 2
    setText("l2-needs", formatMoney(m.needs));
    setText("l2-wants", formatMoney(m.wants));
    setText("l2-surplus", formatMoney(m.surplus));
    document.getElementById("l2-surplus")?.classList.toggle("is-negative", m.surplus < 0);
    setText("l2-total", formatMoney(m.income));
    const l2ef = document.getElementById("l2-ef-detail");
    if (l2ef) {
      l2ef.textContent = m.spending > 0
        ? t("l2.efDetail", { target: formatMoney(m.efTarget), spending: formatMoney(m.spending) })
        : t("l2.efDetailEmpty");
    }

    // Lesson 3
    const l3Starter = document.getElementById("l3-starter-cell");
    if (l3Starter) {
      if (m.spending <= 0) {
        l3Starter.innerHTML = t("l3.setSpendingFirstHtml");
      } else if (m.ef >= m.spending) {
        l3Starter.innerHTML = t("l3.covered", { spending: formatMoney(m.spending) });
      } else {
        l3Starter.innerHTML = t("l3.starter", { spending: formatMoney(m.spending), ef: formatMoney(m.ef) });
      }
    }
    const l3Full = document.getElementById("l3-full-cell");
    if (l3Full) {
      l3Full.innerHTML = m.spending > 0
        ? t("l3.full", { target: formatMoney(m.efTarget), six: formatMoney(m.efTarget * 2) })
        : t("l3.fullEmpty");
    }
    setText("l3-monthly-spend", formatMoney(m.spending));

    // Lesson 4
    const l4Card = document.getElementById("l4-card-callout");
    if (l4Card) {
      if (m.card <= 0) {
        l4Card.innerHTML = m.limit > 0
          ? t("l4.noCardWithLimit", { zero: formatMoney(0), limit: formatMoney(m.limit) })
          : t("l4.noCard", { zero: formatMoney(0) });
      } else if (m.limit > 0) {
        const under30Target = Math.floor(m.limit * 0.3);
        const under30Text = m.card > m.limit * 0.3
          ? t("l4.under30Fix", { target: formatMoney(under30Target) })
          : t("l4.under30Ok");
        l4Card.innerHTML = t("l4.cardWithLimit", {
          card: formatMoney(m.card),
          limit: formatMoney(m.limit),
          util: formatPct(m.utilization),
          under30Text
        });
      } else {
        l4Card.innerHTML = t("l4.cardNoLimit", { card: formatMoney(m.card) });
      }
    }
    const l4Guide = document.getElementById("l4-debt-guide");
    if (l4Guide) {
      l4Guide.innerHTML = m.income > 0
        ? t("l4.guideWithIncome", {
            income: formatMoney(m.income),
            low: formatMoney(m.income * 0.15),
            high: formatMoney(m.income * 0.2)
          })
        : t("l4.guide");
    }

    // Lesson 7
    setText("l7-net-income", formatMoney(m.income));
    setText("l7-ef-current", formatMoney(m.ef));

    // Lesson 8
    setText("l8-ef", formatMoney(m.ef));
    setText("l8-card", formatMoney(m.card));

    const smart = document.getElementById("l8-smart-goal");
    if (smart) {
      if (m.efTarget <= 0) {
        smart.textContent = t("l8.smartEmpty");
      } else if (m.totalNeeded <= 0) {
        smart.innerHTML = t("l8.smartReached");
      } else if (m.goalPhrase) {
        smart.innerHTML = t("l8.smartGoal", { target: formatMoney(m.efTarget), goalPhrase: m.goalPhrase });
      } else {
        smart.innerHTML = t("l8.smartNoSurplus", { target: formatMoney(m.efTarget) });
      }
    }

    let cardTarget = t("l8.cardPaidOffTarget");
    let cardTime = t("l8.done");
    if (m.card > 0) {
      cardTarget = `${formatMoney(m.card)} → 0`;
      if (m.surplus <= 0) cardTime = t("l8.whenBudgetAllows");
      else if (m.surplus >= m.card) cardTime = t("l8.thisMonth");
      else {
        const months = Math.ceil(m.card / m.surplus);
        cardTime = tCount("time.tildeMonths", months, { count: months });
      }
    }
    setText("l8-plan-card-target", cardTarget);
    setText("l8-plan-card-time", cardTime);
    setText("l8-plan-one-month", m.spending > 0 ? t("l8.planInEf", { amount: formatMoney(m.spending) }) : t("l8.setSpendingFirst"));
    setText("l8-plan-ef-target", m.spending > 0 ? t("l8.planInEf", { amount: formatMoney(m.efTarget) }) : "—");

    let efTime;
    if (m.efTarget <= 0) efTime = t("l8.setSpendingFirst");
    else if (m.totalNeeded <= 0) efTime = t("l8.reached");
    else if (!m.goalPhrase) efTime = t("l8.onceSurplus");
    else efTime = t("time.inCap", { months: m.monthsShort });
    setText("l8-plan-ef-time", efTime);

    const summary = document.getElementById("l8-summary");
    if (summary) {
      if (m.income <= 0) summary.textContent = t("l8.summaryEmpty");
      else if (m.surplus >= 0) summary.textContent = t("l8.summaryPositive", { surplus: formatMoney(m.surplus), rate: formatPct(m.savingsRate) });
      else summary.textContent = t("l8.summaryNegative", { gap: formatMoney(-m.surplus) });
    }
  }

  function renderPlanSection(m) {
    setText(
      "plan-title",
      m.income > 0 ? t("plan.titleWithIncome", { income: formatMoney(m.income) }) : t("plan.titleEmpty", { currency })
    );

    // Badge
    const badge = document.getElementById("plan-savings-badge");
    if (badge) {
      if (m.income <= 0) {
        badge.textContent = t("plan.badgeSet");
        badge.className = "badge badge-neutral";
      } else if (m.surplus < 0) {
        badge.textContent = t("plan.savingsRate", { rate: formatPct(m.savingsRate) });
        badge.className = "badge badge-danger";
      } else {
        badge.textContent = t("plan.savingsRate", { rate: formatPct(m.savingsRate) });
        badge.className = "badge badge-green";
      }
    }

    // Stack segments
    const setSegment = (id, value) => {
      const el = document.getElementById(id);
      if (!el) return;
      const positive = value > 0;
      el.hidden = !positive;
      if (positive) el.style.flex = `${value} 1 0px`;
    };
    setSegment("plan-seg-needs", m.needs);
    setSegment("plan-seg-wants", m.wants);
    if (m.surplus >= 0) {
      setSegment("plan-seg-surplus", m.surplus);
      setSegment("plan-seg-deficit", 0);
    } else {
      setSegment("plan-seg-surplus", 0);
      setSegment("plan-seg-deficit", -m.surplus);
    }
    const stack = document.getElementById("plan-budget-stack");
    if (stack) {
      const empty = m.income <= 0 && m.spending <= 0;
      stack.setAttribute(
        "aria-label",
        empty
          ? t("plan.stackEmpty")
          : t(m.surplus >= 0 ? "plan.stackSurplus" : "plan.stackDeficit", {
              needs: formatMoney(m.needs),
              wants: formatMoney(m.wants),
              amount: formatMoney(Math.abs(m.surplus))
            })
      );
    }

    // Legend
    setText("plan-needs-value", formatNumber(m.needs));
    setText("plan-wants-value", formatNumber(m.wants));
    setText("plan-total", formatMoney(m.income));
    const surplusRow = document.getElementById("plan-surplus-row");
    const deficitRow = document.getElementById("plan-deficit-row");
    const surplusValue = document.getElementById("plan-surplus-value");
    const deficitValue = document.getElementById("plan-deficit-value");
    if (m.surplus >= 0) {
      if (surplusRow) surplusRow.hidden = false;
      if (deficitRow) deficitRow.hidden = true;
      if (surplusValue) {
        surplusValue.textContent = formatNumber(m.surplus);
        surplusValue.classList.remove("is-negative");
      }
    } else {
      if (surplusRow) surplusRow.hidden = true;
      if (deficitRow) deficitRow.hidden = false;
      if (deficitValue) {
        deficitValue.textContent = formatNumber(-m.surplus);
        deficitValue.classList.add("is-negative");
      }
    }

    // Emergency fund panel
    const efBadge = document.getElementById("plan-ef-badge");
    if (efBadge) {
      if (m.efTarget <= 0) {
        efBadge.textContent = t("hero.setTarget");
        efBadge.className = "badge badge-neutral";
      } else if (m.ef >= m.efTarget) {
        efBadge.textContent = t("plan.efReached");
        efBadge.className = "badge badge-lime";
      } else {
        efBadge.textContent = t("hero.statusTrack");
        efBadge.className = "badge badge-lime";
      }
    }
    setHTML(
      "plan-ef-amount",
      m.efTarget > 0
        ? t("plan.efAmountTarget", { amount: formatNumber(m.ef), target: formatMoney(m.efTarget) })
        : t("plan.efAmountSaved", { amount: formatNumber(m.ef), currency })
    );
    const efCaption = document.getElementById("plan-ef-caption");
    if (efCaption) {
      if (m.efTarget <= 0) efCaption.textContent = t("plan.efCaptionEmpty");
      else if (m.ef >= m.efTarget) efCaption.textContent = t("plan.efCaptionReached", { spending: formatMoney(m.spending) });
      else efCaption.textContent = t("plan.efCaption", { spending: formatMoney(m.spending) });
    }
    const meter = document.getElementById("plan-ef-meter");
    const meterFill = document.getElementById("plan-ef-meter-fill");
    const efFundedPct = formatPct((m.ef / m.efTarget) * 100, 1);
    if (meterFill) meterFill.style.width = `${Math.min(100, m.efProgress)}%`;
    if (meter) {
      meter.setAttribute("aria-valuemin", "0");
      meter.setAttribute("aria-valuemax", String(Math.max(1, m.efTarget)));
      meter.setAttribute("aria-valuenow", String(m.ef));
      meter.setAttribute(
        "aria-valuetext",
        m.efTarget > 0 ? t("plan.efFunded", { pct: efFundedPct }) : t("plan.efNoTargetAria")
      );
    }
    setText("plan-ef-funded", m.efTarget > 0 ? t("plan.efFunded", { pct: efFundedPct }) : t("plan.efFundedNone"));
    setText(
      "plan-ef-togo",
      m.efTarget <= 0
        ? t("hero.setTarget")
        : m.ef >= m.efTarget
          ? t("plan.efReached")
          : t("plan.efToGo", { amount: formatMoney(m.efTarget - m.ef) })
    );
    setText("plan-stat-one-month", m.spending > 0 ? formatMoney(m.spending) : t("plan.addSpending"));
    setText("plan-stat-surplus", formatMoney(m.surplus));
    document.getElementById("plan-stat-surplus")?.classList.toggle("is-negative", m.surplus < 0);
    setText("plan-stat-after-card", formatMoney(m.afterCard));
    setText(
      "plan-ef-note",
      m.surplus > 0
        ? t("plan.efNotePositive")
        : t("plan.efNoteZero", { unit: I18n ? I18n.unit(currency, "nom") : "" })
    );
  }

  function renderRoadmap(m) {
    const container = document.getElementById("plan-timeline");
    if (!container) return;
    const steps = [];

    const bufferSub = m.efTarget <= 0
      ? t("plan.setSpending")
      : m.totalNeeded <= 0
        ? t("plan.alreadyReachedSub")
        : t("roadmap.bufferSub", { months: m.monthsShort, amount: formatMoney(m.surplus) });
    const targetAmount = m.efTarget > 0 ? formatMoney(m.efTarget) : t("plan.setSpending");

    if (m.income <= 0) {
      steps.push({
        now: true, label: t("roadmap.step1"), title: t("roadmap.setup.title"),
        text: t("roadmap.setup.text"),
        amount: t("roadmap.setup.amount"), sub: t("roadmap.setup.sub")
      });
      steps.push({
        label: t("roadmap.step2"), title: t("roadmap.log.title"),
        text: t("roadmap.log.text"),
        amount: t("roadmap.log.amount"), sub: t("roadmap.log.sub")
      });
      steps.push({
        label: t("roadmap.step3"), title: t("roadmap.build.title"),
        text: t("roadmap.build.text"),
        amount: t("roadmap.build.amount"), sub: t("roadmap.build.sub")
      });
    } else if (m.surplus <= 0) {
      steps.push({
        now: true, label: t("roadmap.thisMonth"), title: t("roadmap.gap.title"),
        text: t("roadmap.gap.text"),
        amount: t("roadmap.gap.amount", { amount: formatMoney(-m.surplus) }), sub: t("roadmap.gap.sub")
      });
      steps.push({
        label: t("roadmap.nextStep"), title: t("roadmap.free.title"),
        text: t("roadmap.free.text"),
        amount: m.spending > 0 ? t("roadmap.free.amountSpending", { amount: formatMoney(m.spending) }) : t("plan.addSpending"),
        sub: t("roadmap.free.sub")
      });
      steps.push({
        label: t("roadmap.buffer"), title: t("roadmap.fund.title"),
        text: t("roadmap.fund.text"),
        amount: targetAmount, sub: t("roadmap.fund.sub")
      });
    } else if (m.card > 0) {
      if (m.surplus >= m.card) {
        steps.push({
          now: true, label: t("roadmap.thisMonth"), title: t("roadmap.clear.title"),
          text: t("roadmap.clear.text"),
          amount: `${formatMoney(m.card)} → 0`,
          sub: t("roadmap.clear.sub", { amount: formatMoney(m.surplus - m.card) })
        });
        steps.push({
          label: t("roadmap.month2"), title: t("roadmap.keepBuffer.title"),
          text: t("roadmap.keepBuffer.text"),
          amount: formatMoney(m.afterCard + m.surplus),
          sub: m.spending > 0 ? t("roadmap.monthEquals", { amount: formatMoney(m.spending) }) : t("plan.setSpending")
        });
      } else {
        const cardAfter = Math.max(0, m.card - 2 * m.surplus);
        const monthsToClear = Math.ceil(m.card / m.surplus);
        steps.push({
          now: true, label: t("roadmap.thisMonth"), title: t("roadmap.attack.title"),
          text: t("roadmap.attack.text"),
          amount: t("roadmap.attack.amount", { amount: formatMoney(m.surplus) }),
          sub: t("roadmap.attack.sub", { amount: formatMoney(m.card - m.surplus) })
        });
        steps.push({
          label: t("roadmap.month2"), title: t("roadmap.keepClearing.title"),
          text: t("roadmap.keepClearing.text"),
          amount: t("roadmap.cardLeft", { amount: formatMoney(cardAfter) }),
          sub: tCount("roadmap.clearsIn", monthsToClear, { count: monthsToClear })
        });
      }
      steps.push({
        label: t("roadmap.buffer"), title: t("roadmap.reach.title"),
        text: t("roadmap.reach.textCard"),
        amount: targetAmount, sub: bufferSub
      });
    } else {
      steps.push({
        now: true, label: t("roadmap.thisMonth"), title: t("roadmap.boost.title"),
        text: t("roadmap.boost.text"),
        amount: `+${formatMoney(m.surplus)}`,
        sub: t("roadmap.boost.sub", { amount: formatMoney(m.ef + m.surplus) })
      });
      steps.push({
        label: t("roadmap.month2"), title: t("roadmap.keepSaving.title"),
        text: t("roadmap.keepSaving.text"),
        amount: formatMoney(m.ef + 2 * m.surplus),
        sub: m.spending > 0 ? t("roadmap.monthEquals", { amount: formatMoney(m.spending) }) : t("plan.setSpending")
      });
      steps.push({
        label: t("roadmap.buffer"), title: t("roadmap.reach.title"),
        text: t("roadmap.reach.textNoCard"),
        amount: targetAmount, sub: bufferSub
      });
    }

    steps.push({
      label: t("roadmap.nextDebt"), title: t("roadmap.debt.title"),
      text: t("roadmap.debt.text"),
      amount: t("roadmap.debt.amount"), sub: t("roadmap.debt.sub")
    });
    steps.push({
      label: t("roadmap.longTerm"), title: t("roadmap.invest.title"),
      text: t("roadmap.invest.text"),
      amount: t("roadmap.invest.amount"), sub: t("roadmap.invest.sub")
    });

    container.innerHTML = steps.map((step) => `
      <div class="step${step.now ? " step-now" : ""}">
        <span class="step-label">${step.label}</span>
        <h4>${step.title}</h4>
        <p>${step.text}</p>
        <div class="step-amount">${step.amount}</div>
        <div class="step-sub">${step.sub}</div>
      </div>
    `).join("");
  }

  function renderDebtGrid(m) {
    const container = document.getElementById("plan-debt-grid");
    if (!container) return;

    const cardText = m.card > 0
      ? (m.limit > 0
        ? t("debt.cardWithLimit", { limit: formatMoney(m.limit), util: formatPct(m.utilization) })
        : t("debt.cardNoLimit"))
      : t("debt.cardPaid");

    const cards = [
      {
        featured: m.card > 0, rank: t("debt.priority", { n: 1 }), title: t("debt.creditCard"),
        amount: formatMoney(m.card), text: cardText,
        tag: m.card > 0 ? t("debt.tagPayFirst") : t("debt.tagPaidOff"), tagClass: m.card > 0 ? "" : "neutral"
      },
      {
        rank: t("debt.priority", { n: 2 }), title: t("debt.otherLoans"), amount: t("debt.highestApr"),
        text: t("debt.otherLoansText"),
        tag: t("debt.tagAprNeeded"), tagClass: "warn"
      },
      {
        rank: t("debt.priority", { n: 3 }), title: t("debt.mortgage"), amount: t("debt.normalPayments"),
        text: t("debt.mortgageText"),
        tag: t("debt.tagLowerPriority"), tagClass: "neutral"
      },
      {
        rank: t("debt.priority", { n: 4 }), title: t("debt.investing"), amount: t("debt.longTerm"),
        text: t("debt.investingText"),
        tag: t("debt.tag5Years"), tagClass: "neutral"
      }
    ];

    container.innerHTML = cards.map((card) => `
      <div class="debt-card${card.featured ? " debt-featured" : ""}">
        <span class="debt-rank">${card.rank}</span>
        <h4>${card.title}</h4>
        <div class="debt-amount">${card.amount}</div>
        <p>${card.text}</p>
        <span class="debt-tag ${card.tagClass}">${card.tag}</span>
      </div>
    `).join("");
  }

  function renderNextSection(m) {
    const cardText = document.getElementById("action-card-text");
    if (cardText) {
      if (m.income <= 0) {
        cardText.innerHTML = t("next.cardEmptyHtml");
      } else if (m.card > 0) {
        const when = m.surplus >= m.card ? t("next.whenDue") : t("next.whenAsap");
        cardText.innerHTML = t("next.cardPayHtml", { card: formatMoney(m.card), when });
      } else {
        cardText.innerHTML = t("next.cardKeepZeroHtml", { zero: formatMoney(0) });
      }
    }

    const efText = document.getElementById("action-ef-text");
    if (efText) {
      if (m.income <= 0) {
        efText.innerHTML = t("next.efEmptyHtml");
      } else if (m.surplus <= 0) {
        efText.innerHTML = t("next.efGapHtml", { gap: formatMoney(-m.surplus) });
      } else if (m.card > 0 && m.surplus > m.card) {
        efText.innerHTML = t("next.efMoveRemainingHtml", { remaining: formatMoney(m.surplus - m.card) });
      } else if (m.card > 0) {
        const months = Math.ceil(m.card / m.surplus);
        efText.innerHTML = t("next.efCardHtml", {
          surplus: formatMoney(m.surplus),
          months: tCount("time.months", months, { count: months })
        });
      } else {
        efText.innerHTML = t("next.efMoveSurplusHtml", { surplus: formatMoney(m.surplus) });
      }
    }

    const title = document.getElementById("next-callout-title");
    const text = document.getElementById("next-callout-text");
    if (title && text) {
      if (m.income <= 0) {
        title.textContent = t("next.calloutEmptyTitle");
        text.textContent = t("next.calloutEmptyText");
      } else if (m.surplus <= 0) {
        title.textContent = t("next.calloutGapTitle");
        text.textContent = t("next.calloutGapText", { gap: formatMoney(-m.surplus) });
      } else if (m.efTarget > 0 && m.totalNeeded <= 0) {
        title.textContent = t("next.calloutReachedTitle");
        text.textContent = t("next.calloutReachedText");
      } else if (m.efTarget > 0) {
        title.textContent = t("next.keepMomentum");
        text.textContent = m.card > 0
          ? t("next.calloutMomentumCard", { surplus: formatMoney(m.surplus), target: formatMoney(m.efTarget), goalPhrase: m.goalPhrase })
          : t("next.calloutMomentum", { surplus: formatMoney(m.surplus), target: formatMoney(m.efTarget), goalPhrase: m.goalPhrase });
      } else {
        title.textContent = t("next.keepMomentum");
        text.textContent = t("next.calloutNoTargetText", { surplus: formatMoney(m.surplus) });
      }
    }

    setText("ritual-spend-target", formatMoney(m.wants));
  }

  /* =========================================================
     My money: plan form
     ========================================================= */
  function populatePlanForm() {
    const inputs = {
      "plan-income": plan.income,
      "plan-needs": plan.needs,
      "plan-wants": plan.wants,
      "plan-ef": plan.emergencyFund,
      "plan-card": plan.creditCard,
      "plan-limit": plan.creditLimit
    };
    Object.entries(inputs).forEach(([id, value]) => {
      const el = document.getElementById(id);
      if (el) el.value = String(value ?? 0);
    });
    setText("money-plan-badge", t("money.account", { name: currentUser?.name || t("account.defaultName") }));
    hideFormError("plan-error");
  }

  function readPlanForm() {
    return {
      income: parseAmount(document.getElementById("plan-income")?.value, false),
      needs: parseAmount(document.getElementById("plan-needs")?.value, false),
      wants: parseAmount(document.getElementById("plan-wants")?.value, false),
      emergencyFund: parseAmount(document.getElementById("plan-ef")?.value, true),
      creditCard: parseAmount(document.getElementById("plan-card")?.value, true),
      creditLimit: parseAmount(document.getElementById("plan-limit")?.value, true)
    };
  }

  function updatePlanPreview() {
    const preview = document.getElementById("plan-preview");
    if (!preview) return;
    const raw = readPlanForm();
    const safe = {
      income: Number.isFinite(raw.income) ? raw.income : 0,
      needs: Number.isFinite(raw.needs) ? raw.needs : 0,
      wants: Number.isFinite(raw.wants) ? raw.wants : 0,
      emergencyFund: Number.isFinite(raw.emergencyFund) ? raw.emergencyFund : 0,
      creditCard: Number.isFinite(raw.creditCard) ? raw.creditCard : 0,
      creditLimit: Number.isFinite(raw.creditLimit) ? raw.creditLimit : 0
    };
    const m = getMetrics(safe);
    preview.classList.remove("is-negative", "is-warning");

    if (m.income <= 0) {
      preview.textContent = t("planPreview.empty");
      return;
    }
    if (m.surplus < 0) {
      preview.classList.add("is-negative");
      preview.innerHTML = t("planPreview.negative", { gap: formatMoney(-m.surplus) });
      return;
    }
    const efPart = m.efTarget > 0 ? t("planPreview.efPart", { target: formatMoney(m.efTarget) }) : "";
    preview.innerHTML = t("planPreview.positive", { surplus: formatMoney(m.surplus), rate: formatPct(m.savingsRate), efPart });
  }

  async function handlePlanSubmit(event) {
    event.preventDefault();
    const raw = readPlanForm();
    if (!Number.isFinite(raw.income) || raw.income <= 0) {
      showFormError("plan-error", t("planErr.salary", { currency }));
      document.getElementById("plan-income")?.focus();
      return;
    }
    if (!Number.isFinite(raw.needs) || !Number.isFinite(raw.wants)) {
      showFormError("plan-error", t("planErr.buckets"));
      (!Number.isFinite(raw.needs) ? document.getElementById("plan-needs") : document.getElementById("plan-wants"))?.focus();
      return;
    }
    if (!Number.isFinite(raw.emergencyFund) || !Number.isFinite(raw.creditCard) || !Number.isFinite(raw.creditLimit)) {
      showFormError("plan-error", t("planErr.essentials", { currency }));
      return;
    }

    const button = event.currentTarget.querySelector('button[type="submit"]');
    setBusy(button, true);
    try {
      const result = await api("/plan", { method: "PUT", body: raw });
      plan = normalizePlan(result.plan || raw);
      hideFormError("plan-error");
      renderAll();
      showToast(t("toast.planSaved"));
    } catch (error) {
      if (error.status !== 401) showFormError("plan-error", error.message);
    } finally {
      setBusy(button, false);
    }
  }

  /* =========================================================
     My money: monthly budgets
     ========================================================= */
  function getMonthBudget(month) {
    const budget = budgets[month];
    if (!budget) return { total: 0, categories: {} };
    return { total: safeInt(budget.total), categories: { ...budget.categories } };
  }

  function effectiveBudgetTotal(budget) {
    if (budget.total > 0) return budget.total;
    return Object.values(budget.categories || {}).reduce((sum, value) => sum + safeInt(value), 0);
  }

  function monthTransactions(month) {
    return transactions
      .filter((tx) => tx.date.slice(0, 7) === month)
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
  }

  function monthTotal(month) {
    return transactions.reduce((sum, tx) => (tx.date.slice(0, 7) === month ? sum + tx.amount : sum), 0);
  }

  function readBudgetForm() {
    const total = parseAmount(document.getElementById("budget-total-input")?.value, true);
    const categories = {};
    let valid = Number.isFinite(total);
    document.querySelectorAll("[data-budget-category]").forEach((input) => {
      const amount = parseAmount(input.value, true);
      if (!Number.isFinite(amount)) valid = false;
      else if (amount > 0) categories[input.dataset.budgetCategory] = amount;
    });
    return { valid, total: Number.isFinite(total) ? total : 0, categories };
  }

  function updateBudgetStatus(total, categories, spent) {
    const status = document.getElementById("budget-status");
    const amountEl = document.getElementById("budget-status-amount");
    const noteEl = document.getElementById("budget-status-note");
    const bar = document.getElementById("budget-status-bar");
    if (!status || !amountEl || !noteEl || !bar) return;

    const limit = total > 0 ? total : Object.values(categories || {}).reduce((sum, value) => sum + safeInt(value), 0);
    if (limit <= 0) {
      amountEl.textContent = t("budget.noBudgetYet");
      noteEl.textContent = t("budget.noBudgetNote");
      bar.style.width = "0%";
      status.classList.remove("is-over");
      return;
    }
    const left = limit - spent;
    const over = left < 0;
    amountEl.textContent = over
      ? t("budget.over", { amount: formatMoney(-left) })
      : t("budget.left", { amount: formatMoney(left) });
    noteEl.textContent = spent > 0
      ? t(total > 0 ? "budget.noteTotal" : "budget.noteCategories", { spent: formatMoney(spent), limit: formatMoney(limit) })
      : t("budget.noteEmpty", { limit: formatMoney(limit) });
    bar.style.width = `${Math.min(100, (spent / limit) * 100)}%`;
    status.classList.toggle("is-over", over);
  }

  function updateBudgetStatusFromForm() {
    const formValues = readBudgetForm();
    updateBudgetStatus(formValues.total, formValues.categories, monthTotal(trackerMonth));
  }

  function renderBudgets() {
    const month = trackerMonth;
    const label = monthLabel(month);
    setText("budget-month-label", label || t("budget.thisMonth"));
    const budget = getMonthBudget(month);
    const totalInput = document.getElementById("budget-total-input");
    if (totalInput) totalInput.value = budget.total > 0 ? String(budget.total) : "";
    document.querySelectorAll("[data-budget-category]").forEach((input) => {
      const value = budget.categories[input.dataset.budgetCategory] || 0;
      input.value = value > 0 ? String(value) : "";
    });
    hideFormError("budget-error");
    updateBudgetStatus(budget.total, budget.categories, monthTotal(month));
  }

  async function handleBudgetSubmit(event) {
    event.preventDefault();
    const formValues = readBudgetForm();
    if (!formValues.valid) {
      showFormError("budget-error", t("budgetErr.amounts", { currency }));
      return;
    }
    const body = { month: trackerMonth, total: formValues.total, categories: formValues.categories };
    const button = event.currentTarget.querySelector('button[type="submit"]');
    setBusy(button, true);
    try {
      const result = await api("/budgets", { method: "PUT", body });
      const saved = result.budget || { month: trackerMonth, total: 0, categories: {} };
      if (saved.total > 0 || Object.keys(saved.categories || {}).length > 0) {
        budgets[trackerMonth] = { total: saved.total, categories: saved.categories || {} };
      } else {
        delete budgets[trackerMonth];
      }
      hideFormError("budget-error");
      renderBudgets();
      renderTracker();
      showToast(t("toast.budgetsSaved", { month: monthLabel(trackerMonth) }));
    } catch (error) {
      if (error.status !== 401) showFormError("budget-error", error.message);
    } finally {
      setBusy(button, false);
    }
  }

  function handleBudgetCopyPrevious() {
    const prev = shiftMonth(trackerMonth, -1);
    const previous = getMonthBudget(prev);
    if (previous.total <= 0 && Object.keys(previous.categories).length === 0) {
      showToast(t("toast.budgetsNonePrev", { month: monthLabel(prev) }));
      return;
    }
    const totalInput = document.getElementById("budget-total-input");
    if (totalInput) totalInput.value = previous.total > 0 ? String(previous.total) : "";
    document.querySelectorAll("[data-budget-category]").forEach((input) => {
      const value = previous.categories[input.dataset.budgetCategory] || 0;
      input.value = value > 0 ? String(value) : "";
    });
    hideFormError("budget-error");
    updateBudgetStatusFromForm();
    showToast(t("toast.budgetsCopied", { month: monthLabel(prev) }));
  }

  async function handleBudgetClear() {
    const existing = getMonthBudget(trackerMonth);
    if (existing.total <= 0 && Object.keys(existing.categories).length === 0) {
      showToast(t("toast.budgetsNothingToClear", { month: monthLabel(trackerMonth) }));
      return;
    }
    const button = document.getElementById("budget-clear");
    setBusy(button, true);
    try {
      await api(`/budgets/${encodeURIComponent(trackerMonth)}`, { method: "DELETE" });
      delete budgets[trackerMonth];
      renderBudgets();
      renderTracker();
      showToast(t("toast.budgetsCleared", { month: monthLabel(trackerMonth) }));
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  function bindBudgetForms() {
    const form = document.getElementById("budget-form");
    form?.addEventListener("submit", handleBudgetSubmit);
    form?.addEventListener("input", () => {
      hideFormError("budget-error");
      updateBudgetStatusFromForm();
    });
    document.getElementById("budget-copy-prev")?.addEventListener("click", handleBudgetCopyPrevious);
    document.getElementById("budget-clear")?.addEventListener("click", handleBudgetClear);
  }

  /* =========================================================
     My money: spending tracker
     ========================================================= */
  function setTrackerMonth(month) {
    const next = isValidMonth(month) ? month : currentMonthISO();
    trackerMonth = next;
    hideFormError("expense-error");
    renderBudgets();
    renderTracker();
  }

  function renderTracker() {
    const month = trackerMonth;
    const m = getMetrics(plan);
    const monthInput = document.getElementById("tracker-month");
    if (monthInput) monthInput.value = month;

    const monthTx = monthTransactions(month);
    const total = monthTx.reduce((sum, tx) => sum + tx.amount, 0);
    const budget = getMonthBudget(month);
    const budgetTotal = effectiveBudgetTotal(budget);

    setText("tracker-total", formatMoney(total));
    setText("tracker-count", tCount("tracker.expenseCount", monthTx.length, { count: monthTx.length }));
    setText("tracker-month-label", monthLabel(month) ? `· ${monthLabel(month)}` : "");

    // Budget left stat
    const budgetLeftEl = document.getElementById("tracker-budget-left");
    const budgetNote = document.getElementById("tracker-budget-note");
    if (budgetLeftEl) {
      if (budgetTotal <= 0) {
        budgetLeftEl.textContent = t("tracker.noBudget");
        budgetLeftEl.classList.remove("is-negative");
        if (budgetNote) budgetNote.textContent = t("tracker.noBudgetNote");
      } else {
        const left = budgetTotal - total;
        budgetLeftEl.textContent = left < 0 ? t("budget.over", { amount: formatMoney(-left) }) : formatMoney(left);
        budgetLeftEl.classList.toggle("is-negative", left < 0);
        if (budgetNote) {
          budgetNote.textContent = budget.total > 0
            ? t("tracker.budgetNoteTotal", { amount: formatMoney(budgetTotal) })
            : t("tracker.budgetNoteCategories");
        }
      }
    }

    // Left from salary stat
    const leftEl = document.getElementById("tracker-left");
    const leftNote = document.getElementById("tracker-left-note");
    if (leftEl) {
      if (m.income <= 0) {
        leftEl.textContent = t("tracker.noSalary");
        leftEl.classList.remove("is-negative");
        if (leftNote) leftNote.textContent = t("tracker.noSalaryNote");
      } else {
        const left = m.income - total;
        leftEl.textContent = formatMoney(left);
        leftEl.classList.toggle("is-negative", left < 0);
        if (leftNote) leftNote.textContent = left < 0 ? t("tracker.overSalary") : t("tracker.salaryLeftNote");
      }
    }

    // Aggregate by category
    const categoryTotals = new Map();
    monthTx.forEach((tx) => {
      categoryTotals.set(tx.category, (categoryTotals.get(tx.category) || 0) + tx.amount);
    });
    const aggregated = Array.from(categoryTotals.entries())
      .map(([id, amount]) => {
        const category = CATEGORY_MAP.get(id) || CATEGORY_MAP.get("other");
        return { id, label: categoryLabel(id), color: category.color, amount };
      })
      .sort((a, b) => b.amount - a.amount);

    const top = aggregated[0];
    setText("tracker-top-category", top ? top.label : "—");
    setText(
      "tracker-top-amount",
      top ? t("tracker.topAmount", { amount: formatMoney(top.amount), pct: formatPct((top.amount / total) * 100) }) : t("tracker.noExpensesYet")
    );

    const breakdown = document.getElementById("category-breakdown");
    if (breakdown) {
      breakdown.innerHTML = "";
      if (!aggregated.length) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = t("tracker.emptyMonth");
        breakdown.append(empty);
      } else {
        const fragment = document.createDocumentFragment();
        aggregated.forEach((item) => {
          const limit = budget.categories[item.id] || 0;
          const over = limit > 0 && item.amount > limit;

          const row = document.createElement("div");
          row.className = "cat-row";

          const dot = document.createElement("span");
          dot.className = "cat-dot";
          dot.style.background = item.color;

          const name = document.createElement("span");
          name.className = "cat-name";
          name.textContent = item.label;

          const amount = document.createElement("span");
          amount.className = `cat-amount${over ? " is-over" : ""}`;
          amount.textContent = formatMoney(item.amount);
          if (limit > 0) {
            const small = document.createElement("small");
            small.textContent = `/ ${formatMoney(limit)}`;
            amount.append(" ", small);
            if (over) {
              const overTag = document.createElement("span");
              overTag.className = "over-tag";
              overTag.textContent = t("tracker.overTag");
              amount.append(" ", overTag);
            }
          }

          const bar = document.createElement("div");
          bar.className = "cat-bar";
          const fill = document.createElement("span");
          fill.style.width = `${(item.amount / total) * 100}%`;
          fill.style.background = item.color;
          bar.append(fill);

          row.append(dot, name, amount, bar);
          fragment.append(row);
        });
        breakdown.append(fragment);
      }
    }

    // Expense list
    const list = document.getElementById("expense-list");
    if (!list) return;
    list.innerHTML = "";
    if (!monthTx.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = t("tracker.nothingLogged", { month: monthLabel(month) || t("budget.thisMonth") });
      list.append(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    monthTx.forEach((tx) => {
      const category = CATEGORY_MAP.get(tx.category) || CATEGORY_MAP.get("other");
      const label = categoryLabel(tx.category);
      const noteText = tx.note ? localizedDemoNote(tx.note) : label;
      const row = document.createElement("div");
      row.className = "expense-item";

      const dot = document.createElement("span");
      dot.className = "cat-dot";
      dot.style.background = category.color;

      const info = document.createElement("div");
      info.className = "expense-info";
      const title = document.createElement("span");
      title.className = "expense-title";
      title.textContent = noteText;
      const meta = document.createElement("span");
      meta.className = "expense-meta";
      meta.textContent = `${shortDate(tx.date)} · ${label}`;
      info.append(title, meta);

      const amount = document.createElement("span");
      amount.className = "expense-amount";
      amount.textContent = `−${formatMoney(tx.amount)}`;

      const del = document.createElement("button");
      del.type = "button";
      del.className = "expense-delete";
      del.dataset.deleteExpense = tx.id;
      del.setAttribute("aria-label", t("tracker.deleteAria", { title: noteText, amount: formatMoney(tx.amount) }));
      del.title = t("tracker.deleteTitle");
      del.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#icon-trash"></use></svg>';

      row.append(dot, info, amount, del);
      fragment.append(row);
    });
    list.append(fragment);
  }

  async function handleExpenseSubmit(event) {
    event.preventDefault();
    const amountInput = document.getElementById("expense-amount");
    const dateInput = document.getElementById("expense-date");
    const categoryInput = document.getElementById("expense-category");
    const noteInput = document.getElementById("expense-note");
    const amount = parseAmount(amountInput?.value, false);
    const date = String(dateInput?.value || "").trim();
    const category = String(categoryInput?.value || "");
    const note = String(noteInput?.value || "").trim().slice(0, 60);

    if (!Number.isFinite(amount) || amount <= 0) {
      showFormError("expense-error", t("expenseErr.amount", { currency }));
      amountInput?.focus();
      return;
    }
    if (!isValidDateString(date)) {
      showFormError("expense-error", t("expenseErr.date"));
      dateInput?.focus();
      return;
    }
    if (!CATEGORY_MAP.has(category)) {
      showFormError("expense-error", t("expenseErr.category"));
      categoryInput?.focus();
      return;
    }

    const button = event.currentTarget.querySelector('button[type="submit"]');
    setBusy(button, true);
    try {
      const result = await api("/transactions", { method: "POST", body: { date, category, amount, note } });
      const tx = result.transaction;
      transactions.push(tx);
      trackerMonth = date.slice(0, 7);
      hideFormError("expense-error");
      if (amountInput) amountInput.value = "";
      if (noteInput) noteInput.value = "";
      renderBudgets();
      renderTracker();
      showToast(t("toast.expenseAdded"));
      amountInput?.focus();
    } catch (error) {
      if (error.status !== 401) showFormError("expense-error", error.message);
    } finally {
      setBusy(button, false);
    }
  }

  async function handleDeleteExpense(event) {
    const button = event.target.closest("[data-delete-expense]");
    if (!button || button.disabled) return;
    const id = button.dataset.deleteExpense;
    setBusy(button, true);
    try {
      await api(`/transactions/${encodeURIComponent(id)}`, { method: "DELETE" });
      transactions = transactions.filter((tx) => tx.id !== id);
      renderBudgets();
      renderTracker();
      showToast(t("toast.expenseDeleted"));
    } catch (error) {
      if (error.status !== 401) showToast(error.message || t("toast.expenseDeleteError"));
      setBusy(button, false);
    }
  }

  function exportCsv() {
    const rows = monthTransactions(trackerMonth).slice().sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
    if (!rows.length) {
      showToast(t("toast.csvEmpty", { month: monthLabel(trackerMonth) || t("budget.thisMonth") }));
      return;
    }
    const escape = (value) => {
      const text = String(value ?? "");
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      [t("csv.date"), t("csv.category"), t("csv.amount", { currency }), t("csv.note")].join(","),
      ...rows.map((tx) => [tx.date, categoryLabel(tx.category), tx.amount, tx.note ? localizedDemoNote(tx.note) : ""].map(escape).join(","))
    ];
    const csv = `\uFEFF${lines.join("\r\n")}\r\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `finstart-spending-${trackerMonth}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(tCount("toast.csvExported", rows.length, { count: rows.length, month: monthLabel(trackerMonth) }));
  }

  function bindMoneyForms() {
    const planForm = document.getElementById("plan-form");
    const expenseForm = document.getElementById("expense-form");
    const monthInput = document.getElementById("tracker-month");
    const expenseList = document.getElementById("expense-list");
    const planRevert = document.getElementById("plan-revert");
    const planExample = document.getElementById("plan-example");

    planForm?.addEventListener("submit", handlePlanSubmit);
    planForm?.addEventListener("input", () => {
      hideFormError("plan-error");
      updatePlanPreview();
    });
    planRevert?.addEventListener("click", () => {
      populatePlanForm();
      updatePlanPreview();
    });
    planExample?.addEventListener("click", () => {
      const inputs = {
        "plan-income": fromCzk(DEFAULT_EXAMPLE_PLAN.income),
        "plan-needs": fromCzk(DEFAULT_EXAMPLE_PLAN.needs),
        "plan-wants": fromCzk(DEFAULT_EXAMPLE_PLAN.wants),
        "plan-ef": fromCzk(DEFAULT_EXAMPLE_PLAN.emergencyFund),
        "plan-card": fromCzk(DEFAULT_EXAMPLE_PLAN.creditCard),
        "plan-limit": fromCzk(DEFAULT_EXAMPLE_PLAN.creditLimit)
      };
      Object.entries(inputs).forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (el) el.value = String(value);
      });
      hideFormError("plan-error");
      updatePlanPreview();
      showToast(t("toast.exampleLoaded"));
    });

    expenseForm?.addEventListener("submit", handleExpenseSubmit);
    expenseForm?.addEventListener("input", () => hideFormError("expense-error"));

    monthInput?.addEventListener("change", () => setTrackerMonth(monthInput.value));
    document.getElementById("month-prev")?.addEventListener("click", () => setTrackerMonth(shiftMonth(trackerMonth, -1)));
    document.getElementById("month-next")?.addEventListener("click", () => setTrackerMonth(shiftMonth(trackerMonth, 1)));
    document.getElementById("export-csv")?.addEventListener("click", exportCsv);

    expenseList?.addEventListener("click", handleDeleteExpense);
  }

  /* =========================================================
     Copy checklist, print, reset, mobile nav, scroll spy
     ========================================================= */
  function getChecklistText() {
    const name = currentUser?.name || t("checklistCopy.defaultName");
    const m = getMetrics(plan);
    return [
      t("checklistCopy.title"),
      t("checklistCopy.item1"),
      t("checklistCopy.item2"),
      t("checklistCopy.item3"),
      t("checklistCopy.item4"),
      t("checklistCopy.item5"),
      "",
      t("checklistCopy.summary", {
        name,
        income: formatMoney(m.income),
        needs: formatMoney(m.needs),
        wants: formatMoney(m.wants),
        surplus: formatMoney(m.surplus),
        ef: formatMoney(m.ef),
        card: formatMoney(m.card)
      })
    ].join("\n");
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        /* fall through to fallback */
      }
    }
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      area.style.top = "0";
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  function bindCopyChecklist() {
    document.querySelectorAll("[data-copy-checklist]").forEach((button) => {
      button.addEventListener("click", async () => {
        const ok = await copyText(getChecklistText());
        showToast(ok ? t("toast.checklistCopied") : t("toast.checklistCopyError"));
      });
    });
  }

  function bindPrint() {
    document.querySelectorAll("[data-print]").forEach((button) => {
      button.addEventListener("click", () => window.print());
    });
  }

  function bindReset() {
    document.querySelectorAll("[data-reset-progress]").forEach((button) => {
      button.addEventListener("click", () => {
        const name = currentUser?.name || t("reset.defaultName");
        const confirmed = window.confirm(t("reset.confirm", { name }));
        if (!confirmed) return;
        state = emptyProgress();
        saveProgress();
        renderAllQuizzes();
        renderChecklistUI();
        updateProgress();
        updateReviewResult();
        showToast(t("toast.progressReset"));
      });
    });
  }

  function bindMobileNav() {
    const sidebar = document.getElementById("sidebar");
    const menuToggle = document.getElementById("menu-toggle");
    const backdrop = document.querySelector("[data-backdrop]");
    const main = document.getElementById("main");
    if (!sidebar || !menuToggle || !backdrop) return;

    const isMobile = () => window.matchMedia("(max-width: 1024px)").matches;

    function setMenu(open, { moveFocus = false } = {}) {
      sidebar.classList.toggle("is-open", open);
      sidebar.inert = isMobile() && !open;
      backdrop.classList.toggle("is-visible", open);
      document.body.classList.toggle("nav-open", open);
      menuToggle.setAttribute("aria-expanded", String(open));
      menuToggle.setAttribute("aria-label", open ? t("nav.close") : t("nav.open"));
      if (open && moveFocus) {
        const firstLink = sidebar.querySelector(".nav-link");
        if (firstLink) firstLink.focus();
      }
    }

    // Keep the off-canvas menu out of the tab order while it is closed on small screens.
    sidebar.inert = isMobile();

    menuToggle.addEventListener("click", () => {
      const willOpen = !sidebar.classList.contains("is-open");
      setMenu(willOpen, { moveFocus: willOpen });
    });

    backdrop.addEventListener("click", () => {
      setMenu(false);
      menuToggle.focus();
    });

    sidebar.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        if (!isMobile() || !sidebar.classList.contains("is-open")) return;
        setMenu(false);
        if (main) {
          main.setAttribute("tabindex", "-1");
          main.focus({ preventScroll: true });
        }
      });
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && sidebar.classList.contains("is-open")) {
        setMenu(false);
        menuToggle.focus();
      }
    });

    const media = window.matchMedia("(min-width: 1025px)");
    const onChange = (event) => {
      if (event.matches) {
        setMenu(false);
        sidebar.inert = false;
      } else if (!sidebar.classList.contains("is-open")) {
        sidebar.inert = true;
      }
    };
    if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
    else if (typeof media.addListener === "function") media.addListener(onChange);
  }

  function initScrollSpy() {
    const ids = [
      "overview",
      "money",
      ...Array.from({ length: TOTAL_LESSONS }, (_, index) => `lesson-${index + 1}`),
      "plan",
      "review",
      "next"
    ];
    const linkMap = new Map();
    document.querySelectorAll("[data-nav]").forEach((link) => linkMap.set(link.dataset.nav, link));
    const sections = ids.map((id) => document.getElementById(id)).filter(Boolean);
    if (!sections.length || !linkMap.size) return;

    function setActive(id) {
      linkMap.forEach((link, key) => {
        const active = key === id;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }

    setActive("overview");
    if (!("IntersectionObserver" in window)) return;
    if (scrollSpyObserver) scrollSpyObserver.disconnect();

    const visible = new Set();
    scrollSpyObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        });
        const activeId = ids.find((id) => visible.has(id));
        if (activeId) setActive(activeId);
      },
      { rootMargin: "-18% 0px -68% 0px", threshold: 0 }
    );
    sections.forEach((section) => scrollSpyObserver.observe(section));
  }

  function bindAppEventsOnce() {
    if (appEventsBound) return;
    appEventsBound = true;
    bindCompleteButtons();
    bindChecklists();
    bindCopyChecklist();
    bindPrint();
    bindReset();
    bindCurrencySwitchers();
    bindMoneyForms();
    bindBudgetForms();
  }

  /* ---------- Start ---------- */
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
