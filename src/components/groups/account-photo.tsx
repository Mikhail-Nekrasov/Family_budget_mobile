import { InfoMessage } from '@/components/info-message';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Picker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Platform, Text, View, type GestureResponderEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { useLanguage } from '@/hooks/use-language';
import { usePendingSave } from '@/hooks/use-pending-save';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { cropFrame } from '@/utils/avatar-photo';
import { usePhotos } from './avatar-photos';
import { PhotoMenu } from './photo-menu';
import { Initials } from './user-avatar';

type Draft = { uri: string; width: number; height: number; version: string };

function release(uri?: string) {
  if (!uri || !uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/')) return;
  try { new File(uri).delete(); } catch { /* OS cache cleanup is the fallback. */ }
}

async function encode(draft: Draft, crop: ReturnType<typeof cropFrame>['crop']) {
  const context = ImageManipulator.manipulate(draft.uri);
  context.crop(crop).resize({ width: 320, height: 320 });
  const result = await context.renderAsync();
  for (const compress of [0.85, 0.75, 0.6, 0.4]) {
    const file = await result.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
    release(file.uri);
    if (file.base64 && file.base64.length <= 100000) return file.base64;
  }
  throw new Error('Photo encoding failed');
}

function touch(event: GestureResponderEvent) {
  const [a, b] = event.nativeEvent.touches;
  if (!a) return null;
  return { x: a.pageX, y: a.pageY, distance: b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0 };
}

function Crop({ draft, cancel, save, busy, failed }: {
  failed: () => void;
  draft: Draft; cancel: () => void; busy: boolean;
  save: (crop: ReturnType<typeof cropFrame>['crop']) => void;
}) {
  const labels = useLanguage().translations.avatarPhoto;
  const colors = useThemeColors();
  const [edge, setEdge] = useState(0);
  const [frame, setFrame] = useState({ zoom: 1, x: 0, y: 0 });
  const previous = useRef<ReturnType<typeof touch>>(null);
  const view = cropFrame(draft.width, draft.height, edge || 1, frame);
  function move(event: GestureResponderEvent) {
    const last = previous.current;
    const next = touch(event);
    previous.current = next;
    if (!last || !next || busy || !!last.distance !== !!next.distance) return;
    setFrame(old => {
      const zoom = Math.min(5, Math.max(1, old.zoom * (last.distance ? next.distance / last.distance : 1)));
      const ratio = zoom / old.zoom;
      const { x, y } = cropFrame(draft.width, draft.height, edge, {
        zoom, x: old.x * ratio + (last.distance ? 0 : next.x - last.x),
        y: old.y * ratio + (last.distance ? 0 : next.y - last.y),
      });
      return { x, y, zoom };
    });
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ padding: 20, gap: 14, flex: 1 }}>
        <Text style={{ color: colors.textPrimary, textAlign: 'center', fontSize: 20, fontWeight: '600' }}>{labels.title}</Text>
        <View style={{ flex: 1, justifyContent: 'center' }}
          onLayout={({ nativeEvent: { layout } }) => setEdge(Math.floor(Math.min(layout.width, layout.height, 420)))}>
          {edge > 0 && <View style={{ width: edge, height: edge, alignSelf: 'center', borderRadius: edge / 2, overflow: 'hidden' }}
            onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
            onResponderGrant={event => { previous.current = touch(event); }} onResponderMove={move}>
            <Image onError={failed} source={{ uri: draft.uri }} style={[view.style, { position: 'absolute' }]} resizeMode="stretch" />
          </View>}
        </View>
        <InfoMessage>{labels.hint}</InfoMessage>
        <AppButton nativeGlass variant="primary" rightIcon="check" title={labels.save} loading={busy}
          disabled={busy || !edge} onPress={() => save(view.crop)} />
        <AppButton nativeGlass rightIcon="cancel" title={labels.cancel} onPress={cancel} />
      </View>
    </SafeAreaView>
  );
}

export function AccountPhoto({ disabled }: { disabled: boolean }) {
  const { user } = useBudgetAuth();
  const { photos, change, ready, conflict, resolve } = usePhotos();
  const labels = useLanguage().translations.avatarPhoto;
  const comparison = useLanguage().translations.synchronization.comparison;
  const operation = usePendingSave('avatar:' + user?.userId);
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => () => release(draft?.uri), [draft]);
  const version = photos['u' + user?.userId]?.version ?? 'none';

  async function pick(camera: boolean) {
    const task = operation.begin();
    if (!task) return;
    try {
      const allowed = !camera || (await Picker.getCameraPermissionsAsync()).granted;
      if (!task.visible()) return;
      if (!allowed && !(await Picker.requestCameraPermissionsAsync()).granted) {
        if (task.visible()) Alert.alert(labels.permission);
        return;
      }
      if (!task.visible()) return;
      const launch = camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync;
      const result = await launch({
        mediaTypes: ['images'], allowsEditing: false, quality: 1, exif: false,
        ...(!camera && Platform.OS === 'ios' ? {
          preferredAssetRepresentationMode: Picker.UIImagePickerPreferredAssetRepresentationMode.Current,
        } : {}),
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!task.visible()) { release(asset.uri); return; }
      if (!asset.width || !asset.height) { release(asset.uri); throw new Error('Missing dimensions'); }
      setDraft({ uri: asset.uri, width: asset.width, height: asset.height, version });
    } catch { if (task.visible()) Alert.alert(labels.error); }
    finally { task.finish(); }
  }

  async function commit(crop?: ReturnType<typeof cropFrame>['crop']) {
    const task = operation.begin();
    if (!task) return;
    try {
      const jpeg = draft && crop ? await encode(draft, crop) : null;
      if (crop && (!jpeg || !task.visible())) return;
      await change(jpeg, draft?.version ?? version);
      if (task.visible()) setDraft(null);
    } catch {
      if (task.visible()) {
        setDraft(null);
        Alert.alert(labels.error);
      }
    } finally { task.finish(); }
  }

  function cancel() {
    operation.detach();
    setDraft(null);
  }

  function confirmRemoval() {
    Alert.alert(labels.confirm, undefined, [
      { text: labels.cancel, style: 'cancel' },
      { text: labels.remove, style: 'destructive', onPress: () => void commit() },
    ]);
  }

  async function choose(local: boolean) {
    const task = operation.begin();
    if (!task) return;
    try { await resolve(local); }
    catch { if (task.visible()) Alert.alert(comparison.failed); }
    finally { task.finish(); }
  }

  return <>
  <View style={{ width: 228, alignItems: 'center' }}>
    <Initials name={user?.username ?? ''} userId={user?.userId} size={108} />
    <View style={{ position: 'absolute', right: 0, bottom: 0 }}>
      <PhotoMenu disabled={disabled || !user || !ready || !!conflict} loading={operation.busy}
        camera={() => void pick(true)} library={() => void pick(false)}
        remove={photos['u' + user?.userId] ? confirmRemoval : undefined} />
    </View>
    <Modal visible={!!draft} animationType="slide" onRequestClose={cancel}>
      {draft && <Crop draft={draft} cancel={cancel} save={crop => void commit(crop)} busy={operation.busy}
        failed={() => {
          setDraft(null);
          Alert.alert(labels.error);
        }} />}
    </Modal>
  </View>
  {conflict && <View style={{ alignSelf: 'stretch', gap: 12 }}>
    <InfoMessage>{`${labels.title} · ${comparison.choose}`}</InfoMessage>
    <View style={{ flexDirection: 'row', gap: 12 }}>
      {[true, false].map(local => (
        <View key={String(local)} style={{ flex: 1, gap: 8 }}>
          <View style={{ alignItems: 'center' }}>
            <Initials name={user?.username ?? ''} userId={user?.userId} size={64}
              photo={(local ? conflict.local : conflict.server)?.image ?? ''} />
          </View>
          <AppButton nativeGlass title={local ? comparison.chooseLocal : comparison.chooseServer}
            disabled={disabled || operation.busy} onPress={() => void choose(local)} />
        </View>
      ))}
    </View>
  </View>}
  </>;
}
