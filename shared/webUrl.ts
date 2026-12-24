export const MAX_URL_LENGTH = 2048

/** As the database counts, so an emoji is one and not two. */
export const countCharacters = (text: string) => Array.from(text).length

/**
 * A web address as it is saved, with https:// when the scheme is missing. Returns null for anything
 * else, such as a "javascript:" link, so what this returns is safe to open.
 */
export function toWebUrl(text: string): string | null {
  const trimmed = text.trim()
  if (/\s/.test(trimmed)) return null
  const hasScheme = /^https?:\/\//i.test(trimmed)
  // "localhost:3000" and "example.com:8080/x" have a port and no scheme.
  if (!hasScheme && /^[a-z][a-z0-9+.-]*:(?!\d+(\/|\?|#|$))/i.test(trimmed)) return null
  const address = hasScheme ? trimmed : `https://${trimmed}`
  if (countCharacters(address) > MAX_URL_LENGTH || !URL.canParse(address)) return null
  const { protocol, hostname } = new URL(address)
  if (protocol !== 'http:' && protocol !== 'https:') return null
  // A single word is more likely a note than an address.
  return hasScheme || hostname.includes('.') ? address : null
}
