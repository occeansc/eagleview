'use client'

import { useEffect, useRef, type RefObject } from 'react'

/**
 * Horizontal swipe, deliberately NOT a drag: nothing follows the finger and no
 * layout is touched mid-gesture. We only watch the touch start and end, then
 * decide once, on release, whether it was a clear sideways flick.
 */

export interface SwipeSample {
  dx: number          // end.x - start.x (px)
  dy: number          // end.y - start.y (px)
  dt: number          // ms between down and up
  startX: number      // where the touch began (px from the left of the viewport)
  viewportW: number
}

export type SwipeDirection = 'left' | 'right' | null

const MIN_DISTANCE   = 64    // a deliberate swipe
const FAST_DISTANCE  = 36    // a short flick is fine if it is quick…
const FAST_SPEED     = 0.45  // …px per ms
const MAX_DURATION   = 700   // slow, hesitant movements are not swipes
const AXIS_RATIO     = 1.8   // mostly horizontal, so vertical scrolling never triggers it
const EDGE_GUARD     = 16    // leave the OS edge-back gesture alone

export function classifySwipe({ dx, dy, dt, startX, viewportW }: SwipeSample): SwipeDirection {
  if (![dx, dy, dt, startX, viewportW].every(Number.isFinite)) return null
  if (dt <= 0 || dt > MAX_DURATION) return null
  if (startX < EDGE_GUARD || startX > viewportW - EDGE_GUARD) return null
  const ax = Math.abs(dx), ay = Math.abs(dy)
  if (ax < (ax / dt > FAST_SPEED ? FAST_DISTANCE : MIN_DISTANCE)) return null
  if (ax < ay * AXIS_RATIO) return null
  return dx < 0 ? 'left' : 'right'
}

interface Handlers {
  onLeft?:  () => void
  onRight?: () => void
}

/** Touch-only release navigation. Keep the current callbacks without rebinding
 * mid-gesture; controls and nested native scrollers never start a gesture.
 * Only a completed swipe suppresses its following compatibility click. */
export function useHorizontalSwipe(ref: RefObject<HTMLElement>, handlers: Handlers, enabled = true) {
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return

    el.setAttribute('data-swipe-surface', '')

    let id: number | null = null
    let x0 = 0, y0 = 0, t0 = 0

    const down = (e: PointerEvent) => {
      if (!e.isPrimary) { id = null; return }
      if (e.pointerType !== 'touch') return
      if (window.getSelection()?.toString()) return
      if ((e.target as Element | null)?.closest?.('[data-no-swipe], input, textarea, select, button, [contenteditable], [role=slider]')) return
      id = e.pointerId; x0 = e.clientX; y0 = e.clientY; t0 = e.timeStamp
    }
    let suppressClickUntil = 0
    const click = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntil) { e.preventDefault(); e.stopImmediatePropagation() }
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      id = null
      const dir = classifySwipe({
        dx: e.clientX - x0, dy: e.clientY - y0, dt: e.timeStamp - t0,
        startX: x0, viewportW: window.innerWidth,
      })
      if (dir) suppressClickUntil = performance.now() + 400
      if (dir === 'left') latest.current.onLeft?.()
      else if (dir === 'right') latest.current.onRight?.()
    }
    const cancel = () => { id = null }

    el.addEventListener('click', click, true)
    el.addEventListener('pointerdown', down, { passive: true })
    el.addEventListener('pointerup', up, { passive: true })
    el.addEventListener('pointercancel', cancel, { passive: true })
    return () => {
      el.removeEventListener('click', click, true)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      el.removeAttribute('data-swipe-surface')
    }
  }, [ref, enabled])
}
