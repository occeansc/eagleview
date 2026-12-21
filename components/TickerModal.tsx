'use client'

import { APP_VERSION } from '@/lib/version'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import dynamic                          from 'next/dynamic'
import { useModalScrollLock, useDialogFocus } from '@/lib/modalScroll'
import { useHorizontalSwipe } from '@/lib/swipe'
import { createPortal }                  from 'react-dom'
import type { SectorHolding }            from '@/lib/types'
import { formatPrice, impliedChange, formatDollarChange } from '@/lib/types'
import { BookmarkIcon, CloseIcon, ShareIcon, ChevronLeftIcon, ChevronRightIcon } from './Icons'
import TickerKeyStats                    from './TickerKeyStats'
import { useTheme }                      from './ThemeProvider'
import { useWatchlist }                  from '@/lib/watchlist'
import type { TickerInfo }               from '@/app/api/ticker-info/[symbol]/route'

// Loaded on demand — the share sheet (and its canvas renderer) only downloads
// the first time someone taps Share.
const ShareSheet = dynamic(() => import('./ShareSheet'), { ssr: false })

/** Optional: lets the modal step through a list (e.g. the assets of a sector). */
export interface TickerPager {
  index:   number          // 0-based position in the list
  total:   number
  onPrev?: () => void      // absent on the first item
  onNext?: () => void      // absent on the last item
}

interface Props {
  holding:    SectorHolding
  sectorName: string
  onClose:    () => void
  pager?:     TickerPager
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

/* ── Layer 3: client-side module-level cache ────────────────────────────────
   Lives for the JS module lifetime (browser session). Shared across every
   modal open — opening NVDA from HoldingsModal then from the Screener reuses
   the same cached object with zero additional requests. GC'd automatically
   when the user navigates away. No TTL logic needed at this layer.          */
const clientCache = new Map<string, TickerInfo>()
// Same schema-version fix as the server-side warm cache — this Map has no
// expiration for the lifetime of the browser session, so a ticker viewed
// before this change would otherwise stay permanently stuck with an old,
// incomplete cached shape no matter what the server now returns.
const CLIENT_CACHE_VERSION = 'v5'

/* ── Tile palette — consistent with HeatmapClient ──────────────────────── */
type Pal = { bg: string; text: string; muted: string }
function pal(pct: number | null, isDark: boolean): Pal {
  if (!isDark) {
    if (pct === null)             return { bg: '#f8fafc', text: '#94a3b8', muted: '#cbd5e1' }
    if (pct > -0.5 && pct < 0.5) return { bg: '#f1f5f9', text: '#475569', muted: '#94a3b8' }
    if (pct >= 20)  return { bg: '#14532d', text: '#ffffff', muted: '#86efac' }
    if (pct >= 10)  return { bg: '#15803d', text: '#ffffff', muted: '#d1fae5' }
    if (pct >=  3)  return { bg: '#22c55e', text: '#ffffff', muted: '#dcfce7' }
    if (pct >= 0.5) return { bg: '#bbf7d0', text: '#14532d', muted: '#166534' }
    if (pct <= -20) return { bg: '#7f1d1d', text: '#ffffff', muted: '#fca5a5' }
    if (pct <= -10) return { bg: '#b91c1c', text: '#ffffff', muted: '#fecaca' }
    if (pct <=  -3) return { bg: '#ef4444', text: '#ffffff', muted: '#fecdd3' }
    return                 { bg: '#fecdd3', text: '#7f1d1d', muted: '#e11d48' }
  }
  // Dark mode — the strong tiers below already look great as-is (deeply
  // saturated fills with white text render fine on any background). Only
  // the 4 weak/neutral tiers change: light pastels become dark, low-alpha
  // tinted surfaces with bright readable text instead of standing out as
  // jarring bright squares against the dark modal.
  if (pct === null)             return { bg: '#171c27', text: '#64748b', muted: '#475569' }
  if (pct > -0.5 && pct < 0.5) return { bg: '#1c2230', text: '#94a3b8', muted: '#64748b' }
  if (pct >= 20)  return { bg: '#14532d', text: '#ffffff', muted: '#86efac' }
  if (pct >= 10)  return { bg: '#15803d', text: '#ffffff', muted: '#d1fae5' }
  if (pct >=  3)  return { bg: '#22c55e', text: '#ffffff', muted: '#dcfce7' }
  if (pct >= 0.5) return { bg: '#14291d', text: '#4ade80', muted: '#22c55e' }
  if (pct <= -20) return { bg: '#7f1d1d', text: '#ffffff', muted: '#fca5a5' }
  if (pct <= -10) return { bg: '#b91c1c', text: '#ffffff', muted: '#fecaca' }
  if (pct <=  -3) return { bg: '#ef4444', text: '#ffffff', muted: '#fecdd3' }
  return                 { bg: '#2d1417', text: '#fb7185', muted: '#f43f5e' }
}

function fmt(v: number | null, digits = 1) {
  if (v === null) return '—'
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`
}

function fmtEmployees(n: number | null): string | null {
  if (!n) return null
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M employees`
  if (n >= 1_000)     return `${Math.round(n / 1_000)}K employees`
  return `${n} employees`
}

const TILES: { label: string; key: keyof SectorHolding }[] = [
  { label: '1D',  key: 'day_pct'       },
  { label: '1W',  key: 'week_pct'      },
  { label: '1M',  key: 'month_pct'     },
  { label: '3M',  key: 'quarter_pct'   },
  { label: '6M',  key: 'half_year_pct' },
  { label: 'YTD', key: 'ytd_pct'       },
]

/* ── Component ─────────────────────────────────────────────────────────── */
export default function TickerModal({ holding, sectorName, onClose, pager }: Props) {
  const { theme } = useTheme()
  const isDark = theme === 'dark'
  const [mounted,  setMounted]  = useState(false)
  const [rawInfo,  setInfo]     = useState<TickerInfo | null>(null)
  const [infoLoading, setLoading]  = useState(true)
  const [infoTicker, setInfoTicker] = useState<string | null>(null)
  const info = infoTicker === holding.ticker ? rawInfo : null
  const loading = infoTicker !== holding.ticker || infoLoading
  const [shareOpen, setShareOpen] = useState(false)
  const shareTriggerRef = useRef<HTMLButtonElement>(null)
  const overlayRef              = useRef<HTMLDivElement>(null)
  const abortRef                = useRef<AbortController | null>(null)
  const sheetRef                = useRef<HTMLDivElement>(null)
  const contentRef              = useRef<HTMLDivElement>(null)
  const slideRef                = useRef<'next' | 'prev' | null>(null)
  const { toggle, isPinned }    = useWatchlist()

  useEffect(() => { setMounted(true) }, [])
  useEffect(() => {
    const parent = overlayRef.current
    if (!parent) return
    if (shareOpen) parent.setAttribute('inert', '')
    else parent.removeAttribute('inert')
    return () => parent.removeAttribute('inert')
  }, [shareOpen])

  /* Fetch company info — check client cache first */
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    abortRef.current?.abort()
    abortRef.current = controller
    const ticker = holding.ticker
    setInfoTicker(ticker)
    const cacheKey = `${ticker}:${CLIENT_CACHE_VERSION}`
    if (clientCache.has(cacheKey)) {
      setInfo(clientCache.get(cacheKey)!)
      setLoading(false)
      return () => { active = false; controller.abort() }
    }
    setLoading(true)
    setInfo(null)

    fetch(`/api/ticker-info/${ticker}?company=${encodeURIComponent(holding.company_name)}`, { signal: controller.signal })
      .then(r => r.json())
      .then((data: TickerInfo) => {
        if (!active) return
        clientCache.set(cacheKey, data)   // warm the module-level cache
        setInfo(data)
        setLoading(false)
      })
      .catch(err => {
        if (active && err.name !== 'AbortError') setLoading(false)
      })

    return () => { active = false; controller.abort() }
  }, [holding.ticker])

  // Stepping through a list. Swipe left = next, swipe right = previous; right on
  // the first item goes back to wherever the list came from (the sector view).
  const goNext = () => { if (shareOpen || !pager?.onNext) return; slideRef.current = 'next'; pager.onNext() }
  const goPrev = () => {
    if (shareOpen || !pager) return
    if (pager.onPrev) { slideRef.current = 'prev'; pager.onPrev() } else onClose()
  }
  useHorizontalSwipe(sheetRef, { onLeft: goNext, onRight: goPrev }, mounted && !!pager && !shareOpen)

  // One short slide-and-fade on the content when the asset changes. Web Animations
  // on transform/opacity only: no remount (focus stays put), no layout work.
  useIsoLayoutEffect(() => {
    const dir = slideRef.current
    slideRef.current = null
    if (!dir) return
    const el = contentRef.current
    el?.querySelector<HTMLElement>('[data-ticker-scroll]')?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    if (!el || typeof el.animate !== 'function') return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const from = dir === 'next' ? 28 : -28
    el.animate(
      [{ opacity: 0, transform: `translate3d(${from}px,0,0)` }, { opacity: 1, transform: 'translate3d(0,0,0)' }],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }, [holding.ticker])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (shareOpen || !overlayRef.current?.contains(e.target as Node)) return
      if (e.key === 'Escape') { onClose(); return }
      if (!pager || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (e.key === 'ArrowRight' && pager.onNext) { e.preventDefault(); goNext() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev() }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  // Lock body scroll — position:fixed (not just overflow:hidden) because
  // iOS Safari can still scroll the background via touch gestures with
  // overflow:hidden alone; fixing position genuinely removes the body
  // from document flow, which iOS respects correctly.
  useModalScrollLock()
  useDialogFocus(overlayRef, mounted && !shareOpen)

  if (!mounted) return null

  const hasYtd   = holding.ytd_pct !== null
  const pos      = hasYtd && holding.ytd_pct! >= 0
  const neutral  = !hasYtd
  const price    = formatPrice(holding.price ?? null)
  const saved    = isPinned(holding.ticker)
  const ytdAbs   = Math.abs(holding.ytd_pct ?? 0)
  const alpha    = hasYtd ? Math.min(0.08 + (ytdAbs / 100) * 0.16, 0.22) : 0
  const gradRgb  = neutral ? '148,163,184' : pos ? '16,185,129' : '244,63,94'
  const headerBg = `linear-gradient(180deg, rgba(${gradRgb},${alpha}) 0%, rgba(255,255,255,0) 100%)`

  return (
    <>
    {createPortal(
    <div
      ref={overlayRef}
      aria-hidden={shareOpen || undefined}
      className="fixed inset-0 flex flex-col justify-end sm:justify-center sm:items-center sm:p-6 bg-black/30 backdrop-blur-[2px]"
      style={{ zIndex: 10001 }}
      onClick={e => { if (e.target === overlayRef.current) onClose() }}
    >
      <div ref={sheetRef} role="dialog" aria-modal={!shareOpen || undefined} aria-label={`${holding.ticker} asset`} className="modal-sheet w-full sm:max-w-lg sm:rounded-[28px] rounded-t-[28px] flex flex-col overflow-hidden bg-white dark:bg-slate-900">
        <div ref={contentRef} className="flex flex-col min-h-0 flex-1">

        {/* ── Gradient header ── */}
        <div className="shrink-0" style={{ background: headerBg }}>
          {/* Drag handle */}
          <div className="sm:hidden flex justify-center pt-3 pb-1">
            <div className={`w-10 h-1 rounded-full ${neutral ? 'bg-slate-300/50 dark:bg-slate-600/60' : pos ? 'bg-emerald-300/50 dark:bg-emerald-400/50' : 'bg-rose-300/50 dark:bg-rose-400/50'}`} />
          </div>

          <div className="px-5 pt-4 sm:pt-5 pb-4 border-b border-slate-100/80 dark:border-white/10 relative">
            <button
              onClick={onClose}
              className="absolute right-4 top-4 w-8 h-8 bg-white/80 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-900 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors shadow-sm"
              aria-label="Close"
            >
              <CloseIcon size={13} />
            </button>

            <button
              onClick={e => { e.stopPropagation(); toggle(holding.ticker) }}
              className={`absolute right-14 top-4 w-8 h-8 bg-white/80 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-900 flex items-center justify-center rounded-full transition-colors shadow-sm ${
                saved
                  ? 'text-amber-400 hover:text-rose-400'
                  : 'text-slate-300 dark:text-slate-600 hover:text-amber-400'
              }`}
              aria-label={saved ? 'Remove from watchlist' : 'Add to watchlist'}
              aria-pressed={saved}
            >
              <BookmarkIcon size={13} filled={saved} />
            </button>

            <div className="flex items-center gap-3 pr-20">
              <span className={`font-mono text-[13px] font-bold px-2.5 py-1.5 rounded-[9px] shrink-0 border ${
                neutral ? 'bg-slate-50/80 dark:bg-white/5  text-slate-600 dark:text-slate-400  border-slate-100 dark:border-white/10'
                    : pos ? 'bg-emerald-50/80 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 dark:text-emerald-300 border-emerald-100 dark:border-emerald-500/25'
                    : 'bg-rose-50/80 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 dark:text-rose-300 border-rose-100 dark:border-rose-500/25'
              }`}>
                {holding.ticker}
              </span>
              <div className="min-w-0">
                <p className="text-[16px] font-bold text-slate-900 dark:text-slate-100 leading-snug truncate">
                  {holding.company_name}
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 font-medium mt-0.5">
                  {sectorName}{price !== '—' ? <> · <span className="font-mono">{price}</span></> : ''}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ── Scrollable body ── */}
        <div data-ticker-scroll className="overflow-y-auto overscroll-contain">

          {/* Performance heatmap */}
          <div className="px-5 pt-5 pb-4">
            <p className="text-[8px] font-bold tracking-[0.10em] uppercase text-slate-400 dark:text-slate-500 mb-3">
              Performance
            </p>
            <div className="grid grid-cols-3 gap-2">
              {TILES.map(({ label, key }) => {
                const v       = holding[key] as number | null
                const pending = v === null
                const p       = pal(v, isDark)
                const formatted = fmt(v)
                const change    = impliedChange(holding.price, v)
                // Shrink font for large numbers (>6 chars) to prevent overflow
                const numSize = formatted.length > 7 ? 'text-[13px]' : formatted.length > 5 ? 'text-[15px]' : 'text-[17px]'

                if (pending) {
                  return (
                    <div
                      key={label}
                      className="rounded-[12px] pt-3 pb-2.5 px-2 flex flex-col items-start"
                      style={{
                        backgroundColor: 'transparent',
                        border: '1.5px dashed rgba(148,163,184,0.35)',
                      }}
                    >
                      <span className="text-[8px] font-bold tracking-[0.09em] uppercase mb-2 leading-none text-slate-400 dark:text-slate-500">
                        {label}
                      </span>
                      <span className="text-[12px] font-bold text-slate-300 dark:text-slate-600 leading-none">
                        N/A
                      </span>
                    </div>
                  )
                }

                return (
                  <div
                    key={label}
                    className="rounded-[12px] pt-3 pb-2.5 px-2 flex flex-col items-start"
                    style={{ backgroundColor: p.bg }}
                  >
                    <span
                      className="text-[8px] font-bold tracking-[0.09em] uppercase mb-2 leading-none"
                      style={{ color: p.muted }}
                    >
                      {label}
                    </span>
                    <span
                      className={`font-bold tabular-nums leading-none ${numSize}`}
                      style={{ color: p.text }}
                    >
                      {formatted}
                    </span>
                    {change !== null && (
                      <span className="text-[9px] font-semibold tabular-nums leading-none mt-1.5" style={{ color: p.muted }}>
                        {formatDollarChange(change)}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>

          </div>

          <TickerKeyStats info={info} loading={loading} />

          {/* About section */}
          <div className="px-5 pb-5">
            <div className="h-px bg-slate-100 dark:bg-white/10 mb-4" />
            <p className="text-[8px] font-bold tracking-[0.10em] uppercase text-slate-400 dark:text-slate-500 mb-3">
              About
            </p>

            {loading ? (
              /* Skeleton */
              <div className="space-y-2 animate-pulse">
                <div className="h-3 bg-slate-100 dark:bg-white/10 rounded-full w-full" />
                <div className="h-3 bg-slate-100 dark:bg-white/10 rounded-full w-[95%]" />
                <div className="h-3 bg-slate-100 dark:bg-white/10 rounded-full w-[88%]" />
                <div className="h-3 bg-slate-100 dark:bg-white/10 rounded-full w-[70%] mt-1" />
              </div>
            ) : info?.description ? (
              <>
                <p className="text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                  {info.description}
                </p>
                {/* Chips row */}
                <div className="flex flex-wrap gap-2 mt-3">
                  {info.industry && (
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-white/10 px-2.5 py-1 rounded-full border border-slate-200/60 dark:border-white/20">
                      {info.industry}
                    </span>
                  )}
                  {info.country && (
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-white/10 px-2.5 py-1 rounded-full border border-slate-200/60 dark:border-white/20">
                      {info.country}
                    </span>
                  )}
                  {fmtEmployees(info.employees) && (
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-white/10 px-2.5 py-1 rounded-full border border-slate-200/60 dark:border-white/20">
                      {fmtEmployees(info.employees)}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <p className="text-[12px] text-slate-400 dark:text-slate-500 italic">
                Company info unavailable for {holding.ticker}.
              </p>
            )}
          </div>
        </div>

        </div>{/* end swipe-animated content */}

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 dark:border-white/10 bg-white/90 dark:bg-slate-900/90 shrink-0 flex items-center justify-between">
          {pager && pager.total > 0 ? (
            <div className="flex items-center gap-0.5 -ml-1.5" data-testid="ticker-pager">
              <button
                type="button"
                onClick={goPrev}
                className="w-7 h-7 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                aria-label={pager.onPrev ? 'Previous asset' : 'Back to sector'}
              >
                <ChevronLeftIcon size={14} />
              </button>
              <span className="min-w-[3.25rem] text-center text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500" aria-live="polite">
                {pager.index + 1} <span className="text-slate-300 dark:text-slate-600">/</span> {pager.total}
              </span>
              <button
                type="button"
                onClick={goNext}
                disabled={shareOpen || !pager.onNext}
                className="w-7 h-7 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                aria-label="Next asset"
              >
                <ChevronRightIcon size={14} />
              </button>
            </div>
          ) : (
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              Eagleview v{APP_VERSION}
            </p>
          )}
          <div className="flex items-center gap-3">
            {info?.website && (
              <a
                href={info.website}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2 transition-colors"
              >
                Website ↗
              </a>
            )}
            <button
              ref={shareTriggerRef}
              onClick={e => { e.stopPropagation(); setShareOpen(true) }}
              className="flex items-center gap-1.5 h-8 pl-3 pr-3.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold shadow-sm hover:opacity-90 active:scale-[0.97] transition-all"
              aria-label={`Share ${holding.ticker} snapshot`}
            >
              <ShareIcon size={12} />
              Share
            </button>
          </div>
        </div>

      </div>
    </div>,
    document.body,
    )}
    {shareOpen && (
      <ShareSheet holding={holding} sectorName={sectorName} returnFocus={shareTriggerRef} onClose={() => setShareOpen(false)} />
    )}
    </>
  )
}
