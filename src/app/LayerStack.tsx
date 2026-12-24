import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react'
import { useLocation, useRoutes, type RouteObject } from 'react-router'
import { forgetTraversal, isShownByBrowser } from '../lib/browserTransition'
import { finishScenes } from '../lib/motion'
import { playLayers, rememberLayer, type LayerMotion } from './layerMotion'
import {
  getLayers,
  isSearch,
  LayerContext,
  useLayer,
  useLeave,
  type Layer,
  type PullDown,
} from './layers'
import { useIsLandscape, useLayout } from './useLayout'
import { useSheetPull } from './useSheetPull'

/** In case that going back does not happen, closing works again after that time. */
const LEAVE_LIMIT_MS = 1000

function Pages({ routes, layer }: { routes: RouteObject[]; layer: Layer }) {
  return useRoutes(routes, layer.location)
}

interface FrameProps {
  layer: Layer
  isTop: boolean
  isBehindSheet: boolean
  /** Below another page, which covers all of it */
  isHidden: boolean
  isBottom: boolean
  children: ReactNode
}

function Frame({ layer, isTop, isBehindSheet, isHidden, isBottom, children }: FrameProps) {
  const root = useRef<HTMLDivElement>(null)
  const lastFocus = useRef<HTMLElement | null>(null)
  const isLandscape = useIsLandscape()
  const layout = useLayout()
  const isCard = layout === 'phone' && !isLandscape
  const isSheet = layer.kind === 'sheet'
  const { close, pullDownRef } = useLayer()

  // Before the one of useSheetPull, which forgets how far the sheet was pulled.
  useLayoutEffect(() => {
    const element = root.current
    return () => {
      if (element) rememberLayer(element)
    }
  }, [])
  useSheetPull({
    sheet: root,
    isEnabled: isSheet && isCard && isTop,
    onDismiss() {
      if (!pullDownRef.current?.isBlocked) return close()
      pullDownRef.current.ask()
      return false
    },
  })

  // The focus moves into what opens, and back to where it was.
  useLayoutEffect(() => {
    if (!isTop) return
    const previous = lastFocus.current
    if (previous?.isConnected) previous.focus({ preventScroll: true })
    else if (
      !isBottom &&
      !root.current?.contains(document.activeElement) &&
      // See openKeyboard. The page takes the focus from there itself.
      !document.activeElement?.matches('[data-opens-keyboard]')
    ) {
      root.current?.focus({ preventScroll: true })
    }
  }, [isTop, isBottom])

  let motion: LayerMotion = layout === 'mac' ? 'fade' : 'push'
  let position = 'inset-0'
  if (isSheet) {
    motion = 'sheet'
    if (isCard) position = 'inset-x-0 top-(--sheet-top) bottom-0 rounded-t-[10px]'
    else if (layout === 'mac') {
      position = 'inset-x-0 top-8 bottom-8 mx-auto max-w-[560px] rounded-[10px]'
    }
  } else if (isSearch(layer)) motion = 'search'
  const isBehindCard = isBehindSheet && isCard
  return (
    <>
      {isSheet && !isCard && (
        <div aria-hidden data-backdrop className="absolute inset-0 bg-sheet-dim" />
      )}
      <div
        ref={root}
        data-layer={motion}
        data-card={isSheet && isCard ? '' : undefined}
        tabIndex={-1}
        inert={!isTop}
        aria-hidden={!isTop || undefined}
        {...(isSheet && {
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': 'sheet-title',
        })}
        onFocus={(event) => {
          if (event.target !== root.current) lastFocus.current = event.target
        }}
        className={`absolute isolate origin-top overflow-hidden outline-none ${position} ${isSheet ? 'bg-bg-grouped' : ''} ${isHidden ? 'invisible' : ''} ${isBehindCard ? '[transform:translateY(var(--sheet-behind-top))_scale(0.92)] rounded-t-[11px]' : ''}`}
      >
        {children}
        <div data-ghosts className="pointer-events-none absolute inset-0 z-40 overflow-hidden" />
        <div
          aria-hidden
          data-dim
          className={`pointer-events-none absolute inset-0 z-50 bg-sheet-behind ${isBehindCard ? '' : 'opacity-0'}`}
        />
      </div>
    </>
  )
}

interface Tap {
  x: number
  y: number
  ms: number
}

const isDoubleTap = (first: Tap, second: Tap) =>
  second.ms - first.ms < 400 && Math.hypot(second.x - first.x, second.y - first.y) < 30

interface ControlsProps {
  layerKey: string
  isTop: boolean
  onClose: (key: string) => boolean
  children: ReactNode
}

function LayerControls({ layerKey, isTop, onClose, children }: ControlsProps) {
  const pullDownRef: RefObject<PullDown | null> = useRef(null)
  const control = useMemo(
    () => ({ isTop, close: () => onClose(layerKey), pullDownRef }),
    [isTop, onClose, layerKey],
  )
  return <LayerContext value={control}>{children}</LayerContext>
}

/**
 * The pages that are open, on top of each other. Only the one at the top can be used. The address
 * alone decides which ones there are. Their motion comes after that, see layerMotion.
 */
export function LayerStack({ routes }: { routes: RouteObject[] }) {
  const location = useLocation()
  const leave = useLeave()
  const layers = getLayers(location)
  const top = layers.at(-1)
  const count = layers.length
  const root = useRef<HTMLDivElement>(null)

  const latestLeave = useRef(leave)
  const latestKey = useRef(location.key)
  /** The layer that is on its way out, because the address changes a moment later */
  const leavingKey = useRef<string>(undefined)
  const shownCount = useRef<number>(undefined)
  const tapped = useRef<Element | null>(null)
  const lastTap = useRef<Tap | null>(null)
  /** The tap that has closed a layer */
  const closingTap = useRef<Tap | null>(null)
  useLayoutEffect(() => {
    latestLeave.current = leave
    latestKey.current = location.key
  })
  useLayoutEffect(() => {
    const before = shownCount.current
    shownCount.current = count
    leavingKey.current = undefined
    if (!root.current || before === undefined || before === count) return
    // The item that was opened keeps its color until its page closes.
    if (count > before) tapped.current?.setAttribute('data-opened', '')
    else {
      closingTap.current = lastTap.current
      const top = [...root.current.querySelectorAll(':scope > [data-layer]:not([data-ghost])')].at(
        -1,
      )
      // A copy that still moves away can have it too.
      for (const element of top?.querySelectorAll('[data-opened]') ?? []) {
        element.removeAttribute('data-opened')
      }
    }
    tapped.current = null
    if (isShownByBrowser(location.key)) return
    playLayers(root.current, count > before ? 'opened' : 'closed')
  }, [location.key, count])
  // After the pages in it, whose effects run first.
  useLayoutEffect(forgetTraversal, [location.key])

  // The places that were measured are wrong after turning the phone.
  useEffect(() => {
    let width = window.innerWidth
    const handleResize = () => {
      if (window.innerWidth === width) return
      width = window.innerWidth
      finishScenes()
    }
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      finishScenes()
    }
  }, [])

  const closeLayer = useCallback((key: string) => {
    if (key !== latestKey.current) return false
    if (leavingKey.current === key) return true
    leavingKey.current = key
    window.setTimeout(() => {
      if (leavingKey.current === key) leavingKey.current = undefined
    }, LEAVE_LIMIT_MS)
    latestLeave.current()
    return true
  }, [])

  return (
    <div
      ref={root}
      onClickCapture={(event) => {
        const { target, clientX: x, clientY: y, timeStamp: ms } = event
        // The second tap of two on a button must not reach what is behind it, while it still shows.
        if (
          closingTap.current &&
          isDoubleTap(closingTap.current, { x, y, ms }) &&
          root.current?.querySelector(':scope > [data-ghost]')
        ) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        lastTap.current = { x, y, ms }
        tapped.current =
          target instanceof Element ? target.closest('.press-row, .press-item') : null
      }}
      className={`relative h-full overflow-hidden ${top?.kind === 'sheet' ? 'bg-sheet-backdrop' : ''}`}
    >
      {layers.map((layer, index) => {
        const isTop = layer === top
        return (
          <LayerControls
            key={index}
            layerKey={layer.location.key}
            isTop={isTop}
            onClose={closeLayer}
          >
            <Frame
              layer={layer}
              isTop={isTop}
              isBottom={index === 0}
              isBehindSheet={layers[index + 1]?.kind === 'sheet'}
              isHidden={layers
                .slice(index + 1)
                .some((other) => other.kind === 'page' && !isSearch(other))}
            >
              <Suspense>
                <Pages routes={routes} layer={layer} />
              </Suspense>
            </Frame>
          </LayerControls>
        )
      })}
    </div>
  )
}
