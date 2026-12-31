import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "lit";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { ruleProfilesTab, addProfileAction } from "./rule-profiles-tab.js";

const original = currentLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(original);
});

const today = "2026-12-30";
const future = "2027-01-01";
const current = { personId: "one", from: today, before: null };
const planned = { personId: "two", from: future, before: null };
const version = {
  id: "v1",
  startsOn: today,
  figures: { maxWeekMinutes: 2250, minRestMinutes: null, daysOff: "two_together" as const },
};
const profiles = [
  {
    id: "a",
    name: "Kitchen",
    versions: [
      version,
      {
        id: "v2",
        startsOn: future,
        figures: { maxWeekMinutes: 2400, minRestMinutes: 720, daysOff: null },
      },
    ],
    uses: [
      current,
      { ...current, from: future },
      { ...planned, from: "2025-01-01", before: today },
    ],
  },
  {
    id: "b",
    name: "Floor",
    versions: [
      { ...version, figures: { maxWeekMinutes: null, minRestMinutes: 720, daysOff: null } },
    ],
    uses: [current, planned],
  },
];

const standard = { minutes: 15, overMinutes: 360, counts: false };
async function show(
  width: number,
  rows = profiles,
  rule = standard,
  socialSecurityBasisPoints?: number,
) {
  await page.viewport(width, 800);
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  const edit = vi.fn();
  const open = vi.fn();
  const add = vi.fn();
  render(
    [
      addProfileAction(add),
      ruleProfilesTab(
        { today, profiles: rows, venue: { break: rule, socialSecurityBasisPoints } },
        edit,
        open,
      ),
    ],
    host,
  );
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  return { host, edit, open, add, table };
}

it("counts each current or planned user once and shows today's limits on a phone", async () => {
  const { table } = await show(390);
  expect(table.shadowRoot!.querySelector('tr[data-row-key="a"]')?.textContent).toContain(
    "1 person",
  );
  expect(table.shadowRoot!.querySelector('tr[data-row-key="b"]')?.textContent).toContain(
    "2 people",
  );
  for (const text of ["1 person", "2 people", "37 h 30 min a week", "12 h rest"]) {
    await expect.element(page.getByText(text).first()).toBeVisible();
  }
  await expect.element(page.getByText("Not checked").first()).toBeVisible();
  expect(table.shadowRoot!.querySelector('tr[data-row-key="a"]')?.textContent).toContain(
    "2 days together",
  );
  expect(page.getByText("40 h").elements()).toHaveLength(0);
});

it("searches names without filters and opens the linked profile", async () => {
  const { table, open } = await show(1280);
  await expect.element(page.getByText("2 days together")).toBeVisible();
  expect(table.columns.some((column) => column.filter)).toBe(false);
  await page.getByRole("searchbox").fill("floor");
  await expect.element(page.getByText("Kitchen")).not.toBeInTheDocument();
  const link = page.getByRole("link", { name: "Floor" });
  await expect.element(link).toHaveAttribute("href", "/contracts/view/profiles/profile/b");
  await link.click();
  expect(open.mock.calls[0]?.[0]).toBe("b");
});

it("offers both actions even before the first profile exists", async () => {
  const { edit, add } = await show(1280, []);
  await expect.element(page.getByText("No rule profiles yet.")).toBeVisible();
  await expect
    .element(page.getByText("15 min in shifts of more than 6 h, not counted as work"))
    .toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Add profile" }).click();
  expect(edit).toHaveBeenCalledOnce();
  expect(add).toHaveBeenCalledOnce();
});

it("shows no break for zero minutes even when the previous rule counted it", async () => {
  const { host } = await show(390, profiles, { ...standard, minutes: 0, counts: true });
  expect(host.querySelector("dd")?.textContent).toBe("None");
});

it("keeps a partial hour and says when a break counts as work", async () => {
  const { host } = await show(1280, profiles, { ...standard, overMinutes: 390, counts: true });
  expect(host.querySelector("dd")?.textContent).toBe(
    "15 min in shifts of more than 6 h 30 min, counted as work",
  );
});

it("shows even a zero employer rate only when the venue answer includes it", async () => {
  const hidden = await show(390);
  expect(hidden.host.textContent).not.toContain("Employer’s social security");
  const visible = await show(390, profiles, standard, 0);
  expect(visible.host.textContent).toContain("Employer’s social security");
  expect(visible.host.textContent).toContain("0%");
});
