/** Read each time, because the device can move to another timezone while the app stays open. */
export const getDeviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
