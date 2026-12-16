import type { ScreenId } from '../components/context'

/** Each screen's main content and its right-hand panel. Filled in by Task 9. */
export interface ScreenDef { main(): React.JSX.Element; side(): React.JSX.Element }

const placeholder = (title: string): ScreenDef => ({
  main: () => <div className="head"><div><h1 className="h1">{title}</h1></div></div>,
  side: () => <div className="side-h"><h2>{title}</h2></div>
})

export const SCREENS: Record<ScreenId, ScreenDef> = {
  check: placeholder('This PC'),
  macos: placeholder('Which macOS?'),
  room: placeholder('Where should macOS live?'),
  usb: placeholder('USB stick'),
  download: placeholder('Downloading macOS from Apple.'),
  restart: placeholder('Last part happens outside Windows.'),
  efi: placeholder('EFI backups'),
  settings: placeholder('Settings')
}
