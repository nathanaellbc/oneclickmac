import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { useApp } from '../components/context'
import { Confirm } from '../components/Confirm'
import { useBios, useScan, useStick } from '../components/data'
import { ErrorCard, Skel } from '../components/bits'
import { Icon } from '../components/Icon'
import { useSlider } from '../components/motion'

export const COMMAND = 'sh /Volumes/1401/mac-install.sh'
const VENDOR: Record<string, string> = { ASROCK: 'ASRock', ASUS: 'ASUS', ASUSTEK: 'ASUS', GIGABYTE: 'Gigabyte', MSI: 'MSI', 'MICRO-STAR': 'MSI', DELL: 'Dell', HP: 'HP', LENOVO: 'Lenovo' }
const Keys = ({ k }: { k: string }): React.JSX.Element => <>{k.split(' or ').map((x, i) => <span key={x}>{i ? ' or ' : ''}<span className="kbd">{x}</span></span>)}</>

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- one inferred shape shared by RestartMain and RestartSide
function useSteps() {
  const [scan] = useScan()
  const [bios, reloadBios] = useBios()
  const [stick] = useStick()
  const board = scan.value?.rows.find((r) => r.part === 'Board')?.name ?? ''
  const logo = VENDOR[board.split(' ')[0]?.toUpperCase()] ?? 'PC'
  const boot = bios.value?.bootKey || 'F11'
  const usb = stick.value?.model ?? 'your USB stick'
  const steps = [
    { h: 'Restart and open the boot menu', where: `${logo} logo`, p: <>Press <Keys k={boot} /> as the PC starts. Pick <span className="q">UEFI: {usb}</span>. Missed it? Restart and try again.</>, t: `Press ${boot} as the PC starts. Pick "UEFI: ${usb}".` },
    { h: 'Start macOS Recovery', where: 'OpenCore menu', p: <>Choose <span className="q">macOS Base System (dmg)</span>. Recovery takes 2 to 4 minutes to appear. Skip the language prompt with English.</>, t: 'In the OpenCore menu choose "macOS Base System (dmg)". Wait 2 to 4 minutes.' },
    { h: 'Run one command', where: 'Recovery › Utilities › Terminal', p: <>It checks Apple’s signature on the installer, asks you to type <span className="q">YES</span> before it erases MACOS, then opens the installer.</>, t: `Utilities > Terminal, run: ${COMMAND} . Type YES when asked.`, cmd: true },
    { h: 'Install onto Macintosh HD', where: 'macOS installer', p: <>Pick <span className="q">Macintosh HD</span>. The PC restarts three or four times. Each time, choose <span className="q">macOS Installer</span> in the OpenCore menu. 30 to 60 minutes.</>, t: 'Install onto "Macintosh HD". At each restart pick "macOS Installer" in OpenCore.' },
    { h: 'Say hello to macOS', where: 'OpenCore menu', p: <>When <span className="q">macOS Installer</span> is gone, choose <span className="q">Macintosh HD</span>. Setup Assistant opens: that’s the finish line for oneclickmac. Afterwards, open the <span className="q">NullMoth</span> folder on the stick and run <span className="q">1401.app</span> for the NVIDIA driver.</>, t: 'When "macOS Installer" is gone pick "Macintosh HD". After setup run NullMoth/1401.app from the stick.' }
  ]
  return { steps, bios, reloadBios, stick }
}

export function RestartMain(): React.JSX.Element {
  const { api } = useApp()
  const { steps } = useSteps()
  const [ask, setAsk] = useState<null | 'fw' | 'now'>(null)
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    void navigator.clipboard?.writeText(COMMAND).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  return (
    <>
      <div className="head"><div><h1 className="h1">Last part happens outside Windows.</h1>
        <p className="lede">Five moves, about an hour. Put the steps on your phone first: Windows won’t be there to read them.</p></div></div>
      <ol className="route">
        {steps.map((s, i) => (
          <li key={s.h}><span className="n sq">{i + 1}</span><div><h2>{s.h} <span className="where">{s.where}</span></h2><p>{s.p}</p>
            {s.cmd ? <div className="cmd sq"><code>{COMMAND}</code><button onClick={copy}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy'}</button></div> : null}</div></li>
        ))}
      </ol>
      <div className="actions"><button className="btn sq" onClick={() => setAsk('fw')}><Icon name="bios" />Restart into BIOS setup</button><button className="go sq" onClick={() => setAsk('now')}>Restart now<Icon name="restart" /></button></div>
      {ask ? <Confirm title={ask === 'fw' ? 'Restart into BIOS setup' : 'Restart now'} runLabel={ask === 'fw' ? 'Restart into BIOS setup' : 'Restart now'}
        lede={ask === 'fw' ? 'Windows restarts in 5 seconds straight into the BIOS setup. Set the required settings, then save and exit.' : <>Windows restarts in 5 seconds. Press the boot-menu key as the PC starts and pick the USB stick.</>}
        checks={[{ id: 'saved', label: 'I saved my work and have the steps on my phone.' }]}
        run={() => api.restart(ask === 'fw')} onClose={() => setAsk(null)} onDone={() => setAsk(null)} /> : null}
    </>
  )
}

export function RestartSide(): React.JSX.Element {
  const { steps, bios, reloadBios, stick } = useSteps()
  const [tab, setTab] = useState<'todo' | 'bios'>('todo')
  const ready = stick.value?.state === 'ready'
  const req = bios.value?.settings.length ?? 0
  const [checks, setChecks] = useState([false, false, false, false, false])
  const items = [
    ['Stick plugged in', ready ? `1401 on ${stick.value?.letter}:, checked` : 'No ready 1401 stick yet'],
    ['Installer downloaded', 'On INSTALL, Apple’s digest matched'],
    ['BIOS settings done', `${req ? `${req} settings` : 'Settings'}, see the BIOS tab`],
    ['Steps on your phone', 'Scan the code below'],
    ['Apps closed, work saved', 'Windows will be off for about an hour']
  ]
  const on = checks.map((c, i) => (i === 0 ? ready : c))
  const bar = useRef<HTMLDivElement>(null), ind = useRef<HTMLSpanElement>(null)
  useSlider(bar, ind, '[aria-selected="true"]', 'x', [tab])
  const [qr, setQr] = useState<string | null>(null)
  const [showQr, setShowQr] = useState(false)
  const text = steps.map((s, i) => `${i + 1}. ${s.t}`).join('\n')
  useEffect(() => { if (showQr) QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'L' }).then(setQr, () => setQr(null)) }, [showQr, text])
  return (
    <>
      <div className="tabs" role="tablist" ref={bar}>
        <button role="tab" aria-selected={tab === 'todo'} onClick={() => setTab('todo')}>Checklist</button>
        <button role="tab" aria-selected={tab === 'bios'} onClick={() => setTab('bios')}>BIOS</button>
        <span className="tab-ind" aria-hidden="true" ref={ind} />
      </div>
      {tab === 'todo' ? (
        <div className="tabpane">
          <div className="side-h"><h2>Before you restart</h2><span className="num">{on.filter(Boolean).length} of 5</span></div>
          <ul className="list todo">
            {items.map(([b, s], i) => (
              <li key={b}><button role="checkbox" aria-checked={on[i]} disabled={i === 0} className="card sq" onClick={() => setChecks((c) => c.map((x, k) => (k === i ? !x : x)))}>
                <span className="box sq"><Icon name="check" /></span><span className="t"><b>{b}</b><span>{s}</span></span></button></li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="tabpane">
          <div className="side-h"><h2>BIOS for this PC</h2><span>{bios.value?.biosKey ? <Keys k={bios.value.biosKey} /> : null}</span></div>
          {bios.status === 'error' ? <div style={{ padding: '0 14px' }}><ErrorCard title="No BIOS list" error={bios.error} retry={reloadBios} /></div> : null}
          {bios.value && !bios.value.settings.length ? <pre className="log">{bios.value.raw}</pre> : null}
          <ul className="bios">
            {bios.value ? bios.value.settings.map((s) => (
              <li key={s.name}><div className="top"><b>{s.name}{s.required ? <span className="req">REQUIRED</span> : null}</b><span className="set-to">{s.value}</span></div><p>{s.why}{s.now ? <><br /><span className="d">Scan saw: {s.now}.</span></> : null}</p></li>
            )) : bios.status === 'error' ? null : [0, 1, 2, 3].map((i) => <li key={i} aria-hidden="true"><Skel h={36} /></li>)}
          </ul>
          <p className="small">Save &amp; Exit with <span className="kbd">F10</span>. Let Windows start once to check it still boots.</p>
        </div>
      )}
      {showQr && qr ? <div className="qr-big sq" style={{ margin: '0 14px 10px', background: '#fff', borderRadius: 10, padding: 10 }} dangerouslySetInnerHTML={{ __html: qr }} /> : null}
      <button className="phone sq" aria-expanded={showQr} onClick={() => setShowQr((v) => !v)}><span className="qr sq"><Icon name="qr" /></span><span><b>{showQr ? 'Scan this with your phone' : 'Put these steps on your phone'}</b><span>Windows is off while macOS installs</span></span></button>
    </>
  )
}
