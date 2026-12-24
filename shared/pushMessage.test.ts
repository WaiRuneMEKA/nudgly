import { expect, test } from 'vitest'
import { parsePushMessage } from './pushMessage'

const ORIGIN = 'https://nudgly.example'
const parse = (text: string) => parsePushMessage(text, ORIGIN)
const FALLBACK = {
  title: 'Nudgly',
  body: 'Open the app to see what is new.',
  url: '/',
  tag: undefined,
}

test('reads a complete message', () => {
  const message = { title: 'Lab report', body: 'Due today', url: '/tasks?x=1', tag: 'job-1' }
  expect(parse(JSON.stringify(message))).toEqual(message)
})

test.each(['', 'plain text', '{"title":', 'null', '42', '[]', '{}', '{"title":5,"body":{}}'])(
  'shows a general notification for %j',
  (text) => {
    expect(parse(text)).toEqual(FALLBACK)
  },
)

test('fills in only what is missing', () => {
  expect(parse('{"title":"Exam"}')).toEqual({ ...FALLBACK, title: 'Exam', body: '' })
  expect(parse('{"body":"Tomorrow"}')).toEqual({ ...FALLBACK, body: 'Tomorrow' })
})

test('a link to another site opens the start page instead', () => {
  expect(parse('{"title":"Exam","url":"https://example.com"}').url).toBe('/')
  expect(parse('{"title":"Exam","url":"//example.com"}').url).toBe('/')
})
