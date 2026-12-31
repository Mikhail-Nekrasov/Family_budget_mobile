import type { SectorOrder } from './display-settings';

export function orderSectors<T>(items: T[], order: SectorOrder, amount: (item: T) => number) {
  if (order === 'listOrder') return items;
  const direction = order === 'amountDescending' ? -1 : 1;
  return [...items].sort((a, b) => direction * (Math.abs(amount(a)) - Math.abs(amount(b))));
}

type Arc<T> = { id: T; start: number; fraction: number; radius: number; width: number };

// Geometry uses the 200-unit SVG viewBox. Touch targets are in screen points.
export function sectorHit<T extends string>(
  arcs: Arc<T>[], x: number, y: number, size: number, selected?: T | null,
): T | null {
  if (size <= 0) return null;
  const at = (Math.atan2(y, x) / (2 * Math.PI) + 1.25) % 1;
  const radius = Math.hypot(x, y);
  const candidates: { id: T; delta: number; exact: boolean }[] = [];
  let direct: T | null = null;
  let gap = Infinity;
  for (const arc of arcs) {
    if (arc.fraction <= 0) continue;
    const radial = Math.max(0, Math.abs(radius - arc.radius) - arc.width / 2) * size / 200;
    if (radial > 6) continue;
    const length = 2 * Math.PI * arc.radius * size / 200;
    const diff = Math.abs(at - arc.start - arc.fraction / 2);
    const delta = Math.min(diff, 1 - diff) * length;
    const exact = at >= arc.start && at < arc.start + arc.fraction;
    if (arc.fraction * length < 24 && delta <= 12) {
      candidates.push({ id: arc.id, delta, exact });
    }
    if (exact && radial <= gap) {
      direct = arc.id;
      gap = radial;
    }
  }
  if (!candidates.length) return direct;
  if (candidates.length > 1) {
    const current = candidates.findIndex(c => c.id === selected);
    if (current >= 0) return candidates[(current + 1) % candidates.length].id;
  }
  return (candidates.find(c => c.exact) ?? candidates.reduce((a, b) => a.delta <= b.delta ? a : b)).id;
}

export function markerFraction(radius: number, size: number) {
  return Math.min(1, 2 / (2 * Math.PI * radius * Math.max(1, size) / 200));
}

// Both arcs and both radial edges. A full ring has no radial seam.
export function sectorBorder(start: number, fraction: number, radius: number, width: number) {
  const outer = radius + width / 2;
  const inner = radius - width / 2;
  if (fraction >= 1) {
    return [outer, inner].map(r =>
      `M0 ${-r} A${r} ${r} 0 1 1 0 ${r} A${r} ${r} 0 1 1 0 ${-r} Z`).join(' ');
  }
  const point = (r: number, t: number) =>
    `${r * Math.sin(t * Math.PI * 2)} ${-r * Math.cos(t * Math.PI * 2)}`;
  const large = fraction > 0.5 ? 1 : 0;
  const end = start + fraction;
  return `M${point(outer, start)} A${outer} ${outer} 0 ${large} 1 ${point(outer, end)} L${point(inner, end)} A${inner} ${inner} 0 ${large} 0 ${point(inner, start)} Z`;
}
