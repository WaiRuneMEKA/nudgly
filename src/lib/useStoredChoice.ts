import { useState } from 'react'

export function readChoice<Choice extends string>(
  key: string,
  choices: readonly Choice[],
  fallback: Choice,
): Choice {
  try {
    const stored = localStorage.getItem(key)
    return choices.find((choice) => choice === stored) ?? fallback
  } catch {
    return fallback
  }
}

export function storeChoice(key: string, choice: string) {
  try {
    localStorage.setItem(key, choice)
  } catch {
    // The storage is full or blocked. The choice then lasts until the page closes.
  }
}

/** One of several choices, remembered on this device. */
export function useStoredChoice<Choice extends string>(
  key: string,
  choices: readonly Choice[],
  fallback: Choice,
): [Choice, (choice: Choice) => void] {
  const [choice, setChoice] = useState(() => readChoice(key, choices, fallback))
  const choose = (next: Choice) => {
    setChoice(next)
    storeChoice(key, next)
  }
  return [choice, choose]
}
