import type { Metadata } from 'next'
import { createSupabaseClient } from '@/lib/supabase'
import HeatmapClient from './HeatmapClient'
import type { Sector, Benchmark } from '@/lib/types'
import { assertFeed } from '@/lib/feed'

export const metadata: Metadata = { title: 'Heatmap' }
export const revalidate = 300

export default async function HeatmapPage() {
  const supabase = createSupabaseClient()
  const [{ data: sectors, error: sectorsError }, { data: benchmarks, error: benchmarksError }] = await Promise.all([
    supabase.from('sectors').select('*'),
    supabase.from('benchmarks').select('*'),
  ])
  assertFeed((sectors ?? []).length, sectorsError || benchmarksError)
  return (
    <main className="min-h-dvh">
      <HeatmapClient
        sectors={(sectors ?? []) as Sector[]}
        benchmarks={(benchmarks ?? []) as Benchmark[]}
      />
    </main>
  )
}
