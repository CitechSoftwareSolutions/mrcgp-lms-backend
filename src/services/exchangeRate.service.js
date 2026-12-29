/**
 * Today's USD to LKR rate, from a free public feed (public domain, no key, updated daily).
 * The second address is the feed's own mirror.
 */
const SOURCES = [
  "https://latest.currency-api.pages.dev/v1/currencies/usd.min.json",
  "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json",
];
const TIMEOUT_MS = 3000;
const MAX_AGE_DAYS = 5;

/** Wide enough for any real rate; catches one that is upside down (0.003) or missing its decimal point */
const MIN_RATE = 50;
const MAX_RATE = 5000;
const isSaneRate = (rate) => Number.isFinite(rate) && rate >= MIN_RATE && rate <= MAX_RATE;

async function read(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const body = await res.json();
  const rate = Math.round(Number(body?.usd?.lkr) * 100) / 100;
  if (!isSaneRate(rate)) throw new Error("sent no usable LKR rate");
  const ageDays = (Date.now() - new Date(body.date).getTime()) / 86400000;
  if (!(ageDays < MAX_AGE_DAYS)) throw new Error(`sent an old rate (${body.date})`);
  return { rate, date: body.date };
}

/** @returns {Promise<{ rate: number, date: string } | null>} null when no source answers properly */
async function fetchUsdToLkr() {
  for (const url of SOURCES) {
    try {
      return await read(url);
    } catch (error) {
      console.error(`[exchange-rate] ${new URL(url).hostname}: ${error.message}`);
    }
  }
  return null;
}

module.exports = { fetchUsdToLkr, isSaneRate, MIN_RATE, MAX_RATE };
