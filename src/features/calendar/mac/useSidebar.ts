import { useState } from 'react'
import { useMediaQuery } from '../../../lib/useMediaQuery'

/** Open on wide windows, closed on narrow ones. A manual choice lasts until that changes. */
export function useSidebar() {
  const isWide = useMediaQuery('(min-width: 1024px)')
  const [choice, setChoice] = useState({ isWide, isOpen: isWide })
  const isOpen = choice.isWide === isWide ? choice.isOpen : isWide
  const toggle = () => {
    setChoice({ isWide, isOpen: !isOpen })
  }
  return { isOpen, toggle }
}
