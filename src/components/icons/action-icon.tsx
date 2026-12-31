import { ACCOUNT_ICON_PATHS } from '@/constants/account-icons';
import Svg, { Path } from 'react-native-svg';

const up = 'M4.5 20V4m-3 3 3-3 3 3';
const down = 'M4.5 4v16m-3-3 3 3 3-3';
const date = 'M10 6h12v14H10zM10 10h12M13 4v4m6-4v4M13 14h.1m3 0h.1m3 0h.1M13 17h.1m3 0h.1';
const coins = 'M10 6a6 2.5 0 1 0 12 0a6 2.5 0 1 0-12 0M10 6v12a6 2.5 0 0 0 12 0V6M10 10a6 2.5 0 0 0 12 0M10 14a6 2.5 0 0 0 12 0';

const ACTION_ICON_PATHS = {
  dataManagement: 'M3 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M3 6v12q1 3 9 3M3 12q2 3 9 3M19 6v4M15 14h7l-2-2m2 6h-7l2 2',
  dataExport: 'M15 7V4q0-2-2-2H5Q3 2 3 4v16q0 2 2 2h8q2 0 2-2v-3M8 5h2M8 19h2M9 12h13m-4-4 4 4-4 4',
  dataImport: 'M15 7V4q0-2-2-2H5Q3 2 3 4v16q0 2 2 2h8q2 0 2-2v-3M8 5h2M8 19h2M22 12H8m4-4-4 4 4 4',
  currentDevice: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1ZM10 5h4M11 19h2',
  jsonBackup: 'M5 2h9l5 5v15H5ZM14 2v6h5M10 10q-1.5 0-1.5 1.5v1q0 1.5-1.3 1.5 1.3 0 1.3 1.5v1Q8.5 18 10 18M14 10q1.5 0 1.5 1.5v1q0 1.5 1.3 1.5-1.3 0-1.3 1.5v1Q15.5 18 14 18',
  backupDocument: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6M9 16h6',
  cameraAdd: 'M13 5H9L7 8H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-8M19 2v6m-3-3h6M15 14a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  devices: 'M12 17H2V4h17v4M5 20h6m-3-3v3M15 10h7v11h-7zM18 18.5h1',
  logoutDevices: 'M10 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1M6 20h3M14 9h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2M15 13l4 4m0-4-4 4',
  linkApple: 'M9.8 13.9a4.5 4.5 0 0 0 6.4 0l4-4a4.5 4.5 0 0 0-6.4-6.4L11.6 5.7M14.2 10.1a4.5 4.5 0 0 0-6.4 0l-4 4a4.5 4.5 0 0 0 6.4 6.4l2.2-2.2',
  unlinkApple: 'M9.8 13.9a4.5 4.5 0 0 0 6.4 0l4-4a4.5 4.5 0 0 0-6.4-6.4L11.6 5.7M14.2 10.1a4.5 4.5 0 0 0-6.4 0l-4 4a4.5 4.5 0 0 0 6.4 6.4l2.2-2.2M16.8 16.8L22 22M22 16.8L16.8 22',
  appLock: 'M12 2c3 2 6 3 9 3v6q0 7-9 11Q3 18 3 11V5q4.5 0 9-3ZM9 11h6v5H9zM10 11V9a2 2 0 0 1 4 0v2',
  sendCode: 'M2 10 22 2l-7 20-4-9-9-3ZM11 13 22 2',
  logout: 'M10 3H4v18h6M10 12h11m-5-5 5 5-5 5',
  key: 'M14 13a5.6 5.6 0 1 0-3-3L2 19v3h4v-3h3v-3h2z M17 7h.1',
  check: 'M5 12l4 4L19 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  accountFilter: ACCOUNT_ICON_PATHS.card,
  dateDown: down + date,
  dateUp: up + date,
  coinsDown: down + coins,
  coinsUp: up + coins,
  decline: 'M5 5l14 14M19 5 5 19',
  cancel: 'M19 12H5m6-6-6 6 6 6',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  restore: 'M8 5l-4 4 4 4M4 9h11a5 5 0 0 1 0 10h-4',
  calendar: 'M4 6h16v14H4zM4 10h16M8 4v4m8-4v4',
  unlock: 'M4 10h13v11H4zM15 10V7a4 4 0 0 1 8 0v2M10.5 14v3',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18zM12 7v5l3 2',
  refresh: 'M20 10a8 8 0 0 0-14-4L4 8m0-5v5h5m-5 6a8 8 0 0 0 14 4l2-2m0 5v-5h-5',
  toChart: 'M12 20V4m-7 7 7-7 7 7',
  refreshClockwise: 'M4 10a8 8 0 0 1 14-4L20 8m0-5v5h-5m5 6a8 8 0 0 1-14 4l-2-2m0 5v-5h5',
  dropdown: 'm6 9 6 6 6-6',
  wifiOff: 'M2 3l20 18M2 9a15 15 0 0 1 4-2.6M10 5.3A15 15 0 0 1 22 9M5.5 12.5a10 10 0 0 1 4.2-2.2M15 10.5a10 10 0 0 1 3.5 2M9 16a5 5 0 0 1 6 0M12 19.5h.01',
  envelope: 'M3 5h18v14H3z m0 0 9 8 9-8',
  chest: 'M3 11h18v8H3zM3 11V9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2M10 10h4v4h-4z',
  calculator: 'M5 3h14v18H5zM8 7h8M8 11h1m6 0h1m-8 3h1m6 0h1m-8 3h1m6 0h1',
  list: 'M9 6h12M9 12h12M9 18h12M4 6h.1M4 12h.1M4 18h.1',
} as const;

export type ActionIconName = keyof typeof ACTION_ICON_PATHS;

export function ActionIcon({
  name,
  color,
  size = 20,
}: { name: ActionIconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path
        d={ACTION_ICON_PATHS[name]}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
