export const displayKeys = ['plainBackground', 'pinHomeChart', 'pinAnalyticsChart'] as const;
export type DisplayKey = typeof displayKeys[number];
export const sectorOrders = ['listOrder', 'amountDescending', 'amountAscending'] as const;
export type SectorOrder = typeof sectorOrders[number];
export type Preferences = Record<DisplayKey, boolean> & { sectorOrder: SectorOrder };

export function readDisplaySettings(raw: string | null): Preferences {
  const data = raw ? JSON.parse(raw) : null;
  return {
    sectorOrder: sectorOrders.find(order => order === data?.sectorOrder) ?? 'listOrder',
    plainBackground: data?.plainBackground === true,
    pinHomeChart: data?.pinHomeChart === true,
    pinAnalyticsChart: data?.pinAnalyticsChart === true,
  };
}

// Size the fixed chart once for the viewport, independently of search and keyboard.
export function fixedChartSize(normal: number, viewport: number, bottom: number, home: boolean) {
  if (!viewport) return normal;
  return Math.min(normal, Math.max(136, viewport - bottom - (home ? 330 : 270)));
}

export function searchTop(slot: number, viewport: number, keyboard: number, field: number) {
  return Math.max(0, Math.min(slot, viewport - keyboard - field - 6));
}
