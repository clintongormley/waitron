export function isLowResolution({ width, height }: { width: number; height: number }): boolean {
  return Math.min(width, height) < 800;
}
