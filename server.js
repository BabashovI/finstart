/* FinStart server entry point. Run with `npm start` (or `npm run dev` for auto-reload). */
import { createApp } from "./src/app.js";

const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 3000;
const HOST = process.env.HOST || "127.0.0.1";

const { app, db, rateService, ratesReady } = createApp();
const rateResult = await ratesReady;
const rates = rateService.getRates();
const rateInfo = rateService.getInfo();
if (rateInfo.live) {
  console.log(
    `Live FX rates: 1 EUR = ${rates.EUR} CZK, 1 USD = ${rates.USD} CZK (${rateInfo.sourceLabel}${rateInfo.asOf ? `, ${rateInfo.asOf}` : ""}).`
  );
} else {
  console.log(
    `FX rates: using environment fallback — 1 EUR = ${rates.EUR} CZK, 1 USD = ${rates.USD} CZK${rateResult?.error ? ` (${rateResult.error})` : ""}.`
  );
}

const server = app.listen(PORT, HOST, () => {
  const displayHost = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
  console.log(`FinStart is running at http://${displayHost}:${PORT}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  rateService.stop();
  console.log(`\nReceived ${signal}. Shutting down…`);
  server.close(() => {
    try {
      db.close();
    } catch (error) {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
