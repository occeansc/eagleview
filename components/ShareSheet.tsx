'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal }                              from 'react-dom'
import type { SectorHolding }                        from '@/lib/types'
import { HISTORY_RANGES, RANGE_LABEL, computeChange } from '@/lib/history'
import type { HistoryPayload, HistoryRange }         from '@/lib/history'
import { renderSnapshot }                            from '@/lib/shareSnapshot'
import type { SnapshotTheme }                        from '@/lib/shareSnapshot'
import { CloseIcon, ShareIcon }                      from './Icons'
import { useTheme }                                  from './ThemeProvider'

interface Props {
  holding:    SectorHolding
  sectorName: string
  onClose:    () => void
  returnFocus?: { current: HTMLElement | null }
}

/* Module-level cache — reopening the sheet, or switching ranges back and
   forth, costs no extra requests. Cleared with the page session. */
const historyCache = new Map<string, { data: HistoryPayload; at: number }>()

const PERF: { label: string; key: keyof SectorHolding }[] = [
  { label: '1D',  key: 'day_pct'       },
  { label: '1W',  key: 'week_pct'      },
  { label: '1M',  key: 'month_pct'     },
  { label: '3M',  key: 'quarter_pct'   },
  { label: '6M',  key: 'half_year_pct' },
  { label: 'YTD', key: 'ytd_pct'       },
]

function DownloadIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" />
    </svg>
  )
}
function CopyIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
    </svg>
  )
}

export default function ShareSheet({ holding, sectorName, onClose, returnFocus }: Props) {
  const { theme: appTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [range,   setRange]   = useState<HistoryRange>('3M')
  const [theme,   setTheme]   = useState<SnapshotTheme>(appTheme === 'dark' ? 'dark' : 'light')
  const [history, setHistory] = useState<HistoryPayload | null>(null)
  const [fetching, setFetching] = useState(true)
  const [failed,  setFailed]  = useState(false)
  const [blob,    setBlob]    = useState<Blob | null>(null)
  const [url,     setUrl]     = useState<string | null>(null)
  const [toast,   setToast]   = useState<string | null>(null)
  const [canShareFile, setCanShareFile] = useState(false)
  const [canCopy,      setCanCopy]      = useState(false)
  const overlayRef = useRef<HTMLDivElement>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const urlRef     = useRef<string | null>(null)
  const [renderError, setRenderError] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [renderKey, setRenderKey] = useState('')
  const currentKey = `${holding.ticker}:${range}:${theme}`
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    if (!mounted) return
    const previous = returnFocus?.current ?? document.activeElement as HTMLElement | null
    const dialog = overlayRef.current!
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [href], [tabindex="0"]'))
    focusable()[0]?.focus()
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = focusable(), first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }
    dialog.addEventListener('keydown', trap)
    return () => { dialog.removeEventListener('keydown', trap); requestAnimationFrame(() => { if (previous?.isConnected) previous.focus() }) }
  }, [mounted, returnFocus])

  useEffect(() => {
    setMounted(true)
    try {
      const probe = new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' })
      setCanShareFile(typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] }))
    } catch { setCanShareFile(false) }
    setCanCopy(typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write)
    return () => { if (toastTimer.current) clearTimeout(toastTimer.current) }
  }, [])

  // Escape closes only this sheet, not the asset popup underneath it.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [onClose])

  /* History for the selected range */
  useEffect(() => {
    const key = `${holding.ticker}:${range}`
    const hit = historyCache.get(key)
    if (hit && Date.now() - hit.at < 300_000) { setHistory(hit.data); setFailed(false); setFetching(false); return }
    setHistory(null)

    const ctrl = new AbortController()
    setFetching(true)
    setFailed(false)
    fetch(`/api/history/${encodeURIComponent(holding.ticker)}?range=${range}`, { signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: HistoryPayload) => {
        if (ctrl.signal.aborted) return
        if (data.symbol !== holding.ticker.toUpperCase() || data.range !== range || !Array.isArray(data.points)) throw new Error('Invalid history')
        if (historyCache.size >= 80) historyCache.delete(historyCache.keys().next().value as string)
        historyCache.set(key, { data, at: Date.now() })
        setHistory(data)
        setFetching(false)
      })
      .catch(err => {
        if (ctrl.signal.aborted) return
        setHistory(null)
        setFailed(true)
        setFetching(false)
      })
    return () => ctrl.abort()
  }, [holding.ticker, range])

  const flash = useCallback((msg: string) => {
    if (!alive.current) return
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])

  /* Render the snapshot whenever its inputs change */
  useEffect(() => {
    setRenderKey('')
    setRenderError(false)
    if (fetching || (history && (history.range !== range || history.symbol !== holding.ticker.toUpperCase()))) return
    let cancelled = false
    renderSnapshot({
      ticker:        holding.ticker,
      company:       holding.company_name,
      sector:        sectorName,
      range,
      fallbackPrice: holding.price ?? null,
      history,
      perf:          PERF.map(p => ({ label: p.label, value: holding[p.key] as number | null })),
      theme,
      siteLabel:     typeof location !== 'undefined' ? location.host : 'eagleview',
      date:          new Date(),
    })
      .then(b => {
        if (cancelled) return
        const next = URL.createObjectURL(b)
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        urlRef.current = next
        setBlob(b)
        setUrl(next)
        setRenderKey(currentKey)
      })
      .catch(() => { if (!cancelled) { setRenderError(true); flash('Could not create image. Try another theme or period.') } })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetching, history, theme, range, holding, sectorName, currentKey, flash])

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  const fileName = `eagleview-${holding.ticker}-${range}.png`

  const change = history ? computeChange(history) : null
  const shareText = (() => {
    const pct = change ? ` ${change.pct >= 0 ? '+' : '−'}${Math.abs(change.pct).toFixed(2)}% (${RANGE_LABEL[range].toLowerCase()})` : ''
    return `${holding.company_name} (${holding.ticker})${pct} — via Eagleview ${typeof location !== 'undefined' ? location.origin : ''}`.trim()
  })()

  const download = () => {
    if (!blob || !url || renderKey !== currentKey) return
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    flash('Download started')
  }

  const share = async () => {
    if (!blob || renderKey !== currentKey || actionBusy) return
    setActionBusy(true)
    const file = new File([blob], fileName, { type: 'image/png' })
    try {
      await navigator.share({ files: [file], title: `${holding.ticker} · Eagleview`, text: shareText })
    } catch (e: any) {
      if (alive.current && e?.name !== 'AbortError') download()
    } finally {
      if (alive.current) setActionBusy(false)
    }
  }

  const copy = async () => {
    if (!blob || renderKey !== currentKey || actionBusy) return
    setActionBusy(true)
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      flash('Image copied')
    } catch {
      if (alive.current) { download(); flash('Copy unavailable — download started') }
    } finally {
      if (alive.current) setActionBusy(false)
    }
  }

  if (!mounted) return null

  const busy = fetching || !blob || renderKey !== currentKey || actionBusy
  const seg = (active: boolean) =>
    `px-2 py-2.5 rounded-[9px] text-[11px] font-bold transition-colors whitespace-nowrap ${
      active
        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
    }`

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${holding.ticker} snapshot`}
      className="fixed inset-0 flex flex-col justify-end sm:justify-center sm:items-center sm:p-6 bg-black/50 backdrop-blur-[3px]"
      style={{ zIndex: 10002 }}
      onClick={e => { if (e.target === overlayRef.current) onClose() }}
    >
      <div className="modal-sheet relative w-full sm:max-w-md sm:rounded-[28px] rounded-t-[28px] flex flex-col overflow-hidden bg-white dark:bg-slate-900 max-h-[94dvh]">

        {/* Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 flex items-center justify-between">
          <div className="sm:hidden absolute left-1/2 -translate-x-1/2 top-2 w-10 h-1 rounded-full bg-slate-300/60 dark:bg-slate-600/60" />
          <div className="flex items-center gap-2 pt-1">
            <ShareIcon size={15} className="text-slate-500 dark:text-slate-400" />
            <p className="text-[15px] font-bold text-slate-900 dark:text-slate-100">Share snapshot</p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 mt-1 bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/20 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-300 transition-colors"
            aria-label="Close"
          >
            <CloseIcon size={13} />
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 pt-1.5 pb-5">

          {/* Preview */}
          <div className="relative mx-auto w-full flex justify-center">
            <div
              className="relative rounded-[18px] overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.25)] ring-1 ring-black/10 dark:ring-white/10 bg-slate-100 dark:bg-slate-800"
              style={{ aspectRatio: '1080 / 1350', height: 'min(42dvh, 400px)' }}
            >
              {url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={url}
                  alt={`${holding.ticker} price snapshot`}
                  className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-200 ${fetching ? 'opacity-40' : 'opacity-100'}`}
                  draggable={false}
                />
              )}
              {!renderError && (fetching || !url || renderKey !== currentKey) && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-7 h-7 rounded-full border-2 border-slate-300 dark:border-slate-600 border-t-slate-600 dark:border-t-slate-200 animate-spin" />
                </div>
              )}
            </div>
          </div>

          {failed && !fetching && (
            <p className="mt-3 text-center text-[11px] font-medium text-amber-600 dark:text-amber-400">
              Chart unavailable — showing stored dashboard price and returns, not live data.
            </p>
          )}

          {/* Range + theme */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div data-no-swipe className="w-full flex items-center justify-between overflow-x-auto p-1 rounded-[12px] bg-slate-100 dark:bg-white/5">
              {HISTORY_RANGES.map(r => (
                <button key={r} disabled={actionBusy} onClick={() => setRange(r)} className={seg(r === range)} aria-pressed={r === range}>
                  {r}
                </button>
              ))}
            </div>
            <button
              disabled={actionBusy}
              onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
              className="shrink-0 h-[34px] px-3 rounded-[12px] bg-slate-100 dark:bg-white/5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
              aria-label="Toggle snapshot theme"
            >
              {theme === 'dark' ? 'Dark' : 'Light'}
            </button>
          </div>

          {/* Actions */}
          <div className="mt-4 flex items-center gap-2.5">
            {canShareFile ? (
              <>
                <button
                  onClick={share}
                  disabled={busy}
                  className="flex-1 h-12 rounded-[14px] bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[14px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all"
                >
                  <ShareIcon size={16} /> Share
                </button>
                <button
                  onClick={download}
                  disabled={busy}
                  className="h-12 px-4 rounded-[14px] bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-100 text-[13px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all"
                  aria-label="Save image"
                >
                  <DownloadIcon /> Save
                </button>
              </>
            ) : (
              <button
                onClick={download}
                disabled={busy}
                className="flex-1 h-12 rounded-[14px] bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[14px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all"
              >
                <DownloadIcon /> Download image
              </button>
            )}
            {canCopy && (
              <button
                onClick={copy}
                disabled={busy}
                className="h-12 px-4 rounded-[14px] bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-100 text-[13px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all"
                aria-label="Copy image"
              >
                <CopyIcon /> Copy
              </button>
            )}
          </div>

          {renderError && <p role="alert" className="mt-3 text-center text-xs text-rose-500">Image generation failed. Try another period or theme.</p>}
          <p className="mt-3 text-center text-[10px] text-slate-400 dark:text-slate-500">
            Image is generated on your device. Prices may be delayed.
          </p>
        </div>

        {/* Toast */}
        {toast && (
          <div
            className="absolute left-1/2 -translate-x-1/2 bottom-24 px-3.5 py-2 rounded-full bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-900 text-[12px] font-bold shadow-lg pointer-events-none"
            role="status"
          >
            {toast}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
