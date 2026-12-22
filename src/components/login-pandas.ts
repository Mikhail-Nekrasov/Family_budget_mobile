const PANDA_FRAME = { x: 300, y: 434, width: 248, height: 302 };
export const SPLASH_FRAME = { width: 852, height: 1846 };

export const LOGIN_PANDAS = [
  {
    light: require('../../assets/images/panda-login.png'),
    dark: require('../../assets/images/panda-login-dark.png'),
  },
  {
    light: require('../../assets/images/panda-login-bite-1.png'),
    dark: require('../../assets/images/panda-login-bite-1-dark.png'),
  },
  {
    light: require('../../assets/images/panda-login-bite-2.png'),
    dark: require('../../assets/images/panda-login-bite-2-dark.png'),
  },
  {
    light: require('../../assets/images/panda-login-bite-3.png'),
    dark: require('../../assets/images/panda-login-bite-3-dark.png'),
  },
  {
    light: require('../../assets/images/panda-login-abacus.webp'),
    dark: require('../../assets/images/panda-login-abacus-dark.webp'),
  },
  {
    light: require('../../assets/images/panda-login-laptop.webp'),
    dark: require('../../assets/images/panda-login-laptop-dark.webp'),
  },
  {
    light: require('../../assets/images/panda-login-sleep.png'),
    dark: require('../../assets/images/panda-login-sleep-dark.png'),
    wide: true,
  },
] as const;

// Keep the same center, baseline and height when switching to the lying pose.
const wideWidth = PANDA_FRAME.height * 716 / 624;
const sleepingFrame = {
  ...PANDA_FRAME,
  width: wideWidth,
  x: PANDA_FRAME.x + (PANDA_FRAME.width - wideWidth) / 2,
};

export function getPandaFrame(index: number) {
  return 'wide' in LOGIN_PANDAS[index] ? sleepingFrame : PANDA_FRAME;
}
