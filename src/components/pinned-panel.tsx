import { Keyboard, View } from 'react-native';
import type { PropsWithChildren } from 'react';

// Only the sibling list scrolls. A search input, if present, is outside this view.
export function PinnedPanel({ children }: PropsWithChildren) {
  return (
    <View onTouchStart={() => { if (Keyboard.isVisible()) Keyboard.dismiss(); }}>
      {children}
    </View>
  );
}
