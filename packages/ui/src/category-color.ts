/** WCAG relative luminance of an #rrggbb colour. */
function luminance(hex: string): number {
  const c = hex
    .replace("#", "")
    .match(/../g)!
    .map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

/**
 * Black or white, whichever contrasts more with `hex`. Never refuses: black clears 4.5:1 for
 * luminance >= 0.175, white for <= 0.183, and the ranges overlap, so every colour passes with one.
 */
export function readableTextColor(hex: string): "#000000" | "#ffffff" {
  const l = luminance(hex);
  const black = (l + 0.05) / 0.05;
  const white = 1.05 / (l + 0.05);
  return black >= white ? "#000000" : "#ffffff";
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/.test(value);
}
