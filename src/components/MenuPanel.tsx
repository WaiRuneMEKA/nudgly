import { useLayoutEffect, type ComponentProps, type RefObject } from 'react'
import { prefersReducedMotion, startScene } from '../lib/motion'
import { useExitMotion } from '../lib/useExitMotion'

const SMALL = { transform: 'scale(0.2)', opacity: 0 }
const FULL = { transform: 'scale(1)', opacity: 1 }
const EXIT = { keyframes: [FULL, SMALL], options: { duration: 250 } }

interface Props extends Omit<ComponentProps<'ul'>, 'className'> {
  ref: RefObject<HTMLUListElement | null>
  /** Its width, and what happens when it does not fit */
  className: string
  /** Of the button that it belongs to */
  size?: 'touch' | 'compact'
}

/** The menu below a button of the top bar. Grows out of its button, and goes back into it. */
export function MenuPanel({ className, size = 'touch', ...props }: Props) {
  const { ref } = props
  useExitMotion(ref, EXIT)
  useLayoutEffect(() => {
    if (!ref.current || prefersReducedMotion()) return
    const scene = startScene()
    scene.animate(ref.current, [SMALL, FULL], { duration: 350 })
    scene.play()
    return scene.finish
  }, [ref])
  return (
    <ul
      {...props}
      role="menu"
      className={`absolute z-40 animate-appear ${size === 'touch' ? 'top-11 -right-[11px] origin-[calc(100%-33px)_-22px] rounded-[13px]' : 'top-8 right-0 origin-[calc(100%-14px)_-18px] rounded-[10px]'} bg-menu shadow-menu backdrop-blur-xl [&>*+*]:hairline-t ${className}`}
    />
  )
}
