import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, render } from "lit";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { changeDetails, changesCard, changeDateWindow } from "./changes-card.js";

const original = currentLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(original);
});

function mountCard() {
  setLocale("en");
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  return host;
}
const rows = [
  { id: "first", startsOn: "0001-01-01", summary: "First rules" },
  { id: "second", startsOn: "2026-12-31", summary: "Kitchen" },
  { id: "third", startsOn: "2027-01-01", summary: "Floor" },
];

const describeRow = (row: (typeof rows)[number]) => row.summary;
it("opens the selected version, newest first, marking the one starting today", async () => {
  const host = mountCard();
  const open = vi.fn();
  render(changesCard(rows, "2026-12-31", describeRow, open), host);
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
  const host = mountCard();
  const uses = [
    { personId: "one", from: "2026-01-01", before: "2026-12-30" },
    { personId: "one", from: "2026-12-30", before: "2026-12-31" },
    { personId: "two", from: "2026-12-30", before: null },
    { personId: "three", from: "2027-01-01", before: null },
  ];
  const show = (day: string) => {
    render(changeDetails(rows, day, "2026-12-30", describeRow, uses), host);
    return host.textContent!.replace(/\s+/g, " ").trim();
  };
  expect(show("2026-12-29")).toMatch(/People\s*2.*31 Dec 2026.*already planned.*Kitchen/);
  expect(show("2026-12-31")).toMatch(/People\s*1.*1 Jan 2027.*Floor/);
  expect(show("2027-01-01")).toMatch(/^People\s*2$/);
});

it("describes a change that already applies without counting people for a contract", () => {
  const host = mountCard();
  render(changeDetails(rows, "2026-12-30", "2026-12-31", describeRow), host);
  expect(host.textContent!.trim()).toBe(
    "From 31 Dec 2026, the change already entered applies instead: Kitchen.",
  );
});

it("marks no row as current between contracts", async () => {
  const host = mountCard();
  render(changesCard(rows, undefined, describeRow, vi.fn()), host);
  await expect.poll(() => page.getByRole("button").elements().length).toBe(3);
  expect(page.getByText("Now", { exact: true }).elements()).toHaveLength(0);
});

it("only saves a day inside the contract, including its last day", async () => {
  const host = mountCard();
  const save = vi.fn(),
    cancel = vi.fn();
  const draw = (day: string, saveLabel?: string) => {
    render(
      changeDateWindow({
        day,
        saveLabel,
        min: "2026-12-30",
        max: "2026-12-31",
        details: changeDetails(rows, day, "2026-12-30", describeRow),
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
  expect(button.textContent!.trim()).toBe("Save");
  draw("2026-12-30", "Done");
  expect.soft(button.textContent!.trim()).toBe("Done");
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
  draw("2026-12-31");
  await closed;
  expect(cancel).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledWith("2026-12-31");
});

it("saves the day on Enter, leaves on Cancel and tells the window behind of neither", async () => {
  const host = mountCard();
  const [save, cancel, behind] = [vi.fn(), vi.fn(), vi.fn()];
  for (const type of ["keydown", "wt-close"]) host.addEventListener(type, behind);
  const day = "2026-12-30";
  const open = async () => {
    render(html``, host);
    render(changeDateWindow({ day, details: html``, change: vi.fn(), save, cancel }), host);
    const modal = host.querySelector("wt-modal")!;
    await modal.updateComplete;
    await slidIn(modal.shadowRoot!.querySelector('[part="dialog"]')!);
  };
  await open();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => cancel.mock.calls.length).toBe(1);
  expect(save).not.toHaveBeenCalled();
  await open();
  host.querySelector("wt-input")!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{Shift}{Enter}");
  await expect.poll(() => save.mock.calls).toEqual([[day]]);
  expect(cancel).toHaveBeenCalledOnce();
  expect(behind).not.toHaveBeenCalled();
});
