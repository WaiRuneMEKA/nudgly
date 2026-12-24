import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLocation, useRoutes, type RouteObject } from 'react-router'
import { prefersReducedMotion } from '../lib/motion'
import { getLayers, LayerContext, useLeave, type Layer } from './layers'
import { useIsLandscape, useLayout } from './useLayout'

/** As long as the animations of sheets in index.css */
const CLOSE_MS = 350

function Pages({ routes, layer }: { routes: RouteObject[]; layer: Layer }) {
  return useRoutes(routes, layer.location)
}

interface FrameProps {
  layer: Layer
  isTop: boolean
  /** What covers this layer */
  cover: Layer['kind'] | undefined
  isClosing: boolean
  isCoverClosing: boolean
  isBottom: boolean
  children: ReactNode
}

function Frame(props: FrameProps) {
  const { layer, isTop, cover, isClosing, isCoverClosing, isBottom, children } = props
  const root = useRef<HTMLDivElement>(null)
  const lastFocus = useRef<HTMLElement | null>(null)
  const isLandscape = useIsLandscape()
  const isCard = useLayout() === 'phone' && !isLandscape
  const isMac = useLayout() === 'mac'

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

  let position = 'inset-0'
  if (layer.kind === 'sheet') {
    if (isCard) position = 'inset-x-0 top-(--sheet-top) bottom-0 rounded-t-[10px]'
    else if (isMac) position = 'inset-x-0 top-8 bottom-8 mx-auto max-w-[560px] rounded-[10px]'
  }
  const isBehindCard = cover === 'sheet' && isCard
  return (
    <>
      {layer.kind === 'sheet' && !isCard && (
        <div
          aria-hidden
          className={`absolute inset-0 bg-sheet-dim transition-opacity duration-350 ${isClosing ? 'opacity-0' : 'animate-appear'}`}
        />
      )}
      <div
        ref={root}
        tabIndex={-1}
        inert={!isTop || isClosing}
        aria-hidden={!isTop || undefined}
        {...(layer.kind === 'sheet' && {
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': 'sheet-title',
        })}
        onFocus={(event) => {
          if (event.target !== root.current) lastFocus.current = event.target
        }}
        className={`absolute isolate overflow-hidden outline-none ${position} ${layer.kind === 'sheet' ? `bg-bg-grouped ${isClosing ? 'animate-sheet-out' : 'animate-sheet-in'}` : ''} ${cover === 'page' ? 'invisible' : ''} ${isBottom || layer.kind === 'page' ? 'origin-top transition-[transform,border-radius] duration-350 ease-sheet' : ''} ${isBehindCard && !isCoverClosing ? 'translate-y-(--sheet-behind-top) scale-[0.92] rounded-t-[11px]' : ''}`}
      >
        {children}
        {isBehindCard && (
          <div
            aria-hidden
            className={`absolute inset-0 z-50 bg-sheet-behind transition-opacity duration-350 ${isCoverClosing ? 'opacity-0' : 'animate-appear'}`}
          />
        )}
      </div>
    </>
  )
}

interface ControlsProps {
  layerKey: string
  isTop: boolean
  onClose: (key: string) => boolean
  children: ReactNode
}

function LayerControls({ layerKey, isTop, onClose, children }: ControlsProps) {
  const control = useMemo(
    () => ({ isTop, close: () => onClose(layerKey) }),
    [isTop, onClose, layerKey],
  )
  return <LayerContext value={control}>{children}</LayerContext>
}

/** The pages that are open, on top of each other. Only the one at the top can be used. */
export function LayerStack({ routes }: { routes: RouteObject[] }) {
  const location = useLocation()
  const leave = useLeave()
  const layers = getLayers(location)
  const top = layers.at(-1)
  const hasSheet = top?.kind === 'sheet'
  const [closingKey, setClosingKey] = useState<string>()
  const isClosing = hasSheet && closingKey === location.key

  const latestLeave = useRef(leave)
  const latestKey = useRef(location.key)
  const latestHasSheet = useRef(hasSheet)
  useLayoutEffect(() => {
    latestLeave.current = leave
    latestKey.current = location.key
    latestHasSheet.current = hasSheet
  })
  // After the animation, unless something else has opened by then.
  useEffect(() => {
    if (!isClosing) return
    const timer = window.setTimeout(
      () => {
        latestLeave.current()
      },
      prefersReducedMotion() ? 0 : CLOSE_MS,
    )
    return () => {
      window.clearTimeout(timer)
    }
  }, [isClosing])

  const closeLayer = useCallback((key: string) => {
    if (key !== latestKey.current) return false
    if (latestHasSheet.current) setClosingKey(key)
    else latestLeave.current()
    return true
  }, [])

  return (
    <div className={`relative h-full overflow-hidden ${hasSheet ? 'bg-sheet-backdrop' : ''}`}>
      {layers.map((layer, index) => {
        const isTop = layer === top
        return (
          <LayerControls
            key={index}
            layerKey={layer.location.key}
            isTop={isTop && !isClosing}
            onClose={closeLayer}
          >
            <Frame
              layer={layer}
              isTop={isTop}
              isBottom={index === 0}
              cover={layers[index + 1]?.kind}
              isClosing={isTop && isClosing}
              isCoverClosing={isClosing && index === layers.length - 2}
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
