export function dockSize(dock: HTMLElement, height: number): void {
  const size = Math.ceil(height);
  dock.parentElement!.style.setProperty("--order-dock-size", `${size}px`);
  dock.dispatchEvent(
    new CustomEvent("order-dock-resized", { detail: size, bubbles: true, composed: true }),
  );
}
