/* Stored sector snapshots share the same export lifecycle as Market Pulse. */
'use client'

import { useCallback } from 'react'
import type { Benchmark, Period, Sector, SectorHolding } from '@/lib/types'
import { buildSectorSnapshotData, renderSectorSnapshot } from '@/lib/sectorSnapshot'
import type { SnapshotTheme } from '@/lib/shareSnapshot'
import StoredShareSheet from './StoredShareSheet'

interface Props {
  sector: Sector
  holdings: SectorHolding[]
  benchmarks: Benchmark[]
  period: Period
  onClose: () => void
  returnFocus?: { current: HTMLElement | null }
}

export default function SectorShareSheet({ sector, holdings, benchmarks, ...props }: Props) {
  const getValue = useCallback((period: Period) => buildSectorSnapshotData(sector, holdings, benchmarks, period).value, [sector, holdings, benchmarks])
  const renderImage = useCallback((period: Period, theme: SnapshotTheme) => {
    const stamp = sector.updated_at ? new Date(sector.updated_at) : null
    return renderSectorSnapshot({
      name: sector.name, assetCount: sector.stock_count ?? (holdings.length || null),
      ...buildSectorSnapshotData(sector, holdings, benchmarks, period), theme,
      asOf: stamp && Number.isFinite(stamp.getTime()) ? stamp : null,
    })
  }, [sector, holdings, benchmarks])
  const slug = sector.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return <StoredShareSheet {...props} name={sector.name} kind="sector" filenamePrefix={`eagleview-sector-${slug}`}
    note="Image is generated on your device. Sector returns are equal-weighted." getValue={getValue} renderImage={renderImage} />
}
