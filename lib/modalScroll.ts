'use client'

import { useEffect, type RefObject } from 'react'

export function useDialogFocus(ref: RefObject<HTMLElement>, active: boolean) {
  useEffect(() => {
    const dialog = ref.current
    if (!active || !dialog) return
    const previous = document.activeElement as HTMLElement | null
    const items = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [href], [tabindex="0"]'))
    items()[0]?.focus()
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const all = items(), first = all[0], last = all[all.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }
    dialog.addEventListener('keydown', trap)
    return () => {
      dialog.removeEventListener('keydown', trap)
      requestAnimationFrame(() => { if (previous?.isConnected && !previous.closest('[inert]')) previous.focus() })
    }
  }, [ref, active])
}

// Nested dialogs share one lock. Cleanup order during session teardown must
// never restore a child's stale fixed-body styles after its parent unmounts.
let locks = 0
let restore: (() => void) | undefined
export function useModalScrollLock() {
  useEffect(() => {
    if (locks++ === 0) {
      const body = document.body, y = window.scrollY
      const { position, top, width, overflow } = body.style
      body.style.position = 'fixed'
      body.style.top = `-${y}px`
      body.style.width = '100%'
      body.style.overflow = 'hidden'
      restore = () => {
        Object.assign(body.style, { position, top, width, overflow })
        window.scrollTo(0, y)
      }
    }
    return () => { if (--locks === 0) { restore?.(); restore = undefined } }
  }, [])
}
