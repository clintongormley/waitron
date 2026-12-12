// Chromium can keep :focus-visible after a tap on a control that already has focus.
// Box forms inline this function, so it must run without imports.
export function trackPointerFocus(): void {
  const style = document.documentElement.style;
  const focusRing = "--pointer-focus-ring";
  const navigationKey = /^(Tab|Escape|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/;
  document.addEventListener("pointerdown", () => style.setProperty(focusRing, "none"), true);
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing) return;
      const target = event.composedPath()[0];
      const activatesControl =
        (event.key === "Enter" || event.key === " ") &&
        target instanceof HTMLElement &&
        !target.isContentEditable &&
        !target.matches(
          "textarea, input:not([type=button], [type=submit], [type=reset], [type=checkbox], [type=radio])",
        );
      if (navigationKey.test(event.key) || activatesControl) {
        style.removeProperty(focusRing);
      }
    },
    true,
  );
}
