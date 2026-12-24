import { useMemo, useState, type ReactNode } from 'react'
import { OpenPickerContext } from './pickers'

/** Only one of the pickers in it is open at a time. */
export function PickerGroup({ isLocked, children }: { isLocked: boolean; children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const value = useMemo(() => ({ openId, setOpenId, isLocked }), [openId, isLocked])
  return <OpenPickerContext value={value}>{children}</OpenPickerContext>
}
