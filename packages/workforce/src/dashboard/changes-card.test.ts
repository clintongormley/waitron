import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "lit";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { changeDetails, changesCard, changeDateWindow } from "./changes-card.js";

const original = currentLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(original);
});

const rows = [
  { id: "first", startsOn: "0001-01-01", summary: "First rules" },
  { id: "second", startsOn: "2026-12-31", summary: "Kitchen" },
  { id: "third", startsOn: "2027-01-01", summary: "Floor" },
];

it("opens the selected version, newest first, marking the one starting today", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  const open = vi.fn();
  render(
    changesCard(rows, "2026-12-31", (row) => row.summary, open),
    host,
  );
  const buttons = page.getByRole("button");
  await expect.poll(() => buttons.elements().length).toBe(3);
  await expect.element(buttons.nth(0)).toHaveAccessibleName(/From 1 Jan 2027.*Floor/);
  await expect.element(buttons.nth(1)).toHaveAccessibleName(/From 31 Dec 2026.*Kitchen.*Now/);
  await expect.element(buttons.nth(2)).toHaveAccessibleName(/^Original rules First rules$/);
  expect(page.getByText("Now", { exact: true }).elements()).toHaveLength(1);
  await buttons.nth(0).click();
  expect(open).toHaveBeenCalledWith(rows[2]);
});

it("counts each affected person once and stops at the next change", () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  const uses = [
    { personId: "one", from: "2026-01-01", before: "2026-12-30" },
    { personId: "one", from: "2026-12-30", before: "2026-12-31" },
    { personId: "two", from: "2026-12-30", before: null },
    { personId: "three", from: "2027-01-01", before: null },
  ];
  const show = (day: string) => {
    render(
      changeDetails(rows, day, "2026-12-30", (row) => row.summary, uses),
      host,
    );
    return host.textContent!.replace(/\s+/g, " ").trim();
  };
  expect(show("2026-12-29")).toMatch(/People\s*2.*31 Dec 2026.*already planned.*Kitchen/);
  expect(show("2026-12-31")).toMatch(/People\s*1.*1 Jan 2027.*Floor/);
  expect(show("2027-01-01")).toMatch(/^People\s*2$/);
});

it("describes a change that already applies without counting people for a contract", () => {
  setLocale("en");
  const host = document.createElement("div");
  render(
    changeDetails(rows, "2026-12-30", "2026-12-31", (row) => row.summary),
    host,
  );
  expect(host.textContent!.trim()).toBe(
    "From 31 Dec 2026, the change already entered applies instead: Kitchen.",
  );
});

it("marks no row as current between contracts", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  render(
    changesCard(rows, undefined, (row) => row.summary, vi.fn()),
    host,
  );
  await expect.poll(() => page.getByRole("button").elements().length).toBe(3);
  expect(page.getByText("Now", { exact: true }).elements()).toHaveLength(0);
});

it("only saves a day inside the contract, including its last day", async () => {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  const save = vi.fn(),
    cancel = vi.fn();
  const draw = (day: string) => {
    render(
      changeDateWindow({
        day,
        min: "2026-12-30",
        max: "2026-12-31",
        details: changeDetails(rows, day, "2026-12-30", (row) => row.summary),
        change: draw,
        save,
        cancel,
      }),
      host,
    );
  };
  draw("2026-12-30");
  const field = host.querySelector("wt-input")!;
  const button = host.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-apply]")!;
  await field.updateComplete;
  expect(button.disabled).toBe(false);
  const type = async (value: string) => {
    const input = field.shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await field.updateComplete;
  };
  for (const day of ["2026-12-29", "2027-01-01", ""]) {
    await type(day);
    expect(field.error).toBeTruthy();
    expect(button.disabled).toBe(true);
    button.click();
  }
  expect(save).not.toHaveBeenCalled();
  await type("2026-12-31");
  expect(host.textContent).toContain("Floor");
  const closed = new Promise((resolve) =>
    host.querySelector("wt-modal")!.addEventListener("wt-close", resolve, { once: true }),
  );
  button.click();
  await closed;
  expect(cancel).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledWith("2026-12-31");
});
