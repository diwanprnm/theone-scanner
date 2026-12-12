import { useEffect, useRef } from 'react'

/**
 * Sheet plumbing for the two bottom sheets: Escape closes, focus moves into the
 * panel and back out on close, and Tab stays inside while it is open.
 * `onClose` is held in a ref so an inline arrow does not re-run the effect.
 */
export function useSheet<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    if (!open) return
    const panel = ref.current
    if (!panel) return
    const restore = document.activeElement as HTMLElement | null

    const items = () =>
      [...panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href]')]

    // Focus the panel, not the first field: focusing an input would raise the
    // soft keyboard on open. Tab from here lands on the first control.
    panel.focus()
    ;panel.querySelector<HTMLElement>('[data-sheet-focus]')?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close.current()
        return
      }
      if (e.key !== 'Tab') return
      const list = items()
      if (!list.length) return
      const i = list.indexOf(document.activeElement as HTMLElement)
      // i === -1 means focus is on the panel itself: let Tab move in on its own.
      // Forcing it to index 0 twice is what made the empty Library cycle.
      if (i === -1) return
      if (e.shiftKey && i === 0) {
        e.preventDefault()
        list[list.length - 1].focus()
      } else if (!e.shiftKey && i === list.length - 1) {
        e.preventDefault()
        list[0].focus()
      }
    }

    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', onKey)
      restore?.focus?.()
    }
  }, [open])

  return ref
}
