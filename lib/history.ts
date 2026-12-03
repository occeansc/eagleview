// Pure chart helpers shared by the server and on-device snapshot renderer.
export const HISTORY_RANGES = ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y'] as const
export type HistoryRange = typeof HISTORY_RANGES[number]
export const RANGE_QUERY: Record<HistoryRange, { range: string; interval: string }> = {
  '1D': { range: '1d', interval: '5m' },
  '1W': { range: '5d', interval: '30m' },
  '1M': { range: '1mo', interval: '1d' },
  '3M': { range: '3mo', interval: '1d' },
  '6M': { range: '6mo', interval: '1d' },
  // Yahoo's YTD chartPreviousClose is not a reliable prior-year close.
  // Include the last actual exchange-session close before Jan 1.
  'YTD': { range: '2y', interval: '1d' },
  '1Y': { range: '1y', interval: '1d' },
  '5Y': { range: '5y', interval: '1wk' },
}
export const RANGE_LABEL: Record<HistoryRange, string> = {
  '1D': 'Latest session', '1W': 'Past 5 sessions', '1M': 'Past month',
  '3M': 'Past 3 months', '6M': 'Past 6 months', 'YTD': 'Year to date',
  '1Y': 'Past year', '5Y': 'Past 5 years',
}
export function isHistoryRange(v: unknown): v is HistoryRange {
  return typeof v === 'string' && (HISTORY_RANGES as readonly string[]).includes(v)
}
export const isHistorySymbol = (v: string) => /^[A-Z0-9][A-Z0-9.\-]{0,11}$/.test(v)
export type HistoryPoint = [number, number]
export interface HistoryPayload {
  symbol: string
  range: HistoryRange
  points: HistoryPoint[]
  price: number | null
  previousClose: number | null
  currency: string | null
  timezone: string | null
}
export function downsample(points: HistoryPoint[], maxPoints = 240): HistoryPoint[] {
  const cap = Number.isFinite(maxPoints) ? Math.max(4, Math.min(240, Math.floor(maxPoints))) : 240
  if (points.length <= cap) return points
  let lo = 0, hi = 0
  for (let i = 1; i < points.length; i++) {
    if (points[i][1] < points[lo][1]) lo = i
    if (points[i][1] > points[hi][1]) hi = i
  }
  const keep = new Set([0, points.length - 1, lo, hi])
  for (let k = 1; k < cap - 2 && keep.size < cap; k++) {
    keep.add(Math.round(k * (points.length - 1) / (cap - 2)))
  }
  return Array.from(keep).sort((a, b) => a - b).map(i => points[i])
}
function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}
function exchangeYear(t: number, timezone: string): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric' }).format(new Date(t * 1000)))
}
/** Raw (not dividend-adjusted) closes. Never substitute a separately timed quote
 * for the chart endpoint. Missing 1D/YTD baseline means unavailable return.
 * USD only because the application's holding-price formatter is USD-specific.
 */
export function parseYahooChart(json: any, symbol: string, range: HistoryRange, maxPoints = 240, now = Date.now()): HistoryPayload | null {
  const result = json?.chart?.result?.[0]
  if (json?.chart?.error || !result) return null
  const meta = result.meta ?? {}
  if (typeof meta.symbol !== 'string' || meta.symbol.toUpperCase() !== symbol || meta.currency !== 'USD') return null
  const timezone = meta.exchangeTimezoneName
  if (typeof timezone !== 'string' || timezone.length > 80) return null
  try { exchangeYear(now / 1000, timezone) } catch { return null }
  const ts = result.timestamp, closes = result.indicators?.quote?.[0]?.close
  if (!Array.isArray(ts) || !Array.isArray(closes) || ts.length > 20000 || ts.length !== closes.length) return null
  let points: HistoryPoint[] = []
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], c = positive(closes[i])
    if (typeof t === 'number' && Number.isInteger(t) && t > 0 && t <= now / 1000 + 300 && c !== null) points.push([t, c])
  }
  points.sort((a, b) => a[0] - b[0])
  points = points.filter((p, i) => !i || p[0] !== points[i - 1][0])
  let previousClose = range === '1D' ? positive(meta.chartPreviousClose) : null
  if (range === 'YTD') {
    const year = exchangeYear(now / 1000, timezone)
    const prior = points.filter(p => exchangeYear(p[0], timezone) < year)
    previousClose = prior.length ? prior[prior.length - 1][1] : null
    points = points.filter(p => exchangeYear(p[0], timezone) === year)
  }
  if (points.length < 2) return null
  return { symbol, range, points: downsample(points, maxPoints), price: points[points.length - 1][1], previousClose, currency: 'USD', timezone }
}
export interface RangeChange { baseline: number; last: number; abs: number; pct: number }
export function computeChange(h: Pick<HistoryPayload, 'points' | 'previousClose' | 'price' | 'range'>): RangeChange | null {
  if (h.points.length < 2) return null
  const baseline = h.range === '1D' || h.range === 'YTD' ? h.previousClose : h.points[0][1]
  const last = h.points[h.points.length - 1][1]
  if (positive(baseline) === null || positive(last) === null) return null
  const abs = last - baseline!
  return { baseline: baseline!, last, abs, pct: abs / baseline! * 100 }
}
