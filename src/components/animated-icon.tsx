import { useDisplayPreferences } from '@/components/display-preferences';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Image as SvgImage, Mask, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { getPandaFrame, LOGIN_PANDAS, SPLASH_FRAME } from '@/components/login-pandas';

const MINIMUM_SPLASH_MS = 1_000;
const SPLASH_FADE_MS = 220;
// Positions are in the original PNG's coordinate space.
// The mask overhangs the ring to preserve antialiasing.
const SPLASH_RING = { x: 426, y: 577, radius: 213.5, width: 76 };
const SPLASH_RING_LENGTH = 2 * Math.PI * SPLASH_RING.radius;
// SVG angles run clockwise from the right. Bracket the painted edges at 22° and 338°.
const SPLASH_REVEAL_START_DEGREES = 21;
const SPLASH_REVEAL_END_DEGREES = 339;
const SPLASH_REVEAL_LENGTH = SPLASH_RING_LENGTH
  * (SPLASH_REVEAL_END_DEGREES - SPLASH_REVEAL_START_DEGREES) / 360;
const RING_SEGMENTS = [
  { start: 22, end: 87, light: '#468A5C', dark: '#439659' },
  { start: 87, end: 126, light: '#CE7692', dark: '#D16E8A' },
  { start: 126, end: 193, light: '#9AB8E7', dark: '#88AFEA' },
  { start: 193, end: 270, light: '#7E58A8', dark: '#7E51A8' },
  { start: 270, end: 338, light: '#468A5C', dark: '#439659' },
];

function ringPoint(degrees: number) {
  const angle = degrees * Math.PI / 180;
  return `${SPLASH_RING.x + SPLASH_RING.radius * Math.cos(angle)} ${SPLASH_RING.y + SPLASH_RING.radius * Math.sin(angle)}`;
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function AnimatedSplashOverlay({ ready, progress, pandaIndex }: { ready: boolean; progress: number; pandaIndex: number }) {
  const { settings: { plainBackground } } = useDisplayPreferences();
  const dark = useColorScheme() === 'dark';
  const colors = useThemeColors();
  const ringMaskId = `splash-ring-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [shownAt, setShownAt] = useState<number | null>(null);
  const [visible, setVisible] = useState(true);
  const revealing = useRef(false);
  const fill = useSharedValue(0);
  const opacity = useSharedValue(1);

  const showImage = useCallback(() => {
    if (revealing.current) return;
    revealing.current = true;
    void SplashScreen.hideAsync().catch(() => undefined).finally(() => {
      setShownAt(performance.now());
    });
  }, []);

  useEffect(() => {
    if (shownAt !== null) return;
    if (plainBackground) { showImage(); return; }
    const fallback = setTimeout(showImage, 600);
    return () => clearTimeout(fallback);
  }, [shownAt, showImage, plainBackground]);

  useEffect(() => {
    if (shownAt === null) return;

    if (!ready) {
      fill.set(withTiming(Math.min(progress, 0.99), { duration: 140 }));
      return;
    }

    const remaining = Math.max(0, MINIMUM_SPLASH_MS - (performance.now() - shownAt));

    const completionMs = Math.max(120, remaining);
    fill.set(withTiming(1, {
      duration: completionMs,
      easing: Easing.out(Easing.quad),
    }));

    const finish = setTimeout(() => {
      opacity.set(withTiming(0, { duration: SPLASH_FADE_MS }, (finished) => {
        if (finished) scheduleOnRN(setVisible, false);
      }));
    }, completionMs);

    return () => clearTimeout(finish);
  }, [fill, opacity, progress, ready, shownAt]);

  const reveal = useAnimatedProps(() => {
    const progress = Math.max(0, Math.min(1, fill.get()));
    return {
      strokeDashoffset: SPLASH_RING_LENGTH - SPLASH_REVEAL_LENGTH * progress,
      opacity: progress > 0 ? 1 : 0,
    };
  });
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  if (!visible) return null;

  return (
    <Animated.View style={[styles.splashOverlay, { backgroundColor: colors.background }, fade]}>
      {!plainBackground && <Image
        source={
          dark
            ? require('@/assets/images/bears-background-dark.png')
            : require('@/assets/images/bears-background.png')
        }
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        onDisplay={showImage}
        onError={showImage}
      />}
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        viewBox={`0 0 ${SPLASH_FRAME.width} ${SPLASH_FRAME.height}`}
        preserveAspectRatio="xMidYMid slice"
        pointerEvents="none"
      >
        <Defs>
          <Mask
            id={ringMaskId}
            x={0}
            y={0}
            width={852}
            height={1846}
            maskUnits="userSpaceOnUse"
            maskContentUnits="userSpaceOnUse"
          >
            <AnimatedCircle
              animatedProps={reveal}
              cx={SPLASH_RING.x}
              cy={SPLASH_RING.y}
              r={SPLASH_RING.radius}
              fill="none"
              stroke="white"
              strokeWidth={SPLASH_RING.width}
              strokeDasharray={[SPLASH_RING_LENGTH, SPLASH_RING_LENGTH]}
              rotation={SPLASH_REVEAL_START_DEGREES}
              originX={SPLASH_RING.x}
              originY={SPLASH_RING.y}
            />
          </Mask>
        </Defs>
        <G mask={`url(#${ringMaskId})`}>
          {RING_SEGMENTS.map(({ start, end, light, dark: night }) => (
            <Path key={start}
              d={`M ${ringPoint(start)} A ${SPLASH_RING.radius} ${SPLASH_RING.radius} 0 0 1 ${ringPoint(end)}`}
              fill="none" stroke={dark ? night : light} strokeWidth={68} />
          ))}
        </G>
        <SvgImage href={LOGIN_PANDAS[pandaIndex][dark ? 'dark' : 'light']} {...getPandaFrame(pandaIndex)} preserveAspectRatio="xMidYMid meet" />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  imageContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  glow: {
    width: 201,
    height: 201,
    position: 'absolute',
  },
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 128,
    height: 128,
    zIndex: 100,
  },
  image: {
    width: 76,
    height: 71,
  },
  background: {
    borderRadius: 40,
    experimental_backgroundImage: `linear-gradient(180deg, #3C9FFE, #0274DF)`,
    width: 128,
    height: 128,
    position: 'absolute',
  },
  splashOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
});
