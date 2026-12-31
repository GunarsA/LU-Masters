import { expect, it } from 'vitest'
import { locationHelp } from './locationHelp.ts'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const steps = (userAgent: string, more = {}) => locationHelp({ userAgent, maxTouchPoints: 5, ...more }).steps.join(' ')

it('sends Safari users to the iPhone settings', () => {
  expect(steps(`${IPHONE} Version/26.6.1 Mobile/15E148 Safari/604.1`)).toContain('Safari Websites')
  expect(steps(`${IPHONE} Mobile/15E148`, { standalone: true })).toContain('Safari Websites')
  expect(steps('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15')).toContain('Safari Websites')
})
it('recognises Chrome and browsers inside other apps on iPhone', () => {
  for (const ua of [
    `${IPHONE} CriOS/140.0 Mobile/15E148 Safari/604.1`,
    `${IPHONE} Mobile/15E148 Instagram 350.0`,
    `${IPHONE} Mobile/15E148`,
  ]) expect(steps(ua)).toContain('Open it in Safari')
})
it('has its own steps for Android and computers', () => {
  expect(steps('Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36')).toContain('Permissions')
  expect(steps('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', { maxTouchPoints: 0 })).toContain('browser settings')
})
