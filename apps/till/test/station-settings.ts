import { userEvent } from "vitest/browser";
import type { TillStationScreen } from "../src/screens/till-station-screen.js";

export async function openStationSettings(screen: TillStationScreen) {
  const root = screen.shadowRoot!;
  const header = (root.querySelector("till-kitchen-device-header") ??
    root
      .querySelector("till-station-queue")
      ?.shadowRoot?.querySelector("till-kitchen-device-header"))!.shadowRoot!;
  await userEvent.click(
    header.querySelector("wt-row-actions")!.shadowRoot!.querySelector("[part=trigger]")!,
  );
  await userEvent.click(header.querySelector("[data-kitchen-stations]")!);
  await screen.updateComplete;
  return root.querySelector("wt-step-sheet")!;
}
