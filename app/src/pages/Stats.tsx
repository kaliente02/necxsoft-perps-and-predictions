import { type PerpsState, formatHourlyRate, formatUsd, poolAum } from '../lib/perps';

/** Live risk and health numbers, read straight from on-chain exchange and market accounts. */
export function Stats({ state, now }: { state: PerpsState; now: bigint }) {
  const aum = poolAum(state);
  let longOi = 0n;
  let shortOi = 0n;
  for (const { data: m } of state.markets) {
    longOi += m.longOpenInterest;
    shortOi += m.shortOpenInterest;
  }
  const oi = longOi + shortOi;
  const exposure = aum > 0n ? Number((oi * 10_000n) / aum) / 100 : 0;

  return (
    <div className="stats-page">
      <section className="card" aria-label="Exchange health">
        <div className="card-head">
          <h2 className="card-title">Exchange health</h2>
          <span className="faint small">Read live from on-chain accounts</span>
        </div>
        <dl className="funding-stats">
          <div><dt>Pool balance</dt><dd className="mono">${formatUsd(state.exchange.poolBalance, 0)}</dd></div>
          <div><dt>Pool AUM (after trader PnL)</dt><dd className="mono">${formatUsd(aum, 0)}</dd></div>
          <div><dt>Total open interest</dt><dd className="mono">${formatUsd(oi, 0)}</dd></div>
          <div><dt>OI / pool AUM</dt><dd className="mono">{exposure.toFixed(1)}%</dd></div>
          <div><dt>Markets</dt><dd className="mono">{state.markets.length}</dd></div>
          <div><dt>Trading</dt><dd className={state.exchange.paused ? 'neg' : 'pos'}>{state.exchange.paused ? 'Paused' : 'Live'}</dd></div>
        </dl>
      </section>

      {state.markets.map(({ address, symbol, data: m }) => {
        const total = m.longOpenInterest + m.shortOpenInterest;
        const skew = total > 0n ? (Number(m.longOpenInterest - m.shortOpenInterest) / Number(total)) * 100 : 0;
        const age = Math.max(Number(now - m.priceUpdatedAt), 0);
        return (
          <section className="card" key={address} aria-label={`${symbol} risk`}>
            <div className="card-head">
              <h2 className="card-title">{symbol}</h2>
              <span className={`faint small ${age > 120 ? 'neg' : ''}`}>
                Oracle price ${formatUsd(m.price, 2)} · updated {age}s ago
              </span>
            </div>
            <dl className="funding-stats">
              <div><dt>Long OI</dt><dd className="mono">${formatUsd(m.longOpenInterest, 0)}</dd></div>
              <div><dt>Short OI</dt><dd className="mono">${formatUsd(m.shortOpenInterest, 0)}</dd></div>
              <div><dt>OI skew</dt><dd className="mono">{total > 0n ? `${skew > 0 ? '+' : ''}${skew.toFixed(0)}% ${skew >= 0 ? 'long' : 'short'}` : '—'}</dd></div>
              <div><dt>Funding (longs)</dt><dd className="mono">{formatHourlyRate(m.fundingRate, true)} / h</dd></div>
              <div><dt>Borrow rate</dt><dd className="mono">{formatHourlyRate(m.hourlyBorrowRate)} / h</dd></div>
            </dl>
          </section>
        );
      })}
      <p className="fine left">
        Prices are sourced from Pyth Hermes, cross-checked against Coinbase, and pushed on-chain by the keeper. The program rejects prices older than 120 s.
      </p>
    </div>
  );
}
