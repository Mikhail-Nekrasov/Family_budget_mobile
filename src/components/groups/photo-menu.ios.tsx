import { Button, Host, Menu, RNHostView } from '@expo/ui/swift-ui';
import { tint } from '@expo/ui/swift-ui/modifiers';
import { View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { PhotoMenuProps } from './photo-menu';

export function PhotoMenu({ disabled, loading, camera, library, remove }: PhotoMenuProps) {
  const labels = useLanguage().translations.avatarPhoto;
  const colors = useThemeColors();
  // SwiftUI owns the tap. Keep the same visible glass button as on other screens.
  const trigger = <AppButton iconOnly nativeGlass rightIcon="cameraAdd" title={labels.title}
    onPress={() => {}} disabled={disabled} loading={loading} />;
  if (disabled || loading) return trigger;
  return (
    <Host style={{ width: 48, height: 48 }}>
      <Menu label={
        <RNHostView matchContents>
          <View pointerEvents="none" style={{ width: 48, height: 48 }}>{trigger}</View>
        </RNHostView>
      }>
        <Button label={labels.camera} systemImage="camera" onPress={camera} />
        <Button label={labels.gallery} systemImage="photo.on.rectangle" onPress={library} />
        {remove && <Button label={labels.remove} systemImage="trash" modifiers={[tint(colors.danger)]} onPress={remove} />}
      </Menu>
    </Host>
  );
}
