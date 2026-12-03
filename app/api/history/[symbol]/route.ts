import { NextRequest, NextResponse } from 'next/server'
import { RANGE_QUERY, isHistoryRange, isHistorySymbol, parseYahooChart } from '@/lib/history'
import type { HistoryPayload, HistoryRange } from '@/lib/history'

const warm = new Map<string, { payload: HistoryPayload; at: number }>()
const pending = new Map<string, Promise<HistoryPayload | null>>()
const TTL = 5 * 60_000
const MAX_BYTES = 2_000_000

async function fetchChart(symbol: string, range: HistoryRange): Promise<HistoryPayload | null> {
  const q = RANGE_QUERY[range]
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 6000)
    try {
      // Fixed origin, allowlisted symbol/range, no redirects: no user-controlled
      // URL or redirect can turn this route into an internal-network fetch.
      const res = await fetch(`https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${q.range}&interval=${q.interval}&includePrePost=false`, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        cache: 'no-store', redirect: 'error', signal: ctrl.signal,
      })
      if (!res.ok || !res.body || Number(res.headers.get('content-length')) > MAX_BYTES) {
        await res.body?.cancel()
        continue
      }
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > MAX_BYTES) { await reader.cancel(); throw new Error('Response too large') }
          chunks.push(value)
        }
      } finally { reader.releaseLock() }
      const bytes = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
      const parsed = parseYahooChart(JSON.parse(new TextDecoder().decode(bytes)), symbol, range)
      if (parsed) return parsed
    } catch {
      // Provider errors are deliberately isolated from ticker info and never
      // replaced with generated prices or an unrelated instrument.
    } finally { clearTimeout(timer) }
  }
  return null
}

export async function GET(req: NextRequest, { params }: { params: { symbol: string } }) {
  const query = new URL(req.url).searchParams
  const rawSymbol = params.symbol
  const symbol = typeof rawSymbol === 'string' && /^[A-Za-z0-9][A-Za-z0-9.\-]{0,11}$/.test(rawSymbol) ? rawSymbol.toUpperCase() : ''
  const range = query.get('range') ?? '3M'
  const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
  if (req.url.length > 512 || !isHistorySymbol(symbol) || !isHistoryRange(range) || query.getAll('range').length > 1 || Array.from(query.keys()).some(k => k !== 'range')) {
    return error('bad request', 400)
  }
  const key = `${symbol}:${range}`
  const cached = warm.get(key)
  const respond = (payload: HistoryPayload, cache: string) => NextResponse.json(payload, {
    headers: { 'X-Cache': cache, 'Cache-Control': 'private, no-store' },
  })
  if (cached && Date.now() - cached.at < TTL) return respond(cached.payload, 'HIT')
  warm.delete(key)
  let task = pending.get(key)
  if (!task) {
    if (pending.size >= 16) return error('busy; try again shortly', 503)
    task = fetchChart(symbol, range)
    pending.set(key, task)
  }
  let payload: HistoryPayload | null
  try { payload = await task } finally { pending.delete(key) }
  if (!payload) return error('history unavailable', 502)
  if (warm.size >= 400) warm.delete(warm.keys().next().value as string)
  warm.set(key, { payload, at: Date.now() })
  return respond(payload, 'MISS')
}
