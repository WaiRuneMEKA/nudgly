import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { ActionSheet } from '../../components/ActionSheet'
import type { ItemFormState } from './useItemForm'

/** Gives what moves the focus back to where it is now, with the same selection. */
function rememberFocus(): () => void {
  const { activeElement: element } = document
  if (!(element instanceof HTMLElement)) return () => undefined
  const isText = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
  // Null for a checkbox
  const start = isText ? element.selectionStart : null
  const end = isText ? element.selectionEnd : null
  return () => {
    element.focus({ preventScroll: true })
    // Some fields select everything when they get the focus.
    if (isText && start !== null) element.setSelectionRange(start, end)
  }
}

/** On a Mac, before changes are thrown away. */
export function DiscardQuestion({
  form,
  onDiscard,
}: {
  form: ItemFormState
  onDiscard?: () => void
}) {
  const { guard, item, schedule } = form
  const focusAgain = useRef<() => void>(null)
  // Before the question takes the focus
  useLayoutEffect(() => {
    focusAgain.current = rememberFocus()
  }, [])
  return (
    <ActionSheet
      message={
        item
          ? 'Are you sure you want to discard your changes?'
          : `Are you sure you want to discard this new ${schedule.kind}?`
      }
      actions={[
        {
          label: 'Discard Changes',
          isDestructive: true,
          onPress() {
            onDiscard?.()
            guard.discard()
          },
        },
      ]}
      cancelLabel="Keep Editing"
      onCancel={() => {
        // Behind an open question nothing can get the focus.
        flushSync(guard.keep)
        focusAgain.current?.()
      }}
    />
  )
}
