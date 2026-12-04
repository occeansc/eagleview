import type { Benchmark, Period } from './types'
import { getPeriodValue, PERIOD_LABELS } from './types'
import { SECTOR_PERIODS, drawBars } from './sectorSnapshot'
import { SNAPSHOT_W, SNAPSHOT_H, DARK, LIGHT, drawBackground, drawEagle, setFont, fitSize, ellipsize, fmtSigned, tracked, rr } from './shareSnapshot'
import type { SnapshotTheme } from './shareSnapshot'

export const BENCHMARK_META: Record<string, { name: string; unit: string; dollars: boolean }> = {
  '^GSPC': { name: 'S&P 500', unit: 'Index level', dollars: false },
  '^IXIC': { name: 'Nasdaq', unit: 'Index level', dollars: false },
  '^DJI': { name: 'Dow', unit: 'Index level', dollars: false },
  EFA: { name: 'Intl Dev', unit: 'ETF price · USD', dollars: true },
  'BTC-USD': { name: 'BTC', unit: 'Bitcoin price · USD', dollars: true },
  'DX-Y.NYB': { name: 'DXY', unit: 'Index level', dollars: false },
}
export const finiteBenchmarkValue = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

export function formatBenchmarkPrice(price: number | null | undefined, ticker: string, unavailable = 'N/A'): string {
  if (price == null || !Number.isFinite(price) || price <= 0) return unavailable
  return `${BENCHMARK_META[ticker]?.dollars ? '$' : ''}${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** A single stored instrument; no inferred history, holdings or fundamentals. */
export function buildBenchmarkSnapshotData(benchmark: Benchmark, period: Period) {
  const meta = BENCHMARK_META[benchmark.ticker] ?? { name: benchmark.name, unit: 'Level', dollars: false }
  const stamp = benchmark.updated_at ? new Date(benchmark.updated_at) : null
  return {
    name: meta.name, ticker: benchmark.ticker, unit: meta.unit,
    price: formatBenchmarkPrice(benchmark.price, benchmark.ticker),
    period, periodName: PERIOD_LABELS[period],
    value: finiteBenchmarkValue(getPeriodValue(benchmark, period)),
    returns: SECTOR_PERIODS.map(p => ({ label: p, value: finiteBenchmarkValue(getPeriodValue(benchmark, p)), selected: p === period })),
    asOf: stamp && Number.isFinite(stamp.getTime()) ? stamp : null,
  }
}

export function renderBenchmarkSnapshot(input: ReturnType<typeof buildBenchmarkSnapshotData> & { theme: SnapshotTheme }): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = SNAPSHOT_W; canvas.height = SNAPSHOT_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('Canvas unavailable'))
  const p = input.theme === 'dark' ? DARK : LIGHT
  const v = input.value
  const accent = v === null || v === 0 ? p.flat : v > 0 ? p.up : p.down
  const pad = 72, width = SNAPSHOT_W - pad * 2
  drawBackground(ctx, p, accent)
  drawEagle(ctx, pad, 78, 46, p.text)
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
  setFont(ctx, 23, 800); ctx.fillStyle = p.muted
  tracked(ctx, 'MARKET PULSE', pad, 210, 4)
  setFont(ctx, fitSize(ctx, input.name, width, 80, 34, 800), 800)
  ctx.fillStyle = p.text; ctx.fillText(ellipsize(ctx, input.name, width), pad, 318)
  setFont(ctx, 25, 600); ctx.fillStyle = p.muted
  ctx.fillText(input.ticker, pad, 366)

  const headline = v === null ? 'N/A' : fmtSigned(v, 2, '%')
  setFont(ctx, fitSize(ctx, headline, width, 142, 44, 800), 800)
  ctx.fillStyle = accent; ctx.fillText(headline, pad, 524, width)
  setFont(ctx, 28, 600); ctx.fillStyle = p.muted
  ctx.fillText(`${input.periodName} return`, pad, 580)

  rr(ctx, pad, 634, width, 138, 26)
  ctx.fillStyle = p.panel; ctx.fill(); ctx.strokeStyle = p.panelBorder; ctx.lineWidth = 2; ctx.stroke()
  setFont(ctx, 21, 600); ctx.fillStyle = p.muted
  ctx.fillText(input.unit, pad + 28, 680)
  setFont(ctx, fitSize(ctx, input.price, width - 56, 46, 22, 800, true), 800, true)
  ctx.fillStyle = p.text; ctx.fillText(input.price, pad + 28, 738, width - 56)

  drawBars(ctx, p, accent, input.returns, { x: pad, y: 810, w: width, h: 380 }, true)
  ctx.fillStyle = p.line; ctx.fillRect(pad, 1262, width, 2)
  const stamp = input.asOf
  const asOf = stamp && Number.isFinite(stamp.getTime())
    ? `${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(stamp)} at ${new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(stamp)}`
    : 'Data timestamp unavailable'
  setFont(ctx, 19, 500); ctx.fillStyle = p.faint
  ctx.fillText(ellipsize(ctx, asOf, 500), pad, 1308)
  ctx.textAlign = 'right'; ctx.fillText('Delayed data · Not investment advice', SNAPSHOT_W - pad, 1308)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create image')), 'image/png'))
}
