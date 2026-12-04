// ─────────────────────────────────────────────────────────────────────────────
//  Sector share snapshot — 1080×1350 card: headline return, rank, momentum,
//  returns-by-period bar chart, breadth, alpha vs S&P 500, leaders/laggards.
//  Reuses the drawing helpers and palettes of the asset snapshot.
// ─────────────────────────────────────────────────────────────────────────────

import {
  SNAPSHOT_W, SNAPSHOT_H, DARK, LIGHT,
  rgba, rr, setFont, ellipsize, fitSize, tracked, drawEagle, fmtSigned, drawBackground,
} from './shareSnapshot'
import type { Ctx, Palette, SnapshotTheme } from './shareSnapshot'
import { PERIOD_LABELS, getBreadth, getMomentumDelta, getPeriodValue, getRankChange } from './types'
import type { Benchmark, Period, Sector, SectorHolding } from './types'

export interface SectorSnapshotInput {
  name:       string
  assetCount: number | null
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

export function drawBars(
  ctx: Ctx, p: Palette, accent: string,
  items: SectorSnapshotInput['returns'], box: { x: number; y: number; w: number; h: number },
  exact = false,
) {
  panel(ctx, p, box.x, box.y, box.w, box.h, 28)

  const padX = 28
  const colW = (box.w - padX * 2) / items.length
  const py0 = box.y + 84
  const py1 = box.y + box.h - 86
  // Square-root scale: a 5Y return of several hundred percent would otherwise
  // flatten every shorter period. Labels always carry the true values.
  const f = (v: number) => Math.sign(v) * Math.sqrt(Math.abs(v))
  const vals = items.map(i => i.value).filter((v): v is number => v !== null).map(f)
  const hi = Math.max(0, ...vals)
  const lo = Math.min(0, ...vals)
  const span = hi - lo || 1
  const Y = (v: number) => py1 - ((f(v) - lo) / span) * (py1 - py0)
  const zero = Y(0)

  ctx.textAlign = 'left'
  ctx.fillStyle = p.muted
  setFont(ctx, 19, 800)
  tracked(ctx, 'RETURN BY PERIOD', box.x + 28, box.y + 40, 2)
  ctx.fillStyle = p.faint
  setFont(ctx, 18, 600)
  ctx.textAlign = 'right'
  ctx.fillText('bar height scaled', box.x + box.w - 28, box.y + 40)
  ctx.textAlign = 'left'

  // zero line
  ctx.strokeStyle = p.line
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(box.x + padX, zero); ctx.lineTo(box.x + box.w - padX, zero); ctx.stroke()

  items.forEach((it, i) => {
    const cx = box.x + padX + colW * i + colW / 2
    const bw = Math.min(54, colW - 22)
    const sel = it.selected
    const alpha = sel ? 1 : 0.5

    if (it.value === null) {
      ctx.fillStyle = p.faint
      setFont(ctx, 22, 700)
      ctx.textAlign = 'center'
      ctx.fillText('N/A', cx, zero - 12)
    } else {
      const up = it.value >= 0
      const c = up ? p.up : p.down
      const yv = Y(it.value)
      const top = Math.min(yv, zero)
      const hgt = Math.max(5, Math.abs(yv - zero))
      ctx.save()
      if (sel && p.shadowGlow) { ctx.shadowColor = rgba(c, 0.55); ctx.shadowBlur = 22 }
      rr(ctx, cx - bw / 2, up ? top : zero, bw, hgt, 10)
      ctx.fillStyle = rgba(c, alpha)
      ctx.fill()
      ctx.restore()

      ctx.fillStyle = sel ? c : p.muted
      setFont(ctx, 22, 800)
      ctx.textAlign = 'center'
      const txt = exact ? fmtSigned(it.value, 2, '%') : fmtPct(it.value)
      const labelY = up ? top - 14 : zero + hgt + 30
      if (exact) ctx.fillText(txt, cx, labelY, colW - 8)
      else ctx.fillText(txt, cx, labelY)
    }

    // period label
    ctx.fillStyle = sel ? p.text : p.faint
    setFont(ctx, 22, 800)
    ctx.textAlign = 'center'
    const lw = Array.from(it.label).reduce((t, ch) => t + ctx.measureText(ch).width, 0) + 2 * (it.label.length - 1)
    tracked(ctx, it.label, cx - lw / 2, box.y + box.h - 26, 2)
    if (sel) {
      rr(ctx, cx - 20, box.y + box.h - 14, 40, 5, 3)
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

  // Brand bar
  drawEagle(ctx, PAD, 78, 46, p.text)
  ctx.textAlign = 'left'

  // "SECTOR" pill + asset count
  setFont(ctx, 26, 800)
  const tagW = 28 * 2 + ctx.measureText('SECTOR').width + 5 * 5
  rr(ctx, PAD, 178, tagW, 62, 18)
  ctx.fillStyle = rgba(accent, 0.14); ctx.fill()
  ctx.lineWidth = 2; ctx.strokeStyle = rgba(accent, 0.38); ctx.stroke()
  ctx.fillStyle = accent
  ctx.textBaseline = 'middle'
  tracked(ctx, 'SECTOR', PAD + 28, 210, 5)
  if (input.assetCount) {
    setFont(ctx, 28, 600)
    ctx.fillStyle = p.muted
    ctx.fillText(`${input.assetCount} assets · equal-weighted`, PAD + tagW + 24, 210)
  }
  ctx.textBaseline = 'alphabetic'

  // Sector name
  const ns = fitSize(ctx, input.name, CW, 66, 34, 800)
  setFont(ctx, ns, 800)
  ctx.fillStyle = p.text
  ctx.fillText(ellipsize(ctx, input.name, CW), PAD, 332)

  // Headline return
  const headline = v === null ? '—' : fmtSigned(v, 2, '%')
  const hs = fitSize(ctx, headline, CW, 136, 72, 800)
  setFont(ctx, hs, 800)
  ctx.fillStyle = accent
  const hy = 332 + 40 + hs * 0.86
  ctx.fillText(headline, PAD, hy)

  // Chips: period / rank / momentum
  const rowY = hy + 36
  let cx = PAD
  const chip = (text: string, color: string, filled: boolean) => {
    setFont(ctx, 28, 800)
    const w = ctx.measureText(text).width + 44
    rr(ctx, cx, rowY, w, 64, 20)
    ctx.fillStyle = filled ? rgba(color, 0.15) : p.panel; ctx.fill()
    ctx.lineWidth = 2; ctx.strokeStyle = filled ? rgba(color, 0.35) : p.panelBorder; ctx.stroke()
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    ctx.fillText(text, cx + 22, rowY + 33)
    ctx.textBaseline = 'alphabetic'
    cx += w + 14
  }
  chip(`${input.periodName} avg`, p.muted, false)
  if (input.rank !== null) {
    const rc = input.rankChange
    const arrow = rc ? (rc > 0 ? `  ▲${rc}` : `  ▼${Math.abs(rc)}`) : ''
    chip(`Rank #${input.rank}${arrow}`, rc && rc > 0 ? p.up : rc && rc < 0 ? p.down : p.text, !!rc)
  }
  if (input.momentum !== null && cx < SNAPSHOT_W - PAD - 200) {
    const m = input.momentum
    chip(`Mom ${m > 0 ? '↑' : m < 0 ? '↓' : ''} ${fmtSigned(m, 1, 'pp')}`, m > 0 ? p.up : m < 0 ? p.down : p.flat, true)
  }

  // Returns bar chart
  drawBars(ctx, p, accent, input.returns, { x: PAD, y: 616, w: CW, h: 320 })

  // Stat tiles: breadth + alpha
  const tileY = 956, tileH = 108, gap = 16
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
  drawMovers(ctx, p, 'LEADERS', input.leaders, PAD, 1082, mw, 156, p.up)
  drawMovers(ctx, p, 'LAGGARDS', input.laggards, PAD + mw + gap, 1082, mw, 156, p.down)

  // Footer
  ctx.fillStyle = p.line
  ctx.fillRect(PAD, 1262, CW, 2)
  const asOfText = input.asOf && Number.isFinite(input.asOf.getTime())
    ? `${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(input.asOf)} at ${
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(input.asOf)}`
    : 'Data timestamp unavailable'
  ctx.fillStyle = p.faint
  setFont(ctx, 19, 500)
  ctx.textAlign = 'left'
  ctx.fillText(ellipsize(ctx, asOfText, 500), PAD, 1308)
  ctx.textAlign = 'right'
  ctx.fillText('Delayed data · Not investment advice', SNAPSHOT_W - PAD, 1308)
  ctx.textAlign = 'left'

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create image'))), 'image/png')
  })
}
