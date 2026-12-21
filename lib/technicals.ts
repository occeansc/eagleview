// Trading statistics computed from Yahoo's free daily chart (split-adjusted, not
// dividend-adjusted, consistent with the rest of the app). Pure functions, no I/O.
// Anything the data cannot support is null; nothing is estimated.

export interface DailyBar {
  t: number              // session open, seconds
  h: number
  l: number
  c: number
  v: number | null       // shares traded; null when the feed leaves it blank
}

export interface ParsedBars {
  symbol:   string
  currency: string | null
  bars:     DailyBar[]
  /** True while the regular session is still running, so the last bar is incomplete. */
  partialLast: boolean
}

export interface Technicals {
  price:        number
  currency:     string | null
  volatility20: number | null   // annualised realised volatility, %
  atr14Pct:     number | null   // Wilder ATR as % of price
  rsi14:        number | null
  relVolume:    number | null   // last completed session volume ÷ average of the 20 sessions before it
  ma20DistPct:  number | null   // price vs 20D / 50D / 200D simple average, %
  ma50DistPct:  number | null
  ma200DistPct: number | null
  high52:       number | null
  low52:        number | null
  rangePos52:   number | null   // 0 at the 52W low … 100 at the 52W high
  fromHigh52:   number | null   // % below the 52W high (≤ 0)
  asOf:         string
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const DAY = 86400

/** Reads Yahoo's chart payload. Rows with a missing high/low/close are dropped, never filled. */
export function parseDailyBars(json: any, symbol: string, nowMs = Date.now()): ParsedBars | null {
  const r = json?.chart?.result?.[0]
  const ts: unknown = r?.timestamp
  const q = r?.indicators?.quote?.[0]
  if (!Array.isArray(ts) || !q) return null
  const bars: DailyBar[] = []
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i]
    if (!finite(t) || !finite(h) || !finite(l) || !finite(c) || c <= 0 || h < l) continue
    bars.push({ t, h, l, c, v: finite(v) && v >= 0 ? v : null })
  }
  bars.sort((a, b) => a.t - b.t)
  if (bars.length === 0) return null
  const reg = r?.meta?.currentTradingPeriod?.regular
  const nowS = nowMs / 1000
  const last = bars[bars.length - 1]
  const partialLast = finite(reg?.start) && finite(reg?.end) && nowS >= reg.start && nowS < reg.end && last.t >= reg.start
  return {
    symbol,
    currency: typeof r?.meta?.currency === 'string' ? r.meta.currency : null,
    bars,
    partialLast,
  }
}

/** Wilder ATR over the given bars. */
export function wilderAtr(bars: DailyBar[], period = 14): number | null {
  if (bars.length < period + 1) return null
  const tr: number[] = []
  for (let i = 1; i < bars.length; i++) {
    const { h, l } = bars[i], pc = bars[i - 1].c
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)))
  }
  let atr = tr.slice(0, period).reduce((a, b) => a + b, 0) / period
  for (let i = period; i < tr.length; i++) atr = (atr * (period - 1) + tr[i]) / period
  return atr
}

/** Wilder RSI over closing prices. */
export function wilderRsi(close: number[], period = 14): number | null {
  if (close.length < period + 1) return null
  let gain = 0, loss = 0
  for (let i = 1; i <= period; i++) {
    const d = close[i] - close[i - 1]
    if (d >= 0) gain += d; else loss -= d
  }
  let avgG = gain / period, avgL = loss / period
  for (let i = period + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1]
    avgG = (avgG * (period - 1) + Math.max(d, 0)) / period
    avgL = (avgL * (period - 1) + Math.max(-d, 0)) / period
  }
  if (avgL === 0) return avgG === 0 ? null : 100
  return 100 - 100 / (1 + avgG / avgL)
}

/** Annualised realised volatility (%) from the last `n` daily log returns. */
export function realizedVol(close: number[], n = 20): number | null {
  if (close.length < n + 1) return null
  const rets: number[] = []
  for (let i = close.length - n; i < close.length; i++) rets.push(Math.log(close[i] / close[i - 1]))
  if (!rets.every(finite)) return null
  const mean = rets.reduce((a, b) => a + b, 0) / n
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)
  return Math.sqrt(variance) * Math.sqrt(252) * 100
}

export function sma(close: number[], n: number): number | null {
  if (close.length < n) return null
  return close.slice(-n).reduce((a, b) => a + b, 0) / n
}

/** Last completed session's volume against the average of the 20 sessions before it. */
export function relativeVolume(vols: (number | null)[], lookback = 20): number | null {
  if (vols.length < lookback + 1) return null
  const last = vols[vols.length - 1]
  const prior = vols.slice(-(lookback + 1), -1)
  if (!finite(last) || !prior.every(finite)) return null
  const avg = prior.reduce((a, b) => a + b, 0) / lookback
  return avg > 0 ? last / avg : null
}

export function computeTechnicals(p: ParsedBars): Technicals | null {
  const { bars } = p
  if (bars.length < 2) return null
  const last = bars[bars.length - 1]
  const price = last.c
  const closes = bars.map(b => b.c)
  const done = p.partialLast ? bars.slice(0, -1) : bars     // completed sessions only
  const atr = wilderAtr(done, 14)
  const dist = (n: number) => { const m = sma(closes, n); return m ? (price / m - 1) * 100 : null }

  // 52W needs a full year of history, otherwise the label would be wrong.
  const yearStart = last.t - 365 * DAY
  const hasYear = bars[0].t <= yearStart + 7 * DAY
  const win = bars.filter(b => b.t >= yearStart)
  const hi = hasYear ? Math.max(...win.map(b => b.h)) : null
  const lo = hasYear ? Math.min(...win.map(b => b.l)) : null
  const span = hi !== null && lo !== null ? hi - lo : 0

  return {
    price,
    currency: p.currency,
    volatility20: realizedVol(done.map(b => b.c), 20),
    atr14Pct: atr === null ? null : (atr / price) * 100,
    rsi14: wilderRsi(done.map(b => b.c), 14),
    relVolume: relativeVolume(done.map(b => b.v), 20),
    ma20DistPct: dist(20),
    ma50DistPct: dist(50),
    ma200DistPct: dist(200),
    high52: hi,
    low52: lo,
    rangePos52: hi !== null && lo !== null && span > 0 ? ((price - lo) / span) * 100 : null,
    fromHigh52: hi !== null ? (price / hi - 1) * 100 : null,
    asOf: new Date(last.t * 1000).toISOString(),
  }
}
