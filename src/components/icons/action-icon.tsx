import Svg, { Path } from 'react-native-svg';

const ACTION_ICON_PATHS = {
  cameraAdd: 'M14 5H9L7 8H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-8M20.5 2v6m-2.5-3h5M15 14a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  devices: 'M12 17H2V4h17v4M5 20h6m-3-3v3M15 10h7v11h-7zM18 18.5h1',
  logoutDevices: 'M10 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1M6 20h3M14 9h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2M15 13l4 4m0-4-4 4',
  linkApple: 'M9.8 13.9a4.5 4.5 0 0 0 6.4 0l4-4a4.5 4.5 0 0 0-6.4-6.4L11.6 5.7M14.2 10.1a4.5 4.5 0 0 0-6.4 0l-4 4a4.5 4.5 0 0 0 6.4 6.4l2.2-2.2',
  unlinkApple: 'M9.8 13.9a4.5 4.5 0 0 0 6.4 0l4-4a4.5 4.5 0 0 0-6.4-6.4L11.6 5.7M14.2 10.1a4.5 4.5 0 0 0-6.4 0l-4 4a4.5 4.5 0 0 0 6.4 6.4l2.2-2.2M16.8 16.8L22 22M22 16.8L16.8 22',
  appLock: 'M12 2c3 2 6 3 9 3v6q0 7-9 11Q3 18 3 11V5q4.5 0 9-3ZM9 11h6v5H9zM10 11V9a2 2 0 0 1 4 0v2',
  sendCode: 'M2 10 22 2l-7 20-4-9-9-3ZM11 13 22 2',
  logout: 'M10 3H4v18h6M10 12h11m-5-5 5 5-5 5',
  key: 'M14 12a5.5 5.5 0 1 0-2-2L3 19v3h4v-3h3v-3z',
  check: 'M5 12l4 4L19 6',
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
  dropdown: 'm6 9 6 6 6-6',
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
