// ─────────────────────────────────────────────────────────────────────────────
//  Share snapshot renderer — draws a 1080×1350 (4:5) premium price card on a
//  <canvas>. No dependencies, no network: everything it needs is passed in, so
//  the image is generated entirely on the user's device.
// ─────────────────────────────────────────────────────────────────────────────

import { RANGE_LABEL, computeChange } from './history'
import type { HistoryPayload, HistoryRange } from './history'

export type SnapshotTheme = 'dark' | 'light'

export interface SnapshotInput {
  ticker:    string
  company:   string
  sector:    string
  range:     HistoryRange
  /** Price shown if history is unavailable (e.g. last daily sync). */
  fallbackPrice: number | null
  /** null → "chart unavailable" state, performance tiles still render. */
  history:   HistoryPayload | null
  perf:      { label: string; value: number | null }[]
  theme:     SnapshotTheme
  siteLabel: string
  date:      Date
}

export const SNAPSHOT_W = 1080
export const SNAPSHOT_H = 1350

const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

export interface Palette {
  bgTop: string; bgBottom: string
  text: string; muted: string; faint: string
  line: string; panel: string; panelBorder: string
  up: string; down: string; flat: string
  glowAlpha: number; shadowGlow: boolean
}

export const DARK: Palette = {
  bgTop: '#0e131d', bgBottom: '#07090e',
  text: '#f1f5f9', muted: '#8391a7', faint: '#566377',
  line: 'rgba(255,255,255,0.07)', panel: 'rgba(255,255,255,0.035)', panelBorder: 'rgba(255,255,255,0.09)',
  up: '#34d399', down: '#fb7185', flat: '#94a3b8',
  glowAlpha: 0.2, shadowGlow: true,
}
export const LIGHT: Palette = {
  bgTop: '#ffffff', bgBottom: '#eef1f6',
  text: '#0f172a', muted: '#64748b', faint: '#94a3b8',
  line: 'rgba(15,23,42,0.08)', panel: 'rgba(15,23,42,0.03)', panelBorder: 'rgba(15,23,42,0.09)',
  up: '#059669', down: '#e11d48', flat: '#64748b',
  glowAlpha: 0.12, shadowGlow: false,
}

export type Ctx = CanvasRenderingContext2D

export function rgba(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y,     x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x,     y + h, rad)
  ctx.arcTo(x,     y + h, x,     y,     rad)
  ctx.arcTo(x,     y,     x + w, y,     rad)
  ctx.closePath()
}

export const setFont = (ctx: Ctx, size: number, weight: number, mono = false) => {
  ctx.font = `${weight} ${size}px ${mono ? MONO : SANS}`
}

export function ellipsize(ctx: Ctx, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

/** Largest size ≤ start (down to min) at which text fits maxW. */
export function fitSize(ctx: Ctx, text: string, maxW: number, start: number, min: number, weight: number, mono = false): number {
  let size = start
  setFont(ctx, size, weight, mono)
  while (size > min && ctx.measureText(text).width > maxW) {
    size -= 2
    setFont(ctx, size, weight, mono)
  }
  return size
}

/** Letter-spaced text (ctx.letterSpacing is not available everywhere). */
export function tracked(ctx: Ctx, text: string, x: number, y: number, spacing: number, align: 'left' | 'right' = 'left') {
  const widths = Array.from(text).map(ch => ctx.measureText(ch).width)
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (widths.length - 1)
  let cx = align === 'right' ? x - total : x
  ctx.textAlign = 'left'
  Array.from(text).forEach((ch, i) => {
    ctx.fillText(ch, cx, y)
    cx += widths[i] + spacing
  })
}

export function drawEagle(ctx: Ctx, x: number, y: number, width: number, color: string) {
  // Same geometry as EagleIcon (viewBox 0 0.85 24 19).
  const s = width / 24
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)
  ctx.translate(0, -0.85)
  ctx.fillStyle = color
  ctx.fill(new Path2D('M11.2 9.8 L1 2.5 L2.3 9 L6 11.8 L11.2 11.8 Z'))
  ctx.fill(new Path2D('M12.8 9.8 L23 2.5 L21.7 9 L18 11.8 L12.8 11.8 Z'))
  ctx.fill(new Path2D('M10.5 11.3 L9 18.5 L12 16.3 L15 18.5 L13.5 11.3 Z'))
  ctx.beginPath()
  ctx.arc(12, 5.3, 3.1, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

export function fmtSigned(v: number, digits: number, suffix = ''): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}${suffix}`
}

/** Card price: two decimals from $1 up (the app's formatPrice shows $3.720), four below $1. */
function fmtCardPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '—'
  const digits = price >= 1 ? 2 : 4
  return `$${price.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

/** Dollar change at the asset's own price precision ($41.72 → +$0.72, not +$0.7215). */
function fmtMoneyChange(v: number, price: number): string {
  const a = Math.abs(v)
  const digits = price >= 1 ? 2 : 4
  return `$${a.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

/** Every share card shows time in US Eastern, whatever the viewer's or the
 *  exchange's zone (reads "EST" in winter and "EDT" in summer). */
export const SHARE_TIME_ZONE = 'America/New_York'

export function formatEasternDate(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: SHARE_TIME_ZONE, month: 'short', day: 'numeric', year: 'numeric' }).format(d)
}

/** "Dec 7, 2026 at 10:18 PM EST", or null when there is no valid timestamp. */
export function formatEasternStamp(d: Date | null | undefined): string | null {
  if (!d || !Number.isFinite(d.getTime())) return null
  return `${formatEasternDate(d)} at ${new Intl.DateTimeFormat('en-US', {
    timeZone: SHARE_TIME_ZONE, hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(d)}`
}

function fmtDate(ts: number, range: HistoryRange, long = false): string {
  const opts: Intl.DateTimeFormatOptions = { timeZone: SHARE_TIME_ZONE }
  const d = new Date(ts * 1000)
  try {
    if (range === '1D')
      return new Intl.DateTimeFormat('en-US', { ...opts, hour: 'numeric', minute: '2-digit' }).format(d)
    if (range === '5Y')
      return new Intl.DateTimeFormat('en-US', { ...opts, month: 'short', year: 'numeric' }).format(d)
    if (range === '1W')
      return new Intl.DateTimeFormat('en-US', { ...opts, weekday: 'short', month: 'short', day: 'numeric' }).format(d)
    return new Intl.DateTimeFormat('en-US', { ...opts, month: 'short', day: 'numeric', ...(long ? { year: 'numeric' } : {}) }).format(d)
  } catch {
    return d.toISOString().slice(0, 10)
  }
}

export function drawBackground(ctx: Ctx, p: Palette, accent: string) {
  const g = ctx.createLinearGradient(0, 0, 0, SNAPSHOT_H)
  g.addColorStop(0, p.bgTop)
  g.addColorStop(1, p.bgBottom)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, SNAPSHOT_W, SNAPSHOT_H)

  const glow = ctx.createRadialGradient(SNAPSHOT_W * 0.88, -40, 0, SNAPSHOT_W * 0.88, -40, 760)
  glow.addColorStop(0, rgba(accent, p.glowAlpha))
  glow.addColorStop(1, rgba(accent, 0))
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, SNAPSHOT_W, SNAPSHOT_H)

  const glow2 = ctx.createRadialGradient(0, SNAPSHOT_H, 0, 0, SNAPSHOT_H, 620)
  glow2.addColorStop(0, rgba(accent, p.glowAlpha * 0.45))
  glow2.addColorStop(1, rgba(accent, 0))
  ctx.fillStyle = glow2
  ctx.fillRect(0, 0, SNAPSHOT_W, SNAPSHOT_H)
}

function drawChart(
  ctx: Ctx, p: Palette, accent: string, h: HistoryPayload | null,
  baseline: number | null, box: { x: number; y: number; w: number; h: number },
) {
  // Panel
  rr(ctx, box.x, box.y, box.w, box.h, 28)
  ctx.fillStyle = p.panel
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = p.panelBorder
  ctx.stroke()

  if (!h || h.points.length < 2) {
    ctx.fillStyle = p.faint
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    setFont(ctx, 30, 600)
    ctx.fillText('Price chart unavailable', box.x + box.w / 2, box.y + box.h / 2)
    ctx.textBaseline = 'alphabetic'
    return
  }

  const padX = 36
  const px0 = box.x + padX
  const px1 = box.x + box.w - padX
  const axisH = 72                       // date strip inside the panel
  const plotBottom = box.y + box.h - axisH
  const py0 = box.y + 24 + 56            // room for the high label
  const py1 = plotBottom - 56            // room for the low label

  const pts = h.points
  const t0 = pts[0][0]
  const t1 = pts[pts.length - 1][0]
  let lo = Infinity, hi = -Infinity, loI = 0, hiI = 0
  pts.forEach(([, c], i) => {
    if (c < lo) { lo = c; loI = i }
    if (c > hi) { hi = c; hiI = i }
  })
  const dLo = baseline !== null ? Math.min(lo, baseline) : lo
  const dHi = baseline !== null ? Math.max(hi, baseline) : hi
  const span = dHi - dLo || dHi * 0.01 || 1

  const X = (t: number) => px0 + ((t - t0) / (t1 - t0 || 1)) * (px1 - px0)
  const Y = (v: number) => py1 - ((v - dLo) / span) * (py1 - py0)

  // Gridlines
  ctx.save()
  ctx.strokeStyle = p.line
  ctx.lineWidth = 2
  ctx.setLineDash([3, 12])
  ctx.lineCap = 'round'
  for (let i = 0; i <= 3; i++) {
    const gy = py0 + ((py1 - py0) * i) / 3
    ctx.beginPath(); ctx.moveTo(px0, gy); ctx.lineTo(px1, gy); ctx.stroke()
  }
  ctx.restore()

  // Baseline (start / previous close) reference
  if (baseline !== null) {
    ctx.save()
    ctx.strokeStyle = rgba(accent, 0.45)
    ctx.lineWidth = 2
    ctx.setLineDash([10, 10])
    const by = Y(baseline)
    ctx.beginPath(); ctx.moveTo(px0, by); ctx.lineTo(px1, by); ctx.stroke()
    ctx.restore()
  }

  // Area
  const area = ctx.createLinearGradient(0, py0, 0, py1 + 10)
  area.addColorStop(0, rgba(accent, p.shadowGlow ? 0.30 : 0.22))
  area.addColorStop(1, rgba(accent, 0))
  ctx.beginPath()
  ctx.moveTo(X(pts[0][0]), py1 + 10)
  pts.forEach(([t, c]) => ctx.lineTo(X(t), Y(c)))
  ctx.lineTo(X(t1), py1 + 10)
  ctx.closePath()
  ctx.fillStyle = area
  ctx.fill()

  // Line (with soft glow on dark)
  ctx.save()
  ctx.beginPath()
  pts.forEach(([t, c], i) => (i === 0 ? ctx.moveTo(X(t), Y(c)) : ctx.lineTo(X(t), Y(c))))
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = 6
  ctx.strokeStyle = accent
  if (p.shadowGlow) { ctx.shadowColor = rgba(accent, 0.6); ctx.shadowBlur = 26 }
  ctx.stroke()
  ctx.restore()

  // High / low labels
  const label = (idx: number, text: string, above: boolean) => {
    const x = X(pts[idx][0])
    const y = Y(pts[idx][1])
    ctx.save()
    ctx.fillStyle = p.muted
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill()
    setFont(ctx, 24, 700)
    const w = ctx.measureText(text).width
    const lx = Math.max(box.x + 20, Math.min(box.x + box.w - 20 - w, x - w / 2))
    ctx.fillStyle = p.muted
    ctx.textAlign = 'left'
    ctx.fillText(text, lx, above ? y - 22 : y + 40)
    ctx.restore()
  }
  if (hiI !== pts.length - 1 || pts.length < 3) label(hiI, `High ${fmtCardPrice(hi)}`, true)
  if (loI !== pts.length - 1 && loI !== hiI) label(loI, `Low ${fmtCardPrice(lo)}`, false)

  // End marker
  const ex = X(t1)
  const ey = Y(pts[pts.length - 1][1])
  ctx.beginPath(); ctx.arc(ex, ey, 22, 0, Math.PI * 2); ctx.fillStyle = rgba(accent, 0.22); ctx.fill()
  ctx.beginPath(); ctx.arc(ex, ey, 11, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill()
  ctx.lineWidth = 4; ctx.strokeStyle = p.bgBottom; ctx.stroke()

  // X-axis dates in their own strip inside the panel, under a hairline
  ctx.strokeStyle = p.line
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(px0, plotBottom); ctx.lineTo(px1, plotBottom); ctx.stroke()
  ctx.fillStyle = p.faint
  setFont(ctx, 24, 600)
  const ay = box.y + box.h - 26
  ctx.textAlign = 'left';   ctx.fillText(fmtDate(t0, h.range, true), px0, ay)
  ctx.textAlign = 'center'; ctx.fillText(fmtDate(pts[Math.floor(pts.length / 2)][0], h.range), box.x + box.w / 2, ay)
  ctx.textAlign = 'right';  ctx.fillText(fmtDate(t1, h.range, true), px1, ay)
  ctx.textAlign = 'left'
}

export async function renderSnapshot(input: SnapshotInput): Promise<Blob> {
  const p = input.theme === 'dark' ? DARK : LIGHT
  const canvas = document.createElement('canvas')
  canvas.width = SNAPSHOT_W
  canvas.height = SNAPSHOT_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('Canvas unavailable'))

  const PAD = 72
  const CW = SNAPSHOT_W - PAD * 2
  const change = input.history ? computeChange(input.history) : null
  const candidatePrice = input.history?.price ?? input.fallbackPrice
  const price = typeof candidatePrice === 'number' && Number.isFinite(candidatePrice) && candidatePrice > 0 ? candidatePrice : null
  const dir = change ? (change.pct > 0 ? 'up' : change.pct < 0 ? 'down' : 'flat') : 'flat'
  const accent = dir === 'up' ? p.up : dir === 'down' ? p.down : p.flat

  drawBackground(ctx, p, accent)
  ctx.textBaseline = 'alphabetic'

  // ── Header: ticker pill + sector on the left, logo on the right ──────────
  setFont(ctx, 32, 800, true)
  const tickerText = ellipsize(ctx, input.ticker, CW / 2 - 52)
  const tw = ctx.measureText(tickerText).width
  const pillW = tw + 52
  rr(ctx, PAD, 72, pillW, 62, 18)
  ctx.fillStyle = rgba(accent, 0.14); ctx.fill()
  ctx.lineWidth = 2; ctx.strokeStyle = rgba(accent, 0.38); ctx.stroke()
  ctx.fillStyle = accent
  ctx.textBaseline = 'middle'
  ctx.fillText(tickerText, PAD + 26, 104)
  setFont(ctx, 28, 600)
  ctx.fillStyle = p.muted
  ctx.fillText(ellipsize(ctx, input.sector, CW - pillW - 24 - 46 - 24), PAD + pillW + 24, 104)
  ctx.textBaseline = 'alphabetic'
  drawEagle(ctx, SNAPSHOT_W - PAD - 46, 72 + (62 - 46 * 19 / 24) / 2, 46, p.text)

  // ── Company: secondary — smaller, lighter weight, softened colour ─────────
  const cs = fitSize(ctx, input.company, CW, 44, 28, 600)
  setFont(ctx, cs, 600)
  ctx.fillStyle = rgba(p.text, 0.74)
  ctx.fillText(ellipsize(ctx, input.company, CW), PAD, 204)

  // ── Price: the hero — large and heavy, with a quieter currency sign ──────
  const priceText = fmtCardPrice(price)
  const numText = priceText.startsWith('$') ? priceText.slice(1) : priceText
  const hasSign = numText !== priceText
  let ps = 132
  const signScale = 0.5
  const measureHero = (size: number) => {
    setFont(ctx, size, 800)
    const nw = ctx.measureText(numText).width
    setFont(ctx, size * signScale, 700)
    return nw + (hasSign ? ctx.measureText('$').width + size * 0.03 : 0)
  }
  while (ps > 2 && measureHero(ps) > CW) ps -= 2
  const priceY = 232 + Math.round(ps * 0.74)
  let nx = PAD
  if (hasSign) {
    setFont(ctx, ps * signScale, 700)
    ctx.fillStyle = p.muted
    // Sit the sign at the cap-height of the figures.
    ctx.fillText('$', PAD, priceY - ps * 0.74 + ps * signScale * 0.82)
    nx += ctx.measureText('$').width + ps * 0.03
  }
  setFont(ctx, ps, 800)
  ctx.fillStyle = p.text
  ctx.fillText(numText, nx, priceY)

  // ── Change row ───────────────────────────────────────────────────────────
  const rowY = priceY + 36
  if (change) {
    const pctText = fmtSigned(change.pct, Math.abs(change.pct) >= 100 ? 1 : 2, '%')
    setFont(ctx, 36, 800)
    const pw = ctx.measureText(pctText).width
    const chipW = 30 + 34 + pw + 30
    rr(ctx, PAD, rowY, chipW, 72, 22)
    ctx.fillStyle = rgba(accent, 0.15); ctx.fill()
    // triangle
    const tx = PAD + 30, ty = rowY + 36
    ctx.beginPath()
    if (dir === 'down') { ctx.moveTo(tx, ty - 9); ctx.lineTo(tx + 24, ty - 9); ctx.lineTo(tx + 12, ty + 10) }
    else if (dir === 'up') { ctx.moveTo(tx, ty + 9); ctx.lineTo(tx + 24, ty + 9); ctx.lineTo(tx + 12, ty - 10) }
    else { ctx.rect(tx, ty - 3, 24, 6) }
    ctx.closePath(); ctx.fillStyle = accent; ctx.fill()
    ctx.fillStyle = accent
    ctx.textBaseline = 'middle'
    ctx.fillText(pctText, PAD + 30 + 34, rowY + 37)

    setFont(ctx, 30, 600)
    ctx.fillStyle = p.muted
    const absText = `${change.abs < 0 ? '−' : change.abs > 0 ? '+' : ''}${fmtMoneyChange(change.abs, price ?? change.last)}`
    ctx.fillText(ellipsize(ctx, `${absText}  ·  ${RANGE_LABEL[input.range]}`, CW - chipW - 24), PAD + chipW + 24, rowY + 37)
    ctx.textBaseline = 'alphabetic'
  } else {
    setFont(ctx, 30, 600)
    ctx.fillStyle = p.muted
    ctx.textBaseline = 'middle'
    ctx.fillText(`${RANGE_LABEL[input.range]} · change unavailable`, PAD, rowY + 36)
    ctx.textBaseline = 'alphabetic'
  }

  // ── Chart ────────────────────────────────────────────────────────────────
  drawChart(ctx, p, accent, input.history, change ? change.baseline : null, { x: PAD, y: 476, w: CW, h: 620 })

  // Preserve the provider bar timestamp for the understated footer.
  const stamp = input.history?.points.length ? new Date(input.history.points[input.history.points.length - 1][0] * 1000) : null
  const asOf = formatEasternStamp(stamp)

  // ── Performance tiles ────────────────────────────────────────────────────
  const n = input.perf.length || 1
  const gap = 12
  const tileW = (CW - gap * (n - 1)) / n
  const tileY = 1130
  input.perf.forEach((t, i) => {
    const x = PAD + i * (tileW + gap)
    const v = typeof t.value === 'number' && Number.isFinite(t.value) ? t.value : null
    const c = v === null ? p.faint : v > 0 ? p.up : v < 0 ? p.down : p.flat
    rr(ctx, x, tileY, tileW, 104, 20)
    ctx.fillStyle = v === null ? p.panel : rgba(c, p.shadowGlow ? 0.10 : 0.09); ctx.fill()
    ctx.lineWidth = 2; ctx.strokeStyle = v === null ? p.panelBorder : rgba(c, 0.28); ctx.stroke()
    ctx.fillStyle = p.muted
    setFont(ctx, 19, 800)
    tracked(ctx, t.label, x + 16, tileY + 36, 2)
    const txt = v === null ? 'N/A' : fmtSigned(v, Math.abs(v) >= 100 ? 0 : 1, '%')
    const vs = fitSize(ctx, txt, tileW - 24, 28, 17, 800)
    setFont(ctx, vs, 800)
    ctx.fillStyle = c
    ctx.textAlign = 'left'
    ctx.fillText(txt, x + 16, tileY + 80)
  })

  // ── Footer ───────────────────────────────────────────────────────────────
  ctx.fillStyle = p.line
  ctx.fillRect(PAD, 1262, CW, 2)
  ctx.fillStyle = p.faint
  setFont(ctx, 19, 500)
  ctx.textAlign = 'left'
  ctx.fillText(ellipsize(ctx, asOf ?? 'Timestamp unavailable', 450), PAD, 1308)
  ctx.fillStyle = p.faint
  setFont(ctx, 19, 500)
  ctx.textAlign = 'right'
  ctx.fillText('Delayed data · Not investment advice', SNAPSHOT_W - PAD, 1308)
  ctx.textAlign = 'left'

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create image'))), 'image/png')
  })
}
