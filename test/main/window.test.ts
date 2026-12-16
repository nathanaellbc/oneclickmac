import { describe, expect, test } from 'vitest'
import { windowOptions, fitZoom, isAppUrl } from '../../src/main/window'

describe('window', () => {
  test('window has no native frame of any kind', () => {
    const o = windowOptions('preload.js')
    expect(o.frame).toBe(false)
    expect(o.transparent).toBe(true)
    expect(o.titleBarOverlay).toBeUndefined()
    expect(o.resizable).toBe(false)
    expect(o.maximizable).toBe(false)
    expect([o.width, o.height]).toEqual([1400, 920])
    expect(o.webPreferences).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true, preload: 'preload.js' })
  })
  test('content zooms down to fit a small screen', () => {
    expect(fitZoom({ width: 1920, height: 1040 })).toBe(1)
    expect(fitZoom({ width: 1366, height: 728 })).toBeCloseTo(728 / 920, 3)
  })
})

describe('only the app’s own page may use the window or the API', () => {
  const page = 'file:///C:/Program%20Files/oneclickmac/resources/app.asar/out/renderer/index.html'
  test('the app’s page and the dev server count; anything else doesn’t', () => {
    expect(isAppUrl(page, page)).toBe(true)
    expect(isAppUrl(`${page}#x`, page)).toBe(true)
    expect(isAppUrl('http://localhost:5173/', 'http://localhost:5173')).toBe(true)
    expect(isAppUrl('file:///C:/Users/x/Downloads/evil.html', page)).toBe(false)
    expect(isAppUrl('https://example.com/', page)).toBe(false)
    expect(isAppUrl('http://localhost:5173.evil.com/', 'http://localhost:5173')).toBe(false)
  })
})
