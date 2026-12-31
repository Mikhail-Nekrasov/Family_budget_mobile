import { useDisplayPreferences } from '@/components/display-preferences';
import { markerFraction, orderSectors, sectorHit, sectorBorder } from '@/utils/sector-geometry';
import { chartBands } from '@/utils/chart-bands';
import { useDelayedLoading } from '@/hooks/use-delayed-loading';
import { useLanguage } from '@/hooks/use-language';
import { memo, useId, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern } from 'react-native-svg';

import { ChartCenter } from '@/components/chart-center';
import { NEGATIVE_SECTOR_COLOR } from '@/constants/chart-colors';
import { formatMoney } from '@/utils/format-money';
import { playSelectionFeedback } from '@/utils/haptic-feedback';

export type ChartSegment = {
  id: string;
  name: string;
  color: string | null;
  amountMinor: number;
};

type Props = {
  selectionKey?: string;
  segments: ChartSegment[];
  label: string;
  currencyCode: string;
  textColor: string;
  mutedColor: string;
  trackColor: string;
  size?: number;
  available?: boolean;
  loading?: boolean;
  totalAmountMinor?: number;
};


export const CategoryChart = memo(ChartContent);

function ChartContent({ selectionKey, segments: source, label, currencyCode, textColor, mutedColor, trackColor, size = 240, available = true, loading = false, totalAmountMinor }: Props) {
  const { settings } = useDisplayPreferences();
  const segments = orderSectors(source, settings.sectorOrder, item => item.amountMinor);
  const showLoadingNotice = useDelayedLoading(loading);
  const { locale, translations } = useLanguage();
  const [selection, setSelection] = useState<{ key?: string; id: string | null }>({ key: selectionKey, id: null });
  if (selection.key !== selectionKey) setSelection({ key: selectionKey, id: null });
  const selectedId = selection.key === selectionKey ? selection.id : null;

  const dotPatternId = `category-dots-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const total = segments.reduce(
    (sum, segment) => sum + Math.abs(segment.amountMinor),
    0,
  );

  const canSelect = available && total > 0;
  const selectedSegment = canSelect
    ? segments.find((segment) => segment.id === selectedId)
    : undefined;

  const shownLabel = selectedSegment?.name ?? label;
  const shownAmount = formatMoney(
    selectedSegment?.amountMinor ?? totalAmountMinor ?? total,
    currencyCode,
    locale,
  );

  const radius = 82;
  const ringWidth = 25;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;
  const sectorRanges: { segment: ChartSegment; start: number; end: number }[] = [];

  for (const segment of segments) {
    const start = accumulated;
    accumulated += Math.abs(segment.amountMinor);
    sectorRanges.push({ segment, start, end: accumulated });
  }

  const selectedRange = sectorRanges.find(
    ({ segment }) => segment.id === selectedSegment?.id,
  );

  const shift = 4;
  const midpoint = selectedRange
    ? ((selectedRange.start + selectedRange.end) / 2 / total) * 2 * Math.PI - Math.PI / 2
    : 0;

  const isShifted = selectedRange !== undefined &&
    Math.abs(selectedRange.segment.amountMinor) < total;

  const shiftX = isShifted ? Math.cos(midpoint) * shift : 0;
  const shiftY = isShifted ? Math.sin(midpoint) * shift : 0;

  const background = selectedRange ? sectorRanges.filter(range => range !== selectedRange) : sectorRanges;
  const bands = canSelect ? chartBands(background, total, circumference) : null;
  const sectorsToDraw = bands
    ? (selectedRange ? [selectedRange] : [])
    : (selectedRange ? [...background, selectedRange] : sectorRanges);

  function selectSegment(nextId: string | null) {
    if (nextId !== (selectedSegment?.id ?? null)) {
      setSelection({ key: selectionKey, id: nextId });
      playSelectionFeedback();
    }
  }

  function handleRingPress({ nativeEvent }: GestureResponderEvent) {
    const x = nativeEvent.locationX * 200 / size - 100;
    const y = nativeEvent.locationY * 200 / size - 100;
    const hit = sectorHit(sectorRanges.map(({ segment, start, end }) => ({
      id: segment.id, start: start / total, fraction: (end - start) / total, radius, width: ringWidth,
    })), x, y, size, selectedSegment?.id);
    if (hit) selectSegment(hit === selectedSegment?.id ? null : hit);
    else if (selectedSegment && Math.hypot(x, y) < radius - ringWidth / 2) selectSegment(null);
  }

  const minimum = markerFraction(radius, size);

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <View
        style={[styles.chart, { width: size, height: size }]}
        accessible
        accessibilityLabel={`${shownLabel}: ${available ? shownAmount : loading ? (showLoadingNotice ? translations.common.loading : '') : translations.exchangeRates.conversionUnavailable}`}
        accessibilityRole={canSelect ? 'adjustable' : undefined}
        accessibilityActions={canSelect
          ? [{ name: 'increment' }, { name: 'decrement' }]
          : undefined}
        onAccessibilityAction={({ nativeEvent }) => {
          if (!canSelect) return;

          const index = segments.findIndex(
            (segment) => segment.id === selectedSegment?.id,
          ) + 1;
          const direction = nativeEvent.actionName === 'increment' ? 1 : -1;
          const count = segments.length + 1;
          const next = (index + direction + count) % count;

          selectSegment(next === 0 ? null : segments[next - 1].id);
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 200 200">
          <Defs>
            <Pattern
              id={dotPatternId}
              width={6}
              height={6}
              viewBox="0 0 6 6"
              patternUnits="userSpaceOnUse"
            >
              <Circle cx={3} cy={3} r={0.9} fill={textColor} />
            </Pattern>
          </Defs>

          {(!available || total === 0) && (
            <Circle
              cx={100}
              cy={100}
              r={radius}
              fill="none"
              stroke={trackColor}
              strokeWidth={19}
            />
          )}

          {bands?.map(({ color, offset, dash }) => (
            <Circle key={color ?? 'pattern'} cx={100} cy={100} r={radius}
              fill="none" stroke={color ?? `url(#${dotPatternId})`} strokeWidth={ringWidth}
              strokeOpacity={selectedRange ? 0.45 : 1} strokeDasharray={dash} strokeDashoffset={offset}
              rotation={-90} originX={100} originY={100} />
          ))}
          {canSelect && sectorsToDraw.map(({ segment, start }) => {
            const weight = Math.abs(segment.amountMinor);
            const length = weight / total * circumference;
            const offset = start / total * circumference;
            const isFullCircle = weight === total;
            const isSelected = selectedSegment?.id === segment.id;
            const centerX = 100 + (isSelected ? shiftX : 0);
            const centerY = 100 + (isSelected ? shiftY : 0);

            const opacity = !selectedSegment || isSelected ? 1 : 0.45;
            if (segment.amountMinor < 0) {
              return (
                <G key={`${segment.id}:${isFullCircle}`} opacity={opacity}>
                  {[
                    { key: 'outer', bandRadius: radius + ringWidth / 4, color: NEGATIVE_SECTOR_COLOR },
                    { key: 'inner', bandRadius: radius - ringWidth / 4, color: segment.color ?? `url(#${dotPatternId})` },
                  ].map(({ key, bandRadius, color }) => {
                    const bandCircumference = 2 * Math.PI * bandRadius;
                    const bandLength = weight / total * bandCircumference;

                    return (
                      <Circle
                        key={key}
                        cx={centerX}
                        cy={centerY}
                        r={bandRadius}
                        fill="none"
                        stroke={color}
                        strokeWidth={ringWidth / 2}
                        strokeDasharray={isFullCircle ? undefined : [bandLength, bandCircumference - bandLength]}
                        strokeDashoffset={-start / total * bandCircumference}
                        rotation={-90}
                        originX={centerX}
                        originY={centerY}
                      />
                    );
                  })}
                </G>
              );
            }

            return (
              <Circle
                key={`${segment.id}:${isFullCircle}`}
                cx={centerX}
                cy={centerY}
                r={radius}
                fill="none"
                stroke={segment.color ?? `url(#${dotPatternId})`}
                strokeWidth={ringWidth}
                strokeOpacity={opacity}
                strokeDasharray={isFullCircle ? undefined : [length, circumference - length]}
                strokeDashoffset={-offset}
                rotation={-90}
                originX={centerX}
                originY={centerY}
              />
            );
          })}
          {canSelect && sectorRanges.map(({ segment, start, end }) => {
            const fraction = (end - start) / total;
            const negative = segment.amountMinor < 0;
            if (!negative && fraction >= minimum) return null;
            const active = selectedSegment?.id === segment.id;
            const from = start / total;
            const span = Math.max(fraction, minimum);
            const origin = from - (span - fraction) / 2;
            const color = segment.color ?? `url(#${dotPatternId})`;
            return (
              <G key={`edge-${segment.id}`} opacity={!selectedSegment || active ? 1 : 0.45}
                transform={`translate(${100 + (active ? shiftX : 0)} ${100 + (active ? shiftY : 0)})`}>
                {fraction < minimum && (negative ? (
                  <>
                    <Path d={sectorBorder(origin, span, radius + ringWidth / 4, ringWidth / 2)} fill={NEGATIVE_SECTOR_COLOR} />
                    <Path d={sectorBorder(origin, span, radius - ringWidth / 4, ringWidth / 2)} fill={color} />
                  </>
                ) : <Path d={sectorBorder(origin, span, radius, ringWidth)} fill={color} />)}
                {negative && <Path d={sectorBorder(origin, span, radius, ringWidth)}
                  fill="none" stroke={NEGATIVE_SECTOR_COLOR} strokeWidth={200 / Math.max(1, size)} strokeLinejoin="round" />}
              </G>
            );
          })}
        </Svg>
        <ChartCenter
          label={shownLabel}
          amount={loading ? '' : available ? shownAmount : '—'}
          textColor={textColor}
          mutedColor={mutedColor}
          notice={loading ? (showLoadingNotice ? translations.common.loading : '') : available ? undefined : translations.exchangeRates.conversionUnavailable}
        />

        {canSelect && (
          <Pressable
            accessible={false}
            focusable={false}
            style={StyleSheet.absoluteFill}
            onPress={handleRingPress}
          />
        )}
      </View>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center'
  },
  chart: {
    position: 'relative'
  },
});
