import type { TickerInfo } from '@/app/api/ticker-info/[symbol]/route'
import { formatPrice, formatSigned } from '@/lib/types'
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

const tile  = 'rounded-[12px] px-3 py-2.5 bg-slate-50 dark:bg-white/5 border border-slate-200/60 dark:border-white/10'
const label = 'text-[8px] font-bold tracking-[0.07em] uppercase text-slate-400 dark:text-slate-500 mb-1'
const value = 'text-[14px] font-bold text-slate-800 dark:text-slate-200 tabular-nums'
const up   = 'text-emerald-700 dark:text-emerald-300'
const down = 'text-rose-700 dark:text-rose-300'

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const tone = (v: number | null | undefined) => (!num(v) || v === 0 ? 'text-slate-500 dark:text-slate-400' : v > 0 ? up : down)

// Rendered by the modal and regression tests using the approved tile design.
export default function TickerKeyStats({ info, loading }: { info: TickerInfo | null; loading: boolean }) {
  const priceToBook = positiveNumber(info?.priceToBook)
  const t = info?.technicals ?? null
  const usd = t?.currency === 'USD'
  const mas: [string, number | null | undefined][] = [
    ['20D', t?.ma20DistPct], ['50D', t?.ma50DistPct], ['200D', t?.ma200DistPct],
  ]

  return (
    <div className="px-5 pb-5">
      <div className="h-px bg-slate-100 dark:bg-white/10 mb-4" />
      <p className="text-[8px] font-bold tracking-[0.10em] uppercase text-slate-400 dark:text-slate-500 mb-3">
        Key Stats
      </p>

      {loading ? (
        <div className="grid grid-cols-2 gap-2.5 animate-pulse">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => (
            <div key={i} className={`h-14 rounded-[12px] bg-slate-100 dark:bg-white/5 ${i > 7 ? 'col-span-2' : ''}`} />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <div className={tile}>
              <p className={label}>Market Cap</p>
              <p className={value}>{info?.marketCap ?? '—'}</p>
            </div>

            <div className={tile}>
              <p className={label}>P/E Ratio</p>
              <p className={value}>{info?.peRatio != null ? `${info.peRatio}x` : '—'}</p>
            </div>

            <div className={tile}>
              <p className={label}>P/B Ratio</p>
              <p className={value}>{priceToBook !== null ? `${priceToBook.toFixed(2)}x` : 'N/A'}</p>
            </div>

            <div className={tile}>
              <p className={label}>Next Earnings</p>
              <div className="flex items-center gap-1.5">
                <p className={value}>{info?.nextEarnings ? fmtEarningsDate(info.nextEarnings) : '—'}</p>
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

          <p className="text-[8px] font-bold tracking-[0.10em] uppercase text-slate-400 dark:text-slate-500 mt-5 mb-3">
            Trading Stats
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <div className={tile}>
              <p className={label}>Volatility · 20D ann.</p>
              <p className={value}>{num(t?.volatility20) ? `${t.volatility20.toFixed(1)}%` : 'N/A'}</p>
            </div>

            <div className={tile}>
              <p className={label}>ATR · 14D</p>
              <p className={value}>{num(t?.atr14Pct) ? `${t.atr14Pct.toFixed(1)}%` : 'N/A'}</p>
            </div>

            <div className={tile}>
              <p className={label}>Relative Volume</p>
              <p className={value}>{num(t?.relVolume) ? `${t.relVolume.toFixed(2)}x` : 'N/A'}</p>
            </div>

            <div className={tile}>
              <p className={label}>RSI · 14D</p>
              <p className={value}>{num(t?.rsi14) ? Math.round(t.rsi14) : 'N/A'}</p>
            </div>

            <div className={`${tile} col-span-2`}>
              <p className={`${label} mb-1.5`}>Distance from average</p>
              <div className="grid grid-cols-3 gap-2">
                {mas.map(([name, v]) => (
                  <div key={name}>
                    <p className="text-[9px] font-semibold text-slate-400 dark:text-slate-500">{name}</p>
                    <p className={`text-[13px] font-bold tabular-nums ${tone(v)}`}>{num(v) ? formatSigned(v, 1, '%') : 'N/A'}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className={`${tile} col-span-2`}>
              <div className="flex items-baseline justify-between mb-1.5">
                <p className={`${label} mb-0`}>52W Range</p>
                <p className="text-[9px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
                  {num(t?.fromHigh52) ? `${formatSigned(t.fromHigh52, 1, '%')} from high` : ' '}
                </p>
              </div>
              <div
                className="relative h-1.5 rounded-full bg-slate-200/70 dark:bg-white/10"
                role="img"
                aria-label={num(t?.rangePos52) ? `Price at ${Math.round(t.rangePos52)}% of its 52 week range` : '52 week range unavailable'}
              >
                {num(t?.rangePos52) && (
                  <span
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-indigo-500 border-2 border-white dark:border-slate-900 shadow"
                    style={{ left: `${Math.min(100, Math.max(0, t.rangePos52))}%` }}
                  />
                )}
              </div>
              <div className="flex justify-between mt-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                <span>{usd && num(t?.low52) ? formatPrice(t.low52) : '—'}</span>
                <span>{usd && num(t?.high52) ? formatPrice(t.high52) : '—'}</span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
