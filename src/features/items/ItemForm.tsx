import { useEffect } from 'react'
import { useLayout } from '../../app/useLayout'
import type { ItemWithDetails } from '../../data/items'
import { useMacFiles } from '../calendar/mac/useMacFiles'
import { DiscardQuestion } from './DiscardQuestion'
import { ItemSheet } from './ItemSheet'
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
  const layout = useLayout()
  const { files } = useMacFiles(layout === 'mac')
  // A date that is still being typed is a change too.
  const isChanged = form.formState.isDirty || Object.keys(form.openTexts).length > 0
  useEffect(() => {
    onChangedChange?.(isChanged)
  }, [isChanged, onChangedChange])

  // A sheet starts again with another version, with all of its rows closed.
  if (layout === 'phone') return <ItemSheet key={form.count} form={form} />
  if (files) return <files.ItemPopover form={form} latest={latest} />
  return (
    <WaitingItem onCancel={form.guard.requestLeave}>
      {form.guard.isAsking && <DiscardQuestion form={form} />}
    </WaitingItem>
  )
}
