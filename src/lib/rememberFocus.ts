/** Gives what moves the focus back to where it is now, with the same selection. */
export function rememberFocus(): () => void {
  const { activeElement: element } = document
  if (!(element instanceof HTMLElement)) return () => undefined
  const isText = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
  // Null for a checkbox
  const start = isText ? element.selectionStart : null
  const end = isText ? element.selectionEnd : null
  return () => {
    element.focus({ preventScroll: true })
    // Some fields select everything when they get the focus.
    if (isText && start !== null) element.setSelectionRange(start, end)
  }
}
