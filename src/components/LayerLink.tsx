import type { ComponentProps } from 'react'
import { Link } from 'react-router'
import { useStateOnTop } from '../app/layers'

/** A link that opens on top of the current page. */
export function LayerLink(props: Omit<ComponentProps<typeof Link>, 'state'>) {
  return <Link {...props} state={useStateOnTop()} />
}
