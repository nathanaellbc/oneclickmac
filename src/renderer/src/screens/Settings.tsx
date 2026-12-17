import { useState } from 'react'
import { useApp } from '../components/context'
import { Confirm } from '../components/Confirm'
import { VERSION } from '../../../shared/version'
import { Icon } from '../components/Icon'
import type { Settings } from '../../../shared/types'
import { use1401 } from '../components/data'

export function SettingsMain(): React.JSX.Element {
  const { api, shared, setShared, toast } = useApp()
  const s = shared.settings
  const [removing, setRemoving] = useState(false)
  const save = (patch: Partial<Settings>): void => {
    if (!s) return
    const next = { ...s, ...patch }
    setShared({ settings: next })
    api.saveSettings(next).catch((e) => toast(`Settings not saved: ${e?.reason ?? e}`))
  }
  const sw = (key: 'verbose' | 'keepInstaller' | 'removeInstall', label: string): React.JSX.Element => (
    <button className="switch" role="switch" aria-checked={!!s?.[key]} aria-label={label} disabled={!s} onClick={() => save({ [key]: !s?.[key] })} />
  )
  return (
    <>
      <div className="head"><div><h1 className="h1">Settings</h1></div></div>
      <div className="panel sq"><div className="rows">
        <div className="set"><span><b>Show startup text (verbose boot)</b><span>Adds <code>-v</code> to the boot arguments. Useful when macOS stops on a black screen.</span></span>{sw('verbose', 'Verbose boot')}</div>
        <div className="set"><span><b>OpenCore menu wait</b><span>How long the boot menu waits before starting the default entry.</span></span><span className="val">{s ? `${s.pickerTimeout} seconds` : '…'}</span></div>
        <div className="set"><span><b>Keep a copy of the installer</b><span>Saves InstallAssistant.pkg to <code>%LOCALAPPDATA%\oneclickmac\cache</code> so a reinstall skips the download.</span></span>{sw('keepInstaller', 'Keep installer copy')}</div>
        <div className="set"><span><b>Remove INSTALL after setup</b><span>Once macOS is installed, INSTALL is no longer needed. Removing it frees 20 GB that Windows can use as a new drive (Disk Management › New Simple Volume).</span></span>{sw('removeInstall', 'Remove install partition')}</div>
        {s?.removeInstall ? <div className="set"><span><b>Remove INSTALL now</b><span>Only works after macOS is installed: while MACOS is still exFAT, nothing is changed.</span></span><button className="btn sq" onClick={() => setRemoving(true)}>Remove INSTALL…</button></div> : null}
        <div className="set"><span><b>Logs</b><span><code>%LOCALAPPDATA%\oneclickmac\logs</code></span></span><button className="btn sq" onClick={() => void api.openPath('%LOCALAPPDATA%\\oneclickmac\\logs')}><Icon name="folder" />Open</button></div>
      </div></div>
      {removing ? <Confirm title="Remove the INSTALL partition" runLabel="Remove INSTALL" word="REMOVE"
        lede="Deletes the exFAT partition named INSTALL and the macOS installer on it. Windows, macOS and your files elsewhere aren’t touched."
        run={(word) => api.removeInstall(word)} onClose={() => setRemoving(false)} onDone={() => { setRemoving(false); toast('INSTALL removed') }} /> : null}
      <div className="panel sq"><h2 className="h2">Credits and licences</h2>
        <div className="lic">
          <span>oneclickmac continues 1401 by NullMoth</span><span>PolyForm Noncommercial 1.0.0</span>
          <span>OpCore-Simplify, Hardware-Sniffer</span><span>BSD 3-Clause</span>
          <span>OpenCore, Lilu, WhateverGreen, AppleALC, VirtualSMC</span><span>BSD 3-Clause</span>
          <span>NullMoth NVIDIA driver 2.6.3</span><span>Its own terms, see the package</span>
          <span>TeX Gyre Heros font</span><span>GUST Font License</span>
          <span>macOS</span><span>Downloaded from Apple, never redistributed</span>
        </div>
        <span className="lede" style={{ margin: 0 }}>Free and noncommercial, like 1401.</span>
      </div>
    </>
  )
}

export function SettingsSide(): React.JSX.Element {
  const [e] = use1401()
  const v = e.value
  return (
    <>
      <div className="side-h"><h2>About</h2></div>
      <ul className="list">
        <li className="card sq"><span className="ix sq"><Icon name="screen" style={{ width: 15 }} /></span><span className="t"><b>oneclickmac {VERSION}</b><span>Makes room, downloads macOS, writes the stick. Every change is shown and confirmed first.</span></span></li>
        <li className="card sq"><span className="ix sq"><Icon name="chip" style={{ width: 15 }} /></span><span className="t"><b>{!v ? '1401' : v.installed ? `1401 ${v.version ?? '(developer copy)'}` : '1401 isn’t added yet'}</b><span>{v && !v.installed ? 'Add it on Check this PC.' : 'Hardware scan and EFI builder, from NullMoth'}</span></span></li>
      </ul>
      <p className="credit">Built on <a href="https://github.com/nullmoth/1401" target="_blank" rel="noreferrer">1401</a> by NullMoth.</p>
    </>
  )
}
