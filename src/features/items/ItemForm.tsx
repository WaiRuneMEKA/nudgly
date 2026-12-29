import { useEffect } from 'react'
import { useLayout } from '../../app/useLayout'
import type { ItemWithDetails } from '../../data/items'
import { useMacFiles } from '../calendar/mac/useMacFiles'
import { useAlertNotice } from '../notifications/useAlertNotice'
import { DiscardQuestion } from './DiscardQuestion'
import { ItemSheet } from './ItemSheet'
import { useAlertTimes } from './useAlertTimes'
import { useScopeQuestion } from './useScopeQuestion'
import { useItemForm, type ItemFormProps } from './useItemForm'
import { WaitingItem } from './WaitingItem'

interface Props extends ItemFormProps {
  /** The newest version that this device knows, or undefined for a new item */
  latest: ItemWithDetails | undefined
  onChangedChange?: ((isChanged: boolean) => void) | undefined
}

/** The form of the layout. What was typed stays when the window changes between the two. */
export function ItemForm({ latest, onChangedChange, ...props }: Props) {
  const form = useItemForm(props)
  // Above both layouts, so that it stays open too.
  const { askScope, question } = useScopeQuestion()
  const { passed, comingCount } = useAlertTimes(form, latest)
  const alertNotice = useAlertNotice(comingCount)
  const layout = useLayout()
  const { files } = useMacFiles(layout === 'mac')
  // A date that is still being typed is a change too.
  const isChanged = form.formState.isDirty || Object.keys(form.openTexts).length > 0
  useEffect(() => {
    onChangedChange?.(isChanged)
  }, [isChanged, onChangedChange])

  let content = (
    <WaitingItem onCancel={form.guard.requestLeave}>
      {form.guard.isAsking && <DiscardQuestion form={form} />}
    </WaitingItem>
  )
  // A sheet starts again with another version, with all of its rows closed.
  if (layout === 'phone') {
    content = (
      <ItemSheet
        key={form.count}
        form={form}
        passedAlerts={passed}
        alertNotice={alertNotice}
        askScope={askScope}
      />
    )
  } else if (files) {
    content = (
      <files.ItemPopover
        form={form}
        latest={latest}
        passedAlerts={passed}
        alertNotice={alertNotice}
        askScope={askScope}
      />
    )
  }
  return (
    <>
      {content}
      {/* The layer of a popover lets all clicks through. */}
      {question && <div className="pointer-events-auto">{question}</div>}
    </>
  )
}
