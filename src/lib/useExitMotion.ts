import { useLayoutEffect, type RefObject } from 'react'
import { FADE, getGhostHost, prefersReducedMotion, startScene } from './motion'

interface Exit {
  keyframes: Keyframe[]
  options?: KeyframeAnimationOptions
}

/** Shows an element a little longer when React removes it. Its exit must not change. */
export function useExitMotion(element: RefObject<HTMLElement | null>, exit: Exit) {
  useLayoutEffect(() => {
    const removed = element.current
    if (!removed) return
    return () => {
      const box = removed.getBoundingClientRect()
      const host = getGhostHost(removed)
      const origin = host?.getBoundingClientRect()
      queueMicrotask(() => {
        // It is still there when React only runs the effect again.
        if (removed.isConnected || !host?.isConnected || !origin || box.height === 0) return
        const scene = startScene(undefined, new Map([[host, origin]]))
        scene.addGhost(host, removed, box)
        if (prefersReducedMotion()) {
          scene.animate(removed, [{ opacity: 1 }, { opacity: 0 }], FADE)
        } else scene.animate(removed, exit.keyframes, exit.options)
      })
    }
  }, [element, exit])
}
