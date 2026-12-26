import type { ComponentProps } from 'react'
import { Link, useLocation } from 'react-router'
import { useStateOnTop } from '../app/layers'

/** A link that opens on top of the current page. */
export function LayerLink({ onClick, ...props }: Omit<ComponentProps<typeof Link>, 'state'>) {
  const { pathname } = useLocation()
  return (
    <Link
      {...props}
      state={useStateOnTop()}
      onClick={(event) => {
        // The first of two quick clicks has opened something, which is not drawn yet. Another one on top
        // of it could not be closed.
        if (window.location.pathname === pathname) onClick?.(event)
        else event.preventDefault()
      }}
    />
  )
}
