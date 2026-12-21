// Yahoo quoteSummary values are raw numbers wrapped in { raw, fmt }.
// Never parse formatted strings or treat missing data as zero.
export function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

type RawValue = { raw?: unknown } | null

export function yahooPriceToBook(stats: { priceToBook?: RawValue; bookValue?: RawValue } | null | undefined): number | null {
  // Book value per share must corroborate positive equity. If Yahoo omits it,
  // prefer N/A over presenting a ratio with an unknown/invalid denominator.
  if (positiveNumber(stats?.bookValue?.raw) === null) return null
  return positiveNumber(stats?.priceToBook?.raw)
}
