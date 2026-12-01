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

export function yahoo200DayAverage(detail: { twoHundredDayAverage?: RawValue; currency?: unknown } | null | undefined): number | null {
  // This is Yahoo's actual average PRICE, not twoHundredDayAverageChangePercent.
  // The UI formats dollars; do not mislabel a non-USD (or unknown) quote.
  if (detail?.currency !== 'USD') return null
  return positiveNumber(detail.twoHundredDayAverage?.raw)
}
