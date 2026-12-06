import { parseUsd } from './perps';

/** Coinbase spot symbols (cross-check + fallback). */
export const PRICE_SOURCES: Record<string, string> = {
  'SOL-PERP': 'SOL-USD',
  'BTC-PERP': 'BTC-USD',
  'ETH-PERP': 'ETH-USD',
};

/** Pyth price feed IDs (verify at pyth.network/developers/price-feed-ids). */
export const PYTH_FEEDS: Record<string, string> = {
  'SOL-PERP': '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
  'BTC-PERP': '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
  'ETH-PERP': '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
};

let pythKey: string | undefined =
  typeof process !== 'undefined' ? process.env?.PYTH_API_KEY : undefined;
/** Worker: call with env.PYTH_API_KEY before fetchPrices. */
export function setPythApiKey(key?: string) { if (key) pythKey = key; }

const MAX_AGE_S = 45;            // reject Pyth prices older than this
const MAX_CONF_BPS = 50n;        // reject if confidence interval > 0.5% of price
const MAX_DEVIATION_BPS = 200n;  // skip the tick if Pyth and Coinbase differ > 2%

function toUsd6(price: bigint, expo: number): bigint {
  const shift = 6 + expo;
  return shift >= 0 ? price * 10n ** BigInt(shift) : price / 10n ** BigInt(-shift);
}

async function fetchPyth(symbols: string[]): Promise<Record<string, bigint>> {
  const wanted = symbols.filter((s) => PYTH_FEEDS[s]);
  if (!wanted.length) return {};
  const qs = wanted.map((s) => `ids[]=${PYTH_FEEDS[s]}`).join('&');
  const res = await fetch(`https://hermes.pyth.network/v2/updates/price/latest?${qs}&parsed=true&encoding=hex`, {
    signal: AbortSignal.timeout(8_000),
    headers: pythKey ? { Authorization: `Bearer ${pythKey}` } : {},
  });
  if (!res.ok) throw new Error(`hermes ${res.status}`);
  const body = (await res.json()) as {
    parsed: { id: string; price: { price: string; conf: string; expo: number; publish_time: number } }[];
  };
  const now = Math.floor(Date.now() / 1000);
  const out: Record<string, bigint> = {};
  for (const symbol of wanted) {
    const id = PYTH_FEEDS[symbol].slice(2).toLowerCase();
    const p = body.parsed.find((x) => x.id.toLowerCase() === id)?.price;
    if (!p) continue;
    const price = BigInt(p.price);
    const conf = BigInt(p.conf);
    if (price <= 0n) continue;
    if (now - p.publish_time > MAX_AGE_S) { console.warn(`pyth stale for ${symbol}`); continue; }
    if ((conf * 10_000n) / price > MAX_CONF_BPS) { console.warn(`pyth conf too wide for ${symbol}`); continue; }
    out[symbol] = toUsd6(price, p.expo);
  }
  return out;
}

async function fetchCoinbase(symbols: string[]): Promise<Record<string, bigint>> {
  const out: Record<string, bigint> = {};
  await Promise.all(
    symbols.filter((s) => PRICE_SOURCES[s]).map(async (symbol) => {
      const response = await fetch(`https://api.coinbase.com/v2/prices/${PRICE_SOURCES[symbol]}/spot`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`price API ${response.status} for ${symbol}`);
      const body = (await response.json()) as { data: { amount: string } };
      const price = parseUsd(body.data.amount);
      if (!price) throw new Error(`bad price for ${symbol}: ${body.data.amount}`);
      out[symbol] = price;
    }),
  );
  return out;
}

/** Latest prices in 6-decimal USD: Pyth primary, cross-checked against Coinbase. */
export async function fetchPrices(symbols: string[]): Promise<Record<string, bigint>> {
  const [pythR, cbR] = await Promise.allSettled([fetchPyth(symbols), fetchCoinbase(symbols)]);
  const pyth = pythR.status === 'fulfilled' ? pythR.value : {};
  const cb = cbR.status === 'fulfilled' ? cbR.value : {};
  if (pythR.status === 'rejected') console.warn('pyth failed:', (pythR.reason as Error).message);
  const out: Record<string, bigint> = {};
  for (const symbol of symbols) {
    const p = pyth[symbol];
    const c = cb[symbol];
    if (p && c) {
      const diff = p > c ? p - c : c - p;
      if ((diff * 10_000n) / c > MAX_DEVIATION_BPS) {
        console.warn(`oracle mismatch ${symbol}: pyth=${p} coinbase=${c}, skipping`);
        continue;
      }
      out[symbol] = p;
    } else if (p) out[symbol] = p;
    else if (c) { console.warn(`${symbol}: using Coinbase fallback`); out[symbol] = c; }
  }
  return out;
}
