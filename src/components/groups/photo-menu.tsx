import { Alert } from 'react-native';
import { AppButton } from '@/components/app-button';
import { useLanguage } from '@/hooks/use-language';

export type PhotoMenuProps = {
  disabled: boolean;
  loading: boolean;
  camera: () => void;
  library: () => void;
  remove?: () => void;
};

export function PhotoMenu({ disabled, loading, camera, library, remove }: PhotoMenuProps) {
  const labels = useLanguage().translations.avatarPhoto;
  function show() {
    Alert.alert(labels.title, undefined, [
      { text: labels.camera, onPress: camera },
      { text: labels.gallery, onPress: library },
      ...(remove ? [{ text: labels.remove, onPress: remove }] : []),
    ], { cancelable: true });
  }
  return <AppButton iconOnly nativeGlass rightIcon="cameraAdd" title={labels.title}
    onPress={show} disabled={disabled} loading={loading} />;
}
