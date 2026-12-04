'use client'

import { useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Benchmark, Period, getPeriodValue } from '@/lib/types'
import { BarChartIcon, LineChartIcon, BuildingIcon, GlobeIcon, DollarIcon, BitcoinIcon } from './Icons'

const BenchmarkShareSheet = dynamic(() => import('./BenchmarkShareSheet'), { ssr: false })

interface Props {
  benchmarks: Benchmark[]
  period:     Period
}

const DISPLAY_ORDER = ['^GSPC', '^IXIC', '^DJI', 'EFA', 'BTC-USD', 'DX-Y.NYB']

const META: Record<string, {
  Icon: React.ComponentType<{ size?: number; className?: string }>
  short: string
}> = {
  '^GSPC': { Icon: BarChartIcon,  short: 'S&P 500'    },
  '^IXIC': { Icon: LineChartIcon, short: 'Nasdaq'      },
  '^DJI':  { Icon: BuildingIcon,  short: 'Dow'         },
  'EFA':   { Icon: GlobeIcon,     short: 'Intl Dev'    },
  'DX-Y.NYB': { Icon: DollarIcon,  short: 'DXY'         },
  'BTC-USD':  { Icon: BitcoinIcon, short: 'BTC'      },
}

function formatBenchmarkPrice(price: number | null | undefined, ticker: string): string {
  if (price == null || !Number.isFinite(price) || price <= 0) return '—'
  const value = price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${ticker === 'EFA' || ticker === 'BTC-USD' ? '$' : ''}${value}`
}

export default function BenchmarkBar({ benchmarks, period }: Props) {
  const [selected, setSelected] = useState<string | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const selectedBenchmark = benchmarks.find(b => b.ticker === selected)
  if (!benchmarks.length) return null

  // Database reads have no guaranteed order; never mutate the caller's array.
  const rank = (ticker: string) => {
    const index = DISPLAY_ORDER.indexOf(ticker)
    return index === -1 ? DISPLAY_ORDER.length : index
  }
  const orderedBenchmarks = [...benchmarks].sort((a, b) =>
    rank(a.ticker) - rank(b.ticker) || a.ticker.localeCompare(b.ticker))

  return (
    <div className="mb-7">
      <div className="flex items-center justify-between mb-3 px-0.5">
        <p className="text-[10px] font-bold tracking-[0.10em] text-slate-400 dark:text-slate-500 uppercase">
          Market Pulse
        </p>
        <span className="text-[9px] text-slate-400 dark:text-slate-500 font-semibold uppercase tracking-wide hidden sm:block opacity-70">
          Via Yahoo Finance
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {orderedBenchmarks.map(b => {
          const raw = getPeriodValue(b, period)
          const val = typeof raw === 'number' && Number.isFinite(raw) ? raw : null
          const pos  = val !== null && val >= 0
          const meta = META[b.ticker] ?? { Icon: BarChartIcon, short: b.name }
          const { Icon } = meta

          // Magnitude-aware glow — benchmarks are smaller-scale than sectors
          const mag       = Math.abs(val ?? 0)
          const baseAlpha = Math.min(0.08 + (mag / 50) * 0.18, 0.28)
          const hoverAlpha = Math.min(baseAlpha + 0.14, 0.42)
          const rgb       = pos ? '16,185,129' : '244,63,94'
          const baseGlow  = `radial-gradient(circle at top right, rgba(${rgb},${baseAlpha.toFixed(2)}) 0%, transparent 60%)`
          const hoverGlow = `radial-gradient(circle at top right, rgba(${rgb},${hoverAlpha.toFixed(2)}) 0%, transparent 68%)`

          return (
            <button
              key={b.ticker}
              type="button"
              aria-label={`Share ${meta.short} market pulse snapshot`}
              aria-haspopup="dialog"
              onClick={e => { returnFocus.current = e.currentTarget; setSelected(b.ticker) }}
              className={`bench-tile relative rounded-[20px] px-4 py-3.5 overflow-hidden group ${
                pos ? 'border-emerald-100/60' : 'border-rose-100/60'
              } text-left w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950`}
            >
              {/* Base glow — magnitude-aware, always visible */}
              <span
                className="absolute inset-0 rounded-[20px] overflow-hidden pointer-events-none"
                style={{ background: baseGlow }}
              />
              {/* Hover glow — amplified */}
              <span
                className="absolute inset-0 rounded-[20px] overflow-hidden pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-500"
                style={{ background: hoverGlow }}
              />

              {/* Name + icon row */}
              <span className="flex items-center justify-between mb-1.5 relative z-10">
                <span className="text-[9px] font-bold tracking-[0.09em] uppercase text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200 transition-colors">
                  {meta.short}
                </span>
                <Icon
                  size={13}
                  className={`opacity-70 group-hover:opacity-100 transition-opacity ${
                    pos ? 'text-emerald-500' : 'text-rose-400'
                  }`}
                />
              </span>

              {/* Shared baseline; wrap only if unusually long values need room. */}
              <span className="relative z-10 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span className={`font-mono font-bold text-[18px] tracking-tight leading-none tabular-nums relative z-10 ${
                val === null ? 'text-slate-300 dark:text-slate-600'
                  : pos ? 'text-emerald-600 dark:text-emerald-400 group-hover:text-emerald-700 dark:group-hover:text-emerald-300'
                  : 'text-rose-600 dark:text-rose-400 group-hover:text-rose-700 dark:group-hover:text-rose-300'
              } transition-colors`}>
                {val !== null ? `${pos ? '+' : ''}${val.toFixed(2)}%` : '—'}
              </span>
              <span className="ml-auto whitespace-nowrap text-right text-[8px] leading-none font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {formatBenchmarkPrice(b.price, b.ticker)}
              </span>
              </span>
            </button>
          )
        })}
      </div>
      {selectedBenchmark && <BenchmarkShareSheet key={selectedBenchmark.ticker} benchmark={selectedBenchmark} period={period}
        onClose={() => setSelected(null)} returnFocus={returnFocus} />}
    </div>
  )
}
