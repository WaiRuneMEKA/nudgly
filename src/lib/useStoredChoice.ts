import { useState } from 'react'

function read<Choice extends string>(key: string, choices: readonly Choice[], fallback: Choice) {
  try {
    const stored = localStorage.getItem(key)
    return choices.find((choice) => choice === stored) ?? fallback
  } catch {
    return fallback
  }
}

/** One of several choices, remembered on this device. */
export function useStoredChoice<Choice extends string>(
  key: string,
  choices: readonly Choice[],
  fallback: Choice,
): [Choice, (choice: Choice) => void] {
  const [choice, setChoice] = useState(() => read(key, choices, fallback))
  const choose = (next: Choice) => {
    setChoice(next)
    try {
      localStorage.setItem(key, next)
    } catch {
      // The storage is full or blocked. The choice then lasts until the page closes.
    }
  }
  return [choice, choose]
}
