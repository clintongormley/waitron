import { ownSize, type TextSizeKey } from "@waitron/ui-core/theme";

/** Copies of `packages/ui-core/src/tokens/*.css`, as [light, dark] or one value; `scripts/guide-page-tokens.test.ts` compares them. */
export const GUIDE_PAGE_TOKENS: Readonly<Record<string, readonly [string, string] | string>> = {
  "--wt-color-bg": ["#f7f7f8", "#101216"],
  "--wt-color-surface": ["#ffffff", "#191c22"],
  "--wt-color-surface-raised": ["#ffffff", "#22262e"],
  "--wt-color-surface-lifted": ["#d2effb", "#1e3d46"],
  "--wt-color-surface-sunken": ["#d6d9e0", "#101216"],
  "--wt-color-border": ["#d6d9e0", "#333945"],
  "--wt-color-text": ["#231f20", "#eceef2"],
  "--wt-color-text-muted": ["#626366", "#a1a7b3"],
  "--wt-color-primary": ["#007392", "#71cfeb"],
  "--wt-color-primary-text": ["#007392", "#71cfeb"],
  "--wt-color-focus": ["#007392", "#71cfeb"],
  "--wt-color-highlight": ["#fff3b0", "#614a0f"],
  "--wt-color-on-highlight": ["#241500", "#fff3b0"],
  "--wt-color-on-primary": ["#ffffff", "#001016"],
  "--wt-color-primary-hover": ["#09607a", "#8ae2fd"],
  "--wt-color-primary-disabled": ["#7acae9", "#16353e"],
  "--wt-color-on-primary-disabled": ["#ffffff", "#91a9b2"],
  "--wt-color-warning": ["#8a5300", "#f2b24c"],
  "--wt-color-danger": ["#b3261e", "#ff7f73"],
  "--wt-color-danger-hover": ["#9a1f18", "#ffa197"],
  "--wt-color-on-danger": ["#ffffff", "#2a0705"],
  "--wt-color-danger-disabled": ["#d9928e", "#3d2828"],
  "--wt-color-on-danger-disabled": ["#ffffff", "#c09894"],
  "--wt-color-paper": ["#ffffff", "#ffffff"],
  "--wt-color-field-line": ["#7d8390", "#7a8291"],
  "--wt-color-field-fill": ["#edf5f8", "#24313a"],
  "--wt-color-field-underline": ["#7c9097", "#647c84"],
  "--wt-color-field-value": ["#231f20", "#eceef2"],
  "--wt-space-1": "4px",
  "--wt-space-2": "8px",
  "--wt-space-3": "12px",
  "--wt-space-4": "16px",
  "--wt-space-5": "24px",
  "--wt-space-6": "32px",
  "--wt-radius-md": "8px",
  "--wt-radius-lg": "16px",
  "--wt-shadow-2": "0 8px 24px rgb(0 0 0 / 0.16)",
  "--wt-state-outline": "2px solid var(--wt-color-focus)",
  "--wt-focus-ring": "var(--pointer-focus-ring, var(--wt-state-outline))",
  "--wt-focus-offset": "2px",
  "--wt-tap-min": "44px",
  "--wt-field-height": "56px",
  "--wt-field-line-width": "1px",
  "--wt-field-line-width-active": "2px",
  "--wt-form-max-width": "36rem",
  "--wt-field-max-width": "none",
  "--wt-font-family": 'system-ui, -apple-system, "Segoe UI", sans-serif',
  "--wt-font-size-sm": "0.75rem",
  "--wt-font-size-md": "0.875rem",
  "--wt-font-size-lg": "1.125rem",
  "--wt-font-size-xl": "1.375rem",
  "--wt-font-weight-bold": "600",
  "--wt-text-control-font-size": "max(1rem, 1em, var(--wt-font-size-md))",
  "--wt-field-text-font-size-fine": "max(1em, var(--wt-font-size-md))",
};

/**
 * `value` with each rem length, signed or not, as the pixels it draws at the normal 16px root, so a
 * standalone page keeps its sizes whatever the browser's default text size. Throws on a length that
 * is not a whole number of pixels, and on any digit followed by `rem` that is left unconverted.
 */
export function fixedFontValue(name: string, value: string): string {
  if (name.startsWith("--wt-font-size-"))
    return `${ownSize(name.slice("--wt-font-size-".length) as TextSizeKey, { structure: { [name]: value } })}px`;
  const fixed = value.replace(/(?<![\w.-])(-?\d*\.?\d+)rem\b/gi, (_, rems: string) => {
    const pixels = Number(rems) * 16;
    if (!Number.isInteger(pixels)) throw new RangeError(`not a whole-pixel rem size: ${name}`);
    return `${pixels}px`;
  });
  if (/\drem\b/i.test(fixed)) throw new RangeError(`a rem length left unconverted: ${name}`);
  return fixed;
}
