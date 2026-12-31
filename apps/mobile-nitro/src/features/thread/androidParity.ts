/** Android targets are at least 48dp; other platforms keep their own height. */
export function touchHeight(os: string, height: number): number {
  return os === "android" ? Math.max(48, height) : height;
}

/**
 * Whether a one-line text is cut off, read from a probe allowed two lines. Null until it is laid
 * out: `Label.lineCount` is 0 before then, and always on iOS release builds.
 */
export function queuedTextClipped(lineCount: number): boolean | null {
  return lineCount === 0 ? null : lineCount > 1;
}
