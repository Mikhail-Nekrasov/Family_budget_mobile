export function reportDelayedScreens(screens: string[]) {
  if (__DEV__) console.warn('[Startup] Still preparing', screens.join(', '));
}
