// Allocate the illustration before laying out translated text. Keep the splash
// position whenever both messages and all three actions fit underneath it.
export function deleteIntroLayout(width: number, height: number, top: number, bottom: number,
  frame: { width: number; height: number; y: number }, splash: { width: number; height: number }) {
  const available = height - top - bottom - 57;
  const tiny = width < 350 || available < 510;
  const compact = tiny || available < 610 || width < 370;
  const cover = Math.max(width / splash.width, height / splash.height);
  const desiredTop = (height - splash.height * cover) / 2 + frame.y * cover - top - 56;
  const reserved = tiny ? 424 : compact ? 438 : 496;
  const room = Math.max(0, available - reserved);
  const imageHeight = Math.min(frame.height * cover, room);
  return {
    tiny,
    imageHeight,
    imageWidth: frame.width * imageHeight / frame.height,
    marginTop: Math.max(0, Math.min(desiredTop, room - imageHeight)),
    fontSize: tiny ? 13 : compact ? 14 : 16,
    lineHeight: tiny ? 16 : compact ? 18 : 21,
    padding: tiny ? 8 : compact ? 10 : 12,
  };
}
