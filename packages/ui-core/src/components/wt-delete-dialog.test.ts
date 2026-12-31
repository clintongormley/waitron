import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html } from "lit";
import type { DeleteImpact } from "@waitron/shared";
import { cleanup, formMessageOf, host, mount, mountInShadowRoot } from "../test-helpers.js";
import * as ui from "../index.js";
import type { DeleteDialogCopy, WtDeleteDialog } from "../index.js";
import type { WtButton } from "./wt-button.js";
import type { WtFormActions } from "./wt-form-actions.js";
import type { WtModal } from "./wt-modal.js";

afterEach(cleanup);

const SCRIPT_NAME = "<script>window.__deleteDialogRan = true</script>";
const LONG_NAME = "Terrace".repeat(30);

const copy: DeleteDialogCopy = {
  heading: "Delete printer?",
  refusals: "Why it can't be deleted",
  ends: "Work that will end",
  removes: "Settings that will be removed",
  irreversible: "This can't be undone.",
  cancel: "Cancel",
  confirm: "Delete",
  retry: "Try again",
  loading: "Checking what this affects",
  item: (item) => `${item.key} ${item.count}: ${item.targets.map((t) => t.name).join(", ")}`,
  refusal: (refusal) => `${refusal.code}: ${refusal.targets.map((t) => t.name).join(", ")}`,
};

/** A generic fixture for the dialog: no printer rule refuses a delete. */
function refusedImpact(): DeleteImpact {
  return {
    target: { id: "printer-p", name: "Printer P" },
    refusals: [
      {
        code: "reader.payment_in_progress",
        params: {},
        targets: [{ id: "pay-1", name: "Payment 1" }],
      },
    ],
    ends: [
      { key: "print_jobs", count: 3, targets: [] },
      { key: "portable_holder", count: 1, targets: [{ id: "dev-h", name: SCRIPT_NAME }] },
    ],
    removes: [
      { key: "profile_receipt", count: 1, targets: [{ id: "prof-1", name: "Bar profile" }] },
      { key: "station_printers", count: 1, targets: [{ id: "st-1", name: "Grill" }] },
      { key: "device_receipt", count: 1, targets: [{ id: "dev-1", name: LONG_NAME }] },
    ],
  };
}

function readyImpact(): DeleteImpact {
  return { ...refusedImpact(), refusals: [] };
}

async function openDialog(
  props: Partial<Pick<WtDeleteDialog, "impact" | "loading" | "readError" | "actionError">> = {},
  mounter: (html: string) => Promise<HTMLElement> = mount,
): Promise<WtDeleteDialog> {
  const el = (await mounter("<wt-delete-dialog></wt-delete-dialog>")) as WtDeleteDialog;
  el.copy = copy;
  el.impact = props.impact === undefined ? readyImpact() : props.impact;
  el.loading = props.loading ?? false;
  el.readError = props.readError ?? "";
  el.actionError = props.actionError ?? "";
  el.open = true;
  await settle(el);
  return el;
}

async function settle(el: WtDeleteDialog): Promise<void> {
  await el.updateComplete;
  const modal = modalOf(el);
  await modal.updateComplete;
  for (const button of el.shadowRoot!.querySelectorAll<WtButton>("wt-button"))
    await button.updateComplete;
}

function modalOf(el: WtDeleteDialog): WtModal {
  return el.shadowRoot!.querySelector<WtModal>("wt-modal")!;
}

function nativeDialog(el: WtDeleteDialog): HTMLDialogElement {
  return modalOf(el).shadowRoot!.querySelector("dialog")!;
}

function button(el: WtDeleteDialog, name: string): WtButton {
  return el.shadowRoot!.querySelector<WtButton>(`[data-test="delete-${name}"]`)!;
}

function inner(el: WtDeleteDialog, name: string): HTMLButtonElement {
  return button(el, name).shadowRoot!.querySelector<HTMLButtonElement>("button")!;
}

/** At 1280 px these are the row's only buttons, on one line: the first at its left edge, the others
 * together at its right edge. */
async function expectOneLine(el: WtDeleteDialog, ...names: string[]): Promise<void> {
  const viewport = [innerWidth, innerHeight] as const;
  await page.viewport(1280, 800);
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  expect(actions.querySelectorAll("wt-button")).toHaveLength(names.length);
  const row = actions.getBoundingClientRect();
  const boxes = names.map((name) => button(el, name).getBoundingClientRect());
  await page.viewport(...viewport);
  expect(boxes[0]!.left).toBeCloseTo(row.left, 0);
  expect(boxes.at(-1)!.right).toBeCloseTo(row.right, 0);
  expect(boxes[1]!.left).toBeGreaterThan(boxes[0]!.right + 8);
  for (const [at, box] of boxes.entries()) {
    expect(box.top).toBeCloseTo(boxes[0]!.top, 0);
    if (at > 1) expect(box.left).toBeCloseTo(boxes[at - 1]!.right + 8, 0);
  }
}

function deepActiveElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

function record(target: EventTarget, type: string): CustomEvent[] {
  const seen: CustomEvent[] = [];
  target.addEventListener(type, (event) => seen.push(event as CustomEvent));
  return seen;
}

test("exports and registers the shared delete confirmation", () => {
  expect(customElements.get("wt-delete-dialog")).toBeTypeOf("function");
  expect(ui.WtDeleteDialog).toBe(customElements.get("wt-delete-dialog"));
});

test("announces why Delete is disabled until the choice is complete", async () => {
  const el = await openDialog();
  el.confirmDisabled = true;
  el.confirmDescription = "Choose what happens to the hours.";
  await settle(el);
  const action = inner(el, "confirm");
  expect(action.getAttribute("aria-description")).toBe("Choose what happens to the hours.");
  await expect.element(action).toHaveAccessibleDescription("Choose what happens to the hours.");

  el.confirmDisabled = false;
  el.confirmDescription = "";
  await settle(el);
  expect(inner(el, "confirm").hasAttribute("aria-description")).toBe(false);
});

test("can promote the blocked action while keeping initial focus on the safe choice", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  el.closeOnly = true;
  el.copy = { ...copy, cancel: "Keep it", blockedPrimary: "Open these devices" };
  await settle(el);
  expect(button(el, "secondary").variant).toBe("primary");
  await expect.poll(deepActiveElement).toBe(inner(el, "cancel"));
  const actions = record(el, "wt-delete-secondary");
  await userEvent.click(inner(el, "secondary"));
  expect(actions).toHaveLength(1);
  expect(button(el, "confirm")).toBeNull();
});

test("opens no dialog until its copy is set, so it never shows an unnamed one", async () => {
  const el = (await mount("<wt-delete-dialog></wt-delete-dialog>")) as WtDeleteDialog;
  el.impact = readyImpact();
  el.open = true;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  el.copy = copy;
  await settle(el);
  expect(nativeDialog(el).open).toBe(true);
  expect(modalOf(el).heading).toBe(copy.heading);
});

test("lists refusals, then work that ends, then settings removed, then the irreversible sentence", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  expect(nativeDialog(el).open).toBe(true);
  expect(nativeDialog(el).matches(":modal")).toBe(true);
  const root = el.shadowRoot!;
  expect([...root.querySelectorAll("h3")].map((h) => h.textContent!.trim())).toEqual([
    copy.refusals,
    copy.ends,
    copy.removes,
  ]);
  const groups = [...root.querySelectorAll("[data-group]")];
  expect(groups.map((g) => g.getAttribute("data-group"))).toEqual(["refusals", "ends", "removes"]);
  expect(groups.map((g) => [...g.querySelectorAll("li")].map((li) => li.textContent))).toEqual([
    ["reader.payment_in_progress: Payment 1"],
    ["print_jobs 3: ", `portable_holder 1: ${SCRIPT_NAME}`],
    [
      "profile_receipt 1: Bar profile",
      "station_printers 1: Grill",
      `device_receipt 1: ${LONG_NAME}`,
    ],
  ]);
  const irreversible = root.querySelector("[data-irreversible]")!;
  expect(irreversible.textContent!.trim()).toBe(copy.irreversible);
  expect(
    groups.at(-1)!.compareDocumentPosition(irreversible) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(modalOf(el).heading).toBe(copy.heading);
  expect(modalOf(el).size).toBe("compact");
});

test("says each reason once, in the order first given", async () => {
  const refusal = (code: string) => ({ code, params: {}, targets: [] });
  const el = await openDialog({
    impact: {
      ...readyImpact(),
      refusals: ["zone.order", "department.order", "zone.order"].map(refusal),
    },
  });
  expect(
    [...el.shadowRoot!.querySelectorAll('[data-group="refusals"] li')].map((li) => li.textContent),
  ).toEqual(["zone.order: ", "department.order: "]);
});

test("keeps space at both edges of a phone", async () => {
  const viewport = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const el = await openDialog();
    const card = nativeDialog(el).getBoundingClientRect();
    expect(card.left).toBeCloseTo(32);
    expect(innerWidth - card.right).toBeCloseTo(32);
  } finally {
    await page.viewport(...viewport);
  }
});

test("a compact delete confirmation shows its summary and work alongside any refusals", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  const compact = {
    ...copy,
    heading: "Delete Printer P?",
    summary: () => ({ sentence: "It will be removed from Bar profile.", ends: ["3 print jobs"] }),
  };
  el.copy = compact;
  await settle(el);

  const root = el.shadowRoot!;
  expect(root.textContent).toContain("It will be removed from Bar profile.");
  expect([...root.querySelectorAll("[data-group] li")].map((line) => line.textContent)).toEqual([
    "reader.payment_in_progress: Payment 1",
    "3 print jobs",
  ]);
  expect(root.querySelector("[data-target], [data-irreversible]")).toBeNull();
  expect(inner(el, "cancel")).toBe(deepActiveElement());
  expect(inner(el, "confirm").disabled).toBe(true);
});

test("a delete summary can introduce linked refusals and end with the irreversible warning", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  el.copy = {
    ...copy,
    refusal: () => html`Choose another station in <a href="/settings">Settings</a>.`,
    beforeRefusals: () => "Orders still go here.",
    summary: () => ({
      sentence: "First setting.",
      paragraphs: ["Second setting."],
      ends: [],
      irreversible: "This can't be undone.",
    }),
  };
  await settle(el);
  const root = el.shadowRoot!;
  expect(root.querySelector("li a")?.getAttribute("href")).toBe("/settings");
  const body = [...root.querySelectorAll("wt-modal > .summary, [data-group], [data-irreversible]")];
  expect(body.map((el) => el.textContent?.trim().replace(/\s+/g, " "))).toEqual([
    "Orders still go here.",
    "Why it can't be deleted Choose another station in Settings.",
    "First setting.",
    "Second setting.",
    "This can't be undone.",
  ]);
});

test("a link in a summary paragraph takes the primary text colour", async () => {
  const el = await openDialog();
  el.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
  el.copy = {
    ...copy,
    summary: () => ({
      sentence: "First setting.",
      paragraphs: [html`Read the <a href="/guide">guide</a>.`],
      ends: [],
      irreversible: "This cannot be undone.",
    }),
  };
  await settle(el);
  const link = el.shadowRoot!.querySelector("p.summary a")!;
  expect(link.getAttribute("href")).toBe("/guide");
  expect(getComputedStyle(link).color).toBe("rgb(4, 5, 6)");
});

test("shows guidance before either choice and retains the safe initial focus", async () => {
  const el = await openDialog({ loading: true });
  el.copy = {
    ...copy,
    alternative: () => ({
      warning: "There is still cash in this drawer.",
      heading: "Close first",
      guidance: "Assign the drawer to a till.",
      link: { label: "Open Devices", href: "/devices" },
      cancel: "Stop",
      confirm: "Delete anyway",
    }),
  };
  await settle(el);
  expect(inner(el, "confirm").disabled).toBe(true);
  expect(deepActiveElement()).toBe(inner(el, "cancel"));
  el.loading = false;
  await settle(el);

  const guide = el.shadowRoot!.querySelector("[data-test=delete-guidance]")!;
  expect(guide.textContent).toContain("Close first");
  expect(guide.textContent).toContain("Assign the drawer to a till.");
  expect(guide.querySelector("a")?.getAttribute("href")).toBe("/devices");
  expect(button(el, "cancel").textContent?.trim()).toBe("Stop");
  expect(button(el, "confirm").textContent?.trim()).toBe("Delete anyway");
});

test("renders names as text, never as markup, and wraps a long one inside the dialog", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  const root = el.shadowRoot!;
  expect(root.querySelector("script")).toBeNull();
  expect((window as { __deleteDialogRan?: boolean }).__deleteDialogRan).toBeUndefined();
  const long = [...root.querySelectorAll("li")].find((li) => li.textContent!.includes(LONG_NAME))!;
  expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth);
  expect(long.getBoundingClientRect().right).toBeLessThanOrEqual(
    nativeDialog(el).getBoundingClientRect().right,
  );
});

test("names the record it deletes, so two empty impacts read differently", async () => {
  const empty = (name: string): DeleteImpact => ({
    target: { id: "printer-p", name },
    refusals: [],
    ends: [],
    removes: [],
  });
  const el = await openDialog({ impact: empty("Bar printer") });
  const bar = modalOf(el).innerText;
  el.impact = empty("Kitchen printer");
  await settle(el);
  const kitchen = modalOf(el).innerText;

  expect(bar).toContain("Bar printer");
  expect(bar).not.toContain("Kitchen printer");
  expect(kitchen).toContain("Kitchen printer");
  expect(kitchen).not.toContain("Bar printer");
  const name = el.shadowRoot!.querySelector("[data-target]")!;
  expect(
    name.compareDocumentPosition(el.shadowRoot!.querySelector("[data-irreversible]")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("draws the record's name as text, never as markup, wrapped inside the dialog", async () => {
  const el = await openDialog({
    impact: { ...readyImpact(), target: { id: "p", name: SCRIPT_NAME } },
  });
  const name = el.shadowRoot!.querySelector("[data-target]")!;
  expect(name.textContent).toBe(SCRIPT_NAME);
  expect(el.shadowRoot!.querySelector("script")).toBeNull();
  expect((window as { __deleteDialogRan?: boolean }).__deleteDialogRan).toBeUndefined();

  el.impact = { ...readyImpact(), target: { id: "p", name: LONG_NAME } };
  await settle(el);
  expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
  expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
    nativeDialog(el).getBoundingClientRect().right,
  );
});

test("names nothing while the impact is still unread", async () => {
  const el = await openDialog({ impact: null, loading: true });
  expect(el.shadowRoot!.querySelector("[data-target]")).toBeNull();
  expect(inner(el, "confirm").disabled).toBe(true);
  el.impact = readyImpact();
  await settle(el);
  expect(el.shadowRoot!.querySelector("[data-target]")!.textContent).toBe("Printer P");
});

test("draws no heading for an empty group, and an empty impact still says it can't be undone", async () => {
  const el = await openDialog({
    impact: { ...readyImpact(), ends: [], refusals: [] },
  });
  expect([...el.shadowRoot!.querySelectorAll("h3")].map((h) => h.textContent!.trim())).toEqual([
    copy.removes,
  ]);
  el.impact = {
    target: { id: "printer-p", name: "Printer P" },
    refusals: [],
    ends: [],
    removes: [],
  };
  await settle(el);
  expect(el.shadowRoot!.querySelectorAll("h3, ul, [data-group]")).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("[data-irreversible]")!.textContent!.trim()).toBe(
    copy.irreversible,
  );
  expect(button(el, "confirm").variant).toBe("danger");
  expect(inner(el, "confirm").disabled).toBe(false);
});

test("a refusal keeps Delete quiet and disabled until a refreshed impact has none", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  const seen: unknown[] = [];
  el.addEventListener("wt-delete-confirm", (event) =>
    seen.push((event as CustomEvent<{ id: string }>).detail),
  );
  const confirm = el.shadowRoot!.querySelector<WtButton>('[data-test="delete-confirm"]')!;
  expect(confirm.variant).toBe("secondary");
  expect(confirm.shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  confirm.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(seen).toEqual([]);
  el.impact = { ...el.impact!, refusals: [] };
  await el.updateComplete;
  await confirm.updateComplete;
  expect(confirm.variant).toBe("danger");
  confirm.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
  expect(seen).toEqual([{ id: "printer-p" }]);
});

test("a ready impact's Delete sends one composed event and stops the click that caused it", async () => {
  const el = await openDialog({}, mountInShadowRoot);
  const confirms = record(document, "wt-delete-confirm");
  const clicks = vi.fn();
  document.addEventListener("click", clicks);
  try {
    await userEvent.click(inner(el, "confirm"));
  } finally {
    document.removeEventListener("click", clicks);
  }
  expect(confirms).toHaveLength(1);
  expect(confirms[0]!.detail).toEqual({ id: "printer-p" });
  expect(confirms[0]!.bubbles).toBe(true);
  expect(confirms[0]!.composed).toBe(true);
  expect(clicks).not.toHaveBeenCalled();
});

test("the optional secondary action emits once across the shadow boundary and leaves deletion to the screen", async () => {
  const el = await openDialog({ impact: refusedImpact() }, mountInShadowRoot);
  el.copy = { ...copy, secondary: "Show products", irreversible: "" };
  await settle(el);
  const actions = record(document, "wt-delete-secondary");
  const confirms = record(el, "wt-delete-confirm");
  const clicks = vi.fn();
  document.addEventListener("click", clicks);
  try {
    expect(button(el, "secondary")?.textContent?.trim()).toBe("Show products");
    await userEvent.click(inner(el, "secondary"));
  } finally {
    document.removeEventListener("click", clicks);
  }
  expect(actions.map((event) => event.detail)).toEqual([{}]);
  expect(actions[0]!.bubbles && actions[0]!.composed).toBe(true);
  expect(clicks).not.toHaveBeenCalled();
  expect(confirms).toEqual([]);
  expect(inner(el, "confirm").disabled).toBe(true);
  expect(el.open).toBe(true);
});

test("a blocked delete can offer an action alongside Close", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  el.copy = { ...copy, cancel: "Close", blockedPrimary: "Add a replacement" };
  el.closeOnly = true;
  await settle(el);

  const actions = record(el, "wt-delete-secondary");
  expect(button(el, "confirm")).toBeNull();
  await expectOneLine(el, "cancel", "secondary");
  expect(button(el, "secondary")?.textContent?.trim()).toBe("Add a replacement");
  await userEvent.click(inner(el, "secondary"));
  expect(actions).toHaveLength(1);
  expect(nativeDialog(el).open).toBe(true);
});

test("the failed preview offers its own Retry and keeps the secondary action", async () => {
  const el = await openDialog({ impact: refusedImpact(), readError: "Could not load." });
  el.copy = { ...copy, secondary: "Show products" };
  await settle(el);
  const secondary = () =>
    el.shadowRoot!.querySelectorAll('wt-form-actions [data-test="delete-secondary"]');
  expect(el.shadowRoot!.querySelector(".first-read-notice [data-first-read-retry]")).not.toBeNull();
  expect([...secondary()].map((button) => button.textContent!.trim())).toEqual(["Show products"]);
  await expectOneLine(el, "cancel", "secondary", "confirm");
  el.readError = "";
  await settle(el);
  expect([...secondary()].map((button) => button.textContent!.trim())).toEqual(["Show products"]);
  await expectOneLine(el, "cancel", "secondary", "confirm");
});

test("an empty irreversible message leaves no paragraph in the dialog", async () => {
  const el = await openDialog();
  el.copy = { ...copy, irreversible: "" };
  await settle(el);
  expect(el.shadowRoot!.querySelector("[data-irreversible]")).toBeNull();
});

test("while the impact loads, its status shows and Delete stays quiet and disabled", async () => {
  const el = await openDialog({ impact: null, loading: true });
  const status = el.shadowRoot!.querySelector('[role="status"]')!;
  expect(status.textContent!.trim()).toBe(copy.loading);
  expect(button(el, "confirm").variant).toBe("secondary");
  expect(inner(el, "confirm").disabled).toBe(true);
  expect(el.shadowRoot!.querySelector("[data-irreversible]")).toBeNull();
  const seen = record(el, "wt-delete-confirm");
  button(el, "confirm").dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(seen).toEqual([]);

  el.impact = readyImpact();
  await settle(el);
  expect(inner(el, "confirm").disabled, "an impact still refreshing").toBe(true);
  el.loading = false;
  await settle(el);
  expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent!.trim()).toBe("");
  expect(el.shadowRoot!.querySelector('[role="status"] wt-spinner')).toBeNull();
  expect(inner(el, "confirm").disabled).toBe(false);
});

test("the loading line is spoken by changing the text of a status line already in the page", async () => {
  const el = await openDialog({ impact: readyImpact() });
  const before = el.shadowRoot!.querySelector<HTMLElement>('[role="status"]');
  expect(before).not.toBeNull();
  expect(before!.getBoundingClientRect().height).toBe(0);
  expect(getComputedStyle(before!).marginBottom).toBe("0px");
  el.loading = true;
  await settle(el);
  expect(el.shadowRoot!.querySelector('[role="status"]')).toBe(before);
  expect(before!.textContent!.trim()).toBe(copy.loading);
  expect(before!.getBoundingClientRect().height).toBeGreaterThan(0);
});

test("a failed read shows its message above the buttons, keeps Delete off and offers Retry", async () => {
  const el = await openDialog({ impact: null, readError: "Could not load what this affects." });
  const actions = el.shadowRoot!.querySelector<WtFormActions>("wt-form-actions")!;
  const notice = el.shadowRoot!.querySelector(".first-read-notice");
  expect(notice?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    "Could not load what this affects.",
  );
  expect(await formMessageOf(actions)).toBeNull();
  expect(button(el, "confirm").variant).toBe("secondary");
  expect(inner(el, "confirm").disabled).toBe(true);
  expect(inner(el, "cancel").disabled).toBe(false);
  const retry = notice!.querySelector<WtButton>("[data-first-read-retry]")!;
  const retryButton = retry.shadowRoot!.querySelector("button")!;
  expect(retryButton.disabled).toBe(false);

  const retries = record(el, "wt-delete-retry");
  const confirms = record(el, "wt-delete-confirm");
  await userEvent.click(retryButton);
  expect(retries).toHaveLength(1);
  expect(retries[0]!.detail).toEqual({});
  expect(retries[0]!.bubbles && retries[0]!.composed).toBe(true);
  expect(confirms).toEqual([]);

  el.loading = true;
  await settle(el);
  expect(retryButton.getAttribute("aria-disabled"), "Retry while the read is under way").toBe(
    "true",
  );
  retry.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(retries).toHaveLength(1);
  el.loading = false;
  await settle(el);
  expect(retryButton.disabled, "Retry after a second failure").toBe(false);
});

test("a stale impact beside a failed refresh still keeps Delete off", async () => {
  const el = await openDialog({ readError: "Could not load what this affects." });
  expect(button(el, "confirm").variant).toBe("secondary");
  expect(inner(el, "confirm").disabled).toBe(true);
});

test("an unreachable preview shows the connection panel with the supplied wording", async () => {
  const el = await openDialog({ impact: null, readError: "Can't reach the box." });
  el.setAttribute("read-unreachable", "");
  await settle(el);

  const notice = el.shadowRoot!.querySelector('[data-stage="unreachable"]');
  expect(notice?.querySelector('[role="alert"]')?.textContent?.trim()).toBe("Can't reach the box.");
  expect(notice?.querySelector("[data-first-read-retry]")).not.toBeNull();
});

test("an action error given as a template keeps its link in the footer", async () => {
  const el = await openDialog({
    readError: "Could not load what this affects.",
    actionError: html`Refused at <a href="https://box.example">https://box.example</a>.`,
  });
  const actions = el.shadowRoot!.querySelector<WtFormActions>("wt-form-actions")!;
  const message = (await formMessageOf(actions))!;
  expect(message.textContent!.replace(/\s+/g, " ").trim()).toBe("Refused at https://box.example.");
  expect(message.querySelector("a")?.getAttribute("href")).toBe("https://box.example");
});

test("an action error alone leaves Delete usable, and clearing the read error keeps it", async () => {
  const el = await openDialog({
    readError: "Could not load what this affects.",
    actionError: "The printer could not be deleted.",
  });
  const actions = el.shadowRoot!.querySelector<WtFormActions>("wt-form-actions")!;
  expect((await formMessageOf(actions))?.textContent).toBe("The printer could not be deleted.");
  expect(el.shadowRoot!.querySelector(".first-read-notice")?.textContent).toContain(
    "Could not load what this affects.",
  );
  el.readError = "";
  await settle(el);
  expect((await formMessageOf(actions))?.textContent).toBe("The printer could not be deleted.");
  expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
  expect(button(el, "confirm").variant).toBe("danger");
  expect(inner(el, "confirm").disabled).toBe(false);
  const seen = record(el, "wt-delete-confirm");
  await userEvent.click(inner(el, "confirm"));
  expect(seen.map((event) => event.detail)).toEqual([{ id: "printer-p" }]);
});

test("a delete in flight keeps Delete red and busy, sends nothing more and cannot be closed", async () => {
  const el = await openDialog();
  el.copy = { ...copy, secondary: "Show products" };
  await settle(el);
  const confirms = record(el, "wt-delete-confirm");
  const secondaryActions = record(el, "wt-delete-secondary");
  const closes = record(el, "wt-close");
  el.addEventListener("wt-delete-confirm", () => (el.submitting = true));
  await userEvent.dblClick(inner(el, "confirm"));
  await settle(el);
  expect(confirms).toHaveLength(1);
  expect(button(el, "confirm").variant).toBe("danger");
  expect(button(el, "confirm").loading).toBe(true);
  expect(inner(el, "confirm").getAttribute("aria-busy")).toBe("true");
  expect(inner(el, "confirm").disabled).toBe(true);
  button(el, "confirm").dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(confirms).toHaveLength(1);

  expect.soft(inner(el, "secondary").disabled).toBe(true);
  button(el, "secondary").dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  expect(secondaryActions).toEqual([]);

  expect(inner(el, "cancel").disabled).toBe(true);
  button(el, "cancel").dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  await userEvent.keyboard("{Escape}");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(nativeDialog(el).open).toBe(true);
  expect(el.open).toBe(true);
  expect(closes).toEqual([]);

  el.submitting = false;
  await settle(el);
  expect(inner(el, "cancel").disabled).toBe(false);
});

test("a secondary request keeps the dialog open and shows busy only on the chosen action", async () => {
  const el = await openDialog();
  el.copy = { ...copy, secondary: "Disable" };
  const actions = record(el, "wt-delete-secondary");
  const confirms = record(el, "wt-delete-confirm");
  el.addEventListener("wt-delete-secondary", () => (el.submittingSecondary = true));
  await settle(el);
  await userEvent.click(inner(el, "secondary"));
  await settle(el);
  expect(inner(el, "secondary").getAttribute("aria-busy")).toBe("true");
  expect(inner(el, "secondary").disabled).toBe(true);
  expect(inner(el, "confirm").getAttribute("aria-busy")).toBeNull();
  expect(inner(el, "confirm").disabled).toBe(true);
  expect(inner(el, "cancel").disabled).toBe(true);
  button(el, "secondary").dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  button(el, "confirm").dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  await userEvent.keyboard("{Escape}");
  await userEvent.keyboard("{Escape}");
  expect(nativeDialog(el).open).toBe(true);
  expect(actions).toHaveLength(1);
  expect(confirms).toEqual([]);
  el.submittingSecondary = false;
  await settle(el);
  expect(inner(el, "cancel").disabled).toBe(false);
});

test("new copy while open leaves focus where the keyboard put it", async () => {
  const el = await openDialog();
  await expect.poll(deepActiveElement).toBe(inner(el, "cancel"));
  await userEvent.keyboard("{Tab}");
  await expect.poll(deepActiveElement).toBe(inner(el, "confirm"));
  el.copy = { ...copy, heading: "Delete this printer?" };
  await settle(el);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(deepActiveElement()).toBe(inner(el, "confirm"));
});

test("opens with Cancel focused, and Escape closes it with one composed wt-close", async () => {
  const el = await openDialog({}, mountInShadowRoot);
  await expect.poll(deepActiveElement).toBe(inner(el, "cancel"));
  const closes = record(document, "wt-close");
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(closes).toHaveLength(1));
  expect(closes[0]!.detail).toEqual({});
  expect(closes[0]!.bubbles && closes[0]!.composed).toBe(true);
  expect(el.open).toBe(false);
  expect(nativeDialog(el).open).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(closes).toHaveLength(1);
});

test("Cancel closes it with one wt-close and stops its click", async () => {
  const el = await openDialog({}, mountInShadowRoot);
  const closes = record(document, "wt-close");
  const clicks = vi.fn();
  document.addEventListener("click", clicks);
  try {
    await userEvent.click(inner(el, "cancel"));
  } finally {
    document.removeEventListener("click", clicks);
  }
  await vi.waitFor(() => expect(nativeDialog(el).open).toBe(false));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(closes).toHaveLength(1);
  expect(closes[0]!.detail).toEqual({});
  expect(el.open).toBe(false);
  expect(clicks).not.toHaveBeenCalled();
});

test("shows the screen's choices inside the modal", async () => {
  const el = await openDialog();
  const choice = document.createElement("button");
  choice.textContent = "Keep the products";
  el.append(choice);

  await expect.poll(() => choice.checkVisibility()).toBe(true);
  choice.focus();
  expect(deepActiveElement()).toBe(choice);
});

test("keeps Delete quiet and disabled until the screen allows it", async () => {
  const el = await openDialog();
  const confirms = record(el, "wt-delete-confirm");
  el.setAttribute("confirm-disabled", "");
  await settle(el);

  expect(inner(el, "confirm").disabled).toBe(true);
  expect(button(el, "confirm").variant).toBe("secondary");
  button(el, "confirm").click();
  expect(confirms).toHaveLength(0);

  el.removeAttribute("confirm-disabled");
  await settle(el);
  await userEvent.click(inner(el, "confirm"));
  expect(confirms.map((event) => event.detail)).toEqual([{ id: "printer-p" }]);
});

test("Cancel and Escape honor the screen's close guard", async () => {
  const el = await openDialog();
  const beforeClose = vi.fn().mockResolvedValue(false).mockResolvedValueOnce(false);
  Object.assign(el, { beforeClose });
  await settle(el);
  const closed = record(el, "wt-close");

  await userEvent.click(inner(el, "cancel"));
  expect(beforeClose).toHaveBeenLastCalledWith("cancel");
  expect(nativeDialog(el).open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(beforeClose).toHaveBeenLastCalledWith("escape"));
  expect(nativeDialog(el).open).toBe(true);

  beforeClose.mockResolvedValue(true);
  await userEvent.click(inner(el, "cancel"));
  await vi.waitFor(() => expect(closed).toHaveLength(1));
  expect(nativeDialog(el).open).toBe(false);
});

test("blocks both ways to dismiss while the screen holds the dialog open", async () => {
  const el = await openDialog();
  el.dismissible = false;
  await settle(el);
  const closed = record(el, "wt-close");

  expect(inner(el, "cancel").disabled).toBe(true);
  button(el, "cancel").click();
  const escape = new Event("cancel", { cancelable: true });
  nativeDialog(el).dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(el.open).toBe(true);
  expect(closed).toHaveLength(0);
});

test("a close the parent makes itself sends no wt-close", async () => {
  const el = await openDialog();
  const closes = record(el, "wt-close");
  el.open = false;
  await settle(el);
  await vi.waitFor(() => expect(nativeDialog(el).open).toBe(false));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(closes).toEqual([]);
});

/** A row of two buttons before the dialog, the first focused at opening, and an opener after it. */
async function openFromRow() {
  const el = (await mount("<wt-delete-dialog></wt-delete-dialog>")) as WtDeleteDialog;
  const row = document.createElement("div");
  row.innerHTML = "<button>Target</button><button>Nearby</button>";
  host.prepend(row);
  const opener = document.createElement("button");
  host.append(opener);
  const [target, nearby] = row.querySelectorAll("button");
  target!.focus();
  el.copy = copy;
  el.impact = readyImpact();
  el.opener = opener;
  el.open = true;
  await settle(el);
  return { el, target: target!, nearby: nearby!, opener };
}

/** Focus is handed back on the native close report, which arrives after the dialog has shut. */
async function escapeAndWaitForClose(el: WtDeleteDialog): Promise<void> {
  const closed = new Promise((resolve) => el.addEventListener("wt-close", resolve, { once: true }));
  await userEvent.keyboard("{Escape}");
  await closed;
}

test("Escape hands focus back to what had it at opening", async () => {
  const { el, target } = await openFromRow();
  await escapeAndWaitForClose(el);
  expect(deepActiveElement()).toBe(target);
});

test("focus goes to the opener when what had it at opening has gone", async () => {
  const { el, target, opener } = await openFromRow();
  expect(modalOf(el).opener).toBe(opener);
  target.remove();
  await escapeAndWaitForClose(el);
  expect(deepActiveElement()).toBe(opener);
});

test("focus goes beside what had it at opening when the opener has gone too", async () => {
  const { el, target, nearby, opener } = await openFromRow();
  target.remove();
  opener.remove();
  await escapeAndWaitForClose(el);
  expect(deepActiveElement()).toBe(nearby);
});

test("paints its groups, status and refusals from tokens", async () => {
  const el = await openDialog({ impact: refusedImpact(), loading: true });
  el.style.setProperty("--wt-space-3", "13px");
  el.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
  el.style.setProperty("--wt-letter-spacing-caps", "2px");
  const root = el.shadowRoot!;
  expect(getComputedStyle(root.querySelector('[data-group="ends"]')!).marginBottom).toBe("13px");
  expect(getComputedStyle(root.querySelector('[role="status"]')!).color).toBe("rgb(1, 2, 3)");
  const refusal = getComputedStyle(root.querySelector('[data-group="refusals"] h3')!);
  const standard = getComputedStyle(root.querySelector('[data-group="ends"] h3')!);
  expect(refusal.color).toBe(standard.color);
  expect(refusal.fontSize).toBe(standard.fontSize);
  expect(refusal.textTransform).toBe("none");
  expect(refusal.fontWeight).toBe(standard.fontWeight);
});

test("leaves the second spacing step between a group's heading and its list", async () => {
  const el = await openDialog();
  el.style.setProperty("--wt-space-1", "3px");
  el.style.setProperty("--wt-space-2", "11px");
  await settle(el);
  const heading = el.shadowRoot!.querySelector('[data-group="ends"] h3')!;
  expect(getComputedStyle(heading).marginBottom).toBe("11px");
});

test("places media beside a wrapping target name without leaving a gap when empty", async () => {
  const impact = { ...readyImpact(), target: { id: "photo", name: LONG_NAME } };
  const el = await openDialog({ impact });
  const photoCopy = { ...copy, targetDetail: "Not used anywhere" };
  el.copy = photoCopy;
  el.style.setProperty("--wt-space-3", "19px");
  await settle(el);
  const name = el.shadowRoot!.querySelector("[data-target]")!;
  const leadingEdge = name.getBoundingClientRect().left;
  const thumbnail = document.createElement("img");
  thumbnail.slot = "media";
  thumbnail.alt = "";
  thumbnail.width = thumbnail.height = 72;
  el.append(thumbnail);
  await settle(el);

  const media = el.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="media"]');
  expect(media?.assignedElements()).toEqual([thumbnail]);
  const detail = el.shadowRoot!.querySelector("[data-target-detail]")!;
  expect(detail.textContent).toBe("Not used anywhere");
  expect(thumbnail.getBoundingClientRect().left).toBe(leadingEdge);
  expect(name.getBoundingClientRect().left - thumbnail.getBoundingClientRect().right).toBe(19);
  expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
  expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
    nativeDialog(el).getBoundingClientRect().right,
  );
  expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    name.getBoundingClientRect().bottom,
  );
  thumbnail.remove();
  await settle(el);
  expect(name.getBoundingClientRect().left).toBe(leadingEdge);
});

test.each([false, true])(
  "moves focus to Close after finding a use (submitting: %s)",
  async (submitting) => {
    const el = await openDialog();
    const link = document.createElement("a");
    link.slot = "blocked-detail";
    link.href = "/products";
    link.textContent = "Open products";
    el.append(link);
    expect(link.getClientRects()).toHaveLength(0);
    inner(el, "confirm").focus();
    expect(deepActiveElement()).toBe(inner(el, "confirm"));
    if (submitting) {
      el.submitting = true;
      await settle(el);
      expect(inner(el, "confirm").disabled).toBe(true);
    }

    const inUseCopy = { ...copy, heading: "Photo in use", cancel: "Close", secondary: "Other" };
    const guidance = { warning: "", heading: "", guidance: "", confirm: "", cancel: "Stop" };
    Object.assign(el, { closeOnly: true, copy: { ...inUseCopy, alternative: () => guidance } });
    el.impact = refusedImpact();
    await settle(el);
    if (submitting) {
      expect(inner(el, "cancel").disabled).toBe(true);
      el.submitting = false;
      await settle(el);
    }
    expect(button(el, "confirm")).toBeNull();
    expect(button(el, "secondary")).toBeNull();
    expect(modalOf(el).heading).toBe("Photo in use");
    expect(link.getClientRects()).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-group], [data-irreversible]")).toBeNull();
    expect(button(el, "cancel").getBoundingClientRect().right).toBeCloseTo(
      el.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect().right,
      0,
    );
    expect(button(el, "cancel").textContent?.trim()).toBe("Close");
    await vi.waitFor(() => expect(deepActiveElement()).toBe(inner(el, "cancel")));

    link.focus();
    el.readError = "Could not load the impact.";
    el.actionError = "The photo could not be deleted.";
    await settle(el);
    expect(deepActiveElement()).toBe(link);
    expect(button(el, "refused-retry")).toBeNull();
    const actions = el.shadowRoot!.querySelector<WtFormActions>("wt-form-actions")!;
    expect(await formMessageOf(actions)).toBeNull();
    const closed = record(el, "wt-close");
    await userEvent.click(inner(el, "cancel"));
    expect(closed).toHaveLength(1);
    expect(el.open).toBe(false);
  },
);

function expectPlainNoteThenBoldIrreversible(el: WtDeleteDialog, note: string, last: string) {
  const root = el.shadowRoot!;
  const noteLine = root.querySelector<HTMLElement>("[data-note]")!;
  const irreversible = root.querySelector<HTMLElement>("[data-irreversible]")!;
  expect(noteLine.textContent!.trim()).toBe(note);
  expect(irreversible.textContent!.trim()).toBe(last);
  expect(noteLine.compareDocumentPosition(irreversible) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(Number(getComputedStyle(irreversible).fontWeight)).toBeGreaterThanOrEqual(600);
  expect(Number(getComputedStyle(noteLine).fontWeight)).toBe(400);
  expect(parseFloat(getComputedStyle(noteLine).marginBottom)).toBeGreaterThan(0);
}

test("draws the irreversible sentence bold and a plain note before it", async () => {
  const el = await openDialog();
  el.copy = { ...copy, note: "Its payment history is kept." };
  await settle(el);
  expectPlainNoteThenBoldIrreversible(el, "Its payment history is kept.", copy.irreversible!);
});

test("a summary copy draws its plain note before its bold irreversible sentence", async () => {
  const el = await openDialog();
  el.copy = {
    ...copy,
    summary: () => ({
      sentence: "First setting.",
      ends: [],
      note: "Removed when you save.",
      irreversible: "This can't be undone.",
    }),
  };
  await settle(el);
  expectPlainNoteThenBoldIrreversible(el, "Removed when you save.", "This can't be undone.");
});

test.each([undefined, ""])("a note of %j draws no note paragraph", async (note) => {
  const el = await openDialog();
  el.copy = { ...copy, note };
  await settle(el);
  expect(el.shadowRoot!.querySelector("[data-note]")).toBeNull();
  el.copy = { ...copy, summary: () => ({ sentence: "First.", ends: [], note }) };
  await settle(el);
  expect(el.shadowRoot!.querySelector("[data-note]")).toBeNull();
});

test("a named delete question omits the separate name and keeps the irreversible sentence", async () => {
  const el = await openDialog();
  el.copy = { ...copy, heading: "Delete Printer P?", nameInHeading: true };
  await settle(el);
  const root = el.shadowRoot!;
  expect(modalOf(el).heading).toBe("Delete Printer P?");
  expect(root.querySelector("[data-target], .target")).toBeNull();
  expect(
    [...root.querySelectorAll("[data-group]")].map((g) => g.getAttribute("data-group")),
  ).toEqual(["ends", "removes"]);
  expect(root.querySelector("[data-irreversible]")?.textContent?.trim()).toBe(copy.irreversible);
});

const refusedCopy: DeleteDialogCopy = {
  ...copy,
  refused: (impact) =>
    impact.refusals.some((each) => each.code === "reader.payment_in_progress")
      ? {
          heading: `${impact.target.name} is taking a payment`,
          lines: ["It's in the middle of a payment.", "It can't be deleted yet."],
        }
      : undefined,
};

test("a refused copy shows its own heading and lines, with Cancel and a primary Try again", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  el.copy = refusedCopy;
  await settle(el);
  const root = el.shadowRoot!;
  expect(modalOf(el).heading).toBe("Printer P is taking a payment");
  expect(
    [...root.querySelectorAll("[data-refused-line]")].map((p) => p.textContent!.trim()),
  ).toEqual(["It's in the middle of a payment.", "It can't be deleted yet."]);
  expect(root.querySelector("[data-group], [data-target], [data-irreversible]")).toBeNull();
  expect(button(el, "confirm")).toBeNull();
  await expectOneLine(el, "cancel", "refused-retry");
  expect(button(el, "refused-retry").variant).toBe("primary");
  expect(button(el, "refused-retry").textContent!.trim()).toBe("Try again");
  expect(inner(el, "refused-retry").disabled).toBe(false);

  const retries: CustomEvent[] = [];
  const listener = (event: Event) => retries.push(event as CustomEvent);
  document.addEventListener("wt-delete-retry", listener);
  const clicks = record(el, "click");
  try {
    await userEvent.click(inner(el, "refused-retry"));
  } finally {
    document.removeEventListener("wt-delete-retry", listener);
  }
  expect(retries).toHaveLength(1);
  expect(retries[0]!.detail).toEqual({});
  expect(retries[0]!.bubbles && retries[0]!.composed).toBe(true);
  expect(clicks).toEqual([]);

  el.impact = readyImpact();
  await settle(el);
  expect(modalOf(el).heading).toBe(copy.heading);
  expect(root.querySelector("[data-refused-line]")).toBeNull();
  expect(button(el, "confirm").variant).toBe("danger");
  expect(inner(el, "confirm").disabled).toBe(false);
});

test("a refused copy that does not answer keeps the refusal list and a disabled Delete", async () => {
  const el = await openDialog({
    impact: {
      ...refusedImpact(),
      refusals: [{ code: "printer.in_use", params: {}, targets: [] }],
    },
  });
  el.copy = refusedCopy;
  await settle(el);
  const root = el.shadowRoot!;
  expect(modalOf(el).heading).toBe(copy.heading);
  expect(root.querySelector("[data-refused-line]")).toBeNull();
  expect(root.querySelector('[data-group="refusals"] li')!.textContent).toBe("printer.in_use: ");
  expect(button(el, "confirm").variant).toBe("secondary");
  expect(inner(el, "confirm").disabled).toBe(true);
  expect(button(el, "refused-retry")).toBeNull();
});

test("focus on Try again moves to Cancel, not Delete, when the impact stops being refused", async () => {
  const el = await openDialog({ impact: refusedImpact() });
  el.copy = refusedCopy;
  await settle(el);
  inner(el, "refused-retry").focus();
  expect(deepActiveElement()).toBe(inner(el, "refused-retry"));

  el.impact = readyImpact();
  await settle(el);
  expect(button(el, "refused-retry")).toBeNull();
  expect(inner(el, "confirm").disabled).toBe(false);
  await vi.waitFor(() => expect(deepActiveElement()).toBe(inner(el, "cancel")));
});

test("focus on Delete moves to Cancel when the impact becomes refused", async () => {
  const el = await openDialog({ impact: readyImpact() });
  el.copy = refusedCopy;
  await settle(el);
  inner(el, "confirm").focus();
  expect(deepActiveElement()).toBe(inner(el, "confirm"));

  el.impact = refusedImpact();
  await settle(el);
  expect(button(el, "confirm")).toBeNull();
  await vi.waitFor(() => expect(deepActiveElement()).toBe(inner(el, "cancel")));
});

test("focus on Delete moves to Cancel when a refusal arrives as the request ends", async () => {
  const el = await openDialog({ impact: readyImpact() });
  inner(el, "confirm").focus();
  expect(deepActiveElement()).toBe(inner(el, "confirm"));
  el.submitting = true;
  await settle(el);

  el.impact = refusedImpact();
  el.submitting = false;
  await settle(el);
  expect(inner(el, "confirm").disabled).toBe(true);
  await vi.waitFor(() => expect(deepActiveElement()).toBe(inner(el, "cancel")));
});

test("a failed request that leaves Delete ready does not move focus to Cancel", async () => {
  const el = await openDialog({ impact: readyImpact() });
  inner(el, "confirm").focus();
  el.submitting = true;
  await settle(el);

  el.actionError = "The printer could not be deleted.";
  el.submitting = false;
  await settle(el);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(inner(el, "confirm").disabled).toBe(false);
  expect(deepActiveElement()).toBe(inner(el, "confirm"));
});
