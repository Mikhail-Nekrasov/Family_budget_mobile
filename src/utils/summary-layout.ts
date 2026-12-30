export function summaryLayout(chartSize: number, available: number, detailsHeight: number, filtered: boolean, overspent: boolean) {
  const gap = 8;
  // The measured details already include all gaps between cards.
  const resetHeight = 44 + 8;
  const compact = filtered && overspent && chartSize + 2 * gap + detailsHeight + resetHeight > available;
  return { compact, gap };
}
