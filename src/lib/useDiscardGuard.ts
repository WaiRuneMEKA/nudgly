import { useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router'
import { useLayer } from '../app/layers'
import { useUnfinished } from './unfinished'

export interface Guard {
  /** Whether to ask if the changes can be thrown away. */
  isAsking: boolean
  /** Something else than the form wants to leave it, such as Back. It goes on with discard(). */
  isBlocked: boolean
  discard: () => void
  keep: () => void
  /** Leaves at once, or asks when there are changes. */
  requestLeave: () => void
  /** Leaves without asking, after saving. */
  leave: () => void
}

/**
 * Keeps a form with changes from being left without a question, whatever leads away from it: a
 * button, a swipe back or a tapped notification.
 */
export function useDiscardGuard(isDirty: boolean, onLeave: () => void): Guard {
  const { isTop, pullDownRef } = useLayer()
  const [isAsking, setIsAsking] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)
  const blocker = useBlocker(isDirty && isTop && !isLeaving)
  useUnfinished(isDirty && !isLeaving)

  const latestLeave = useRef(onLeave)
  useEffect(() => {
    latestLeave.current = onLeave
  })
  // Only after the blocker is off.
  useEffect(() => {
    if (isLeaving) latestLeave.current()
  }, [isLeaving])

  useEffect(() => {
    if (!isDirty || isLeaving) return
    // For closing the window on a Mac. iOS does not ask.
    const handleUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
    }
  }, [isDirty, isLeaving])

  useEffect(() => {
    pullDownRef.current = {
      isBlocked: isDirty && !isLeaving,
      ask() {
        setIsAsking(true)
      },
    }
    return () => {
      pullDownRef.current = null
    }
  }, [pullDownRef, isDirty, isLeaving])

  const leave = () => {
    setIsLeaving(true)
  }
  return {
    isAsking: isAsking || blocker.state === 'blocked',
    isBlocked: blocker.state === 'blocked',
    discard() {
      if (blocker.state === 'blocked') {
        blocker.proceed()
        return
      }
      setIsAsking(false)
      leave()
    },
    keep() {
      if (blocker.state === 'blocked') blocker.reset()
      setIsAsking(false)
    },
    requestLeave() {
      if (isDirty) setIsAsking(true)
      else leave()
    },
    leave,
  }
}
