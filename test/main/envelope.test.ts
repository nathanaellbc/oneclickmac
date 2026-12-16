import { expect, test } from 'vitest'
import { wrap, unwrap } from '../../src/shared/envelope'

test('a value survives the trip', async () => {
  expect(await unwrap(wrap(async () => 42))).toBe(42)
})
test('an engine error keeps its kind and reason', async () => {
  const e = { kind: 'engine', reason: 'UsbError: no stick' }
  await expect(unwrap(wrap(async () => { throw e }))).rejects.toEqual(e)
})
test('a plain Error becomes a readable reason', async () => {
  await expect(unwrap(wrap(async () => { throw new Error('boom') }))).rejects.toMatchObject({ kind: 'app', reason: 'boom' })
})
