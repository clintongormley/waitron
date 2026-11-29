import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import { painterModel } from "../testing/season-painter-fixture.js";
import type { SeasonDeleteDialog } from "./season-delete-dialog.js";
import "./season-delete-dialog.js";

let el: SeasonDeleteDialog;
const season = {
  id: "spring",
  name: "Spring",
  startsOn: "03-01",
  lastDay: "11-30",
  colour: "green",
} as const;
const opening = () => painterModel();
afterEach(() => el?.remove());

async function mount(api: SeasonDeleteDialog["api"]) {
  setLocale("en");
  el = document.createElement("season-delete-dialog");
  Object.assign(el, { season, seasons: opening().seasons, clockRevision: 4, api });
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
}
const impact = () => el.shadowRoot!.querySelector("[data-test=delete-impact]")!.textContent;
const confirm = () =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm-delete]")!;

it("keeps Delete available after a failed impact read and shows any write refusal", async () => {
  const saveSeasons = vi.fn(async () => {
    throw { code: "network.unavailable" };
  });
  await mount({
    readOpeningHours: async () => opening(),
    readSeasonDeleteImpact: async () => {
      throw new Error("offline");
    },
    saveSeasons,
  });
  await expect.poll(impact).toContain("Which departments lose hours could not be read.");
  expect(confirm().disabled).toBe(false);
  await userEvent.click(confirm());
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-form-actions")!.error)
    .toBe("The change could not be saved.");
  expect(confirm().disabled).toBe(false);
  expect(saveSeasons).toHaveBeenCalledWith({ save: [], delete: ["spring"] }, 4);
});

it("reads the new impact and asks for confirmation again after the business-day start changes", async () => {
  let resolveImpact!: (value: { departments: [] }) => void;
  const nextImpact = new Promise<{ departments: [] }>((resolve) => {
    resolveImpact = resolve;
  });
  const readSeasonDeleteImpact = vi
    .fn()
    .mockResolvedValueOnce({ departments: [{ id: "d", name: "Deli" }] })
    .mockReturnValueOnce(nextImpact);
  const saveSeasons = vi
    .fn()
    .mockRejectedValueOnce({ code: "hours.clock_changed" })
    .mockResolvedValueOnce([]);
  await mount({
    readOpeningHours: async () => ({ ...opening(), clockRevision: 5 }),
    readSeasonDeleteImpact,
    saveSeasons,
  });
  await expect.poll(impact).toContain("for Deli");
  await userEvent.click(confirm());
  await expect.poll(impact).toContain("Checking what changes");
  expect(confirm().disabled).toBe(true);
  expect(saveSeasons).toHaveBeenCalledTimes(1);
  resolveImpact({ departments: [] });
  await expect.poll(impact).toContain("No department has its own hours in Spring.");
  await userEvent.click(confirm());
  expect(saveSeasons.mock.calls).toEqual([
    [{ save: [], delete: ["spring"] }, 4],
    [{ save: [], delete: ["spring"] }, 5],
  ]);
});
