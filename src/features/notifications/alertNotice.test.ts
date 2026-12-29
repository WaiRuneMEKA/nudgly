import { expect, test } from 'vitest'
import {
  canEnable,
  describeAlertNotice,
  getAlertNotice,
  type AlertNotice,
  type NoticeFacts,
} from './alertNotice'
import type { PushState } from './pushState'

const THIS = { isThisDevice: true }
const OTHER = { isThisDevice: false }

const phone: NoticeFacts = {
  state: { kind: 'off' },
  devices: [OTHER],
  isMobile: true,
  wasTurnedOff: false,
}
const mac: NoticeFacts = { ...phone, isMobile: false }
const here = { kind: 'off', isForAll: false } as const
const nowhere = { kind: 'off', isForAll: true } as const

test.each<[string, NoticeFacts, AlertNotice | null]>([
  ['a phone, while another device is on', phone, here],
  ['a phone without any device', { ...phone, devices: [] }, nowhere],
  ['a phone, without an answer', { ...phone, devices: null }, here],
  ['a phone that was turned off on purpose', { ...phone, wasTurnedOff: true }, null],
  ['the same without an answer', { ...phone, wasTurnedOff: true, devices: null }, null],
  ['the same without any device', { ...phone, wasTurnedOff: true, devices: [] }, nowhere],
  ['a Mac, while the phone is on', mac, null],
  ['a Mac without any device', { ...mac, devices: [] }, nowhere],
  ['a Mac, turned off, without any device', { ...mac, wasTurnedOff: true, devices: [] }, nowhere],
  ['a Mac, without an answer', { ...mac, devices: null }, null],
  [
    'a Mac that is registered, but broken',
    { ...mac, state: { kind: 'broken', reason: 'key-changed' }, devices: [THIS] },
    { kind: 'broken', isForAll: true },
  ],
  [
    'the same with another device',
    { ...mac, state: { kind: 'broken', reason: 'key-changed' }, devices: [THIS, OTHER] },
    null,
  ],
  // The installed app can be the other device.
  ['Safari on an iPhone, while a device is on', { ...phone, state: { kind: 'needs-install' } }, null],
  ['the same without an answer', { ...phone, state: { kind: 'needs-install' }, devices: null }, null],
  [
    'the same without any device',
    { ...phone, state: { kind: 'needs-install' }, devices: [] },
    { kind: 'needs-install', isForAll: true },
  ],
  ['on', { ...phone, state: { kind: 'on', isVerified: true }, devices: [THIS] }, null],
  ['on, but not checked', { ...phone, state: { kind: 'on', isVerified: false }, devices: null }, null],
  ['on, and the list is older', { ...mac, state: { kind: 'on', isVerified: true }, devices: [] }, null],
])('%s', (_name, facts, expected) => {
  expect(getAlertNotice(facts)).toEqual(expected)
})

test.each<[PushState, boolean]>([
  [{ kind: 'off' }, true],
  [{ kind: 'broken', reason: 'not-saved' }, true],
  [{ kind: 'blocked' }, false],
  [{ kind: 'needs-install' }, false],
  [{ kind: 'unsupported' }, false],
])('a button for %j: %s', (state, expected) => {
  const notice = getAlertNotice({ ...phone, devices: [], state })
  expect(notice && canEnable(notice)).toBe(expected)
})

test.each<[AlertNotice, number, string]>([
  [here, 1, 'Notifications are off on this device, so this alert will not arrive here.'],
  [nowhere, 2, 'Notifications are off on this device, and no other device will get these alerts.'],
  [
    { kind: 'blocked', isForAll: false },
    2,
    'Notifications are blocked on this device, so these alerts will not arrive here. The steps are in Settings → Notifications in Nudgly.',
  ],
  [
    { kind: 'needs-install', isForAll: true },
    1,
    'Notifications only work in the installed app, and no other device will get this alert. The steps are in Settings → Notifications in Nudgly.',
  ],
  [
    { kind: 'unsupported', isForAll: false },
    1,
    'This browser does not support notifications, so this alert will not arrive here.',
  ],
  [
    { kind: 'unsupported', isForAll: true },
    1,
    'This browser does not support notifications, and no other device will get this alert. Turn them on in Nudgly on another device.',
  ],
])('describes %j for %i', (notice, count, text) => {
  expect(describeAlertNotice(notice, count).join('')).toBe(text)
})
