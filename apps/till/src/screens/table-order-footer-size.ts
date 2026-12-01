/** Reports the dock's height, and writes it to `--order-dock-size` for the rows to keep clear of:
 * 0 when the order is `beside` the menu, where the dock sits under the order pane rather than over it. */
export function dockSize(dock: HTMLElement, height: number, beside: boolean): void {
  const size = Math.ceil(height);
  const style = dock.parentElement!.style;
  style.setProperty("--order-dock-size", `${beside ? 0 : size}px`);
  style.setProperty("--order-dock-height", `${size}px`);
  dock.dispatchEvent(
    new CustomEvent("order-dock-resized", { detail: size, bubbles: true, composed: true }),
  );
}
