import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLayer } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { ActionSheet } from '../../components/ActionSheet'
import type { Scope } from '../../data/occurrences'
import { rememberFocus } from '../../lib/rememberFocus'
import type { AskScope, ScopeQuestion } from './useItemForm'

interface Open extends ScopeQuestion {
  verb: 'Save for' | 'Delete'
  answer: (scope: Scope | null) => void
}

/**
 * Asks which occurrences of a series are meant, when it is saved or deleted. Null means Cancel. The layout
 * has to draw the question. When what asks goes away, lies below another page or asks again, nobody can
 * answer any more, and that is Cancel too.
 */
export function useScopeQuestion() {
  const layout = useLayout()
  const { isUsable } = useLayer()
  const [open, setOpen] = useState<Open | null>(null)
  const cancel = useRef<() => void>(null)
  const canAsk = useRef(false)
  useEffect(() => {
    canAsk.current = isUsable
    return () => {
      canAsk.current = false
      cancel.current?.()
    }
  }, [isUsable])
  const ask = (question: Omit<Open, 'answer'>) =>
    new Promise<Scope | null>((resolve) => {
      // The end of a drag asks a moment after the drop.
      if (!canAsk.current) {
        resolve(null)
        return
      }
      cancel.current?.()
      // On a phone, the button that asked gets it back when it can be used again.
      const focusAgain = layout === 'mac' ? rememberFocus() : undefined
      cancel.current = () => {
        setOpen(null)
        resolve(null)
      }
      setOpen({
        ...question,
        answer(scope) {
          // Behind an open question nothing can get the focus.
          flushSync(() => {
            setOpen(null)
          })
          if (scope === null) focusAgain?.()
          resolve(scope)
        },
      })
    })
  const askScope: AskScope = (question) => ask({ ...question, verb: 'Save for' })
  const askDeleteScope = (kind: ScopeQuestion['kind']) =>
    ask({ kind, canBeAlone: true, verb: 'Delete' })

  const name = open?.kind === 'task' ? 'Task' : 'Event'
  const isDestructive = open?.verb === 'Delete'
  const repeating = `This is a repeating ${open?.kind ?? 'event'}.`
  const question = open && (
    <ActionSheet
      {...(isDestructive
        ? { message: `Are you sure you want to delete this ${open.kind}?`, detail: repeating }
        : { message: repeating })}
      actions={[
        ...(open.canBeAlone
          ? [
              {
                label: `${open.verb} This ${name} Only`,
                isDestructive,
                onPress: () => {
                  open.answer('this_only')
                },
              },
            ]
          : []),
        {
          label: `${open.verb} All Future ${name}s`,
          isDestructive,
          onPress: () => {
            open.answer('all_future')
          },
        },
      ]}
      onCancel={() => {
        open.answer(null)
      }}
    />
  )
  return { askScope, askDeleteScope, question }
}
