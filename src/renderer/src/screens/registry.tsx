import type { ScreenId } from '../components/context'
import { CheckMain, CheckSide } from './Check'
import { PickMain, PickSide } from './PickMacos'
import { RoomMain, RoomSide } from './MakeRoom'
import { UsbMain, UsbSide } from './UsbStick'
import { DownloadMain, DownloadSide } from './Download'
import { RestartMain, RestartSide } from './Restart'
import { BackupsMain, BackupsSide } from './Backups'
import { SettingsMain, SettingsSide } from './Settings'

/** Each screen's main content and its right-hand panel. */
export interface ScreenDef { main(): React.JSX.Element; side(): React.JSX.Element }
const def = (M: () => React.JSX.Element, S: () => React.JSX.Element): ScreenDef => ({ main: () => <M />, side: () => <S /> })

export const SCREENS: Record<ScreenId, ScreenDef> = {
  check: def(CheckMain, CheckSide),
  macos: def(PickMain, PickSide),
  room: def(RoomMain, RoomSide),
  usb: def(UsbMain, UsbSide),
  download: def(DownloadMain, DownloadSide),
  restart: def(RestartMain, RestartSide),
  efi: def(BackupsMain, BackupsSide),
  settings: def(SettingsMain, SettingsSide)
}
