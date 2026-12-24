import { expect, test } from 'vitest'
import { getPushState, type PushFacts, type PushState } from './pushState'

const working: PushFacts = {
  isSupported: true,
  isIos: true,
  isInstalled: true,
  permission: 'granted',
  wasTurnedOff: false,
  subscription: 'valid',
  saved: 'yes',
}

test.each<[string, Partial<PushFacts>, PushState]>([
  ['everything works', {}, { kind: 'on', isVerified: true }],
  ['works on Mac without installing', { isIos: false, isInstalled: false }, { kind: 'on', isVerified: true }],
  ['database not reachable', { saved: 'unknown' }, { kind: 'on', isVerified: false }],
  [
    'iPhone Safari, which also lacks support',
    { isInstalled: false, isSupported: false },
    { kind: 'needs-install' },
  ],
  ['installed on an old iOS', { isSupported: false }, { kind: 'unsupported' }],
  ['old desktop browser', { isIos: false, isSupported: false }, { kind: 'unsupported' }],
  ['never asked', { permission: 'default', subscription: 'none', saved: 'no' }, { kind: 'off' }],
  ['blocked', { permission: 'denied', subscription: 'none', saved: 'no' }, { kind: 'blocked' }],
  ['blocked after turning off', { permission: 'denied', wasTurnedOff: true }, { kind: 'blocked' }],
  ['turned off here', { wasTurnedOff: true, subscription: 'none', saved: 'no' }, { kind: 'off' }],
  [
    'subscription lost',
    { subscription: 'none', saved: 'no' },
    { kind: 'broken', reason: 'no-subscription' },
  ],
  ['missing in the database', { saved: 'no' }, { kind: 'broken', reason: 'not-saved' }],
  ['different VAPID key', { subscription: 'other-key' }, { kind: 'broken', reason: 'key-changed' }],
])('%s', (_name, facts, expected) => {
  expect(getPushState({ ...working, ...facts })).toEqual(expected)
})
