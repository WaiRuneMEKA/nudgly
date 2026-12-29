import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { ActionSheet } from '../../components/ActionSheet'
import { rememberFocus } from '../../lib/rememberFocus'
import type { ItemFormState } from './useItemForm'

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
