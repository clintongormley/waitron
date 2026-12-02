import { expect } from "vitest";

export function openTestTable(app: HTMLElement, tableId = "t4"): void {
  const shell = app.shadowRoot!.querySelector("till-shell")!;
  shell.dispatchEvent(
    new CustomEvent("open-table", {
      detail: { tableId, seated: true },
      bubbles: true,
      composed: true,
    }),
  );
}

export async function waitForTableExit(app: HTMLElement): Promise<void> {
  await expect.poll(() => app.shadowRoot?.querySelector("till-table-order-screen")).toBeNull();
}
