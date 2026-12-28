import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert } from '@/components/show-alert';
import { useOffline } from '@/hooks/use-offline';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { useSQLiteContext } from 'expo-sqlite';
import { FormScreen } from '@/components/form-screen';
import { PersonalAccountsPicker } from '@/components/groups/personal-accounts-picker';
import { getAccounts } from '@/repositories/account-repository';
import { savePersonalShares, type ShareSelection } from '@/services/personal-account-sharing';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { createGroup, getGroup, groupMembers, leaveGroup, updateGroup } from '@/api/api-groups';
import { ApiError } from '@/api/api-error';
import { AppButton } from '@/components/app-button';
import { AppSwitch } from '@/components/app-switch';
import { useBudgetAuth } from '@/components/budget-auth';
import { CompactIconSelect } from '@/components/compact-icon-select';
import { FormHeader } from '@/components/form-header';
import { formStyles as styles } from '@/components/form-styles';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { GroupIcon } from '@/components/groups/group-card';
import { IconColorSelect } from '@/components/icons/icon-color-select';
import { ScreenBackground } from '@/components/screen-background';
import { GROUP_ICON_KEYS } from '@/constants/group-icons';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function NewGroupScreen() {
  const router = useRouter();
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const [createdId, setCreatedId] = useState<number>();
  const editId = groupId ? Number(groupId) : createdId;
  const database = useSQLiteContext();
  const [draftShares, setDraftShares] = useState<ShareSelection>({});
  const [sharingVisible, setSharingVisible] = useState(false);
  const sharingBusy = useRef(false);
  const shareCommands = useRef(new Map<string, string>());
  const [sharingWritable, setSharingWritable] = useState(true);
  const { waitForRefresh, refresh: refreshDirectory } = useGroupDirectory();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh: refreshBudget } = useBudgetSyncStatus();
  const offline = useOffline();
  const { translations, locale } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconKey, setIconKey] = useState('groups');
  const [iconColor, setIconColor] = useState<string | null>(null);
  const [showInPersonalBudget, setShowInPersonalBudget] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [canEditGroup, setCanEditGroup] = useState(false);
  const [dates, setDates] = useState<{ created?: string; joined?: string }>();
  const [loadedId, setLoadedId] = useState<number>();
  const [loadError, setLoadError] = useState(false);
  const ready = editId === undefined || editId === loadedId;
  const canEdit = editId === undefined || canEditGroup;
  const title = editId === undefined ? labels.newGroup : labels.groupSettings;
  const operation = usePendingSave(`group:${user?.userId}:${editId ?? "create"}`);
  const saving = operation.busy;
  const label = [styles.label, { color: colors.textPrimary }];
  const input = [styles.input, { color: colors.textPrimary, backgroundColor: colors.surface, borderColor: colors.border }];

  const userId = needsSignIn ? undefined : user?.userId;

  useEffect(() => {
    if (!userId || editId === undefined || !Number.isSafeInteger(editId)) return;
    let active = true;
    void waitForRefresh().then(() => withBudgetSession(userId, async () => {
      const [group, members] = await Promise.all([getGroup(editId), groupMembers(editId)]);
      if (!active) return;
      const ownsGroup = String(group.ownerId) === userId;
      setIsOwner(ownsGroup);
      setCanEditGroup(ownsGroup && group.mode === 'ACTIVE');
      setSharingWritable(group.mode === 'ACTIVE');
      setName(group.name);
      setDescription(group.description ?? '');
      setIconKey(group.iconKey ?? 'groups');
      setIconColor(group.iconColor ?? null);
      setDates({ created: group.createdAt, joined: members.find(({ userId: id }) => String(id) === userId)?.joinedAt });
      setLoadedId(editId);
    })).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [editId, userId, waitForRefresh, withBudgetSession]);

  async function save() {
    if (!user || needsSignIn || !ready || !name.trim() || saving) return;
    const task = operation.begin();
    if (!task) return;
    try {
      const details = { name: name.trim(), description, iconKey, iconColor, showInPersonalBudget };
      if (editId === undefined) {
        const accounts = Object.keys(draftShares).length ? await getAccounts(database) : [];
        const group = await withBudgetSession(user.userId, (headers) => createGroup(details, headers));
        if (Object.keys(draftShares).length > 0) {
          let unresolved = draftShares;
          try {
            const failed = await withBudgetSession(user.userId, (headers) =>
              savePersonalShares(group.id, user.userId, accounts, draftShares, headers, shareCommands.current));
            const ids = new Set(accounts.map((account) => account.syncId));
            failed.forEach((account) => ids.delete(account.syncId));
            unresolved = Object.fromEntries(Object.entries(draftShares).filter(([id]) => !ids.has(id)));
          } catch {
            // The group is already saved. Continue with the remaining account choices.
          }
          if (Object.keys(unresolved).length > 0) {
            if (!task.visible()) { refreshBudget(); void refreshDirectory(); return; }
            setDraftShares(unresolved);
            setCreatedId(group.id);
            setLoadedId(group.id);
            setIsOwner(true);
            setCanEditGroup(true);
            setSharingVisible(true);
            showAlert(translations.sharing.title, translations.sharing.createPartial,
              [{ text: translations.common.ok }]);
            return;
          }
        }
      } else if (canEdit) {
        const { name, description, iconKey, iconColor } = details;
        await withBudgetSession(user.userId, (headers) => updateGroup(editId, { name, description, iconKey, iconColor }, headers));
      }
      refreshBudget();
      if (!task.visible()) void refreshDirectory();
      if (task.visible()) router.back();
    } catch (error) {
      const message = editId !== undefined ? labels.editError : error instanceof ApiError && error.status === 403 ? labels.subscriptionRequired : labels.createError;
      if (task.visible()) showAlert(title, message, [{ text: translations.common.ok }]);
    } finally {
      task.finish();
    }
  }

  async function leave() {
    if (!userId || editId === undefined || isOwner || saving) return;
    const task = operation.begin();
    if (!task) return;
    try {
      await withBudgetSession(userId, (headers) => leaveGroup(editId, headers));
      refreshBudget();
      if (!task.visible()) void refreshDirectory();
      if (task.visible()) router.dismissTo('/groups');
    } catch {
      if (task.visible()) showAlert(labels.leave, labels.leaveError, [{ text: translations.common.ok }]);
    } finally {
      task.finish();
    }
  }

  function confirmLeave() {
    showAlert(labels.leaveConfirm, undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void leave(); } },
    ]);
  }

  const muted = { color: colors.textSecondary, opacity: 0.75 };

  function formatDate(value?: string) {
    // Older servers omit the UTC offset on these two audit timestamps.
    const date = value ? new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`) : undefined;
    return date && Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
      : '—';
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        <FormHeader title={title} disabled={false} onBack={() => { operation.detach(); router.back(); }} />
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          {ready ? <ScrollView style={styles.screen} contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {canEdit ? <>
              <Text style={label}>{labels.name}</Text>
              <TextInput accessibilityLabel={labels.name} value={name} onChangeText={setName}
                maxLength={100} editable={!saving} returnKeyType="done" style={input} />
              <Text style={label}>{translations.common.description}</Text>
              <TextInput accessibilityLabel={translations.common.description} value={description}
                onChangeText={setDescription} maxLength={1000} editable={!saving} multiline
                textAlignVertical="top" style={[...input, styles.description]} />
              <Text style={label}>{labels.groupIcon}</Text>
              <CompactIconSelect title={labels.groupIcon}
                options={GROUP_ICON_KEYS.map((key) => ({ value: key, label: labels.icons[key] }))}
                value={iconKey} onChange={setIconKey} disabled={saving} colorSelectedOnly
                getIconBackgroundColor={() => iconColor}
                renderIcon={(key, color, size) => <GroupIcon iconKey={key} color={color} size={size} />} />
              <IconColorSelect palette="group" value={iconColor} onChange={setIconColor} disabled={saving} />
            </> : <>
              <Text style={label}>{labels.name}</Text>
              <Text style={[...input, muted]}>{name}</Text>
              <Text style={label}>{translations.common.description}</Text>
              <Text style={[...input, muted]}>{description || '—'}</Text>
              <Text style={label}>{labels.groupIcon}</Text>
              <View style={[...input, { alignItems: 'flex-start', opacity: 0.65 }]}>
                <GroupIcon iconKey={iconKey} color={colors.textSecondary} />
              </View>
              <Text style={label}>{translations.icons.iconColor}</Text>
              <View style={[...input, { justifyContent: 'center', opacity: 0.65 }]}>
                {iconColor
                  ? <View accessibilityLabel={iconColor} style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: iconColor }} />
                  : <Text style={muted}>{translations.icons.noIconColor}</Text>}
              </View>
              <Text style={muted}>{isOwner ? labels.groupReadonly : labels.ownerAppearance}</Text>
            </>}
            {editId === undefined && <>
              <AppButton title={translations.sharing.button} nativeGlass disabled={saving || !userId} rightIcon="unlock"
                onPress={() => setSharingVisible(true)} />
              <View style={{ marginTop: 16 }}>
                <AppSwitch formLabel label={labels.includeInSummary} value={showInPersonalBudget}
                  onValueChange={setShowInPersonalBudget} disabled={saving} />
              </View>
            </>}
            {editId !== undefined && <>
              <Text style={label}>{labels.createdAt}</Text>
              <Text style={[...input, muted]}>{formatDate(dates?.created)}</Text>
              <Text style={label}>{labels.joinedAt}</Text>
              <Text style={[...input, muted]}>{formatDate(dates?.joined)}</Text>
            </>}
          </ScrollView> : loadError && <Text accessibilityRole="alert" style={label}>{labels.loadGroupError}</Text>}
        </KeyboardAvoidingView>
        <View style={[styles.actions, { marginBottom: -Math.min(24, bottom) }]}>
          {canEdit && <AppButton title={saving ? translations.common.saving : translations.common.save}
            nativeGlass variant="primary" rightIcon="check" loading={saving}
            disabled={offline || !ready || !name.trim() || !user || needsSignIn} onPress={() => { void save(); }} />}
          {ready && editId !== undefined && <>
            <AppButton title={labels.leave} nativeGlass variant="danger" disabled={offline || saving} onPress={() => isOwner
              ? router.push({ pathname: '/groups/assign-owner', params: { groupId: String(editId), name } })
              : confirmLeave()} />
          </>}
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={saving}
            onPress={() => router.back()} />
        </View>
        <FormScreen visible={sharingVisible} onBack={() => { if (!sharingBusy.current) setSharingVisible(false); }}>
          {sharingVisible && <PersonalAccountsPicker groupId={editId} writable={sharingWritable}
            initial={draftShares} onSaveDraft={setDraftShares}
            onBusyChange={(value) => { sharingBusy.current = value; }}
            onClose={() => {
              if (editId !== undefined) setDraftShares({});
              setSharingVisible(false);
            }} />}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}
