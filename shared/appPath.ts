/**
 * Returns the path of a link inside the app, or null for anything else. Notifications carry such
 * links, and they must never lead to another site.
 */
export function toAppPath(value: unknown, origin: string): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  try {
    // Also resolves tricks such as "//example.com" and "/\example.com" to their real origin.
    const url = new URL(value, origin)
    const path = url.pathname + url.search + url.hash
    // "/.//example.com" has the right origin, but its path "//example.com" would lead away later.
    return url.origin === origin && !path.startsWith('//') ? path : null
  } catch {
    return null
  }
}
