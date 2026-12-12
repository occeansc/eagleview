import { Benchmark, Period, SectorHolding, getPeriodValue } from './types'

export const PRIMARY_BENCHMARKS = ['^GSPC', '^IXIC']
export function finiteReturn(value: number | null): number | null {
  return value !== null && Number.isFinite(value) ? value : null
}

/** Prefer both requested indices; if either is absent use the first two unique inputs. */
export function benchmarkLayout(benchmarks: Benchmark[], sectorVal: number | null, period: Period) {
  const unique = benchmarks.filter((b, i) => benchmarks.findIndex(other => other.ticker === b.ticker) === i)
  const primary = PRIMARY_BENCHMARKS.map(ticker => unique.find(b => b.ticker === ticker))
  const lead = primary.every(Boolean) ? primary as Benchmark[] : unique.slice(0, 2)
  const extra = unique.filter(b => !lead.some(first => first.ticker === b.ticker))
  const values = [sectorVal, ...unique.map(b => getPeriodValue(b, period))].map(finiteReturn)
  const absMax = values.reduce<number>((max, value) => Math.max(max, Math.abs(value ?? 0)), 0) || 1
  return { lead, extra, absMax }
}

export function holdingBreadth(holdings: SectorHolding[], period: Period) {
  const counts = { up: 0, down: 0, flat: 0, unknown: 0 }
  for (const holding of holdings) {
    const value = finiteReturn(getPeriodValue(holding, period))
    if (value === null) counts.unknown++
    else if (value > 0) counts.up++
    else if (value < 0) counts.down++
    else counts.flat++
  }
  return counts
}
