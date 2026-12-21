'use client'

import { APP_VERSION } from '@/lib/version'
import { useEffect, useLayoutEffect, useState, useRef, forwardRef } from 'react'
import dynamic from 'next/dynamic'
import { useModalScrollLock, useDialogFocus } from '@/lib/modalScroll'
import { createPortal } from 'react-dom'
import {
  SectorHolding, Sector, Benchmark, Period,
  getPeriodValue, getMomentumDelta, getBreadth, getRankChange, formatPrice, formatStreak, formatSigned, sectorSpread, PERIOD_LABELS,
} from '@/lib/types'
import { getSupabaseClient } from '@/lib/supabase'
import { benchmarkLayout, holdingBreadth, finiteReturn } from '@/lib/holdingsComparison'
import { useHorizontalSwipe } from '@/lib/swipe'
import { CloseIcon, ZapIcon, ChevronDownIcon, ShareIcon, PlusIcon, ChevronLeftIcon, ChevronRightIcon } from './Icons'
import TickerModal from './TickerModal'

// Loaded on demand — only downloads the first time someone taps Share.
const SectorShareSheet = dynamic(() => import('./SectorShareSheet'), { ssr: false })

/** Optional: lets the modal step through the sectors of the list it was opened from. */
export interface SectorPager {
  index:   number          // 0-based position in the list
  total:   number
  onPrev?: () => void      // absent on the first sector
  onNext?: () => void      // absent on the last sector
}

interface Props {
  sector:     Sector
  period:     Period
  benchmarks: Benchmark[]
  onClose:    () => void
  pager?:     SectorPager
}

/** Build the pager for a modal opened from `list` (bounded: no wrap-around). Undefined when the
 *  sector isn't in the list or there is nothing to step to. */
export function sectorPager(list: Sector[], current: Sector, select: (s: Sector) => void): SectorPager | undefined {
  const i = list.findIndex(s => s.id === current.id)
  if (i < 0 || list.length < 2) return undefined
  return {
    index: i,
    total: list.length,
    onPrev: i > 0 ? () => select(list[i - 1]) : undefined,
    onNext: i < list.length - 1 ? () => select(list[i + 1]) : undefined,
  }
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

// Holdings already fetched this session, so swiping back to a sector shows it instantly
// (a fresh fetch still runs underneath and replaces it).
type HoldingsEntry = { rows: SectorHolding[]; syncedAt: string }
const HOLDINGS_CACHE_LIMIT = 12

/** Format an ISO timestamp as "12 Jun, 14:30" in the user's local timezone */
function formatSyncTime(iso: string): string {
  const d = new Date(iso)
  const datePart = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  return `${datePart}, ${timePart}`
}

export default function HoldingsModal(props: Props) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  if (!mounted) return null
  return createPortal(<ModalContent {...props} />, document.body)
}

function ModalContent({ sector, period, benchmarks, onClose, pager }: Props) {
  const [holdings, setHoldings]     = useState<SectorHolding[]>([])
  const [loading, setLoading]       = useState(true)
  const [selectedTicker, setSelectedTicker] = useState<SectorHolding | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const shareTriggerRef = useRef<HTMLButtonElement>(null)
  const overlayRef      = useRef<HTMLDivElement>(null)
  const [localPeriod, setLocalPeriod]   = useState<Period>(period)
  const [dropdownOpen, setDropdownOpen] = useState<'return' | 'ranked' | null>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const tickerTriggerRef = useRef<HTMLElement | null>(null)
  const sheetRef         = useRef<HTMLDivElement>(null)
  const contentRef       = useRef<HTMLDivElement>(null)
  const slideRef         = useRef<'next' | 'prev' | null>(null)
  const scrollRef   = useRef<HTMLDivElement>(null)

  const holdingsCache = useRef(new Map<number, HoldingsEntry>()).current
  const [refreshing, setRefreshing] = useState(true)
  const [refreshError, setRefreshError] = useState(false)
  const [holdingsSync, setHoldingsSync] = useState<string | null>(null)
  // Invalidate old requests before paint, even if the transport ignores abort.
  useIsoLayoutEffect(() => {
    let active = true
    const cached = holdingsCache.get(sector.id)
    setHoldings(cached?.rows ?? []); setLoading(!cached)
    setHoldingsSync(cached?.syncedAt ?? null)
    setRefreshing(true); setRefreshError(false)
    setSelectedTicker(null); setShareOpen(false); setDropdownOpen(null)
    tickerTriggerRef.current = null
    Promise.resolve(getSupabaseClient()
      .from('sector_holdings')
      .select('*')
      .eq('sector_id', sector.id))
      .then(({ data, error }) => {
        if (!active) return
        if (error || !Array.isArray(data)) throw error ?? new Error('Holdings unavailable')
        const rows = (data as SectorHolding[]).filter(h => h.sector_id === sector.id)
        holdingsCache.delete(sector.id)
        holdingsCache.set(sector.id, { rows, syncedAt: sector.updated_at })
        if (holdingsCache.size > HOLDINGS_CACHE_LIMIT) holdingsCache.delete(holdingsCache.keys().next().value!)
        setHoldings(rows); setHoldingsSync(sector.updated_at); setLoading(false)
        setRefreshing(false)
      }).catch(() => {
        if (!active) return
        setLoading(false); setRefreshing(false); setRefreshError(true)
      })
    return () => { active = false }
  }, [sector.id])

  // While the share sheet is open the popup behind it is inert (no focus, no clicks).
  useEffect(() => {
    const el = overlayRef.current
    if (!el) return
    if (shareOpen || selectedTicker) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
    return () => el.removeAttribute('inert')
  }, [shareOpen, selectedTicker])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !shareOpen && !selectedTicker) onClose() }
    const onClickOutsideDropdown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node))
        setDropdownOpen(null)
    }
    document.addEventListener('mousedown', onClickOutsideDropdown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClickOutsideDropdown)
    }
  }, [onClose, shareOpen, selectedTicker])

  // Lock body scroll — position:fixed (not just overflow:hidden) because
  // iOS Safari can still scroll the background via touch gestures with
  // overflow:hidden alone; fixing position genuinely removes the body
  // from document flow, which iOS respects correctly.
  useModalScrollLock()
  useDialogFocus(overlayRef, !shareOpen && !selectedTicker)

  const sectorVal     = finiteReturn(getPeriodValue(sector, localPeriod))
  const momentumDelta = getMomentumDelta(sector, localPeriod, false)
  const storedBreadth = getBreadth(sector, localPeriod)
  const breadth = storedBreadth !== null && Number.isFinite(storedBreadth) && storedBreadth >= 0 && storedBreadth <= 100 ? storedBreadth : null
  const rankChange    = getRankChange(sector, localPeriod)
  const pos           = sectorVal !== null && sectorVal >= 0
  const pctClass      = pos
    ? 'text-emerald-600 dark:text-emerald-400 drop-shadow-[0_2px_6px_rgba(16,185,129,0.15)]'
    : 'text-rose-600 dark:text-rose-400 drop-shadow-[0_2px_6px_rgba(244,63,94,0.12)]'
  const streak        = sector.streak ?? 0

  // Detect RISING — same logic as SectorCard/SectorGrid
  const periodRankVal =
    localPeriod === '1D' ? (sector.day_rank       ?? 999) :
    localPeriod === '1W' ? (sector.week_rank      ?? 999) :
    localPeriod === '1M' ? (sector.month_rank     ?? 999) :
    localPeriod === '3M' ? (sector.quarter_rank   ?? 999) :
    localPeriod === '6M' ? (sector.half_year_rank ?? 999) :
    localPeriod === '1Y' ? (sector.year_rank      ?? 999) :
    localPeriod === '5Y' ? (sector.five_year_rank ?? 999) :
                           (sector.ytd_rank       ?? 999)
  const isRisingSector = periodRankVal > 2 && rankChange !== null && rankChange >= 5

  // Gradient — RISING gets sky-blue (momentum signal matches the card banner colour)
  // All others use performance direction: emerald for positive, rose for negative
  const magnitude  = Math.abs(sectorVal ?? 0)
  const gradAlpha  = sectorVal === null ? 0 : Math.min(0.08 + (magnitude / 100) * 0.16, 0.22)
  const gradRgb    = isRisingSector ? '56,189,248'       // sky-400
                   : pos            ? '16,185,129'       // emerald
                   :                  '244,63,94'        // rose
  const headerBg   = `linear-gradient(180deg, rgba(${gradRgb},${gradAlpha}) 0%, rgba(255,255,255,0) 100%)`
  const handlePill = isRisingSector ? 'bg-sky-300/50 dark:bg-sky-400/50'
                   : pos            ? 'bg-emerald-300/50 dark:bg-emerald-400/50'
                   :                  'bg-rose-300/50 dark:bg-rose-400/50'

  const sorted = holdings.filter((h, i, all) => all.findIndex(other => other.ticker === h.ticker) === i).sort((a, b) =>
    (getPeriodValue(b, localPeriod) ?? -Infinity) - (getPeriodValue(a, localPeriod) ?? -Infinity)
  )
  const counts = holdingBreadth(holdings, localPeriod)
  const spread = loading ? null : sectorSpread(holdings, localPeriod)
  const posCount = counts.up
  // A partial population cannot support a trustworthy header breadth summary.
  // Keep the stored aggregator's validated percentage; do not recompute it here.
  const showBreadth = !loading && holdings.length > 0 && counts.unknown === 0 && breadth !== null

  // ── Sector ⇄ asset navigation ──────────────────────────────────────────────
  // The pages are: sector view, then every asset in the ranked order shown below.
  const selectedIndex = selectedTicker ? sorted.findIndex(h => h.ticker === selectedTicker.ticker) : -1
  const rowFor = (id: number) => overlayRef.current?.querySelector<HTMLElement>(`[data-holding-id="${id}"]`) ?? null
  const showAsset = (i: number) => {
    const h = sorted[i]
    if (!h) return
    tickerTriggerRef.current = rowFor(h.id) ?? tickerTriggerRef.current
    setSelectedTicker(h)
  }
  // ── Sector ⇄ sector navigation ─────────────────────────────────────────────
  // Swipe left = next sector, right = previous. Only while no asset or share sheet is
  // stacked on top (those own the gesture), and bounded: it never wraps around.
  const navigable = !!pager && !shareOpen && !selectedTicker
  const goNextSector = () => { if (!navigable || !pager?.onNext) return; slideRef.current = 'next'; pager.onNext() }
  const goPrevSector = () => { if (!navigable || !pager?.onPrev) return; slideRef.current = 'prev'; pager.onPrev() }
  useHorizontalSwipe(sheetRef, { onLeft: goNextSector, onRight: goPrevSector }, navigable)

  useEffect(() => {
    if (!navigable) return
    const sheet = sheetRef.current
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !target || !sheet?.contains(target)) return
      if (target.closest('input, textarea, select, button, [role="button"], [contenteditable], [data-no-swipe]')) return
      if (e.key === 'ArrowRight' && pager?.onNext) { e.preventDefault(); goNextSector() }
      else if (e.key === 'ArrowLeft' && pager?.onPrev) { e.preventDefault(); goPrevSector() }
    }
    sheet?.addEventListener('keydown', onKey)
    return () => sheet?.removeEventListener('keydown', onKey)
  })

  // New sector: back to the top, and (when it came from a swipe) one short slide-and-fade
  // on transform/opacity only — no remount, so focus and the open sheet stay put.
  useIsoLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    const dir = slideRef.current
    slideRef.current = null
    const el = contentRef.current
    if (!dir || !el || typeof el.animate !== 'function') return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const from = dir === 'next' ? 28 : -28
    el.animate(
      [{ opacity: 0, transform: `translate3d(${from}px,0,0)` }, { opacity: 1, transform: 'translate3d(0,0,0)' }],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }, [sector.id])

  useEffect(() => {
    if (!selectedTicker || loading) return
    const fresh = sorted.find(h => h.ticker === selectedTicker.ticker)
    if (!fresh) setSelectedTicker(null)
    else if (fresh !== selectedTicker) setSelectedTicker(fresh)
  }, [holdings, selectedTicker, loading])

  return (
    <>
    {/* Full-screen fixed overlay — rendered into document.body via portal */}
    <div
      ref={overlayRef}
      aria-hidden={shareOpen || !!selectedTicker || undefined}
      className="fixed inset-0 z-[9999] flex flex-col justify-end sm:justify-center sm:items-center sm:p-6"
      style={{ background: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(8px)' }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
    >
      {/* Sheet / card */}
      <div
        ref={sheetRef} tabIndex={-1}
        role="dialog" aria-modal={!selectedTicker && !shareOpen || undefined} aria-label={`${sector.name} sector`}
        className="modal-sheet w-full sm:max-w-xl sm:rounded-[28px] rounded-t-[28px] flex flex-col overflow-hidden"
        style={{ maxHeight: 'min(92vh, 760px)' }}
        onMouseDown={e => e.stopPropagation()}
      >
        <div ref={contentRef} className="flex flex-col min-h-0 flex-1">
        {/* ── Unified gradient top section: drag handle + header ── */}
        <div className="shrink-0" style={{ background: headerBg }}>

          {/* Handle row — mobile, pill tinted. With a sector list it also carries the
              previous / next arrows, flanking the pill so they take no extra height. */}
          <div className={`${pager ? 'flex' : 'sm:hidden flex'} items-center justify-center gap-2 pt-3 pb-1`}>
            {pager && (
              <button
                type="button"
                onClick={goPrevSector}
                disabled={!pager.onPrev || !navigable}
                className="-my-2.5 w-9 h-6 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 enabled:hover:text-slate-700 dark:enabled:hover:text-slate-200 enabled:hover:bg-white/60 dark:enabled:hover:bg-white/10 transition-colors disabled:opacity-25"
                aria-label="Previous sector"
              >
                <ChevronLeftIcon size={13} />
              </button>
            )}
            <div className={`w-10 h-1 rounded-full ${pager ? '' : 'sm:hidden'} ${handlePill}`} />
            {pager && (
              <button
                type="button"
                onClick={goNextSector}
                disabled={!pager.onNext || !navigable}
                className="-my-2.5 w-9 h-6 flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 enabled:hover:text-slate-700 dark:enabled:hover:text-slate-200 enabled:hover:bg-white/60 dark:enabled:hover:bg-white/10 transition-colors disabled:opacity-25"
                aria-label="Next sector"
              >
                <ChevronRightIcon size={13} />
              </button>
            )}
            {pager && <span className="sr-only" aria-live="polite">Sector {pager.index + 1} of {pager.total}</span>}
          </div>

          {/* ── Sticky header ────────────────────── */}
          <div className="px-6 pt-4 sm:pt-6 pb-5 border-b border-slate-100/70 dark:border-white/10 relative">
            <button
              onClick={onClose}
              className="absolute right-5 top-5 w-8 h-8 bg-white/70 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-900 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors shadow-sm"
              aria-label="Close"
            >
              <CloseIcon size={14} />
            </button>

            <button
              ref={shareTriggerRef}
              onClick={() => setShareOpen(true)}
              disabled={loading || refreshing || refreshError}
              className="absolute right-[3.75rem] top-5 w-8 h-8 disabled:opacity-40 bg-white/70 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-900 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors shadow-sm"
              aria-label={`Share ${sector.name} sector snapshot`}
            >
              <ShareIcon size={14} />
            </button>

            <h2 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight pr-24 mb-4">
              {sector.name}
            </h2>

            {/* Compact mobile pill leaves room for the readable 104px breadth; only extreme returns/populations wrap. */}
            <div data-testid="sector-return-breadth" className="flex flex-wrap items-center justify-between gap-x-1 min-[375px]:gap-x-2 sm:gap-x-3 gap-y-3 mb-3">
            <div className="relative w-fit min-w-0 max-w-full">
              <button
                onClick={() => setDropdownOpen(dropdownOpen === 'return' ? null : 'return')}
                className="flex flex-wrap max-w-full items-baseline gap-1 min-[375px]:gap-2 sm:gap-2.5 bg-white/80 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-900 border border-slate-100 dark:border-white/10 hover:border-slate-200 dark:hover:border-white/20 rounded-[14px] px-1 min-[375px]:px-2.5 sm:px-4 py-2.5 shadow-[inset_0_1px_3px_rgba(0,0,0,0.04)] transition-colors"
              >
                <span className={`font-mono text-[20px] min-[375px]:text-[24px] sm:text-[28px] font-bold leading-none tabular-nums ${pctClass}`}>
                  {sectorVal !== null ? formatSigned(sectorVal, 2, '%') : '—'}
                </span>
                <span className="text-[9px] min-[375px]:text-[10px] uppercase font-bold tracking-[0.08em] text-slate-400 dark:text-slate-500 shrink-0 flex items-center gap-1">
                  {localPeriod} Avg
                  <ChevronDownIcon size={14} className="text-slate-400 dark:text-slate-500" />
                </span>
              </button>
              {dropdownOpen === 'return' && (
                <PeriodDropdown ref={dropdownRef} current={localPeriod} onSelect={p => { setLocalPeriod(p); setDropdownOpen(null) }} side="left" />
              )}
            </div>

              {/* Keep the normal 104px read; only wide count populations grow, then wrap with the pill. */}
              {showBreadth && (
                <span data-testid="sector-header-breadth" className="ml-auto w-fit min-w-[104px] shrink-0 flex flex-col gap-1.5 text-[12px]">
                  <span className="flex items-center justify-between gap-x-1 text-[13px] font-bold tabular-nums leading-none">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">{posCount}↑</span>
                    {counts.flat > 0 && (
                      <span className="text-[10px] leading-[13px] font-semibold tracking-wide whitespace-nowrap text-slate-400 dark:text-slate-500">{counts.flat} flat</span>
                    )}
                    <span className="text-rose-500 dark:text-rose-400 font-bold">{counts.down}↓</span>
                  </span>
                  {/* Up/down split — the breadth read at a glance */}
                  <span
                    aria-hidden="true"
                    data-testid="holding-breadth"
                    className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                  >
                    <span
                      className="h-full bg-emerald-400 dark:bg-emerald-400/80"
                      style={{ width: `${(posCount / holdings.length) * 100}%` }}
                    />
                    <span className="h-full bg-rose-400 dark:bg-rose-400/80" style={{ width: `${counts.down / holdings.length * 100}%` }} />
                  </span>
                  <span
                    className="whitespace-nowrap text-center text-[10px] font-semibold tracking-wide text-slate-400 dark:text-slate-500 leading-none"
                    role="group"
                  >
                    {breadth}% breadth
                  </span>
                </span>
              )}
            </div>

            {/* Badges keep their own row regardless of breadth or badge count. */}
            <div data-testid="sector-header-badges" className="flex items-center gap-2 flex-wrap">
              {momentumDelta !== null && (
                <span className={`flex items-center font-bold tracking-[0.06em] text-[9px] uppercase px-2.5 py-1.5 rounded-[8px] border ${
                  momentumDelta >= 0.05
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/25'
                    : momentumDelta <= -0.05
                    ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-500/25'
                    : 'bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/20'
                }`}>
                  {Math.abs(momentumDelta) < 0.05
                    ? 'Mom Flat'
                    : `${momentumDelta > 0 ? 'Mom Up ↑' : 'Mom Down ↓'} ${formatSigned(momentumDelta, 1, '%')}`}
                </span>
              )}
              {streak >= 5 && (
                <span className="flex items-center gap-1 px-2.5 py-1.5 font-bold uppercase rounded-[8px] bg-orange-50 dark:bg-orange-500/10 border border-orange-100 dark:border-orange-500/25 text-[9px] text-orange-600 dark:text-orange-400 tracking-wide">
                  <ZapIcon size={10} /> {formatStreak(streak)} syncs
                </span>
              )}
            </div>
          </div>
        </div>{/* end gradient top section */}

        {/* ── Scrollable body ─────────────────── */}
        <div className="overflow-y-auto flex-1 overscroll-contain bg-white dark:bg-slate-900" data-sector-scroll ref={scrollRef}>

          {/* vs Market */}
          <div className="px-6 pt-4 pb-3.5 bg-[#FCFCFD] dark:bg-white/[0.02] border-b border-slate-100 dark:border-white/10">
            <p className="text-[9px] font-bold tracking-[0.09em] uppercase text-slate-400 dark:text-slate-500 mb-2.5">
              vs Market
            </p>
            <BenchmarkRows

              sectorVal={sectorVal}
              benchmarks={benchmarks}
              period={localPeriod}
            />
          </div>

          {/* Inside the sector */}
          {spread && (
            <div className="px-6 pt-4 pb-3.5 border-b border-slate-100 dark:border-white/10">
              <div className="grid grid-cols-3 gap-2">
                {([
                  ['Median',  spread.median,         `Average ${formatSigned(spread.mean, 1, '%')}`],
                  ['Leader',  spread.leader.value,   spread.leader.ticker],
                  ['Laggard', spread.laggard.value,  spread.laggard.ticker],
                ] as [string, number, string][]).map(([label, v, sub]) => (
                  <div key={label} className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10 min-w-0">
                    <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">{label}</p>
                    <p className={`text-[14px] font-bold tabular-nums ${v > 0 ? 'text-emerald-700 dark:text-emerald-300' : v < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}>
                      {formatSigned(v, 1, '%')}
                    </p>
                    <p className="text-[9px] font-medium text-slate-400 dark:text-slate-500 tabular-nums truncate mt-0.5">{sub}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Stocks */}
          <div className="pb-6">
            {/* Sticky table header */}
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-100 dark:border-white/10 px-6 py-3 flex items-center justify-between">
              <p className="text-[13px] font-bold text-slate-800 dark:text-slate-200">
                Assessed Assets
                <span className="ml-1.5 text-slate-400 dark:text-slate-500 font-normal text-[11px]">
                  ({sector.stock_count ?? holdings.length})
                </span>
              </p>
              {!loading && (
                <div className="relative">
                  <button
                    onClick={() => setDropdownOpen(dropdownOpen === 'ranked' ? null : 'ranked')}
                    className="flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500 font-semibold tracking-wide hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
                  >
                    Ranked by {localPeriod}
                    <ChevronDownIcon size={13} className="text-slate-400 dark:text-slate-500" />
                  </button>
                  {dropdownOpen === 'ranked' && (
                    <PeriodDropdown ref={dropdownRef} current={localPeriod} onSelect={p => { setLocalPeriod(p); setDropdownOpen(null) }} side="right" />
                  )}
                </div>
              )}
            </div>

            {/* Column labels */}
            {!loading && sorted.length > 0 && (
              <div className="flex items-center gap-2 px-6 pt-3 pb-1">
                <span className="w-5 shrink-0" />
                <span className="text-[9px] font-bold tracking-wide uppercase text-slate-300 dark:text-slate-600 w-12 text-center shrink-0">Ticker</span>
                <span className="flex-1 text-[9px] font-bold tracking-wide uppercase text-slate-300 dark:text-slate-600">Company</span>
                <span className="text-[9px] font-bold tracking-wide uppercase text-slate-300 dark:text-slate-600 w-16 text-right shrink-0">Price</span>
                <span className="text-[9px] font-bold tracking-wide uppercase text-slate-300 dark:text-slate-600 w-14 text-right shrink-0">Return</span>
              </div>
            )}

            {loading ? (
              <LoadingSkeleton />
            ) : sorted.length === 0 ? (
              <EmptyStocks />
            ) : (
              <div className="px-3 mt-1">
                {sorted.map((h, i) => {
                  const val   = finiteReturn(getPeriodValue(h, localPeriod))
                  const isPos = val !== null && val >= 0
                  return (
                    <div
                      key={h.id}
                      data-holding-id={h.id}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tickerTriggerRef.current = e.currentTarget; setSelectedTicker(h) } }}
                      onClick={e => { tickerTriggerRef.current = e.currentTarget; setSelectedTicker(h) }}
                      className="scroll-mt-14 scroll-mb-3 flex items-center gap-2 py-2 px-3 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer group"
                    >
                      <span className="text-[11px] text-slate-300 dark:text-slate-600 w-5 text-right shrink-0 font-mono tabular-nums">
                        {i + 1}
                      </span>
                      <span className={`font-mono text-[11px] font-bold px-1.5 py-1 rounded-[8px] shrink-0 w-12 text-center group-hover:opacity-80 transition-opacity ${
                        val === null ? 'bg-slate-100 dark:bg-white/5 text-slate-400 dark:text-slate-500' : isPos ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 dark:text-rose-300'
                      }`}>
                        {h.ticker}
                      </span>
                      <span className="text-[13px] text-slate-600 dark:text-slate-400 font-medium flex-1 truncate min-w-0">
                        {h.company_name}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 w-16 text-right shrink-0 tabular-nums">
                        {formatPrice(h.price)}
                      </span>
                      <span className={`font-mono text-[13px] font-bold w-14 text-right shrink-0 tabular-nums ${
                        val === null ? 'text-slate-300 dark:text-slate-600' : isPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'
                      }`}>
                        {val !== null ? formatSigned(val, 1, '%') : '—'}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-100 dark:border-white/10 bg-white dark:bg-slate-900 shrink-0 flex items-center justify-between">
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Eagleview v{APP_VERSION} · Yahoo Finance
          </p>
          <p className="text-[10px] text-slate-300 dark:text-slate-600 tabular-nums">
            Last sync: {formatSyncTime(sector.updated_at)}
            {refreshError && <span role="status" className="block">{holdingsSync ? `Cached holdings · Last sync: ${formatSyncTime(holdingsSync)} · Refresh failed` : 'Holdings unavailable · Refresh failed'}</span>}
            {refreshing && holdingsSync && <span role="status" className="block">Cached holdings · Last sync: {formatSyncTime(holdingsSync)} · Refreshing</span>}
          </p>
        </div>
        </div>{/* end swipe-animated content */}
      </div>

    </div>
      {shareOpen && (
        <SectorShareSheet
          sector={sector}
          holdings={holdings}
          benchmarks={benchmarks}
          period={localPeriod}
          returnFocus={shareTriggerRef}
          onClose={() => setShareOpen(false)}
        />
      )}

      {/* Ticker detail — opens stacked on top of this modal (z-[10001]) */}
      {selectedTicker && (
        <TickerModal
          holding={selectedTicker}
          sectorName={sector.name}
          pager={selectedIndex >= 0 ? {
            index: selectedIndex,
            total: sorted.length,
            onPrev: selectedIndex > 0 ? () => showAsset(selectedIndex - 1) : undefined,
            onNext: selectedIndex < sorted.length - 1 ? () => showAsset(selectedIndex + 1) : undefined,
          } : undefined}
          onClose={() => {
            // Return to the row of whichever asset you ended on, not the one you opened.
            const row = selectedTicker ? rowFor(selectedTicker.id) : null
            if (row) tickerTriggerRef.current = row
            setSelectedTicker(null)
            // Two frames: the dialog's own focus-restore runs after the first and would
            // otherwise win with the row you originally opened.
            requestAnimationFrame(() => requestAnimationFrame(() => (tickerTriggerRef.current?.isConnected ? tickerTriggerRef.current : overlayRef.current?.querySelector<HTMLElement>('button'))?.focus()))
          }}
        />
      )}
    </>
  )
}

/* ── Period dropdown — shared by return pill and "Ranked by" trigger ─────── */

const MODAL_PERIODS: Period[] = ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y']

const PeriodDropdown = forwardRef<
  HTMLDivElement,
  { current: Period; onSelect: (p: Period) => void; side: 'left' | 'right' }
>(({ current, onSelect, side }, ref) => (
  <div
    ref={ref}
    className={`absolute top-full mt-1.5 z-50 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-white/20 shadow-[0_8px_30px_rgba(0,0,0,0.12)] overflow-hidden min-w-[160px] ${
      side === 'right' ? 'right-0' : 'left-0'
    }`}
  >
    {MODAL_PERIODS.map(p => (
      <button
        key={p}
        onClick={() => onSelect(p)}
        className={`flex items-center justify-between w-full px-4 py-2.5 text-left transition-colors ${
          p === current
            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5'
        }`}
      >
        <span className={`text-[12px] ${p === current ? 'font-bold' : 'font-semibold'}`}>
          {PERIOD_LABELS[p]}
        </span>
        {p === current && <span className="text-[10px] text-emerald-400">✓</span>}
      </button>
    ))}
  </div>
))
PeriodDropdown.displayName = 'PeriodDropdown'


function BenchmarkRow({ label, val, absMax, bold, alpha, dot }: {
  label: string; val: number | null; absMax: number; bold?: boolean; alpha?: number | null; dot?: boolean
}) {
  val = finiteReturn(val)
  alpha = finiteReturn(alpha ?? null)
  const isPos = val !== null && val >= 0
  const w = `${Math.min((Math.abs(val ?? 0) / absMax) * 44, 44)}%`
  return (
    <div data-benchmark-row={label} className={`flex items-center gap-1.5 sm:gap-2 py-1.5 ${bold ? 'font-semibold' : ''}`}>
      <span className={`text-[12px] w-20 sm:w-28 shrink-0 truncate flex items-center gap-1.5 ${bold ? 'text-slate-800 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'}`}>
        {dot && (
          <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${val === null ? 'bg-slate-400' : isPos ? 'bg-emerald-500' : 'bg-rose-500'}`} />
        )}
        <span className="truncate">{label}</span>
      </span>
      <div className="flex-1 relative h-4 flex items-center">
        <div className="absolute inset-y-0 left-1/2 w-px bg-slate-100 dark:bg-white/10" />
        {val !== null && (
          <div
            data-return-bar=""
            className={`absolute h-2.5 rounded-sm ${
              bold ? (isPos ? 'bg-emerald-500' : 'bg-rose-500') : (isPos ? 'bg-emerald-200' : 'bg-rose-200')
            }`}
            style={{ width: w, left: isPos ? '50%' : undefined, right: isPos ? undefined : '50%' }}
          />
        )}
      </div>
      <span className={`font-mono text-[12px] w-14 text-right shrink-0 tabular-nums ${
        val === null ? 'text-slate-300 dark:text-slate-600' : isPos ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
      }`}>
        {val !== null ? formatSigned(val, 1, '%') : '—'}
      </span>
      <span className={`text-[10px] font-bold w-12 text-right shrink-0 tabular-nums ${
        alpha == null ? 'invisible' : alpha >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'
      }`}>
        {alpha != null ? formatSigned(alpha, 1, 'pp') : ''}
      </span>
    </div>
  )
}

function BenchmarkRows({ sectorVal, benchmarks, period }: {
  sectorVal:  number | null
  benchmarks: Benchmark[]
  period:     Period
}) {
  const [expanded, setExpanded] = useState(false)
  if (!benchmarks.length) return null

  // Include hidden rows in the fixed, signed scale; ignore nonfinite inputs.
  const { lead, extra, absMax } = benchmarkLayout(benchmarks, sectorVal, period)

  const renderRow = (b: Benchmark) => {
    const bVal  = getPeriodValue(b, period)
    const alpha = sectorVal != null && bVal != null ? sectorVal - bVal : null
    return <BenchmarkRow key={b.ticker} label={b.name} val={bVal} alpha={alpha} absMax={absMax} />
  }

  return (
    <div>
      <div className="flex items-center gap-1.5 sm:gap-2 mb-0.5">
        <span className="w-20 sm:w-28 shrink-0" /><span className="flex-1" />
        <span className="text-[9px] text-slate-300 dark:text-slate-600 w-14 text-right tracking-wide uppercase">Return</span>
        <span className="text-[9px] text-slate-300 dark:text-slate-600 w-12 text-right tracking-wide uppercase">Alpha</span>
      </div>
      <BenchmarkRow label="Sector avg" val={sectorVal} absMax={absMax} bold dot />
      <div className="my-1 border-t border-slate-100 dark:border-white/10" />
      {lead.map(renderRow)}

      {extra.length > 0 && (
        // grid-rows 0fr → 1fr animates height without measuring; inert keeps hidden rows out of tab order.
        <div
          id="benchmark-more"
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
            expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
          aria-hidden={!expanded}
          {...(expanded ? {} : { inert: '' as unknown as boolean })}
        >
          <div className="overflow-hidden">{extra.map(renderRow)}</div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 mt-1.5">
        <p className="text-[9px] text-slate-300 dark:text-slate-600">Alpha = sector minus benchmark · {period}</p>
        {extra.length > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            aria-expanded={expanded}
            aria-controls="benchmark-more"
            aria-label={expanded ? 'Show fewer benchmarks' : `Show ${extra.length} more benchmarks`}
            className="group flex items-center gap-1.5 shrink-0 rounded-full border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 hover:border-slate-300 dark:hover:border-white/30 hover:bg-slate-50 dark:hover:bg-white/10 pl-1.5 pr-2.5 py-1 text-[10px] font-bold tracking-wide text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            <span className="flex items-center justify-center w-4 h-4 rounded-full bg-slate-100 dark:bg-white/10 group-hover:bg-slate-200 dark:group-hover:bg-white/20 transition-colors">
              <PlusIcon size={10} className={`transition-transform duration-300 motion-reduce:transition-none ${expanded ? 'rotate-45' : ''}`} />
            </span>
            {expanded ? 'Less' : `${extra.length} more`}
          </button>
        )}
      </div>
    </div>
  )
}

function LoadingSkeleton() {
  return (
    <div className="px-6 pt-4 space-y-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="animate-pulse flex items-center gap-2 py-2 px-3">
          <div className="h-3 w-5 bg-slate-100 dark:bg-white/10 rounded" />
          <div className="h-7 w-12 bg-slate-100 dark:bg-white/10 rounded-[8px]" />
          <div className="h-3 flex-1 bg-slate-100 dark:bg-white/10 rounded" />
          <div className="h-3 w-16 bg-slate-100 dark:bg-white/10 rounded" />
          <div className="h-3 w-14 bg-slate-100 dark:bg-white/10 rounded" />
        </div>
      ))}
    </div>
  )
}

function EmptyStocks() {
  return (
    <div className="text-center py-12 px-6">
      <p className="text-slate-500 dark:text-slate-400 font-semibold text-[13px]">No stock data yet</p>
      <p className="text-slate-400 dark:text-slate-500 text-[11px] mt-1">Run the data sync to populate.</p>
    </div>
  )
}
