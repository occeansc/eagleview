// ─────────────────────────────────────────────────────────────────────────────
//  Eagleview v4.0 — Type System
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Any object that carries period return values.
 * Used by getPeriodValue() — accepts Sector, SectorHolding, or Benchmark
 * without requiring dirty casts.
 */
export interface HasPeriodValues {
  day_pct:        number | null
  week_pct:       number | null
  month_pct:      number | null
  quarter_pct:    number | null
  half_year_pct:  number | null   // 6M
  year_pct:       number | null   // 1Y
  five_year_pct:  number | null   // 5Y
  ytd_pct:        number | null
}

export interface Sector extends HasPeriodValues {
  id:           number
  name:         string
  stock_count:  number | null
  updated_at:   string
  // v3.0 ranks
  day_rank:            number | null
  ytd_rank:            number | null
  week_rank:           number | null
  month_rank:          number | null
  quarter_rank:        number | null
  half_year_rank:      number | null   // 6M
  year_rank:           number | null   // 1Y
  five_year_rank:      number | null   // 5Y
  day_rank_change:     number | null
  ytd_rank_change:     number | null
  week_rank_change:    number | null
  month_rank_change:   number | null
  quarter_rank_change:      number | null
  half_year_rank_change:    number | null   // 6M
  year_rank_change:         number | null   // 1Y
  five_year_rank_change:    number | null   // 5Y
  // v3.0 streak + breadth
  streak:       number | null
  breadth_1d:   number | null
  breadth_1w:   number | null
  breadth_1m:   number | null
  breadth_3m:   number | null
  breadth_6m:   number | null   // 6M
  breadth_1y:   number | null   // 1Y
  breadth_5y:   number | null   // 5Y
  breadth_ytd:  number | null
  // v3.0 previous values for momentum delta
  prev_day_pct:     number | null
  prev_week_pct:    number | null
  prev_month_pct:   number | null
  prev_quarter_pct:    number | null
  prev_half_year_pct:  number | null   // 6M
  prev_year_pct:       number | null   // 1Y
  prev_five_year_pct:  number | null   // 5Y
  prev_ytd_pct:        number | null
}

export interface SectorHolding extends HasPeriodValues {
  id:              number
  sector_id:       number
  ticker:          string
  company_name:    string
  price:           number | null
  // joined (available in screener)
  sectors?: { name: string }
}

export interface Benchmark extends HasPeriodValues {
  id:         number
  name:       string
  ticker:     string
  price:      number | null
  updated_at: string
}

export interface SectorSnapshot {
  sector_id: number
  ytd_pct:   number | null
  week_pct:  number | null
  synced_at: string
}

export interface TickerEarnings {
  ticker:        string
  company_name:  string
  sector_name:   string | null
  earnings_date: string | null   // ISO date, e.g. "2026-07-22"
  earnings_time: EarningsTime
  updated_at:    string
}

export type EarningsTime  = 'bmo' | 'amc' | 'unspecified'
export type Period         = '1D' | '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | '5Y'
export type ScorecardLevel = 'gold' | 'silver' | 'bronze' | null
export type RegimeType     = 'risk-on' | 'risk-off' | 'mixed' | 'loading'

export const PERIODS: Period[] = ['1M', '3M', '6M', 'YTD']

export const PERIOD_LABELS: Record<Period, string> = {
  '1D':  '1 Day',
  '1W':  '1 Week',
  '1M':  '1 Month',
  '3M':  '3 Months',
  '6M':  '6 Months',
  'YTD': 'Year to Date',
  '1Y':  '1 Year',
  '5Y':  '5 Years',
}

// ─── Period helpers ───────────────────────────────────────────────────────────

export function getPeriodValue(s: HasPeriodValues, period: Period): number | null {
  switch (period) {
    case '1D':  return s.day_pct
    case '1W':  return s.week_pct
    case '1M':  return s.month_pct
    case '3M':  return s.quarter_pct
    case '6M':  return s.half_year_pct
    case 'YTD': return s.ytd_pct
    case '1Y':  return s.year_pct
    case '5Y':  return s.five_year_pct
  }
}

export function getRankChange(s: Sector, period: Period): number | null {
  switch (period) {
    case '1D':  return s.day_rank_change
    case '1W':  return s.week_rank_change
    case '1M':  return s.month_rank_change
    case '3M':  return s.quarter_rank_change
    case '6M':  return s.half_year_rank_change
    case 'YTD': return s.ytd_rank_change
    case '1Y':  return s.year_rank_change
    case '5Y':  return s.five_year_rank_change
  }
}

export function getBreadth(s: Sector, period: Period): number | null {
  switch (period) {
    case '1D':  return s.breadth_1d
    case '1W':  return s.breadth_1w
    case '1M':  return s.breadth_1m
    case '3M':  return s.breadth_3m
    case '6M':  return s.breadth_6m
    case 'YTD': return s.breadth_ytd
    case '1Y':  return s.breadth_1y
    case '5Y':  return s.breadth_5y
  }
}

export function getMomentumDelta(s: Sector, period: Period, rounded = true): number | null {
  let curr: number | null = null
  let prev: number | null = null
  switch (period) {
    case '1D':  curr = s.day_pct;     prev = s.prev_day_pct;     break
    case '1W':  curr = s.week_pct;    prev = s.prev_week_pct;    break
    case '1M':  curr = s.month_pct;   prev = s.prev_month_pct;   break
    case '3M':  curr = s.quarter_pct;    prev = s.prev_quarter_pct;    break
    case '6M':  curr = s.half_year_pct; prev = s.prev_half_year_pct; break
    case 'YTD': curr = s.ytd_pct;       prev = s.prev_ytd_pct;       break
    case '1Y':  curr = s.year_pct;      prev = s.prev_year_pct;      break
    case '5Y':  curr = s.five_year_pct; prev = s.prev_five_year_pct; break
  }
  if (curr === null || prev === null) return null
  // Popup classification needs the unrounded delta; existing consumers retain rounding.
  if (!rounded) {
    const delta = curr - prev
    return Number.isFinite(curr) && Number.isFinite(prev) && Number.isFinite(delta) ? delta : null
  }
  return Math.round((curr - prev) * 10) / 10
}

/** Scorecard: periods where sector beats S&P 500 */
export function computeScorecard(sector: Sector, spx: Benchmark | undefined): ScorecardLevel {
  if (!spx) return null
  const beats = PERIODS.filter(p => {
    const sv = getPeriodValue(sector, p)
    const bv = getPeriodValue(spx, p)
    return sv !== null && bv !== null && sv > bv
  }).length
  if (beats === 4) return 'gold'
  if (beats === 3) return 'silver'
  if (beats === 2) return 'bronze'
  return null
}

// ─── Market Regime ────────────────────────────────────────────────────────────

const GROWTH_SECTORS = new Set([
  'Semiconductors', 'Software & Cloud', 'AI & Machine Learning',
  'Digital Assets & Crypto', 'Space & Satellites', 'Photonics & Optical',
  'Quantum Computing', 'Power & Data Centers', 'Robotics & Automation',
  'Neoclouds', 'AI Labs',
])

const DEFENSIVE_SECTORS = new Set([
  'Real Estate & REITs', 'Traditional Finance', 'Nuclear & Uranium',
  'Pharma & MedTech', 'Defense & Aerospace', 'Travel & Hospitality',
  'Consumer & E-commerce', 'Industrials & Materials',
])

export function computeRegime(sectors: Sector[]): RegimeType {
  if (!sectors.length) return 'loading'
  const top7 = [...sectors]
    .filter(s => s.ytd_pct !== null)
    .sort((a, b) => (b.ytd_pct ?? 0) - (a.ytd_pct ?? 0))
    .slice(0, 7)
  const growthCount    = top7.filter(s => GROWTH_SECTORS.has(s.name)).length
  const defensiveCount = top7.filter(s => DEFENSIVE_SECTORS.has(s.name)).length
  if (growthCount >= 4)    return 'risk-on'
  if (defensiveCount >= 4) return 'risk-off'
  return 'mixed'
}

/** "+1.4%" / "−0.3%" with a true minus sign; a value that rounds to zero carries no sign ("0.0%"). */
export function formatSigned(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—'
  // Decimal half-expand rounding avoids toFixed's binary midpoint asymmetry.
  // No multiplication by 10**digits: finite extremes must not overflow.
  const body = new Intl.NumberFormat('en-US', {
    useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(Math.abs(v))
  const sign = Number(body) === 0 ? '' : v < 0 ? '−' : '+'
  return `${sign}${body}${suffix}`
}

// Display only: stored streaks, scoring and badge thresholds stay uncapped.
export const STREAK_DISPLAY_CAP = 500

export function formatStreak(streak: number | null | undefined): string {
  if (typeof streak !== 'number' || !Number.isFinite(streak) || streak < 0) return '—'
  return streak > STREAK_DISPLAY_CAP ? `${STREAK_DISPLAY_CAP}+` : String(streak)
}

// ─── Price formatting ─────────────────────────────────────────────────────────

export function formatPrice(price: number | null): string {
  if (price === null) return '—'
  if (price >= 1000) return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (price >= 10)   return `$${price.toFixed(2)}`
  if (price >= 1)    return `$${price.toFixed(3)}`
  return `$${price.toFixed(4)}`
}

// ─── Dollar move ──────────────────────────────────────────────────────────────

/** Price change in dollars implied by the latest price and a percentage return:
 *  price − price ÷ (1 + pct/100). Null when either input is missing or impossible. */
export function impliedChange(price: number | null | undefined, pct: number | null | undefined): number | null {
  if (typeof price !== 'number' || typeof pct !== 'number') return null
  if (!Number.isFinite(price) || !Number.isFinite(pct) || price <= 0 || pct <= -100) return null
  const prior = price / (1 + pct / 100)
  return Number.isFinite(prior) ? price - prior : null
}

/** "+$4.21" / "−$0.83"; a move that rounds to zero carries no sign. */
export function formatDollarChange(change: number | null): string {
  if (change === null || !Number.isFinite(change)) return '—'
  const abs = Math.abs(change)
  const body = abs >= 1000
    ? abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : abs >= 0.01 ? abs.toFixed(2) : abs.toFixed(4)
  const rounded = Number(body.replace(/,/g, ''))
  const sign = rounded === 0 ? '' : change < 0 ? '−' : '+'
  return `${sign}$${body}`
}

// ─── Inside a sector ──────────────────────────────────────────────────────────

export interface SectorSpread {
  count:   number
  median:  number
  mean:    number
  leader:  { ticker: string; value: number }
  laggard: { ticker: string; value: number }
}

/** Median, leader and laggard of a sector's holdings for one period. The sector return is an
 *  equal-weighted mean, so the median shows whether a few outliers are driving it.
 *  Needs at least three holdings with a finite value; otherwise null. */
export function sectorSpread(holdings: (HasPeriodValues & { ticker: string })[], period: Period): SectorSpread | null {
  const rows: { ticker: string; value: number }[] = []
  const seen = new Set<string>()
  for (const h of holdings) {
    const v = getPeriodValue(h, period)
    if (typeof v !== 'number' || !Number.isFinite(v) || seen.has(h.ticker)) continue
    seen.add(h.ticker)
    rows.push({ ticker: h.ticker, value: v })
  }
  if (rows.length < 3) return null
  const sorted = [...rows].sort((a, b) => a.value - b.value || a.ticker.localeCompare(b.ticker))
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid].value : (sorted[mid - 1].value + sorted[mid].value) / 2
  const mean = sorted.reduce((a, r) => a + r.value, 0) / sorted.length
  return { count: sorted.length, median, mean, leader: sorted[sorted.length - 1], laggard: sorted[0] }
}
