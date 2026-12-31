import { contractsList } from "./contracts-list.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "lit";
import { applyTokens } from "@waitron/ui";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { first, original, planned } from "../../test/contract-window.js";

async function list(width = 1280) {
  const previous = currentLocale();
  const host = document.createElement("div");
  onTestFinished(() => {
    host.remove();
    setLocale(previous);
  });
  setLocale("en");
  await page.viewport(width, 800);
  document.body.append(host);
  applyTokens(host);
  const open = vi.fn();
  const next = { ...planned, profileId: "kitchen" };
  const data = {
    today: "2026-01-10",
    profiles: [
      { id: "floor", name: "Floor" },
      { id: "kitchen", name: "Kitchen" },
    ],
    people: [
      {
        personId: "ana",
        name: "Ana",
        contracts: [
          {
            ...original,
            terms: [{ ...first, differences: { minRestMinutes: 600, maxDayMinutes: null } }, next],
          },
        ],
      },
      { personId: "bob", name: "Bob", contracts: [] },
      {
        personId: "zoe",
        name: "Zoe",
        contracts: [
          {
            ...original,
            terms: [
              { ...next, startsOn: first.startsOn },
              { ...first, startsOn: "2026-01-10", minutesPerWeek: 0 },
            ],
          },
        ],
      },
      {
        personId: "cal",
        name: "Cal",
        contracts: [{ ...original, startDate: next.startsOn, terms: [next] }],
      },
      {
        personId: "dee",
        name: "Dee",
        contracts: [
          {
            ...original,
            startDate: "2025-11-01",
            endDate: "2025-12-20",
            terms: [{ ...next, startsOn: "2025-11-01" }],
          },
        ],
      },
    ],
  };
  render(contractsList(data, open), host);
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  const root = table.shadowRoot!;
  const row = (id: string) =>
    root.querySelector<HTMLTableRowElement>('tr[data-row-key="' + id + '"]');
  return { row, root, open };
}

it("shows today's hours, first difference and count, upcoming and ended dates, and people without a contract", async () => {
  const { row } = await list();
  expect(row("ana")?.textContent).toMatch(/40 h.*Floor.*Rest between working days: 10 h\s*\+1/s);
  expect(row("bob")?.textContent).toContain("No contract");
  expect(row("zoe")?.textContent).toContain("No fixed hours");
  expect(row("cal")?.textContent).toMatch(/36 h.*From 1 Feb/s);
  expect(row("dee")?.textContent).toMatch(/Ended 20 Dec/);
  expect(row("ana")?.querySelector("a")?.getAttribute("href")).toBe("/contracts/person/ana");
});
it("finds planned Kitchen terms but excludes ended ones", async () => {
  const { root, row } = await list();
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  const filter = root.querySelector('[data-filter="profile"]')!;
  filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await page.getByRole("option", { name: "Kitchen" }).click();
  await vi.waitFor(() => expect(row("dee")).toBeNull());
  expect(row("bob")).toBeNull();
  expect(row("zoe")).toBeNull();
  expect(row("ana")).not.toBeNull();
  expect(row("cal")).not.toBeNull();
});
it("keeps the profile and rule on the phone row and searches by name", async () => {
  const { row } = await list(390);
  await page.getByRole("searchbox").fill("ana");
  await vi.waitFor(() => expect(row("cal")).toBeNull());
  expect(row("ana")?.textContent).toMatch(/Ana.*40 h.*Floor.*10 h.*\+1/s);
});
