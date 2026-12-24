import { createContext, useContext, useId, useState } from 'react'

/** The picker that is open. In a form, opening one closes the other. */
interface OpenPicker {
  openId: string | null
  setOpenId: (id: string | null) => void
  /** While the form is being saved, nothing may turn any more. */
  isLocked: boolean
}

export const OpenPickerContext = createContext<OpenPicker | null>(null)

/** Whether a picker is open, by one of its kinds: a date and a time share a row. */
export function usePicker<Kind extends string>(): [Kind | null, (kind: Kind) => void] {
  const id = useId()
  const own = useState<string | null>(null)
  const shared = useContext(OpenPickerContext)
  const openId = shared ? shared.openId : own[0]
  const setOpenId = shared ? shared.setOpenId : own[1]
  const prefix = `${id} `
  const kind = openId?.startsWith(prefix) ? (openId.slice(prefix.length) as Kind) : null
  return [
    kind,
    (next) => {
      // The keyboard would cover it.
      if (document.activeElement?.matches('input, textarea')) {
        ;(document.activeElement as HTMLElement).blur()
      }
      setOpenId(kind === next ? null : prefix + next)
    },
  ]
}

export const useIsPickerLocked = () => useContext(OpenPickerContext)?.isLocked ?? false
