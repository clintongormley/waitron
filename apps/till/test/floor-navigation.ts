import { t } from "../src/i18n/t.js";
import { expect, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApp } from "../src/till-app.js";

export async function navigate(el: TillApp, label: "Tables" | "Bills" | "Menu") {
  const bar = el.shadowRoot!.querySelector("till-shell")!.shadowRoot!;
  const button = [...bar.querySelectorAll<HTMLButtonElement>("[data-floor-bar] > button")].find(
    (item) =>
      item.textContent?.trim() ===
      t(label === "Menu" ? "table.view_menu" : label === "Tables" ? "tab.floor" : "floor.bills"),
  );
  await userEvent.click(button!);
}

export async function allZones(el: TillApp) {
  await navigate(el, "Tables");
  const overview = () =>
    el
      .shadowRoot!.querySelector("till-floor-screen")
      ?.shadowRoot?.querySelector("[data-floor-overview]");
  await vi.waitFor(() => expect(overview()).toBeTruthy());
  return overview()!;
}

export async function chooseRoom(el: TillApp, zoneId: string) {
  const overview = await allZones(el);
  const row = () => overview.querySelector<HTMLElement>(`[data-floor-overview-zone="${zoneId}"]`);
  await vi.waitFor(() => expect(row()).toBeTruthy());
  await userEvent.click(row()!);
}
