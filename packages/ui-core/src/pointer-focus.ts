// Chromium can keep :focus-visible after a tap on a control that already has focus.
// Box forms inline this function, so it must run without imports.
export function trackPointerFocus(): void {
  const style = document.documentElement.style;
  document.addEventListener(
    "pointerdown",
    () => style.setProperty("--pointer-focus-ring", "none"),
    true,
  );
  document.addEventListener("keydown", () => style.removeProperty("--pointer-focus-ring"), true);
}
