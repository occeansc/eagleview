// ─────────────────────────────────────────────────────────────────────────────
//  Sector share snapshot — 1080×1350 card: headline return, rank, momentum,
//  returns-by-period bar chart, breadth, alpha vs S&P 500, leaders/laggards.
//  Reuses the drawing helpers and palettes of the asset snapshot.
// ─────────────────────────────────────────────────────────────────────────────

import {
  SNAPSHOT_W, SNAPSHOT_H, DARK, LIGHT,
  rgba, rr, setFont, ellipsize, fitSize, tracked, drawEagle, fmtSigned, drawBackground, formatEasternStamp,
} from './shareSnapshot'
import type { Ctx, Palette, SnapshotTheme } from './shareSnapshot'
import { PERIOD_LABELS, getBreadth, getMomentumDelta, getPeriodValue, getRankChange } from './types'
import type { Benchmark, Period, Sector, SectorHolding } from './types'

export interface SectorSnapshotInput {
  name:       string
  periodLabel: string                       // e.g. "3M"
  periodName:  string                       // e.g. "3 Months"
  returns:    { label: string; value: number | null; selected: boolean }[]
  value:      number | null                 // selected-period sector return
  rank:       number | null
  rankChange: number | null                 // positive = moved up
  momentum:   number | null                 // change vs previous sync, % points
  breadth:    number | null                 // % of holdings up
  up:         number
  down:       number
  alpha:      number | null                 // sector minus S&P 500
  leaders:    { ticker: string; value: number }[]
  laggards:   { ticker: string; value: number }[]
  theme:      SnapshotTheme
  /** Time of the stored sync the numbers come from. */
  asOf:       Date | null
}

export const SECTOR_PERIODS: Period[] = ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y']

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function rankFor(s: Sector, p: Period): number | null {
  switch (p) {
    case '1D':  return s.day_rank
    case '1W':  return s.week_rank
    case '1M':  return s.month_rank
    case '3M':  return s.quarter_rank
    case '6M':  return s.half_year_rank
    case 'YTD': return s.ytd_rank
    case '1Y':  return s.year_rank
    case '5Y':  return s.five_year_rank
  }
}

export type SectorSnapshotData = Pick<SectorSnapshotInput,
  'periodLabel' | 'periodName' | 'returns' | 'value' | 'rank' | 'rankChange' | 'momentum' |
  'breadth' | 'up' | 'down' | 'alpha' | 'leaders' | 'laggards'>

/** Everything the card shows, derived from stored sector/holding/benchmark rows
 *  only — the same numbers the sector popup displays. No magnitude caps: large
 *  genuine returns are kept as-is; only non-finite values become "N/A". */
export function buildSectorSnapshotData(
  sector: Sector, holdings: SectorHolding[], benchmarks: Benchmark[], period: Period,
): SectorSnapshotData {
  const seen = new Set<string>()
  const rated = holdings
    .map(h => ({ ticker: h.ticker, value: finite(getPeriodValue(h, period)) }))
    .filter((h): h is { ticker: string; value: number } => h.value !== null)
    .filter(h => { if (seen.has(h.ticker)) return false; seen.add(h.ticker); return true })
    .sort((a, b) => b.value - a.value || a.ticker.localeCompare(b.ticker))
  const up = rated.filter(h => h.value >= 0).length
  const spx = benchmarks.find(b => b.ticker === '^GSPC')
  const spxVal = spx ? finite(getPeriodValue(spx, period)) : null
  const value = finite(getPeriodValue(sector, period))
  const breadth = finite(getBreadth(sector, period))
  return {
    periodLabel: period,
    periodName: period === 'YTD' ? 'YTD' : PERIOD_LABELS[period],
    returns: SECTOR_PERIODS.map(p => ({ label: p, value: finite(getPeriodValue(sector, p)), selected: p === period })),
    value,
    rank: finite(rankFor(sector, period)),
    rankChange: finite(getRankChange(sector, period)),
    momentum: finite(getMomentumDelta(sector, period)),
    breadth: breadth !== null && breadth >= 0 && breadth <= 100 ? breadth : null,
    up,
    down: rated.length - up,
    alpha: value !== null && spxVal !== null ? finite(value - spxVal) : null,
    leaders:  rated.filter(h => h.value > 0).slice(0, 3),
    laggards: [...rated].reverse().filter(h => h.value < 0).slice(0, 3),
  }
}

const fmtPct = (v: number, base = 1) => fmtSigned(v, Math.abs(v) >= 100 ? 0 : base, '%')

function panel(ctx: Ctx, p: Palette, x: number, y: number, w: number, h: number, r = 24) {
  rr(ctx, x, y, w, h, r)
  ctx.fillStyle = p.panel; ctx.fill()
  ctx.lineWidth = 2; ctx.strokeStyle = p.panelBorder; ctx.stroke()
}

/** Top row shared by the sector and Market Pulse cards: accent tag on the left,
 *  logo on the right, vertically centred on the same line. */
export function drawCardHeader(ctx: Ctx, p: Palette, accent: string, label: string, pad = 72) {
  const y = 72, h = 62
  setFont(ctx, 26, 800)
  const tagW = 28 * 2 + Array.from(label).reduce((t, ch) => t + ctx.measureText(ch).width, 0) + 5 * (label.length - 1)
  rr(ctx, pad, y, tagW, h, 18)
  ctx.fillStyle = rgba(accent, 0.14); ctx.fill()
  ctx.lineWidth = 2; ctx.strokeStyle = rgba(accent, 0.38); ctx.stroke()
  ctx.fillStyle = accent
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  tracked(ctx, label, pad + 28, y + h / 2 + 1, 5)
  ctx.textBaseline = 'alphabetic'
  const logoW = 46
  drawEagle(ctx, SNAPSHOT_W - pad - logoW, y + (h - logoW * 19 / 24) / 2, logoW, p.text)
}

/** Bar with only its outer end rounded; the end on the zero line stays flat. */
function barPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, up: boolean) {
  const rad = Math.max(0, Math.min(r, w / 2, h))
  ctx.beginPath()
  if (up) {
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + rad); ctx.arcTo(x, y, x + rad, y, rad)
    ctx.lineTo(x + w - rad, y); ctx.arcTo(x + w, y, x + w, y + rad, rad); ctx.lineTo(x + w, y + h)
  } else {
    ctx.moveTo(x, y); ctx.lineTo(x, y + h - rad); ctx.arcTo(x, y + h, x + rad, y + h, rad)
    ctx.lineTo(x + w - rad, y + h); ctx.arcTo(x + w, y + h, x + w, y + h - rad, rad); ctx.lineTo(x + w, y)
  }
  ctx.closePath()
}

/** Returns-by-period bar chart. Layout is three fixed zones so labels can never
 *  collide: the plot (bars + their value labels), a hairline, and an axis strip
 *  that only holds the period labels. */
export function drawBars(
  ctx: Ctx, p: Palette, accent: string,
  items: SectorSnapshotInput['returns'], box: { x: number; y: number; w: number; h: number },
  exact = false,
) {
  panel(ctx, p, box.x, box.y, box.w, box.h, 28)

  const padX = 24
  const colW = (box.w - padX * 2) / items.length
  const axisH = 96                                 // period-label strip
  const labelRoom = 46                             // value label above / below a bar
  const plotTop = box.y + 30
  const plotBottom = box.y + box.h - axisH
  const py0 = plotTop + labelRoom
  const py1 = plotBottom - labelRoom

  // Normalize by the largest magnitude before computing the signed linear
  // domain, avoiding overflow without distorting ratios or capping returns.
  const magnitude = Math.max(1, ...items.map(i => Math.abs(i.value ?? 0)))
  const f = (v: number) => v / magnitude
  const vals = items.map(i => i.value).filter((v): v is number => v !== null).map(f)
  const hi = Math.max(0, ...vals)
  const lo = Math.min(0, ...vals)
  const span = hi - lo || 1
  const Y = (v: number) => py1 - ((f(v) - lo) / span) * (py1 - py0)
  const zero = Y(0)
  const x0 = box.x + padX, x1 = box.x + box.w - padX

  // Selected-period column
  items.forEach((it, i) => {
    if (!it.selected) return
    rr(ctx, x0 + colW * i + 6, box.y + 14, colW - 12, box.h - 28, 20)
    ctx.fillStyle = rgba(p.text, p.shadowGlow ? 0.055 : 0.045); ctx.fill()
  })

  // Hairline between plot and axis strip, then the zero line
  ctx.strokeStyle = p.line
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x0, plotBottom); ctx.lineTo(x1, plotBottom); ctx.stroke()
  ctx.strokeStyle = p.panelBorder
  ctx.beginPath(); ctx.moveTo(x0, zero); ctx.lineTo(x1, zero); ctx.stroke()

  items.forEach((it, i) => {
    const cx = x0 + colW * i + colW / 2
    const bw = Math.min(58, colW - 24)
    const sel = it.selected

    if (it.value === null) {
      ctx.fillStyle = p.faint
      setFont(ctx, 22, 700)
      ctx.textAlign = 'center'
      ctx.fillText('N/A', cx, zero - 16)
    } else {
      const up = it.value >= 0
      const c = up ? p.up : p.down
      const yv = Y(it.value)
      const hgt = Math.abs(yv - zero)
      const by = up ? zero - hgt : zero
      const g = ctx.createLinearGradient(0, up ? by : by + hgt, 0, up ? by + hgt : by)
      g.addColorStop(0, rgba(c, sel ? 1 : 0.72))
      g.addColorStop(1, rgba(c, sel ? 0.7 : 0.4))
      ctx.save()
      if (sel && p.shadowGlow) { ctx.shadowColor = rgba(c, 0.5); ctx.shadowBlur = 24 }
      barPath(ctx, cx - bw / 2, by, bw, hgt, 16, up)
      ctx.fillStyle = g
      ctx.fill()
      ctx.restore()

      ctx.fillStyle = sel ? c : p.muted
      setFont(ctx, 22, 800)
      ctx.textAlign = 'center'
      const txt = exact ? fmtSigned(it.value, Math.abs(it.value) >= 100 ? 1 : 2, '%') : fmtPct(it.value)
      const labelY = up ? by - 14 : by + hgt + 30
      setFont(ctx, fitSize(ctx, txt, colW - 8, 22, 10, 800), 800)
      ctx.fillText(txt, cx, labelY, colW - 8)
    }

    // Period label (axis strip) + selected marker
    ctx.fillStyle = sel ? p.text : p.faint
    setFont(ctx, 23, 800)
    const lw = Array.from(it.label).reduce((t, ch) => t + ctx.measureText(ch).width, 0) + 2 * (it.label.length - 1)
    tracked(ctx, it.label, cx - lw / 2, plotBottom + 52, 2)
    if (sel) {
      rr(ctx, cx - 20, plotBottom + 68, 40, 5, 3)
      ctx.fillStyle = accent; ctx.fill()
    }
  })
  ctx.textAlign = 'left'
}

function drawMovers(
  ctx: Ctx, p: Palette, title: string, rows: { ticker: string; value: number }[],
  x: number, y: number, w: number, h: number, tone: string,
) {
  panel(ctx, p, x, y, w, h, 24)
  ctx.fillStyle = p.muted
  setFont(ctx, 19, 800)
  ctx.textAlign = 'left'
  tracked(ctx, title, x + 24, y + 38, 2)
  if (!rows.length) {
    ctx.fillStyle = p.faint
    setFont(ctx, 24, 600)
    ctx.fillText('None', x + 24, y + 76)
    return
  }
  rows.slice(0, 3).forEach((r, i) => {
    const ly = y + 76 + i * 34
    ctx.fillStyle = p.text
    setFont(ctx, 26, 800, true)
    ctx.textAlign = 'left'
    ctx.fillText(ellipsize(ctx, r.ticker, w - 190), x + 24, ly)
    ctx.fillStyle = r.value >= 0 ? p.up : p.down
    setFont(ctx, 26, 800)
    ctx.textAlign = 'right'
    ctx.fillText(fmtPct(r.value), x + w - 24, ly)
  })
  ctx.textAlign = 'left'
  // tone dot
  ctx.beginPath(); ctx.arc(x + w - 30, y + 30, 7, 0, Math.PI * 2); ctx.fillStyle = tone; ctx.fill()
}

export function renderSectorSnapshot(input: SectorSnapshotInput): Promise<Blob> {
  const p = input.theme === 'dark' ? DARK : LIGHT
  const canvas = document.createElement('canvas')
  canvas.width = SNAPSHOT_W
  canvas.height = SNAPSHOT_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('Canvas unavailable'))

  const PAD = 72
  const CW = SNAPSHOT_W - PAD * 2
  const v = input.value
  const dir = v === null ? 'flat' : v > 0 ? 'up' : v < 0 ? 'down' : 'flat'
  const accent = dir === 'up' ? p.up : dir === 'down' ? p.down : p.flat

  drawBackground(ctx, p, accent)
  ctx.textBaseline = 'alphabetic'
  drawCardHeader(ctx, p, accent, 'SECTOR')

  // Sector name
  const ns = fitSize(ctx, input.name, CW, 66, 34, 800)
  setFont(ctx, ns, 800)
  ctx.fillStyle = p.text
  ctx.fillText(ellipsize(ctx, input.name, CW), PAD, 214)

  // Headline return
  const headline = v === null ? 'N/A' : fmtSigned(v, 2, '%')
  const hs = fitSize(ctx, headline, CW, 112, 64, 800)
  setFont(ctx, hs, 800)
  ctx.fillStyle = accent
  const hy = 244 + Math.round(hs * 0.74)
  ctx.fillText(headline, PAD, hy)

  setFont(ctx, 28, 600)
  ctx.fillStyle = p.muted
  ctx.fillText(`${input.periodName} average return`, PAD, hy + 48)

  // Returns bar chart
  drawBars(ctx, p, accent, input.returns, { x: PAD, y: 420, w: CW, h: 496 })

  // Stat tiles: breadth + alpha
  const tileY = 944, tileH = 108, gap = 16
  const tw = (CW - gap) / 2

  panel(ctx, p, PAD, tileY, tw, tileH, 22)
  ctx.fillStyle = p.muted; setFont(ctx, 19, 800); tracked(ctx, 'BREADTH', PAD + 24, tileY + 34, 2)
  if (input.breadth !== null) {
    ctx.fillStyle = p.text; setFont(ctx, 30, 800); ctx.textAlign = 'right'
    ctx.fillText(`${Math.round(input.breadth)}%`, PAD + tw - 24, tileY + 38)
    ctx.textAlign = 'left'
    const bx = PAD + 24, bw = tw - 48, by = tileY + 56
    rr(ctx, bx, by, bw, 14, 7); ctx.fillStyle = rgba(p.down, 0.35); ctx.fill()
    const upW = bw * input.breadth / 100
    if (upW > 0) { rr(ctx, bx, by, upW, 14, 7); ctx.fillStyle = p.up; ctx.fill() }
    ctx.fillStyle = p.faint; setFont(ctx, 20, 700)
    ctx.fillText(`${input.up} up · ${input.down} down`, bx, tileY + 96)
  } else {
    ctx.fillStyle = p.faint; setFont(ctx, 26, 700); ctx.fillText('N/A', PAD + 24, tileY + 76)
  }

  const ax = PAD + tw + gap
  panel(ctx, p, ax, tileY, tw, tileH, 22)
  ctx.fillStyle = p.muted; setFont(ctx, 19, 800); tracked(ctx, `VS S&P 500 · ${input.periodLabel}`, ax + 24, tileY + 34, 2)
  if (input.alpha !== null) {
    const a = input.alpha
    ctx.fillStyle = a >= 0 ? p.up : p.down
    setFont(ctx, 44, 800)
    ctx.fillText(fmtSigned(a, 1, 'pp'), ax + 24, tileY + 88)
  } else {
    ctx.fillStyle = p.faint; setFont(ctx, 26, 700); ctx.fillText('N/A', ax + 24, tileY + 76)
  }

  // Leaders / laggards
  const mw = (CW - gap) / 2
  drawMovers(ctx, p, 'LEADERS', input.leaders, PAD, 1076, mw, 156, p.up)
  drawMovers(ctx, p, 'LAGGARDS', input.laggards, PAD + mw + gap, 1076, mw, 156, p.down)

  // Footer
  ctx.fillStyle = p.line
  ctx.fillRect(PAD, 1262, CW, 2)
  ctx.fillStyle = p.faint
  setFont(ctx, 19, 500)
  ctx.textAlign = 'left'
  ctx.fillText(ellipsize(ctx, formatEasternStamp(input.asOf) ?? 'Data timestamp unavailable', 500), PAD, 1308)
  ctx.textAlign = 'right'
  ctx.fillText('Delayed data · Not investment advice', SNAPSHOT_W - PAD, 1308)
  ctx.textAlign = 'left'

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create image'))), 'image/png')
  })
}
