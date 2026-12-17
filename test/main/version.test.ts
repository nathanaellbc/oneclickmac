import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { VERSION } from '../../src/shared/version'

describe('one version everywhere', () => {
  test('the window shows the version package.json builds', () => {
    expect(VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version)
  })
  test('the installer asks for administrator rights and bundles 1401 and the scripts', () => {
    const y = readFileSync('electron-builder.yml', 'utf8')
    expect(y).toMatch(/requestedExecutionLevel: requireAdministrator/)
    // An always-elevated app must live where only administrators can change it (Program Files).
    expect(y).toMatch(/perMachine: true/)
    for (const f of ['from: resources/vendor', 'from: resources/scripts', 'from: resources/fonts']) expect(y).toContain(f)
  })
})
