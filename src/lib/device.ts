export function isIos() {
  // An iPad says it is a Mac, but no Mac has a touch screen.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  )
}

/** Whether the app was opened from the Home Screen or the Dock, and not in a browser. */
export function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
  )
}

export type DeviceKind = 'ios' | 'android' | 'desktop'

/** An Android tablet that asks for desktop pages cannot be told apart from a computer. */
export function getDeviceKind(): DeviceKind {
  if (isIos()) return 'ios'
  return navigator.userAgent.includes('Android') ? 'android' : 'desktop'
}
