async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** Compares digests, so the time taken depends on neither the content nor the length. */
async function isSameSecret(a: string, b: string) {
  const [first, second] = await Promise.all([sha256(a), sha256(b)])
  let difference = 0
  first.forEach((byte, index) => {
    difference |= byte ^ second[index]
  })
  return difference === 0
}

/** Returns the error response, or null when the caller knows the secret. */
export async function rejectDispatch(
  request: Request,
  secret: string | undefined,
): Promise<Response | null> {
  if (!secret?.trim()) {
    console.error('DISPATCH_SECRET is not set. Add it to the Edge Function secrets.')
    return Response.json({ error: 'not_configured' }, { status: 500 })
  }
  const given = request.headers.get('x-dispatch-secret') ?? ''
  if (!(await isSameSecret(given, secret))) {
    return Response.json({ error: 'unauthorized' }, { status: 401 })
  }
  return null
}
