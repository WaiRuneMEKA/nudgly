import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { dropNextAction, ITEM_VIEW, waitForClick } from '../../calendar/mac/openItem'
import { isSameApartFromTitle } from '../draft'
import type { AskScope, ItemFormState } from '../useItemForm'

/**
 * Saves the form when it is left, as in the calendar of a Mac. While something is wrong, the form stays
 * open with everything in it.
 */
export function useAutoSave(form: ItemFormState, isDeleting: boolean, askScope: AskScope) {
  /** Whether it could not be left the last time. All problems show then. */
  const [hasStayed, setHasStayed] = useState(false)
  const [version, setVersion] = useState(form.initial)
  if (version !== form.initial) {
    setVersion(form.initial)
    setHasStayed(false)
  }
  const isBusy = useRef(false)
  const latest = useRef(form)
  useLayoutEffect(() => {
    latest.current = form
  })

  /** Stays open. What was asked for meanwhile does not happen. */
  const stay = () => {
    isBusy.current = false
    dropNextAction()
    flushSync(() => {
      setHasStayed(true)
      if (latest.current.guard.isBlocked) latest.current.guard.keep()
    })
  }

  const finish = (way: 'return' | 'outside') => {
    // What was typed is not wanted any more. It closes after the answer.
    if (isBusy.current || isDeleting) return
    // A date that is being typed counts.
    const { activeElement } = document
    const field =
      activeElement instanceof HTMLElement && activeElement.closest(`[${ITEM_VIEW}]`)
        ? activeElement
        : null
    if (field?.matches('input, textarea') === true) {
      flushSync(() => {
        field.blur()
      })
    }

    const { openTexts, formState, getValues, initial, item, handleSubmit, save, leave } =
      latest.current
    const stayInField = () => {
      stay()
      if (field?.isConnected) field.focus({ preventScroll: true })
    }

    if (Object.keys(openTexts).length > 0 || latest.current.isLoading) {
      stayInField()
      return
    }
    const draft = getValues()
    const hasTried = latest.current.hasTried()
    const { isMarked } = latest.current
    const isEmpty =
      item === null &&
      !isMarked &&
      draft.title.trim() === '' &&
      isSameApartFromTitle(initial, draft)
    // Return says that a new item is fine as it is, and so does marking its times.
    const isWanted = formState.isDirty || (item === null && (way === 'return' || isMarked))
    if (!hasTried && (!isWanted || isEmpty)) {
      leave()
      return
    }
    isBusy.current = true
    const ask: AskScope = async (question) => {
      await waitForClick()
      return askScope(question)
    }
    void handleSubmit(async (values) => {
      if (!(await save(values, ask, leave))) stayInField()
    }, stayInField)()
  }

  const { isBlocked } = form.guard
  const latestFinish = useRef(finish)
  useLayoutEffect(() => {
    latestFinish.current = finish
  })
  useEffect(() => {
    if (!isBlocked) return
    // Not within the effect, because the fields are read after another render.
    const timer = window.setTimeout(() => {
      latestFinish.current('outside')
    })
    return () => {
      window.clearTimeout(timer)
    }
  }, [isBlocked])

  /** Escape. Not while the answer to a question or to saving is still missing. */
  const cancel = () => {
    if (!isBusy.current && !isDeleting) latest.current.guard.requestLeave()
  }

  return { finish, cancel, stay, hasStayed }
}
