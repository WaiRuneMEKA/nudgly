/**
 * Call it in the tap that opens a page with a focused field. iOS shows the keyboard only for a focus
 * during a tap, but keeps it when the focus moves on to the field, which appears a little later.
 */
export function openKeyboard() {
  const input = document.createElement('input')
  // Large text, because iOS zooms in on a field with small text.
  input.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:17px;pointer-events:none'
  input.ariaHidden = 'true'
  input.dataset.opensKeyboard = ''
  input.tabIndex = -1
  document.body.append(input)
  input.focus({ preventScroll: true })
  setTimeout(() => {
    input.remove()
  }, 1000)
}
