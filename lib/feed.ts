/** Fail the render when the data feed failed or came back empty, so ISR keeps serving the last
 *  good page instead of caching an empty one for five minutes. Never throws while `next build`
 *  runs (the database may be unreachable on the build machine); the first runtime request then
 *  fills the page.
 *  `error` is a failed query. `count` is the row count; pass `allowEmpty` when zero rows is a
 *  legitimate answer and only a failed query should stop the render. */
export function assertFeed(count: number, error?: unknown, allowEmpty = false) {
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  if (error) throw new Error('Market data unavailable')
  if (count > 0 || allowEmpty) return
  throw new Error('Market data unavailable')
}
