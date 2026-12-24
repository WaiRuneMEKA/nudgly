import { expect, test } from 'vitest'
import { toWebUrl } from './webUrl'

test.each([
  ['example.com', 'https://example.com'],
  [' https://example.com/a?b=c#d ', 'https://example.com/a?b=c#d'],
  ['HTTP://Example.com', 'HTTP://Example.com'],
  ['example.com:8080/x', 'https://example.com:8080/x'],
  ['http://localhost:3000', 'http://localhost:3000'],
  ['ตัวอย่าง.ไทย/หน้า', 'https://ตัวอย่าง.ไทย/หน้า'],
])('%s becomes %s', (text, url) => {
  expect(toWebUrl(text)).toBe(url)
})

test.each([
  'javascript:alert(1)',
  'JavaScript:alert(1)//example.com',
  'data:text/html,x',
  'mailto:someone@example.com',
  'ftp://example.com',
  'https://',
  'two words.com',
  'https://example.com/a b',
  'word',
  '',
  `example.com/${'a'.repeat(2040)}`,
])('%s is refused', (text) => {
  expect(toWebUrl(text)).toBeNull()
})
