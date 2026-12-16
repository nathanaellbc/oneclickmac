import { expect, test } from 'vitest'
import { gb, gbNum, darwinOf, macosOf } from '../../src/shared/format'

test('sizes read like Windows shows them', () => {
  expect(gb(15667278673)).toBe('14.6 GB')
  expect(gb(18388869343)).toBe('17.1 GB')
  expect(gbNum(15667278673)).toBe(14.6)
})
test('macOS version maps to Darwin major', () => {
  expect(darwinOf('15.8.3')).toBe(24)
  expect(darwinOf('26.7.3')).toBe(25)
  expect(darwinOf('27.2.1')).toBe(26)
  expect(darwinOf('14.7')).toBe(23)
  expect(macosOf(24)).toBe('macOS 15')
  expect(macosOf(25)).toBe('macOS 26')
})

import { sizeText } from '../../src/shared/format'
test('sizes under 1 GB show in MB, like Explorer', () => {
  expect(sizeText(62075063)).toBe('59 MB')
  expect(sizeText(888618627)).toBe('847 MB')
  expect(sizeText(15354000000)).toBe('14.3 GB')
})
