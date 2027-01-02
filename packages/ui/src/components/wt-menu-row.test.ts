import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { cleanup, host, mount, textRects } from "../test-helpers.js";
import { setHelpMode } from "../help-mode.js";
import type { WtButton } from "./wt-button.js";
import type { WtHelpTooltip } from "./wt-help-tooltip.js";
import type { WtMenuRow } from "./wt-menu-row.js";
import type { WtRowActions } from "./wt-row-actions.js";
import "./wt-button.js";
import "./wt-lozenge.js";
import "./wt-menu-row.js";
import "./wt-row-actions.js";

afterEach(() => {
  cleanup();
  setHelpMode(false);
});

test("lays decorative leading content before an action's name and description in one button", async () => {
  const row = await mount(
    '<wt-menu-row action label="Ana" description="Has a PIN" chevron><span slot="leading" aria-hidden="true">A</span></wt-menu-row>',
  );
  const action = page.getByRole("button", { name: "Ana Has a PIN", exact: true });
  const leading = row.querySelector("span")!;
  const label = row.shadowRoot!.querySelector(".label")!;
  expect(leading.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(label.getBoundingClientRect().left - leading.getBoundingClientRect().right).toBe(8);
  await expect.element(action).toBeVisible();
});

test("leaves 14 px between a leading icon and its label", async () => {
  const row = await mount(
    '<wt-menu-row label="Guests"><wt-icon slot="leading" name="menu-guests"></wt-icon></wt-menu-row>',
  );
  const icon = row.querySelector("wt-icon")!.getBoundingClientRect();
  const label = row.shadowRoot!.querySelector(".label")!.getBoundingClientRect();
  expect(label.left - icon.right).toBe(14);
});

test("paints a full menu action from the row tokens and puts the value before its chevron", async () => {
  const row = await mount(
    '<wt-menu-row action label="Guests" value="3" chevron divider></wt-menu-row>',
  );
  host.style.setProperty("--wt-menu-row-height", "60px");
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-text-muted", "rgb(4, 5, 6)");
  row.style.fontWeight = "700";
  await expect.element(page.getByRole("button", { name: "Guests 3" })).toBeVisible();
  const button = row.shadowRoot!.querySelector("button")!;
  const value = button.querySelector(".value")!;
  const icon = button.querySelector("wt-icon")!;
  expect(row.getBoundingClientRect().height).toBe(60);
  expect(getComputedStyle(row).borderBottomColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(row).borderBottomWidth).toBe("1px");
  expect(getComputedStyle(value).color).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(button).fontWeight).toBe("400");
  expect(icon.getBoundingClientRect().left - value.getBoundingClientRect().right).toBeCloseTo(6);
  expect(icon.shadowRoot!.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  host.style.width = "220px";
  row.setAttribute("value", "Soon · A\u00a0longer\u00a0value");
  await (row as WtMenuRow).updateComplete;
  const [first, second] = textRects(value);
  expect(second?.right).toBeCloseTo(first!.right, 0);
});

test("keeps 8 px above and below a label that wraps, and a one-line row at its minimum height", async () => {
  const row = await mount(
    '<wt-menu-row label="T-2026/000398 · 22:12 · Cobrado dos veces · Pendiente de la tarjeta" value="15,00 €" chevron divider></wt-menu-row>',
  );
  host.style.width = "240px";
  const short = document.createElement("wt-menu-row") as WtMenuRow;
  short.label = "Nuts";
  host.append(short);
  await short.updateComplete;
  const range = document.createRange();
  range.selectNodeContents(row.shadowRoot!.querySelector(".label")!);
  const lines = [...range.getClientRects()].filter((rect) => rect.width > 0);
  const box = row.getBoundingClientRect();
  expect(new Set(lines.map((line) => Math.round(line.top))).size).toBeGreaterThan(1);
  expect(Math.min(...lines.map((line) => line.top)) - box.top).toBeGreaterThanOrEqual(8);
  expect(box.bottom - Math.max(...lines.map((line) => line.bottom))).toBeGreaterThanOrEqual(8);
  expect(short.getBoundingClientRect().height).toBe(52);
});

test("lays out a slotted control as a plain row and keeps its native behavior", async () => {
  const row = await mount(
    '<wt-menu-row label="Notifications" divider><input type="checkbox" aria-label="Notifications"></wt-menu-row>',
  );
  const control = row.querySelector("input")!;
  const label = row.shadowRoot!.querySelector(".label");
  expect(label?.textContent).toBe("Notifications");
  expect(control.getBoundingClientRect().left).toBeGreaterThan(
    label!.getBoundingClientRect().right,
  );
  expect(row.shadowRoot!.querySelector("button")).toBeNull();
  await userEvent.click(control);
  expect(control.checked).toBe(true);
});

test("clicking a row inside a native choice focuses the choice", async () => {
  const choice = await mount(
    '<button type="button"><wt-menu-row label="Bill 1" value="2" chevron></wt-menu-row></button>',
  );
  await page.getByText("Bill 1", { exact: true }).click();
  expect(document.activeElement).toBe(choice);
});

test("keeps the help badge beside the new action", async () => {
  setHelpMode(true);
  const sheet = await mount(
    `<wt-row-actions bottom-sheet label="Table actions">
      <wt-menu-row action divider label="Guests" help="Change the guest count." help-label="Help: Guests"></wt-menu-row>
    </wt-row-actions>`,
  );
  const trigger = sheet.shadowRoot!.querySelector("button")!;
  const row = sheet.querySelector("wt-menu-row")!;
  const picked = vi.fn();
  row.addEventListener("click", picked);
  await userEvent.click(trigger);
  const action = page.getByRole("button", { name: "Guests", exact: true });
  const help = page.getByRole("button", { name: "Help: Guests" });
  await expect.element(action).toBeVisible();
  row.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(picked).not.toHaveBeenCalled();
  expect(help.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(
    action.element().getBoundingClientRect().right,
  );
  await help.click();
  const tooltip = page.getByRole("tooltip");
  await expect.element(tooltip).toBeVisible();
  await expect.element(help).toHaveAttribute("aria-expanded", "true");
  expect(picked).not.toHaveBeenCalled();
  await tooltip.click();
  expect(picked).not.toHaveBeenCalled();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await action.click();
  expect(picked).toHaveBeenCalledOnce();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

const MENU =
  '<wt-row-actions label="Actions" align="end">' +
  '<wt-menu-row help="Edits it." help-label="Help: Edit"><wt-button variant="secondary">Edit</wt-button></wt-menu-row>' +
  '<wt-button variant="secondary">Delete</wt-button>' +
  "</wt-row-actions>";

async function mountMenu(help = "Edits it.") {
  const menu = (await mount(MENU)) as WtRowActions;
  const row = menu.querySelector<WtMenuRow>("wt-menu-row")!;
  row.help = help;
  await row.updateComplete;
  const [edit, remove] = [...menu.querySelectorAll<WtButton>("wt-button")] as [WtButton, WtButton];
  await Promise.all([edit.updateComplete, remove.updateComplete]);
  let editClicks = 0;
  edit.addEventListener("click", () => editClicks++);
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  return {
    menu,
    row,
    edit,
    remove,
    trigger,
    popup,
    editClicks: () => editClicks,
    badge: () => row.shadowRoot!.querySelector<WtHelpTooltip>("wt-help-tooltip"),
  };
}

function parts(badge: WtHelpTooltip) {
  const root = badge.shadowRoot!;
  return {
    button: root.querySelector("button")!,
    icon: root.querySelector<HTMLElement>(".icon")!,
    box: root.querySelector<HTMLElement>("[popover]")!,
  };
}

async function turnHelp(on: boolean, badge: WtHelpTooltip | null): Promise<void> {
  setHelpMode(on);
  await badge?.updateComplete;
}

function tapMin(): number {
  return parseFloat(getComputedStyle(host).getPropertyValue("--wt-tap-min"));
}

function deepActiveElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

function innerButton(button: WtButton): HTMLButtonElement {
  return button.shadowRoot!.querySelector("button")!;
}

async function open(menu: WtRowActions, popup: HTMLElement): Promise<void> {
  menu.show();
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
}

test("while help is off it draws only the option, as wide as the row", async () => {
  const { menu, row, edit, popup, badge } = await mountMenu();
  await open(menu, popup);
  const rowWidth = row.getBoundingClientRect().width;
  expect(edit.getBoundingClientRect().width).toBe(rowWidth);
  expect(badge()!.checkVisibility()).toBe(false);

  await turnHelp(true, badge());
  expect(row.getBoundingClientRect().width - edit.getBoundingClientRect().width).toBeCloseTo(
    tapMin(),
    0,
  );
});

test("while help is on the badge takes its own --wt-tap-min square at the trailing end, beside the option", async () => {
  const { menu, row, edit, popup, badge } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const size = tapMin();
  const button = parts(badge()!).button.getBoundingClientRect();
  const option = edit.getBoundingClientRect();
  const rowBox = row.getBoundingClientRect();
  expect(button.width).toBe(size);
  expect(button.height).toBe(size);
  expect(button.left).toBeGreaterThanOrEqual(option.right);
  expect(button.right).toBeCloseTo(rowBox.right, 0);
  expect(option.height).toBeCloseTo(rowBox.height, 0);
});

test("a right-to-left menu puts the badge at the left", async () => {
  const { menu, row, edit, popup, badge } = await mountMenu();
  host.setAttribute("dir", "rtl");
  await turnHelp(true, badge());
  await open(menu, popup);
  const button = parts(badge()!).button.getBoundingClientRect();
  const option = edit.getBoundingClientRect();
  expect(button.right).toBeLessThanOrEqual(option.left);
  expect(button.left).toBeCloseTo(row.getBoundingClientRect().left, 0);
});

test("a tap on the badge opens its box, leaves the menu open and does not run the option", async () => {
  const { menu, popup, badge, editClicks } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, box } = parts(badge()!);
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  expect(popup.matches(":popover-open")).toBe(true);
  expect(editClicks()).toBe(0);
});

test("a tap on the option runs it and closes the menu, and an open box with it", async () => {
  const { menu, edit, popup, badge, editClicks } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, box } = parts(badge()!);
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  await userEvent.click(innerButton(edit));
  expect(editClicks()).toBe(1);
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  expect(box.matches(":popover-open")).toBe(false);
});

test("a second tap on the badge closes its box and leaves the menu open", async () => {
  const { menu, popup, badge } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, box } = parts(badge()!);
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(false));
  expect(popup.matches(":popover-open")).toBe(true);
});

test("the first Escape closes only the box and returns focus to the badge; the next closes the menu", async () => {
  const { menu, trigger, popup, badge } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, box } = parts(badge()!);
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(false));
  expect(popup.matches(":popover-open")).toBe(true);
  expect(deepActiveElement()).toBe(button);

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  expect(deepActiveElement()).toBe(trigger);
});

test("Tab goes from the option to its badge, then to the next option", async () => {
  const { menu, edit, remove, trigger, popup, badge } = await mountMenu();
  await turnHelp(true, badge());
  trigger.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
  expect(menu.shadowRoot!.activeElement).toBe(trigger);

  await userEvent.keyboard("{Tab}");
  expect(deepActiveElement()).toBe(innerButton(edit));
  await userEvent.keyboard("{Tab}");
  expect(deepActiveElement()).toBe(parts(badge()!).button);
  await userEvent.keyboard("{Tab}");
  expect(deepActiveElement()).toBe(innerButton(remove));
});

test("Enter and Space on the badge open and close its box without running the option or closing the menu", async () => {
  const { menu, popup, badge, editClicks } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, box } = parts(badge()!);
  button.focus();

  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(false));
  await userEvent.keyboard(" ");
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  await userEvent.keyboard(" ");
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(false));

  expect(popup.matches(":popover-open")).toBe(true);
  expect(editClicks()).toBe(0);
});

test("with help off the badge adds no Tab stop", async () => {
  const { menu, edit, remove, popup } = await mountMenu();
  await open(menu, popup);
  innerButton(edit).focus();
  expect(deepActiveElement()).toBe(innerButton(edit));
  await userEvent.keyboard("{Tab}");
  expect(deepActiveElement()).toBe(innerButton(remove));
});

test("an open menu shows its badges when help is turned on, and hides them when it is turned off", async () => {
  const { menu, popup, badge } = await mountMenu();
  await open(menu, popup);
  expect(badge()!.checkVisibility()).toBe(false);

  await turnHelp(true, badge());
  expect(badge()!.checkVisibility()).toBe(true);
  expect(popup.matches(":popover-open")).toBe(true);

  await turnHelp(false, badge());
  expect(badge()!.checkVisibility()).toBe(false);
  expect(popup.matches(":popover-open")).toBe(true);

  await turnHelp(true, badge());
  const { button, box } = parts(badge()!);
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  await turnHelp(false, badge());
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(false));
  expect(popup.matches(":popover-open")).toBe(true);
});

test("with no help text it draws no badge", async () => {
  const { menu, popup, badge } = await mountMenu("");
  setHelpMode(true);
  await open(menu, popup);
  expect(badge()).toBeNull();
});

test("the badge is named by help-label, says whether its box is open, and is described by the box once open", async () => {
  const { menu, popup, badge } = await mountMenu();
  await turnHelp(true, badge());
  await open(menu, popup);
  const tooltip = badge()!;
  const { button, box } = parts(tooltip);
  expect(button.getAttribute("aria-label")).toBe("Help: Edit");
  expect(button.getAttribute("aria-expanded")).toBe("false");

  await userEvent.click(button);
  await vi.waitFor(() => expect(button.getAttribute("aria-expanded")).toBe("true"));
  expect(button.getAttribute("aria-describedby")).toBe(box.id);

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(button.getAttribute("aria-expanded")).toBe("false"));
  expect(button.hasAttribute("aria-describedby")).toBe(false);
});

test("paints the badge from the tokens", async () => {
  const { menu, popup, badge } = await mountMenu();
  host.style.setProperty("--wt-tap-min", "50px");
  host.style.setProperty("--wt-help-badge-size", "30px");
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, icon } = parts(badge()!);
  expect(button.getBoundingClientRect()).toMatchObject({ width: 50, height: 50 });
  expect(icon.getBoundingClientRect()).toMatchObject({ width: 30, height: 30 });
  expect(getComputedStyle(icon).backgroundColor).toBe("rgb(1, 2, 3)");
});

test("follows the badge guide link without closing the row menu", async () => {
  const { menu, row, popup, badge } = await mountMenu();
  row.setAttribute("guide-href", "/help/example");
  row.setAttribute("guide-label", "Read the guide");
  await row.updateComplete;
  await turnHelp(true, badge());
  await open(menu, popup);
  const { button, box } = parts(badge()!);
  await userEvent.click(button);
  await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
  const guide = box.querySelector("a");
  expect(guide?.textContent).toBe("Read the guide");
  expect(guide?.getAttribute("href")).toBe("/help/example");
  guide!.addEventListener("click", (event) => event.preventDefault(), { once: true });
  await userEvent.click(guide!);
  expect(popup.matches(":popover-open")).toBe(true);
});

for (const [attribute, value] of [
  ["guide-label", "Read the guide"],
  ["guide-href", "/help/example"],
] as const) {
  test(`draws no guide link in the badge when only ${attribute} is given`, async () => {
    const { menu, row, popup, badge } = await mountMenu();
    row.setAttribute(attribute, value);
    await row.updateComplete;
    await turnHelp(true, badge());
    await open(menu, popup);
    const { button, box } = parts(badge()!);
    await userEvent.click(button);
    await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
    expect(box.querySelector("a")).toBeNull();
  });
}

test("draws a busy row's muted spinner, hidden from screen readers, in place of its chevron and check", async () => {
  const row = (await mount(
    '<wt-menu-row label="Change…" value="2" chevron check busy></wt-menu-row>',
  )) as WtMenuRow;
  host.style.setProperty("--wt-color-text-muted", "rgb(4, 5, 6)");
  const trailing = row.shadowRoot!.querySelector('[part~="trailing"]')!;
  const spinner = trailing.querySelector<HTMLElement>('wt-spinner[part~="spinner"]');
  expect(spinner?.hasAttribute("decorative")).toBe(true);
  expect(getComputedStyle(spinner!).color).toBe("rgb(4, 5, 6)");
  expect(trailing.querySelector(".value")?.textContent).toBe("2");
  expect(trailing.querySelector("wt-icon")).toBeNull();
  row.busy = false;
  await row.updateComplete;
  expect(row.shadowRoot!.querySelector("wt-spinner")).toBeNull();
  expect(
    [...row.shadowRoot!.querySelectorAll("wt-icon")].map((icon) => icon.getAttribute("name")),
  ).toEqual(["chevron-right", "check"]);
});

test("draws a busy label alone with its spinner, and marks a busy action's button busy", async () => {
  const row = (await mount('<wt-menu-row action label="Change…" busy></wt-menu-row>')) as WtMenuRow;
  const button = row.shadowRoot!.querySelector("button")!;
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.querySelector('[part~="trailing"] wt-spinner')).not.toBeNull();
  await expect.element(page.getByRole("button", { name: "Change…" })).toBeVisible();
  row.busy = false;
  await row.updateComplete;
  expect(button.hasAttribute("aria-busy")).toBe(false);
  expect(button.querySelector('[part~="trailing"]')).toBeNull();
});

test("with an address is a real link", async () => {
  const row = (await mount(
    '<wt-menu-row href="/backup/view/pack" label="Recovery pack" value="Made 20 Dec" chevron></wt-menu-row>',
  )) as WtMenuRow;
  const link = page.getByRole("link", { name: "Recovery pack Made 20 Dec", exact: true });
  await expect.element(link).toHaveAttribute("href", "/backup/view/pack");
  expect(row.shadowRoot!.querySelector("button")).toBeNull();
  const style = getComputedStyle(link.element());
  expect(style.textDecorationLine).toBe("none");
  expect(style.color).toBe(getComputedStyle(row).color);
  expect(link.element().getBoundingClientRect().width).toBe(row.getBoundingClientRect().width);
});

test("a link row is drawn the size of an action row", async () => {
  const link = (await mount(
    '<wt-menu-row href="/a" label="Guests" value="3" chevron></wt-menu-row>',
  )) as WtMenuRow;
  const action = (await mount(
    '<wt-menu-row action label="Guests" value="3" chevron></wt-menu-row>',
  )) as WtMenuRow;
  const box = (row: WtMenuRow) => row.shadowRoot!.querySelector(".row")!.getBoundingClientRect();
  expect(box(link).height).toBe(box(action).height);
  expect(box(link).width).toBe(box(action).width);
});

test("a plain click on a link row reaches the screen's own handler, which can keep it in place", async () => {
  const row = await mount('<wt-menu-row href="/elsewhere" label="Pack"></wt-menu-row>');
  const clicked = vi.fn((event: Event) => event.preventDefault());
  row.addEventListener("click", clicked);
  await userEvent.click(page.getByRole("link", { name: "Pack" }));
  expect(clicked).toHaveBeenCalledOnce();
});

test("a disabled link row has no address and ignores a click", async () => {
  const row = await mount('<wt-menu-row href="/elsewhere" label="Pack" disabled></wt-menu-row>');
  const clicked = vi.fn();
  row.addEventListener("click", clicked);
  const link = row.shadowRoot!.querySelector("a")!;
  expect(link.hasAttribute("href")).toBe(false);
  expect(link.getAttribute("aria-disabled")).toBe("true");
  expect(getComputedStyle(link).cursor).toBe("not-allowed");
  link.click();
  expect(clicked).not.toHaveBeenCalled();
});

test("what is below is not part of the link's name", async () => {
  await mount(
    '<wt-menu-row href="/a" label="Off-box storage" value="Yesterday 02:52"><div slot="below"><wt-lozenge tone="danger">Failed</wt-lozenge> The storage did not answer in time.</div></wt-menu-row>',
  );
  const link = page.getByRole("link", { name: "Off-box storage Yesterday 02:52", exact: true });
  await expect.element(link).toBeVisible();
  await expect.element(page.getByText("The storage did not answer in time.")).toBeVisible();
});

test("draws what is below on its own full line, in line with the label, above the divider", async () => {
  setHelpMode(true);
  const row = (await mount(
    '<wt-menu-row href="/a" label="A label long enough to wrap in a narrow row" chevron divider help="Help." help-label="Help: A"><div slot="below">Failed</div></wt-menu-row>',
  )) as WtMenuRow;
  host.style.width = "220px";
  const below = row.querySelector("div")!;
  await vi.waitFor(() => {
    const link = row.shadowRoot!.querySelector("a")!.getBoundingClientRect();
    const help = row.shadowRoot!.querySelector("wt-help-tooltip")!.getBoundingClientRect();
    const words = textRects(below)[0]!;
    expect(help.top).toBeLessThan(link.bottom);
    expect(help.right).toBe(row.getBoundingClientRect().right);
    expect(words.top).toBeGreaterThanOrEqual(link.bottom);
    expect(words.left).toBe(row.shadowRoot!.querySelector(".label")!.getBoundingClientRect().left);
    expect(row.getBoundingClientRect().bottom).toBeGreaterThan(words.bottom);
  });
});

test("a row whose last thing below is taken away goes back to one line", async () => {
  const row = await mount('<wt-menu-row href="/a" label="Pack"></wt-menu-row>');
  const height = row.getBoundingClientRect().height;
  const below = document.createElement("div");
  below.slot = "below";
  below.textContent = "Out of date";
  row.append(below);
  await vi.waitFor(() => expect(row.getBoundingClientRect().height).toBeGreaterThan(height));
  below.remove();
  await vi.waitFor(() => expect(row.getBoundingClientRect().height).toBe(height));
});

test.each(['action label="Pack"', 'href="/a" label="Pack"'])(
  "a click on what is below a row with %s does not open it",
  async (attributes) => {
    const row = await mount(
      `<wt-menu-row ${attributes}><button slot="below">Why?</button></wt-menu-row>`,
    );
    const opened = vi.fn();
    const asked = vi.fn();
    row.addEventListener("click", opened);
    row.querySelector("button")!.addEventListener("click", asked);
    await userEvent.click(page.getByRole("button", { name: "Why?" }));
    expect(asked).toHaveBeenCalledOnce();
    expect(opened).not.toHaveBeenCalled();
  },
);

const REASON =
  '<wt-menu-row action required label="Reason" description="Choose a reason" value="House" chevron></wt-menu-row>';

async function reasonRow(error: string) {
  const row = (await mount(REASON)) as WtMenuRow;
  host.style.setProperty("--wt-color-danger", "rgb(200, 1, 2)");
  host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
  row.error = error;
  await row.updateComplete;
  const part = (selector: string) => row.shadowRoot!.querySelector<HTMLElement>(selector)!;
  return { row, part };
}

test("marks an empty required row in red and keeps its description without a sentence", async () => {
  const { row, part } = await reasonRow(EMPTY_REQUIRED);
  expect(getComputedStyle(part(".label")).color).toBe("rgb(200, 1, 2)");
  expect(getComputedStyle(part(".row")).boxShadow).toBe("rgb(200, 1, 2) 0px -2px 0px 0px inset");
  expect(part("[data-error]")).toBeNull();
  expect(row.shadowRoot!.textContent).not.toContain(EMPTY_REQUIRED);
  expect(part("small").textContent).toBe("Choose a reason");

  row.error = "";
  await row.updateComplete;
  expect(getComputedStyle(part(".label")).color).not.toBe("rgb(200, 1, 2)");
  expect(getComputedStyle(part(".row")).boxShadow).toBe("none");
});

test("tells a screen reader which row is missing its value", async () => {
  const { row } = await reasonRow(EMPTY_REQUIRED);
  const control = page.getByRole("combobox", { name: "Reason House", exact: true });
  await expect.element(control).toHaveAttribute("aria-invalid", "true");
  await expect.element(control).toHaveAttribute("aria-required", "true");
  await expect.element(control).toHaveAccessibleDescription("Choose a reason");

  row.error = "";
  await row.updateComplete;
  await expect.element(control).not.toHaveAttribute("aria-invalid");
});

test("shows and announces an error that has words", async () => {
  const { part } = await reasonRow("Reason unavailable");
  const error = part("[data-error]");
  expect(error.textContent).toBe("Reason unavailable");
  expect(getComputedStyle(error).color).toBe("rgb(200, 1, 2)");
  expect(error.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    part("small").getBoundingClientRect().bottom,
  );
  await expect
    .element(page.getByRole("combobox", { name: "Reason House", exact: true }))
    .toHaveAccessibleDescription("Choose a reason Reason unavailable");
});

test("leaves an ordinary action a plain button", async () => {
  const row = await mount(
    '<wt-menu-row action label="Print" description="Two copies"></wt-menu-row>',
  );
  const button = row.shadowRoot!.querySelector("button")!;
  expect([...button.attributes].map(({ name }) => name).sort()).toEqual(["class", "type"]);
});
