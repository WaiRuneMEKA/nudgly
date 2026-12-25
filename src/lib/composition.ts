/**
 * Whether a key belongs to a text that is being composed, such as Japanese. Safari ends the composition
 * before it tells about the Return that did it, and only this code is left then.
 */
export const isComposing = (event: KeyboardEvent) =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else tells it in Safari
  event.isComposing || event.keyCode === 229
