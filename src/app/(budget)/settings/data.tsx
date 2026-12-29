import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Share, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { rememberMailLanguage } from '@/api/mail-language';
import { AppButton } from '@/components/app-button';
import { BackupComparison } from '@/components/backup-comparison';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { usePhotos } from '@/components/groups/avatar-photos';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { usePendingSave } from '@/hooks/use-pending-save';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { exportBudget, previewBudget, restoreBudget, StaleBackup, type Preview } from '@/repositories/backup-repository';
import { BackupBalanceError } from '@/services/budget-backup';
import { workbook } from '@/services/budget-workbook';
import type { ImportChoice } from '@/services/import-decisions';

export default function DataScreen() {
  const { user } = useBudgetAuth();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return user ? <DataManager key={user.userId} owner={user.userId} username={user.username} direct={mode === 'export'} /> : null;
}

function DataManager({ owner, username, direct }: { owner: string; username: string; direct: boolean }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const { translations: t, language, locale, setLanguage } = useLanguage();
  const d = t.dataManagement;
  const { photos, change } = usePhotos();
  const photo = photos['u' + owner];
  const colors = useThemeColors();
  const text = { color: colors.textPrimary, fontSize: 16, lineHeight: 23 };
  const card = { backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 10 };
  const save = usePendingSave('backup:' + owner);
  const [page, setPage] = useState<'home' | 'export' | 'preview' | 'compare' | 'review'>(direct ? 'export' : 'home');
  const [preview, setPreview] = useState<Preview>();
  const [choices, setChoices] = useState<readonly ImportChoice[]>([]);
  const [lastStep, setLastStep] = useState(0);
  const [settings, setSettings] = useState(false);
  const [message, setMessage] = useState('');
  const [operation, setOperation] = useState('');
  const busy = save.busy;
  const count = preview?.plan.conflicts.length ?? 0;
  function reset() {
    setPage('home');
    setPreview(undefined);
    setLastStep(0);
    setSettings(false);
    setChoices([]);
    setMessage('');
  }
  const nested = !direct && page !== 'home';
  const [leaving, setLeaving] = useState(false);
  const dispatched = useRef(false);
  function cancel() {
    save.detach();
    setLeaving(true);
  }
  function back() {
    if (leaving) return;
    save.detach();
    if (!nested) return router.back();
    setMessage('');
    if (page === 'review') {
      // Undo the last decision as a unit, including "apply to all".
      setChoices(choices.slice(0, lastStep));
      setPage('compare');
    } else if (page === 'compare') {
      setPage('preview');
    } else reset();
  }
  usePreventRemove(nested && !leaving, back);
  // Dispatch only once the step-by-step Back guard has been released.
  useEffect(() => {
    if (!leaving || dispatched.current) return;
    dispatched.current = true;
    if (direct) {
      router.dismissTo({ pathname: '/settings/account', params: { cancelledExport: String(Date.now()) } });
    } else {
      router.dismissTo('/settings/account');
    }
  }, [direct, leaving, router]);
  async function run(action: 'json' | 'xlsx' | 'pick' | 'restore') {
    const task = save.begin();
    if (!task) return;
    setOperation(action);
    setMessage('');
    try {
      if (action === 'pick') {
        const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
        if (picked.canceled) return;
        const input = new File(picked.assets[0].uri);
        try {
          if (!task.visible()) return;
          const result = await previewBudget(db, owner, await input.text());
          if (!task.visible()) return;
          setPreview(result);
          setSettings(result.file.owner === owner);
          setPage('preview');
        } finally {
          if (input.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/')) && input.exists) {
            try { input.delete(); } catch { /* The system may have already cleared its cache. */ }
          }
        }
      } else if (action === 'restore' && preview) {
        await restoreBudget(db, preview, choices, settings, task.visible);
        if (!task.visible()) return;
        reset();
        const prefs = preview.file.settings;
        try {
          if (settings) {
            if (prefs.language !== language) {
              await setLanguage(prefs.language);
              void rememberMailLanguage(owner, prefs.language).catch(() => undefined);
            }
            if (prefs.photo && prefs.photo !== photo?.image && task.visible()) {
              await change(prefs.photo, photo?.version ?? 'none');
            }
          }
          if (task.visible()) setMessage(d.success);
        } catch {
          if (task.visible()) setMessage(d.partial);
        }
      } else if (action === 'json' || action === 'xlsx') {
        const data = await exportBudget(db, owner, language, photo?.image ?? null);
        if (!task.visible()) return;
        const safeName = username.replace(/[^\p{L}\p{M}\p{N}._-]/gu, '_').slice(0, 48);
        const filename = `FamilyBudget-${safeName}-${Date.now()}.${action}`;
        const json = action === 'json';
        const content = json ? JSON.stringify(data) : await workbook(data, language);
        if (!task.visible()) return;
        if (Platform.OS === 'android') {
          const directory = await Directory.pickDirectoryAsync().catch(() => null);
          if (!directory || !task.visible()) return;
          const file = directory.createFile(filename, json ? 'application/json'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          file.write(content);
        } else {
          const out = new File(Paths.cache, filename);
          out.create();
          try {
            out.write(content);
            const result = await Share.share({ url: out.uri });
            if (result.action !== Share.sharedAction) return;
          } finally {
            if (out.exists) out.delete();
          }
        }
        if (task.visible()) setMessage(d.exported(filename));
      }
    } catch (error) {
      if (task.visible()) {
        if (error instanceof StaleBackup) reset();
        setMessage(error instanceof StaleBackup ? d.stale : error instanceof BackupBalanceError ? d.inconsistent : d.failed);
      }
    } finally { task.finish(); }
  }

  return <ScreenBackground>
    <FormHeader title={page === 'home' ? d.title : page === 'export' ? d.exportData : d.importData}
      disabled={false} onBack={back} />
    <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
      <ScrollView key={page} contentContainerStyle={{ padding: 20, gap: 12 }}>
        {page === 'home' && <>
          <Text style={[card, text]}>{d.exportHint}</Text>
          <AppButton nativeGlass rightIcon="dataExport" title={d.exportData} disabled={busy}
            onPress={() => { setMessage(''); setPage('export'); }} />
          <Text style={[card, text]}>{d.info}</Text>
          <AppButton nativeGlass rightIcon="dataImport" title={d.importData} disabled={busy}
            loading={busy && operation === 'pick'} onPress={() => void run('pick')} />
        </>}
        {page === 'export' && <>
          <Text style={[card, text]}>{d.warning}</Text>
          <AppButton nativeGlass rightIcon="jsonBackup" title={d.backup} disabled={busy}
            loading={busy && operation === 'json'} onPress={() => void run('json')} />
          <AppButton nativeGlass rightIcon="backupDocument" title={d.excel} disabled={busy}
            loading={busy && operation === 'xlsx'} onPress={() => void run('xlsx')} />
        </>}
        {preview && page === 'compare' && <BackupComparison preview={preview} choices={choices} disabled={busy}
          onChoose={result => {
            if (result.length === count) {
              setLastStep(choices.length);
              setPage('review');
            }
            setChoices(result);
          }} />}
        {preview && (page === 'preview' || page === 'review') && <>
          {preview.file.owner !== owner && <Text style={[card, text]}>{d.different}</Text>}
          <View style={card}>
            <Text style={[text, { fontWeight: '600' }]}>{new Date(preview.file.created).toLocaleString(locale)}</Text>
            {[
              [t.navigation.accounts, preview.file.accounts.length],
              [t.navigation.categories, preview.file.categories.length],
              [t.entries.expenses, preview.file.entries.filter(r => r.type === 'EXPENSE').length],
              [t.entries.income, preview.file.entries.filter(r => r.type === 'INCOME').length],
              [t.transfers.transferHistory, preview.file.transfers.length],
              [t.groups.title, preview.file.groups.length], [d.external, preview.file.external.length],
              [d.added, preview.plan.additions.length + preview.incoming.length],
              [d.same, preview.plan.skipped + (page === 'review' ? choices.filter(c => c === 'current').length : 0)],
              page === 'preview' ? [t.importComparison.count, count] : [d.changed, choices.filter(c => c === 'file').length],
            ].map(([label, total]) => <View key={label} style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={[text, { flex: 1 }]}>{label}</Text><Text style={text}>{total}</Text>
            </View>)}
          </View>
          <Text style={[text, card]}>{d.info}</Text>
          <View style={[card, { flexDirection: 'row', alignItems: 'center' }]}>
            <View style={{ flex: 1 }}>
              <Text style={text}>{d.settings}</Text>
              <Text style={text}>{preview.file.settings.language.toUpperCase()} · {preview.file.settings.currency}{preview.file.settings.photo ? ' · ' + t.avatarPhoto.title : ''}</Text>
            </View>
            <Switch value={settings} disabled={busy} onValueChange={setSettings} accessibilityLabel={d.settings} />
          </View>
          {page === 'preview' && count > 0
            ? <AppButton nativeGlass rightIcon="list" title={d.compare} disabled={busy} onPress={() => setPage('compare')} />
            : <AppButton nativeGlass variant="primary" rightIcon="check" title={d.restore}
                disabled={busy} loading={busy} onPress={() => void run('restore')} />}
        </>}
        {!!message && <Text accessibilityLiveRegion="polite" style={[card, text]}>{message}</Text>}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <AppButton nativeGlass rightIcon="cancel" title={t.common.cancel} disabled={busy && operation === 'restore'} onPress={cancel} />
      </View>
    </SafeAreaView>
  </ScreenBackground>;
}
