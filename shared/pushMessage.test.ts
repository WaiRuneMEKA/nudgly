import { expect, test } from 'vitest'
import { parsePushMessage } from './pushMessage'

const ORIGIN = 'https://nudgly.example'
const FALLBACK = {
  title: 'Nudgly',
  body: 'Open the app to see what is new.',
  url: '/',
  tag: undefined,
}

const parse = (text: string) => parsePushMessage(text, ORIGIN)
const parseNotification = (notification: unknown) =>
  parse(JSON.stringify({ web_push: 8030, notification }))

test('reads a complete message', () => {
  expect(
    parseNotification({
      title: 'Lab report',
      body: 'Due today',
      navigate: 'https://nudgly.example/tasks?x=1',
      tag: 'job-1',
    }),
  ).toEqual({ title: 'Lab report', body: 'Due today', url: '/tasks?x=1', tag: 'job-1' })
})

test.each([
  '',
  'plain text',
  '{"web_push":8030,"notification":{"title":',
  'null',
  '42',
  '[]',
  '{}',
  '{"web_push":8030}',
  '{"web_push":8030,"notification":null}',
  '{"web_push":8030,"notification":"text"}',
  '{"web_push":8030,"notification":{"title":5,"body":{},"navigate":[]}}',
  // The format before declarative messages.
  '{"title":"Exam","body":"Tomorrow","url":"/tasks"}',
])('shows a general notification for %j', (text) => {
  expect(parse(text)).toEqual(FALLBACK)
})

test('fills in only what is missing', () => {
  expect(parseNotification({ title: 'Exam' })).toEqual({ ...FALLBACK, title: 'Exam', body: '' })
  expect(parseNotification({ body: 'Tomorrow' })).toEqual({ ...FALLBACK, body: 'Tomorrow' })
})

test.each(['https://example.com/tasks', '//example.com', '/tasks', 'https://nudgly.example//x.com'])(
  'opens the start page instead of %s',
  (navigate) => {
    expect(parseNotification({ title: 'Exam', navigate }).url).toBe('/')
  },
)
