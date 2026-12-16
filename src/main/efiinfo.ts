import { readFileSync } from 'fs'
import * as plist from 'plist'
import type { HardwareRow } from '../shared/types'
import type { PlanResult } from './engine'

export interface EfiFacts { smbios: string; kexts: { name: string; enabled: boolean }[]; layoutId?: number; disabledDevices: string[]; cpuSpoof?: string; bootArgs: string }

const NVRAM_APPLE = '7C436110-AB2A-4BBB-A880-FE41995C9F82'
const CPUID: Record<number, string> = { 0x0a0655: 'Comet Lake', 0x0a0653: 'Comet Lake', 0x0906ec: 'Coffee Lake', 0x0906ea: 'Coffee Lake' }
const num = (v: unknown): number | undefined => {
  if (typeof v === 'number') return v
  if (v instanceof Uint8Array && v.length) return v.reduce((n, b, i) => n + b * 256 ** i, 0)
  return undefined
}

/** Reads what a working config.plist actually uses. Identity fields (serials, UUID, ROM) are never read. */
export function describeEfi(configPath: string): EfiFacts {
  const c = plist.parse(readFileSync(configPath, 'utf8')) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const props: Record<string, Record<string, unknown>> = c.DeviceProperties?.Add ?? {}
  const audio = Object.values(props).find((p) => 'layout-id' in p)
  const cpuid = c.Kernel?.Emulate?.Cpuid1Data
  const cpuVal = cpuid instanceof Uint8Array ? num(cpuid.subarray(0, 4)) : undefined
  return {
    smbios: c.PlatformInfo?.Generic?.SystemProductName ?? '',
    kexts: (c.Kernel?.Add ?? []).map((k: { BundlePath: string; Enabled: boolean }) => ({ name: k.BundlePath.split('/').pop() ?? k.BundlePath, enabled: !!k.Enabled })),
    layoutId: audio ? num(audio['layout-id']) : undefined,
    disabledDevices: Object.entries(props).filter(([, p]) => Object.keys(p).some((k) => k.startsWith('disable'))).map(([path]) => path),
    cpuSpoof: cpuVal ? (CPUID[cpuVal] ?? `CPUID 0x${cpuVal.toString(16)}`) : undefined,
    bootArgs: String(c.NVRAM?.Add?.[NVRAM_APPLE]?.['boot-args'] ?? '')
  }
}

type Dev = Record<string, unknown> & { name?: string; 'Device ID'?: string; 'Bus Type'?: string }
const clean = (s: string): string => s.replace(/\((R|TM|tm)\)/g, '').replace(/^\d+(st|nd|rd|th) Gen /, '').replace(/\s+\d+MHz$/, '').replace(/\s+/g, ' ').trim()

/** The Check screen's cards and table. With a working EFI, its kexts win; without one, what 1401 would build. */
export function hardwareRows(p: PlanResult, efi?: EfiFacts): { cards: HardwareRow[]; rows: HardwareRow[] } {
  const hs = p.hardware_summary as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const on = (k: string): boolean => (efi ? efi.kexts.some((x) => x.enabled && x.name === `${k}.kext`) : p.kexts.includes(k))
  const cpu = hs.CPU ?? {}
  const gpus: Dev[] = hs.GPU ?? []
  const gpu = gpus.find((g) => g['Device Type'] === 'Discrete GPU') ?? gpus[0]
  const net: Dev[] = hs.Network ?? []
  const wifi = net.find((n) => /wi-?fi|wireless|802\.11/i.test(n.name ?? ''))
  const eth = net.find((n) => n['Bus Type'] === 'PCI' && n !== wifi)
  const disabledIds = Object.values(p.disabled_devices ?? {})
  const sound: Dev[] = (hs.Sound ?? []).filter((s: Dev) => s['Bus Type'] === 'HDAUDIO' && !disabledIds.includes(String(s['Device ID'])))
  const codec = sound[0]
  const nullmoth = p.notices.find((n) => n.startsWith('NullMoth driver:'))

  const cards: HardwareRow[] = [
    { part: 'Processor', name: clean(cpu['Processor Name'] ?? 'Unknown processor'), status: 'works',
      detail: `Works. ${cpu['Core Count'] ?? '?'} cores, ${cpu.Codename ?? 'unknown family'}${on('CpuTopologyRebuild') ? ', arranged for macOS by CpuTopologyRebuild' : ''}.` },
    { part: 'Graphics', name: gpu ? clean(String(gpu.name)) : 'No graphics card found', status: nullmoth ? 'extra' : 'works',
      detail: nullmoth ? 'Basic display while installing. Full acceleration once the NullMoth driver is in, which is why only macOS 15 or 26.' : 'Works with macOS’s own driver.' },
    { part: 'Wi-Fi & Bluetooth', name: wifi ? clean(String(wifi.name)) : 'No Wi-Fi card', status: wifi ? 'works' : 'no',
      detail: on('ForbiddenItlwm') ? 'Works. Wi-Fi through ForbiddenItlwm, Bluetooth through IntelBluetoothFirmware.'
        : on('AirportItlwm') ? 'Works. Wi-Fi through AirportItlwm, Bluetooth through IntelBluetoothFirmware.'
        : on('itlwm') ? 'Works. Wi-Fi through itlwm: you join networks with the HeliPort app. Bluetooth through IntelBluetoothFirmware.'
        : 'Not supported in macOS.' },
    { part: 'Audio', name: codec ? codecName(codec) : 'No audio codec found', status: codec && on('AppleALC') ? 'works' : 'no',
      detail: on('AppleALC') ? `Works through AppleALC${efi?.layoutId !== undefined ? `, layout ${efi.layoutId}` : ''}${on('SimpleHDA') ? ', with SimpleHDA' : ''}.` : 'No audio driver in this build.' }
  ]

  const rows: HardwareRow[] = []
  const mb = hs.Motherboard ?? {}, bios = hs.BIOS ?? {}
  rows.push({ part: 'Board', name: String(mb.Name ?? 'Unknown board'), status: 'works', detail: `${bios['Firmware Type'] ?? 'UEFI'} firmware ${bios.Version ?? ''}. Identifies as ${efi?.smbios || p.smbios}.`.replace('  ', ' ') })
  if (efi?.cpuSpoof) rows.push({ part: 'Processor ID', name: `Shown to macOS as a ${efi.cpuSpoof} CPU`, status: 'works', detail: `${cpu.Codename ?? 'This CPU'} isn’t in Apple’s list, so the EFI reports a close relative.` })
  if (efi?.disabledDevices.some((d) => /Pci\(0x2,0x0\)$/.test(d))) rows.push({ part: 'Built-in graphics', name: 'Intel integrated graphics', status: 'off', detail: `Turned off. ${gpu ? clean(String(gpu.name)) : 'The graphics card'} drives every screen.` })
  for (const [key, id] of Object.entries(p.disabled_devices ?? {})) {
    const hdmi = /^Sound:/.test(key) && /^(10DE|1002)-/.test(id)
    rows.push({ part: hdmi ? 'HDMI audio' : 'Turned off', name: hdmi ? `${id.startsWith('10DE') ? 'NVIDIA' : 'AMD'} HD Audio` : key.replace(/^\w+: /, ''), status: 'off',
      detail: hdmi ? 'Turned off. Use the board’s own audio outputs.' : `Turned off (${id}).` })
  }
  if (eth) rows.push({ part: 'Ethernet', name: clean(String(eth.name)), status: on('RealtekRTL8111') || on('IntelMausi') || on('LucyRTL8125Ethernet') ? 'works' : 'no',
    detail: on('RealtekRTL8111') ? 'RealtekRTL8111. Not needed for the install: it runs offline.' : 'Not needed for the install: it runs offline.' })
  const usb: Dev | undefined = (hs['USB Controllers'] ?? [])[0]
  if (usb) rows.push({ part: 'USB', name: clean(String(usb.name)).replace(/ - [\d.]+ \(Microsoft\)$/, ''), status: 'works',
    detail: on('UTBMap') ? 'Ports mapped with USBToolBox and UTBMap, so every port keeps working.' : on('UTBDefault') ? 'USBToolBox with the generic map (UTBDefault). Map your ports after setup.' : 'Ports not mapped.' })
  const sys: Dev | undefined = (hs['Storage Drives'] ?? []).find((d: Dev) => d.System)
  if (sys) rows.push({ part: 'Storage', name: `${sys.Model}, ${Math.round(Number(sys.Size) / 1024 ** 3)} GB ${sys['Bus Type']}`, status: 'works', detail: on('NVMeFix') ? 'NVMeFix for power management.' : 'macOS’s own NVMe driver.' })
  return { cards, rows }
}

function codecName(s: Dev): string {
  const id = String(s['Device ID'] ?? '')
  const m = /^10EC-0(\w{3})$/.exec(id)
  return m ? `Realtek ALC${m[1]}` : clean(String(s.name))
}
