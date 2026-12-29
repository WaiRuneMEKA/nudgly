/**
 * Names the notification of one alert. The dispatcher and the app calculate the same one, so that a
 * second try replaces the first notification, and the app can see whether it is still on the screen.
 */
export const getAlertTag = (itemId: string, key: string, fireAt: Date): string =>
  `alert ${itemId} ${key} ${fireAt.getTime()}`
