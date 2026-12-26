import { expect, test, afterEach, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import { setHelpMode } from "../help-mode.js";
import { WtDialog } from "./wt-dialog.js";
import type { WtHelpTooltip } from "./wt-help-tooltip.js";
import "./wt-button.js";
import "./wt-data-table.js";
import "./wt-help-tooltip.js";
import "./wt-form-actions.js";
import "./wt-input.js";
import "./wt-modal.js";
import "./wt-row-actions.js";
import "./wt-top-bar.js";

afterEach(cleanup);

type Openable = HTMLElement & { open: boolean; updateComplete: Promise<unknown> };

/** The focused element, looked for through every shadow root on the way down. */
function deepActiveElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

test("runs the heading row half a help badge past its text only while a help badge is slotted", async () => {
  const el = (await mount(
    '<wt-dialog heading="Card readers" style="--wt-help-badge-target: 32px"><wt-help-tooltip slot="help" mode="help-mode" aria-label="Help: Card readers">Pairing.</wt-help-tooltip>body</wt-dialog>',
  )) as WtDialog;
  el.open = true;
  await el.updateComplete;
  const row = el.shadowRoot!.querySelector(".heading-row")!;
  await vi.waitFor(() => expect(getComputedStyle(row).paddingInlineEnd).toBe("16px"));
  el.querySelector("wt-help-tooltip")!.remove();
  await vi.waitFor(() => expect(getComputedStyle(row).paddingInlineEnd).toBe("0px"));
});

/** Opens `tag` holding a focused field, then disables the field and waits for the browser to drop
 * focus from it to the page body. */
async function openThenDisableFocusedField(tag: "wt-dialog" | "wt-modal", guarded: boolean) {
  const el = (await mount(
    `<${tag} heading="Edit"><input name="note" /><button>Other</button></${tag}>`,
  )) as WtDialog;
  const decide = vi.fn(async () => false);
  if (guarded) el.beforeClose = decide;
  el.open = true;
  await el.updateComplete;
  const field = el.querySelector("input")!;
  field.focus();
  field.disabled = true;
  await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
  return { el, decide };
}

/** Puts focus back on the page body, wherever opening a surface moved it. */
async function focusPageBody(): Promise<void> {
  (deepActiveElement() as HTMLElement | null)?.blur();
  await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
}

test("leaves a page-body Escape to a row menu opened inside a guarded dialog", async () => {
  const { el, decide } = await openThenDisableFocusedField("wt-modal", true);
  const menu = document.createElement("wt-row-actions");
  menu.label = "Actions";
  menu.innerHTML = "<button>Edit</button>";
  el.append(menu);
  await menu.updateComplete;
  menu.show();
  const popup = menu.shadowRoot!.querySelector("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  await focusPageBody();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  expect(decide).not.toHaveBeenCalled();
});

test.each([
  ["wt-dialog", "ltr", "Calibrate printer: Kitchen"],
  ["wt-modal", "ltr", "Calibrate printer: Kitchen"],
  ["wt-modal", "ltr", "Calibrate printer: the receipt printer beside the back door of the kitchen"],
  ["wt-dialog", "rtl", "Calibrate printer: Kitchen"],
])(
  "%s (%s): with help on, the heading «%s» ends before its help badge",
  async (tag, dir, heading) => {
    onTestFinished(() => setHelpMode(false));
    const el = (await mount(
      `<${tag} dir="${dir}" heading="${heading}">` +
        '<wt-help-tooltip slot="help" mode="help-mode" aria-label="Help: Calibrate printer">How calibration works.</wt-help-tooltip>' +
        `<p>Print the width test.</p></${tag}>`,
    )) as Openable;
    el.open = true;
    await el.updateComplete;
    const tooltip = el.querySelector<WtHelpTooltip>("wt-help-tooltip")!;
    setHelpMode(true);
    await tooltip.updateComplete;
    await el.updateComplete;
    const badge = tooltip.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    expect(badge.width).toBeGreaterThan(0);
    const text = document.createRange();
    text.selectNodeContents(el.shadowRoot!.querySelector("h2")!);
    const lines = [...text.getClientRects()];
    expect(lines.length).toBeGreaterThan(0);
    if (dir === "rtl") {
      const textLeft = Math.min(...lines.map((line) => line.left));
      expect(textLeft, JSON.stringify({ textLeft, badge })).toBeGreaterThanOrEqual(
        badge.right - 0.5,
      );
    } else {
      const textRight = Math.max(...lines.map((line) => line.right));
      expect(textRight, JSON.stringify({ textRight, badge })).toBeLessThanOrEqual(badge.left + 0.5);
    }
  },
);

test("aligns a table with the surrounding dialog content", async () => {
  const el = (await mount(`<wt-dialog heading="Pick a customer">
    <p>Customers</p>
    <wt-data-table aria-label="Customers"></wt-data-table>
  </wt-dialog>`)) as WtDialog;
  const table = el.querySelector("wt-data-table")!;
  Object.assign(table, {
    rows: [{ name: "Ada" }],
    columns: [{ key: "name", label: "Name", cell: (row: { name: string }) => row.name }],
  });
  el.open = true;
  await el.updateComplete;
  await table.updateComplete;
  const text = el.querySelector("p")!.getBoundingClientRect();
  const rows = table.shadowRoot!.querySelector(".scroll")!.getBoundingClientRect();
  expect(rows.width).toBeGreaterThan(0);
  expect(rows.left).toBe(text.left);
  expect(rows.right).toBe(text.right);
});

test("focusHeading focuses a top bar's heading inside it, with none of its own", async () => {
  const el = (await mount(
    `<wt-dialog><wt-top-bar heading="Inside"></wt-top-bar><h1>Later</h1></wt-dialog>`,
  )) as WtDialog;
  el.open = true;
  await el.updateComplete;
  el.focusHeading();
  const heading = el.querySelector("wt-top-bar")!.shadowRoot!.querySelector("h2");
  expect(heading).not.toBeNull();
  expect(deepActiveElement()).toBe(heading);
});
