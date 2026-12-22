import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import { painterModel } from "../testing/season-painter-fixture.js";
import type { SeasonDeleteDialog } from "./season-delete-dialog.js";
import "./season-delete-dialog.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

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
const dialog = () => el.shadowRoot!.querySelector("wt-delete-dialog");
const actions = () => dialog()!.shadowRoot!;
const confirm = () =>
  actions().querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]")!;

it("Spanish delete uses the shared retry label", () => {
  expect(VENUE_SERVICE_STRINGS.es["venue.delete_retry"]).toBe(readStateCopy("es").retry);
});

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
  await expect
    .poll(() => actions().textContent)
    .toContain("Which departments lose hours could not be read.");
  expect(getComputedStyle(actions().querySelector("[data-first-read-failed]")!).marginBottom).toBe(
    "12px",
  );
  const shared = dialog();
  expect(shared).not.toBeNull();
  expect(shared!.copy?.heading).toBe("Delete Spring?");
  expect(shared!.impact?.target).toEqual({ id: "spring", name: "Spring" });
  const irreversible = shared!.shadowRoot!.querySelector("[data-irreversible]");
  expect(irreversible?.textContent).toBe(VENUE_SERVICE_STRINGS.en["venue.delete_irreversible"]);
  expect(irreversible?.querySelector("strong")).toBeNull();
  expect(confirm().disabled).toBe(false);
  const sharedEvent = vi.fn();
  el.addEventListener("wt-delete-confirm", sharedEvent);
  el.addEventListener("wt-close", sharedEvent);
  await userEvent.click(confirm());
  await expect
    .poll(() => actions().querySelector("wt-form-actions")!.error)
    .toBe("The change could not be saved.");
  expect(confirm().disabled).toBe(false);
  expect(saveSeasons).toHaveBeenCalledWith({ save: [], delete: ["spring"] }, 4);
  const cancelled = vi.fn();
  el.addEventListener("season-cancel", cancelled);
  await userEvent.click(actions().querySelector<HTMLElement>("[data-test=delete-cancel]")!);
  expect(cancelled).toHaveBeenCalledOnce();
  expect(sharedEvent).not.toHaveBeenCalled();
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
  await expect
    .poll(() => actions().querySelector("[role=status]")?.textContent)
    .toContain("Checking what changes");
  expect(confirm().disabled).toBe(true);
  await expect
    .poll(() => actions().activeElement)
    .toBe(actions().querySelector("[data-test=delete-cancel]"));
  confirm().click();
  expect(saveSeasons).toHaveBeenCalledTimes(1);
  resolveImpact({ departments: [] });
  await expect.poll(impact).toContain("No department has its own hours in Spring.");
  await userEvent.click(confirm());
  expect(saveSeasons.mock.calls).toEqual([
    [{ save: [], delete: ["spring"] }, 4],
    [{ save: [], delete: ["spring"] }, 5],
  ]);
});

it("retries the failed clock refresh without repeating Delete", async () => {
  const saveSeasons = vi
    .fn()
    .mockRejectedValueOnce({ code: "hours.clock_changed" })
    .mockResolvedValue([]);
  await mount({
    readOpeningHours: vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue({ ...opening(), clockRevision: 7 }),
    readSeasonDeleteImpact: vi
      .fn()
      .mockResolvedValueOnce({ departments: [] })
      .mockResolvedValue({ departments: [{ id: "d", name: "Deli" }] }),
    saveSeasons,
  });
  await expect.poll(impact).toContain("No department");
  await userEvent.click(confirm());
  const retry = () => actions().querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  await userEvent.click(retry()!);
  await expect.poll(impact).toContain("for Deli");
  expect(retry()).toBeNull();
  expect(saveSeasons).toHaveBeenCalledOnce();
  await userEvent.click(confirm());
  expect(saveSeasons).toHaveBeenLastCalledWith({ save: [], delete: ["spring"] }, 7);
});

it("keeps the warning about unknown effects when the box cannot be reached", async () => {
  await mount({
    readOpeningHours: async () => opening(),
    readSeasonDeleteImpact: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    saveSeasons: vi.fn(),
  });
  await expect.poll(() => actions().textContent).toContain("Can't reach the box.");
  expect(impact()).toContain("Which departments lose hours could not be read.");
  expect(confirm().disabled).toBe(false);
});
