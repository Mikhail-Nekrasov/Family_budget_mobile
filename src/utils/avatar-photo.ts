export type Photo = { version: string; image: string };
export type PhotoMap = Record<string, Photo>;

export function planPhotos(previous: PhotoMap, versions: Record<string, string>) {
  const keep: PhotoMap = {};
  const missing = new Set<string>();
  for (const [key, version] of Object.entries(versions)) {
    if (previous[key]?.version === version) keep[key] = previous[key];
    else missing.add(version);
  }
  return { keep, missing: [...missing] };
}

export type Frame = { zoom: number; x: number; y: number };

export function cropFrame(width: number, height: number, edge: number, frame: Frame) {
  const zoom = Math.max(1, Math.min(5, frame.zoom));
  const size = Math.max(1, Math.round(Math.min(width, height) / zoom));
  const scale = edge / size;
  const offset = (length: number, shift: number) =>
    Math.min(length - size, Math.max(0, Math.round((length - size) / 2 - shift / scale)));
  const originX = offset(width, frame.x);
  const originY = offset(height, frame.y);
  return {
    zoom, x: ((width - size) / 2 - originX) * scale, y: ((height - size) / 2 - originY) * scale,
    style: { width: width * scale, height: height * scale, left: -originX * scale, top: -originY * scale },
    crop: { originX, originY, width: size, height: size },
  };
}
