import { expect } from "vitest";
import type { WtDataTable } from "@waitron/ui/src/components/wt-data-table.js";
import { userEvent } from "vitest/browser";
import type { ProfilePurpose } from "../device-profile-types.js";
import type { DashboardApi } from "../api/client.js";
import type { ProfileScopeChoices } from "../api/devices-api.js";
import type { DeviceProfilesScreen } from "../screens/device-profiles-screen.js";

export function profileListRoot(screen: DeviceProfilesScreen): ShadowRoot {
  return screen.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
}

export function profilePrinterTable(screen: DeviceProfilesScreen) {
  return screen.shadowRoot!.querySelector<WtDataTable>(
    "wt-data-table[data-test=printer-assignments]",
  );
}

/** The printer table's own loading block, or null when the table is absent or not loading. */
export function profilePrinterLoading(screen: DeviceProfilesScreen) {
  return (
    profilePrinterTable(screen)?.shadowRoot?.querySelector<HTMLElement>(".table-loading") ?? null
  );
}

/** The printer table's empty sentence, or null when the table is absent or has rows. */
export function profileNoPrinters(screen: DeviceProfilesScreen) {
  return (
    profilePrinterTable(screen)?.shadowRoot?.querySelector<HTMLElement>(
      ".empty .empty-read-message",
    ) ?? null
  );
}

export function profilePrinterControl<T extends HTMLElement = HTMLElement>(
  screen: DeviceProfilesScreen,
  id: string,
): T | null {
  return profilePrinterTable(screen)?.shadowRoot?.querySelector<T>(`[data-test="${id}"]`) ?? null;
}

export function profileKitchenBar(screen: DeviceProfilesScreen) {
  return screen.shadowRoot!.querySelector("wt-segmented-control[data-test=profile-kitchen-choice]");
}

export function profileKitchenChoice(screen: DeviceProfilesScreen, kind: string) {
  return (
    profileKitchenBar(screen)?.shadowRoot?.querySelector<HTMLButtonElement>(
      `button[value="${kind}"]`,
    ) ?? null
  );
}

export async function profileAction(screen: DeviceProfilesScreen, id: string) {
  const item = profileListRoot(screen).querySelector<HTMLElement>(`[data-test="${id}"]`)!;
  const menu = item.closest("wt-row-actions")!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await menu.updateComplete;
  await userEvent.click(item);
  await screen.updateComplete;
}

export function withProfileListRead(api: DashboardApi, choices: ProfileScopeChoices): DashboardApi {
  if (api.background) return api;
  let initial = true;
  return Object.assign(api, {
    background: {
      ...api,
      getProfileScopeChoices: () => {
        if (!initial) return api.getProfileScopeChoices();
        initial = false;
        return Promise.resolve(choices);
      },
    },
  });
}

export async function selectProfileTab(screen: DeviceProfilesScreen, key: string) {
  const section = screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
    `wt-disclosure[data-profile-section="${key}"]`,
  );
  if (section) {
    await section.updateComplete;
    if (!section.open) await userEvent.click(section.shadowRoot!.querySelector("button")!);
    await screen.updateComplete;
    await section.whenSettled();
    return;
  }
  const tabs = screen.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  await userEvent.click(tabs.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!);
  await screen.updateComplete;
  await tabs.updateComplete;
}

export const counterProfileFlags = [
  "integrated-card-payment",
  "open-cash-drawer",
  "print-receipt",
  "show-schedule",
  "take-cash",
  "take-orders",
  "hand-keyed-card-payment",
  "prepare-orders",
  "hand-over-orders",
  "clock-in",
  "close-deferred",
];

export async function openNewProfile(
  screen: DeviceProfilesScreen,
  purpose: ProfilePurpose = "counter",
) {
  const root = screen.shadowRoot!;
  root.querySelector<HTMLElement>("[data-test=create]")!.click();
  const card = () => root.querySelector<HTMLElement>(`[data-test=profile-purpose-${purpose}]`);
  await expect.poll(card).not.toBeNull();
  card()!.click();
  await screen.updateComplete;
  root.querySelector<HTMLElement>("[data-test=profile-purpose-next]")!.click();
  await screen.updateComplete;
}
