type Slice = { segment: { color: string | null; amountMinor: number }; start: number; end: number };

// Paint disjoint arcs of the same colour with one dashed circle. Hit testing
// continues to use the original, unmerged ranges.
export function chartBands(ranges: Slice[], total: number, circumference: number) {
  if (ranges.length < 24 || total <= 0 || ranges.some(r => r.segment.amountMinor <= 0)) return null;
  const bands = new Map<string | null, { start: number; end: number; dash: number[] }>();
  const scale = circumference / total;
  for (const { segment: { color }, start, end } of ranges) {
    const band = bands.get(color);
    if (!band) {
      bands.set(color, { start, end, dash: [(end - start) * scale] });
    } else {
      if (start === band.end) band.dash[band.dash.length - 1] += (end - start) * scale;
      else band.dash.push((start - band.end) * scale, (end - start) * scale);
      band.end = end;
    }
  }
  if (bands.size * 2 > ranges.length) return null;
  return Array.from(bands, ([color, { start, end, dash }]) => ({
    color, offset: -start * scale,
    dash: bands.size === 1 && start === 0 && end === total && dash.length === 1 ? undefined : [...dash, (total - end + start) * scale],
  }));
}
