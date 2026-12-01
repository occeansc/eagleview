import type { TickerInfo } from '@/app/api/ticker-info/[symbol]/route'
import { formatPrice } from '@/lib/types'
import { positiveNumber } from '@/lib/ticker-stats'
import { SunIcon, MoonIcon } from './Icons'

function fmtEarningsDate(iso: string): string {
  // This modal is the only surface that adds the weekday; other earnings views
  // retain their existing date formats. Local midnight prevents date-only
  // earnings values from shifting to the previous calendar day by time zone.
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

// Rendered by the modal and regression tests using the approved tile design.
export default function TickerKeyStats({ info, loading }: { info: TickerInfo | null; loading: boolean }) {
  const priceToBook = positiveNumber(info?.priceToBook)
  const average200 = positiveNumber(info?.twoHundredDayAverage)

  return (
    <div className="px-5 pb-5">
      <div className="h-px bg-slate-100 dark:bg-white/10 mb-4" />
      <p className="text-[8px] font-bold tracking-[0.10em] uppercase text-slate-400 dark:text-slate-500 mb-3">
        Key Stats
      </p>

      {loading ? (
        <div className="grid grid-cols-2 gap-2.5 animate-pulse">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} className="h-14 rounded-[12px] bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
            <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">
              Market Cap
            </p>
            <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {info?.marketCap ?? '—'}
            </p>
          </div>

          <div className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
            <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">
              P/E Ratio
            </p>
            <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {info?.peRatio != null ? `${info.peRatio}x` : '—'}
            </p>
          </div>

          <div className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
            <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">
              P/B Ratio
            </p>
            <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {priceToBook !== null ? `${priceToBook.toFixed(2)}x` : 'N/A'}
            </p>
          </div>

          <div className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
            <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">
              200D MA
            </p>
            <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {average200 !== null ? formatPrice(average200) : 'N/A'}
            </p>
          </div>

          <div className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
            <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">
              52W High
            </p>
            <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {info?.week52High != null ? formatPrice(info.week52High) : '—'}
            </p>
          </div>

          <div className="rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
            <p className="text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1">
              Next Earnings
            </p>
            <div className="flex items-center gap-1.5">
              <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                {info?.nextEarnings ? fmtEarningsDate(info.nextEarnings) : '—'}
              </p>
              {info?.earningsTime === 'bmo' && (
                <span className="flex items-center gap-0.5 text-[8px] font-bold bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-200/50 dark:border-amber-500/25 px-1.5 py-0.5 rounded-full shrink-0">
                  <SunIcon size={8} /> BMO
                </span>
              )}
              {info?.earningsTime === 'amc' && (
                <span className="flex items-center gap-0.5 text-[8px] font-bold bg-sky-50 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-200/50 dark:border-sky-500/25 px-1.5 py-0.5 rounded-full shrink-0">
                  <MoonIcon size={8} /> AMC
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
