import { describe, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../src/renderer/src/App'
import { fakePlan, fakeCatalog, fakeSettings, makeFakeApi } from '../../src/renderer/src/fake'
import type { OcmApi } from '../../src/shared/types'

const setup = (patch: Partial<OcmApi> = {}, fake: Parameters<typeof makeFakeApi>[1] = {}) => {
  const api: OcmApi = { ...makeFakeApi(0, fake), ...patch }
  const user = userEvent.setup()
  render(<App api={api} />)
  const open = async (step: RegExp): Promise<void> => user.click(within(screen.getByRole('navigation', { name: 'Install steps' })).getByRole('button', { name: step }))
  return { api, user, open }
}
const toast = () => screen.getByRole('status')

describe('Check this PC', () => {
  test('shows the four cards and the table from the scan', async () => {
    setup()
    expect(await screen.findByText('NVIDIA GeForce RTX 3060 Ti')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(4)
    expect(screen.getByText(/MacPro7,1/)).toBeInTheDocument()
  })
  test('an engine error shows the engine’s reason and Scan again', async () => {
    setup({ lastScan: async () => null, scan: () => Promise.reject({ kind: 'engine', reason: 'X' }) })
    expect(await screen.findByText('X')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Scan again/ })).toBeEnabled()
  })
})

describe('Adding 1401 on first run', () => {
  test('without 1401, Check this PC says where to get it, and adding it scans the PC', async () => {
    const opened: string[] = []
    const { user } = setup({ open1401Releases: async () => { opened.push('releases') } }, { no1401: true })
    expect(await screen.findByRole('heading', { name: 'First, add 1401.' })).toBeInTheDocument()
    expect(screen.getByText(/1401-Windows-3\.4\.1\.zip/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Open 1401’s releases/ }))
    expect(opened).toEqual(['releases'])
    await user.click(screen.getByRole('button', { name: /Choose the zip/ }))
    expect(await screen.findByText('NVIDIA GeForce RTX 3060 Ti')).toBeInTheDocument()
  })
  test('a refused zip shows why, and the zip can be chosen again', async () => {
    const { user } = setup({ import1401: () => Promise.reject({ kind: 'app', reason: 'This isn’t a 1401 for Windows zip oneclickmac knows.' }) }, { no1401: true })
    await user.click(await screen.findByRole('button', { name: /Choose the zip/ }))
    expect(await screen.findByText(/isn’t a 1401 for Windows zip/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Choose the zip/ })).toBeEnabled()
  })
  test('cancelling the file picker keeps the panel as it was', async () => {
    const { user } = setup({ import1401: async () => null }, { no1401: true })
    await user.click(await screen.findByRole('button', { name: /Choose the zip/ }))
    expect(screen.getByRole('heading', { name: 'First, add 1401.' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
  test('Settings shows which 1401 is added', async () => {
    const { open } = setup()
    await open(/Settings/)
    expect(await screen.findByText(/1401 3\.4\.1/)).toBeInTheDocument()
  })
})

describe('Pick macOS', () => {
  test('blocked versions cannot be picked and say why', async () => {
    const { user, open } = setup()
    await open(/Pick macOS/)
    const seq = await screen.findByRole('radio', { name: /15\.8\.4/ })
    expect(seq).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('radio', { name: /27\.3/ }))
    expect(toast()).toHaveTextContent('Not available with the RTX 3060 Ti')
    expect(seq).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /27\.3/ })).toHaveTextContent(/capped at macOS Tahoe 26/)
  })
  test('the catalog offline shows the reason and Try again', async () => {
    const { open } = setup({ versions: () => Promise.reject({ kind: 'offline', reason: "Can't reach Apple's software catalog. Check the internet connection and try again." }) })
    await open(/Pick macOS/)
    expect(await screen.findByText(/Can't reach Apple's software catalog/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })
  test('a cached catalog says how old it is', async () => {
    const { open } = setup({ versions: async () => ({ catalog: { ...fakeCatalog, fromCache: true, fetchedAt: '2026-12-14T08:00:00.000Z' }, versions: (await makeFakeApi(0).versions()).versions }) })
    await open(/Pick macOS/)
    expect(await screen.findByText(/couldn’t be reached.*14 Dec 2026/)).toBeInTheDocument()
  })
})

describe('Make room', () => {
  test('preset 160 updates the size and the plan panel', async () => {
    const { user, open } = setup()
    await open(/Make room/)
    await user.click(await screen.findByRole('button', { name: '160' }))
    expect(await screen.findByRole('button', { name: /Make room for 160 GB/ })).toBeEnabled()
    expect(await screen.findByText('Grow C: by 38 GB')).toBeInTheDocument()
  })
  test('continue is disabled when every place is blocked, and each says why', async () => {
    const { open } = setup({ space: async () => [
      { id: '0-shrink-3', disk: 0, kind: 'shrink', title: 'Shrink C:', detail: '', availableGB: 0, blockedReason: 'C: has only 9.3 GB free, so it can’t spare 80 GB and keep 25 GB for Windows.' }
    ] })
    await open(/Make room/)
    expect(await screen.findByText(/can’t spare 80 GB/)).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('button', { name: /Make room for/ })).toBeDisabled()
  })
  test('BitLocker on the drive shows the recovery-key warning', async () => {
    const { open } = setup({ plan: async (_id, gb) => ({ ...fakePlan(gb), bitlockerWarning: true }) })
    await open(/Make room/)
    expect(await screen.findByText(/BitLocker/)).toBeInTheDocument()
    expect(screen.getByText(/recovery key/)).toBeInTheDocument()
  })
})

describe('USB stick', () => {
  test('no stick says plug one in', async () => {
    const { open } = setup({ stick: async () => ({ state: 'none', others: [] }) })
    await open(/USB stick/)
    expect(await screen.findByText('Plug in a USB stick')).toBeInTheDocument()
  })
  test('a 1401 stick missing files lists them', async () => {
    const { open } = setup({ stick: async () => ({ state: 'incomplete', letter: 'D', disk: 2, model: 'USB SanDisk 3.2Gen1', sizeBytes: 15354000000, missing: ['com.apple.recovery.boot/BaseSystem.dmg'], others: [] }) })
    await open(/USB stick/)
    expect(await screen.findByText('com.apple.recovery.boot/BaseSystem.dmg')).toBeInTheDocument()
  })
  test('a ready stick shows the backup match and the drive not offered', async () => {
    const { open } = setup()
    await open(/USB stick/)
    expect(await screen.findByText('185 files match your EFI backup')).toBeInTheDocument()
    expect(screen.getByText(/External USB 3.0/)).toBeInTheDocument()
  })
})

describe('Download macOS', () => {
  test('shows the real file facts and a not-started state', async () => {
    const { user, open } = setup()
    await open(/Download macOS/)
    expect(await screen.findByText('15,654,809,255 bytes')).toBeInTheDocument()
    expect(screen.getByText(/SHA-1 d02ea4817e8485199d8902c85a416ef50847cdcc/)).toBeInTheDocument()
    expect(await screen.findByText('Not started')).toBeInTheDocument()
    void user
  })
})

describe('Restart and install', () => {
  test('required BIOS settings come from the guide, and the command copies', async () => {
    const { user, open } = setup()
    await open(/Restart and install/)
    await user.click(await screen.findByRole('tab', { name: 'BIOS' }))
    const vtd = (await screen.findByText('VT-d')).closest('li')!
    expect(vtd).toHaveTextContent('REQUIRED')
    await user.click(screen.getByRole('button', { name: /Copy/ }))
    expect(await navigator.clipboard.readText()).toBe('sh /Volumes/1401/mac-install.sh')
  })
  test('Restart into BIOS setup asks first, then calls restart(true)', async () => {
    const calls: boolean[] = []
    const { user, open } = setup({ restart: async (fw) => { calls.push(fw) } })
    await open(/Restart and install/)
    await user.click(await screen.findByRole('button', { name: /Restart into BIOS setup/ }))
    const dialog = await screen.findByRole('dialog')
    expect(calls).toEqual([])
    const go = within(dialog).getByRole('button', { name: 'Restart into BIOS setup' })
    expect(go).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(go)
    await within(dialog).findByText('Done')
    expect(calls).toEqual([true])
  })
})

describe('EFI backups and Settings', () => {
  test('backups list with file count', async () => {
    const { open } = setup()
    await open(/EFI backups/)
    expect(await screen.findByText(/185 files/)).toBeInTheDocument()
  })
  test('a switch saves the setting', async () => {
    const { api, user, open } = setup()
    await open(/Settings/)
    const sw = await screen.findByRole('switch', { name: 'Verbose boot' })
    await user.click(sw)
    expect(sw).toHaveAttribute('aria-checked', 'true')
    expect((await api.settings()).verbose).toBe(true)
  })
})

describe('review fixes', () => {
  test('a scan where 1401 offered no macOS shows an error card with 1401’s reason', async () => {
    const scan = await makeFakeApi(0).lastScan()
    setup({ lastScan: async () => ({ ...scan!, cards: [], rows: [], darwinChosen: 0, notices: ['Traceback: plan crashed'] }) })
    expect(await within(screen.getByRole('main')).findByText('Traceback: plan crashed')).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getAllByRole('button', { name: /Scan again/ })[0]).toBeEnabled()
  })
  test('a failed scan gives the BIOS tab an error, not endless placeholders', async () => {
    const { user, open } = setup({ lastScan: async () => null, scan: () => Promise.reject({ kind: 'engine', reason: 'X' }) })
    await open(/Restart and install/)
    await user.click(await screen.findByRole('tab', { name: 'BIOS' }))
    expect(await screen.findByText(/Scan this PC first/)).toBeInTheDocument()
  })
  test('an internal disk that can’t be used is listed with its reason', async () => {
    const { open } = setup({ space: async () => [{ id: '1-none', disk: 1, kind: 'none', title: 'WD Blue', detail: '', availableGB: 0, blockedReason: 'This disk uses MBR. macOS needs a GPT disk.' }] })
    await open(/Make room/)
    expect(await screen.findByText(/uses MBR/)).toBeInTheDocument()
  })
  test('BitLocker that couldn’t be checked says so', async () => {
    const { open } = setup({ plan: async (_id, gb) => ({ ...fakePlan(gb), bitlockerUnknown: true }) })
    await open(/Make room/)
    expect(await screen.findByText(/Couldn’t check whether C: uses BitLocker/)).toBeInTheDocument()
  })
  test('old macOS space that gives nothing back to Windows never says it does', async () => {
    const { open } = setup({
      space: async () => [{ id: '0-reuse', disk: 0, kind: 'reuse-apfs', title: 'Old macOS space', detail: 'x', availableGB: 218, partitions: [4, 5] }],
      plan: async (_id, gb) => ({ ...fakePlan(gb), ops: fakePlan(gb).ops.filter((o) => o.op !== 'extend'), backToWindowsGB: 0, cAfterGB: undefined, cFreeAfterGB: undefined })
    })
    await open(/Make room/)
    await screen.findByText('Delete partition 4, "Data"')
    const main = screen.getByRole('main')
    expect(within(main).queryByText(/Back to C:|Added to C:/)).toBeNull()
    expect(within(main).getAllByText('Left free').length).toBeGreaterThan(0)
  })
  test('a newer macOS that 1401 wasn’t asked about gets its own card, not "… and older"', async () => {
    const base = await makeFakeApi(0).versions()
    const v28 = { ...base.versions[0], productId: '999-1', name: 'macOS 28', version: '28.0', build: '27A1', darwin: 27, allowed: false, recommended: false, reason: '1401 was not asked about macOS 28 on this PC.' }
    const { open } = setup({ versions: async () => ({ ...base, versions: [...base.versions, v28] }) })
    await open(/Pick macOS/)
    expect(await screen.findByRole('radio', { name: /macOS 28\.0/ })).toBeInTheDocument()
    expect(screen.queryByText(/macOS 28 and older/)).toBeNull()
  })
  test('a ready stick can be checked again, and coming back reads it again', async () => {
    let calls = 0
    const fake = makeFakeApi(0)
    const { open } = setup({ stick: async () => { calls++; return fake.stick() } })
    await open(/USB stick/)
    expect(await screen.findByRole('button', { name: /Check again/ })).toBeEnabled()
    const before = calls
    await open(/Download macOS/)
    await open(/USB stick/)
    await screen.findByText('185 files match your EFI backup')
    expect(calls).toBeGreaterThan(before)
  })
})

describe('phase 2: making room', () => {
  test('the sheet shows the steps; Run waits for the exact word; then the live steps and Continue to the stick', async () => {
    const { user, open } = setup()
    await open(/Make room/)
    await user.click(await screen.findByRole('button', { name: /Make room for 120 GB/ }))
    const sheet = await screen.findByRole('dialog', { name: 'Make room for macOS' })
    expect(within(sheet).getByText(/Delete partition 4/)).toBeInTheDocument()
    const run = within(sheet).getByRole('button', { name: /Erase and make room/ })
    expect(run).toBeDisabled()
    await user.type(within(sheet).getByRole('textbox', { name: /Type ERASE/ }), 'erase')
    expect(run).toBeDisabled()
    await user.clear(within(sheet).getByRole('textbox', { name: /Type ERASE/ }))
    await user.type(within(sheet).getByRole('textbox', { name: /Type ERASE/ }), 'ERASE')
    expect(run).toBeEnabled()
    await user.click(within(sheet).getByRole('button', { name: 'Show the commands' }))
    expect(within(sheet).getByText(/Remove-Partition/)).toBeInTheDocument()
    await user.click(run)
    expect(await within(sheet).findByText('INSTALL created')).toBeInTheDocument()
    await user.click(await within(sheet).findByRole('button', { name: /Continue/ }))
    expect(await screen.findByRole('heading', { level: 1, name: /stick/i })).toBeInTheDocument()
  })

  test('a refused run shows the reason and changes nothing more', async () => {
    const { user, open } = setup({ applyPlan: () => Promise.reject({ kind: 'app', reason: 'The disks changed since you saw the plan. Nothing was changed.' }) })
    await open(/Make room/)
    await user.click(await screen.findByRole('button', { name: /Make room for 120 GB/ }))
    const sheet = await screen.findByRole('dialog')
    await user.type(within(sheet).getByRole('textbox'), 'ERASE')
    await user.click(within(sheet).getByRole('button', { name: /Erase and make room/ }))
    expect(await within(sheet).findByText(/disks changed since you saw the plan/)).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: /Continue/ })).toBeNull()
  })
})

describe('phase 2: download', () => {
  test('Start download shows live progress and ends checked', async () => {
    const { user, open } = setup()
    await open(/Download macOS/)
    await user.click(await screen.findByRole('button', { name: /Start download/ }))
    expect(await screen.findByText('Checked', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByLabelText(/100% checked/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Downloaded/ })).toBeDisabled()
  })
  test('no INSTALL partition: download is off and points to Make room', async () => {
    const { open } = setup({ installerState: async () => ({ letter: null }) })
    await open(/Download macOS/)
    expect(await screen.findByRole('button', { name: 'Make room first' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Start download/ })).toBeDisabled()
  })
})

describe('phase 2: the stick', () => {
  test('Erase and rewrite: a backup drive is not offered, ERASE is typed, the stick is written', async () => {
    const { user, open } = setup()
    await open(/USB stick/)
    await user.click(await screen.findByRole('button', { name: /Erase and rewrite/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/may be a backup drive/)).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: /WD Elements/ })).toHaveAttribute('aria-disabled', 'true')
    const go = within(dialog).getByRole('button', { name: 'Erase and write' })
    expect(go).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox'))
    await user.type(within(dialog).getByLabelText(/Type ERASE/), 'ERASE')
    expect(go).toBeEnabled()
    await user.click(go)
    expect(await within(dialog).findByText(/All 185 files match the backup/, {}, { timeout: 3000 })).toBeInTheDocument()
  })
  test('Restore to a stick opens the same sheet with that backup picked', async () => {
    const { user, open } = setup()
    await open(/EFI backups/)
    await user.click((await screen.findAllByRole('button', { name: /Restore to a stick/ }))[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: /Your working EFI/ })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('phase 2: removing INSTALL', () => {
  test('appears when the setting is on, and needs REMOVE typed', async () => {
    const words: string[] = []
    const { user, open } = setup({ removeInstall: async (w) => { words.push(w) }, settings: async () => ({ ...fakeSettings, removeInstall: false }) })
    await open(/Settings/)
    expect(screen.queryByRole('button', { name: /Remove INSTALL…/ })).toBeNull()
    await user.click(await screen.findByRole('switch', { name: 'Remove install partition' }))
    await user.click(await screen.findByRole('button', { name: /Remove INSTALL…/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Type REMOVE/), 'REMOVE')
    await user.click(within(dialog).getByRole('button', { name: 'Remove INSTALL' }))
    await within(dialog).findByText('Done')
    expect(words).toEqual(['REMOVE'])
  })
})

describe('phase 2: when a change stops', () => {
  test('the sheet says Stopped with the reason, and Close is offered', async () => {
    const reason = 'Disk 2 is not the USB stick you picked any more. Nothing was erased.'
    const { user, open } = setup({ writeStick: async () => { throw Object.assign(new Error('x'), { kind: 'app', reason }) } })
    await open(/USB stick/)
    await user.click(await screen.findByRole('button', { name: /Erase and rewrite/ }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('radio', { name: /SanDisk/ })
    await user.click(within(dialog).getByRole('checkbox'))
    await user.type(within(dialog).getByLabelText(/Type ERASE/), 'ERASE')
    await user.click(within(dialog).getByRole('button', { name: 'Erase and write' }))
    expect(await within(dialog).findByText(reason)).toBeInTheDocument()
    expect(within(dialog).getByText('Stopped')).toBeInTheDocument()
    await user.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('review fixes: which backup the sheet uses', () => {
  test('your own backup is preferred over a newer fresh-build backup, and can be changed', async () => {
    const own = { id: 'own', path: 'F:\\kit\\stick', label: 'Working EFI, Sequoia', createdAt: '2026-12-01T00:00:00Z', files: 185, bytes: 1e9 }
    const fresh = { id: 'fresh', path: 'C:\\x\\backups\\2026-12-17-fresh-darwin24', label: '2026-12-17-fresh-darwin24', createdAt: '2026-12-17T00:00:00Z', files: 180, bytes: 1e9, fresh: true }
    const { user, open } = setup({ backups: async () => [fresh, own] })
    await open(/USB stick/)
    await user.click(await screen.findByRole('button', { name: /Erase and rewrite/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByRole('radio', { name: /Your working EFI: Working EFI, Sequoia/ })).toHaveAttribute('aria-checked', 'true')
    await user.selectOptions(within(dialog).getByLabelText('Backup to write'), 'fresh')
    expect(within(dialog).getByRole('radio', { name: /2026-12-17-fresh-darwin24/ })).toBeInTheDocument()
  })
})
