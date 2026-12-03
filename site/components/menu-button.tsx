'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

/**
 * The menu button of a narrow screen: shows and hides the site's links, the
 * header's two and, in the documentation, the sidebar's (by the `menu-open`
 * class on the body), and hides them again on a new page. On a wide screen
 * they are always shown and the button is not.
 *
 * The links are at the top of the page, so opening the menu scrolls there, and
 * closing it with the button or Escape scrolls back to where the reader was.
 * Escape gives the focus back to the button. A link in the menu closes it, also
 * one to this page; one opened in a new tab (a modifier or middle click) does not.
 */
export function MenuButton(): React.ReactElement {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // Where the reader was when the menu opened; null when closing it should not scroll back
  const scrollBack = useRef<number | null>(null)
  const pathname = usePathname()

  // A new page: the links have done their work
  useEffect(() => {
    scrollBack.current = null
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    document.body.classList.toggle('menu-open', open)
    if (!open) {
      if (scrollBack.current !== null) {
        window.scrollTo({ top: scrollBack.current })
        scrollBack.current = null
      }
      return
    }
    window.scrollTo({ top: 0 })
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    const onClick = (event: MouseEvent): void => {
      const newTab = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      if (!newTab && event.target instanceof Element && event.target.closest('.header-nav a, .sidebar a')) {
        scrollBack.current = null
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('click', onClick)
    }
  }, [open])

  return (
    <button
      ref={button}
      type="button"
      className="menu-button"
      // The sidebar is in the documentation only
      aria-controls={pathname.startsWith('/docs') ? 'header-nav site-nav' : 'header-nav'}
      aria-expanded={open}
      aria-label={open ? 'Close the menu' : 'Open the menu'}
      onClick={() => {
        if (!open) {
          scrollBack.current = window.scrollY
        }
        setOpen((value) => !value)
      }}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
      </svg>
    </button>
  )
}
