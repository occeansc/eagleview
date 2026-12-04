'use client'

import { useCallback, useEffect } from 'react'
import type { Benchmark, Period } from '@/lib/types'
import { buildBenchmarkSnapshotData, renderBenchmarkSnapshot, BENCHMARK_META } from '@/lib/benchmarkSnapshot'
import type { SnapshotTheme } from '@/lib/shareSnapshot'
import StoredShareSheet from './StoredShareSheet'

interface Props {
  benchmark: Benchmark
  period: Period
  onClose: () => void
  returnFocus: { current: HTMLElement | null }
}

export default function BenchmarkShareSheet({ benchmark, ...props }: Props) {
  // The portal sits outside the dashboard. Restore pre-existing inert state on
  // close/session teardown, without leaving focusable background controls.
  useEffect(() => {
    const background = Array.from(document.body.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.getAttribute('role') !== 'dialog' && !['SCRIPT', 'STYLE'].includes(el.tagName))
    const previous = background.map(el => el.hasAttribute('inert'))
    background.forEach(el => el.setAttribute('inert', ''))
    return () => background.forEach((el, i) => { if (!previous[i]) el.removeAttribute('inert') })
  }, [])
  const getValue = useCallback((period: Period) => buildBenchmarkSnapshotData(benchmark, period).value, [benchmark])
  const renderImage = useCallback((period: Period, theme: SnapshotTheme) =>
    renderBenchmarkSnapshot({ ...buildBenchmarkSnapshotData(benchmark, period), theme }), [benchmark])
  const slug = benchmark.ticker.replace(/[^a-zA-Z0-9.-]+/g, '').toLowerCase()
  return <StoredShareSheet {...props} name={BENCHMARK_META[benchmark.ticker]?.name ?? benchmark.name} kind="market pulse"
    filenamePrefix={`eagleview-market-pulse-${slug}`} note="Image is generated on your device."
    getValue={getValue} renderImage={renderImage} />
}
