/** Focuses a heading that is not a Tab stop. It holds `tabindex="-1"` only while focused, so a
 * window opening later never gives it opening focus. */
export function focusAsHeading(heading: HTMLElement): void {
  if (heading.hasAttribute("tabindex")) {
    heading.focus();
    return;
  }
  heading.tabIndex = -1;
  heading.focus();
  if (heading.matches(":focus"))
    heading.addEventListener("blur", () => heading.removeAttribute("tabindex"), { once: true });
  else heading.removeAttribute("tabindex");
}
