import { useThemeColors } from '@/hooks/use-theme-colors';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { OperationAuthorBadge } from '@/components/groups/operation-author-badge';
import { ActionIcon } from '@/components/icons/action-icon';
import { IconBadge } from '@/components/icons/icon-badge';
import { useLanguage } from '@/hooks/use-language';
import type { TransferHistoryItem } from '@/models/transfer';
import { formatExchangeRate, formatMoney } from '@/utils/format-money';
import { rateFromAmounts } from '@/utils/money';

function TransferAccountBadge({
  iconKey, iconColor, archived, textColor, badgeColor, authorId, authorName,
}: {
  iconKey: string;
  iconColor: string | null;
  archived: boolean;
  textColor: string;
  badgeColor: string;
  authorId?: number | null;
  authorName?: string | null;
}) {
  return (
    <View style={styles.accountIcon}>
      {iconKey === 'lockedAccount' ? (
        <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: badgeColor }}>
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M13 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M3 9h18M6 15h3M16 15v-1a2 2 0 0 1 4 0v1M15 15h6v6h-6z"
              fill="none" stroke={textColor} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </View>
      ) : <IconBadge kind="account" iconKey={iconKey} color={iconColor} size={32} />}
      <OperationAuthorBadge id={authorId} name={authorName} />
      {archived && (
        <View style={[styles.archiveBadge, { backgroundColor: badgeColor, borderColor: badgeColor }]}>
          <ActionIcon name="archive" color={textColor} size={12} />
        </View>
      )}
    </View>
  );
}

export function TransferHistoryCard({
  transfer,
  onPress,
}: { transfer: TransferHistoryItem; onPress?: () => void }) {
  const { locale, translations } = useLanguage();
  const colors = useThemeColors();
  const date = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(transfer.dateTime));
  const fromName = transfer.fromName || translations.sharing.privateAccount;
  const toName = transfer.toName || translations.sharing.privateAccount;
  const debit = transfer.disclosedDirection === 'INCOMING' ? null
    : formatMoney(transfer.amountMinor, transfer.sourceCurrencyCode, locale);
  const crossCurrency = transfer.sourceCurrencyCode !== transfer.targetCurrencyCode;
  const credit = crossCurrency || transfer.participant || transfer.disclosedDirection === 'INCOMING'
    ? formatMoney(transfer.targetAmountMinor, transfer.targetCurrencyCode, locale)
    : null;
  const rate = crossCurrency
    ? formatExchangeRate(rateFromAmounts(
      transfer.amountMinor, transfer.sourceCurrencyCode,
      transfer.targetAmountMinor, transfer.targetCurrencyCode,
    ), transfer.sourceCurrencyCode, transfer.targetCurrencyCode, locale)
    : null;

  const archiveSuffix = ` (${translations.accounts.accountArchived})`;
  const badgeColor = colors.calculatorKey;

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[
        onPress && translations.transfers.editTransfer,
        date,
        `${translations.transfers.transferFrom}: ${fromName}${transfer.fromArchivedAt ? archiveSuffix : ''}${debit ? `, ${debit}` : ''}`,
        `${translations.transfers.transferTo}: ${toName}${transfer.toArchivedAt ? archiveSuffix : ''}${credit ? `, ${credit}` : ''}`,
        rate,
      ].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <BlurView
        intensity={15}
        tint="default"
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.blur]}
      />
      <LinearGradient
        colors={[colors.glassHighlightHex, '#FFFFFF00']}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        pointerEvents="none"
        style={styles.highlight}
      />
      <View
        pointerEvents="none"
        style={[styles.edge, {
          borderTopColor: colors.glassEdgeTopHex,
          borderLeftColor: colors.glassEdgeLeftHex,
          borderRightColor: colors.glassEdgeShadowHex,
          borderBottomColor: colors.glassEdgeShadowHex,
        }]}
      />
      <View style={styles.metadata}>
        <Text style={[styles.details, styles.date, { color: colors.textSecondary }]}>{date}</Text>
        {rate && <Text style={[styles.details, styles.rate, { color: colors.textSecondary }]}>{rate}</Text>}
      </View>
      <View style={styles.accountRow}>
        <TransferAccountBadge
          authorId={transfer.authorId}
          authorName={transfer.authorName}
          iconKey={transfer.fromIconKey}
          iconColor={transfer.fromIconColor}
          archived={transfer.fromArchivedAt !== null}
          textColor={colors.textPrimary}
          badgeColor={badgeColor}
        />
        <Text numberOfLines={2} style={[styles.accountName, { color: colors.textPrimary }]}>
          {fromName}
          {transfer.fromArchivedAt && <Text style={{ color: colors.textSecondary }}>{archiveSuffix}</Text>}
        </Text>
        <Text style={[styles.amount, { color: colors.textPrimary }]}>{debit}</Text>
      </View>
      <View accessible={false} style={styles.direction}>
        <Svg width={16} height={16} viewBox="0 0 24 24" accessible={false}>
          <Path d="M12 4v15m-5-5 5 5 5-5" fill="none" stroke={colors.textSecondary} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={styles.accountRow}>
        <TransferAccountBadge
          iconKey={transfer.toIconKey}
          iconColor={transfer.toIconColor}
          archived={transfer.toArchivedAt !== null}
          textColor={colors.textPrimary}
          badgeColor={badgeColor}
        />
        <Text numberOfLines={2} style={[styles.accountName, { color: colors.textPrimary }]}>
          {toName}
          {transfer.toArchivedAt && <Text style={{ color: colors.textSecondary }}>{archiveSuffix}</Text>}
        </Text>
        {credit && <Text style={[styles.amount, { color: colors.textPrimary }]}>{credit}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 4,
    borderRadius: 16,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.75 },
  metadata: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  date: { flexShrink: 1 },
  rate: { flexShrink: 1, textAlign: 'right' },
  blur: { opacity: 0.6 },
  highlight: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    height: '10%',
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
  },
  edge: {
    ...StyleSheet.absoluteFill,
    borderWidth: 1,
    borderRadius: 16,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accountIcon: {
    width: 41,
    height: 36,
    justifyContent: 'center',
  },
  archiveBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 18,
    height: 18,
    borderWidth: 1,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  direction: { paddingLeft: 8 },
  accountName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
  },
  amount: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  details: { fontSize: 13 },
});
