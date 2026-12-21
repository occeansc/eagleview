import type { Metadata } from 'next'
import { createSupabaseClient } from '@/lib/supabase'
import EarningsClient from './EarningsClient'
import { assertFeed } from '@/lib/feed'
import { newYorkToday } from '@/lib/earningsDates'
import type { TickerEarnings, SectorHolding } from '@/lib/types'

export const metadata: Metadata = { title: 'Earnings' }
export const revalidate = 300

export default async function EarningsPage() {
  const supabase = createSupabaseClient()
  const today = newYorkToday()
  const [earningsRes, holdingsRes] = await Promise.all([
    supabase
      .from('ticker_earnings')
      .select('*')
      .not('earnings_date', 'is', null)
      .gte('earnings_date', today)
      .order('earnings_date', { ascending: true }),
    supabase.from('sector_holdings').select('*, sectors(name)'),
  ])

  // A failed query must not become a cached "no earnings" page: the last good page stays up.
  assertFeed(0, earningsRes.error || holdingsRes.error, true)
  return (
    <main className="min-h-dvh">
      <EarningsClient
        today={today}
        earnings={(earningsRes.data ?? []) as TickerEarnings[]}
        holdings={(holdingsRes.data ?? []) as (SectorHolding & { sectors: { name: string } })[]}
      />
    </main>
  )
}
