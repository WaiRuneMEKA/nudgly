import { createContext, useContext } from 'react'
import type { PushDevice } from './pushDevice'

export const PushDeviceContext = createContext<PushDevice | null>(null)

/** The push notifications of this device, for pages that do not get them from their route. */
export function usePushDevice(): PushDevice {
  const push = useContext(PushDeviceContext)
  if (!push) throw new Error('PushDeviceContext is missing')
  return push
}
