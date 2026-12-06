import { fetchPrices } from '../src/lib/prices';
const p = await fetchPrices(['SOL-PERP', 'BTC-PERP', 'ETH-PERP']);
for (const [k, v] of Object.entries(p)) console.log(k, Number(v) / 1e6);
