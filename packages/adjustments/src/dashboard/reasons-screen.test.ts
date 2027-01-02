import { html } from "lit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  LiveData,
  codeMessage,
  currentLocale,
  setLocale,
  type QueryController,
} from "@waitron/dashboard-kit";
import type { DeleteImpact, DeleteImpactRefusal } from "@waitron/shared";
import { applyTokens, setContentLanguages } from "@waitron/ui";
import {
  chooseOption,
  formMessageOf,
  rowBlankSpot,
  typedTextBox,
} from "@waitron/ui/src/test-helpers.js";
import type { AdjustmentReason, AdjustmentsApi } from "./client.js";
import type { AdjustmentReasonsScreen } from "./reasons-screen.js";
import "./reasons-screen.js";
import { ADJUSTMENTS_STRINGS, actionChoice, kindName, t, tf, type StringKey } from "./strings.js";

const ES = ADJUSTMENTS_STRINGS.es;

const initialUrl = location.href;
const hosts: HTMLElement[] = [];
let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  sessionStorage.clear();
  localStorage.clear();
  setLocale("en");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
});
afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  setLocale(previousLocale);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  for (const host of hosts.splice(0)) host.remove();
  history.replaceState(null, "", initialUrl);
});

const entryError: AdjustmentReason = {
  id: "e",
  name: "Entry error",
  names: { en: "Keyed by mistake", es: "Keyed by mistake (es)" },
  kind: "void",
  actions: ["cancel"],
  maxPercentBp: null,
  maxAmount: null,
  noteRequired: false,
  position: 0,
};
const complaint: AdjustmentReason = {
  id: "c",
  name: "Complaint",
  names: { en: "Guest complaint", es: "Guest complaint (es)" },
  kind: "comp",
  actions: ["comp", "discount_percent"],
  maxPercentBp: null,
  maxAmount: "30.00",
  noteRequired: true,
  position: 1,
};
const employee: AdjustmentReason = {
  id: "d",
  name: "Employee discount",
  names: {},
  kind: "comp",
  actions: ["discount_percent"],
  maxPercentBp: 3000,
  maxAmount: "20.00",
  noteRequired: false,
  position: 2,
};
const retired: AdjustmentReason = {
  id: "o",
  name: "Old promotion",
  names: {},
  kind: "comp",
  actions: ["discount_amount"],
  maxPercentBp: null,
  maxAmount: "5.00",
  noteRequired: false,
  position: 3,
};
const reasons = [entryError, complaint, employee, retired];

function impactOf(reason: AdjustmentReason, refusals: DeleteImpactRefusal[] = []): DeleteImpact {
  return { target: { id: reason.id, name: reason.name }, refusals, ends: [], removes: [] };
}

/** Reads the impact through the screen's own controller, as the real client does. */
function watchImpact(read: (reasonId: string) => Promise<DeleteImpact>) {
  return vi.fn(
    (queries: QueryController, reasonId: string, apply: (impact: DeleteImpact) => void) =>
      queries.watch(
        "delete-impact",
        {
          key: `impact:${reasonId}`,
          dependencies: [{ type: "adjustment_reasons" }],
          read: () => read(reasonId),
        },
        apply,
      ),
  );
}

type FakeApi = {
  [K in keyof AdjustmentsApi]: AdjustmentsApi[K] extends (...args: infer A) => infer R
    ? ReturnType<typeof vi.fn<(...args: A) => R>>
    : AdjustmentsApi[K];
};

function fakeApi(overrides: Partial<Record<keyof AdjustmentsApi, unknown>> = {}): FakeApi {
  const api = {
    liveData: undefined,
    listReasons: vi.fn().mockResolvedValue(reasons),
    createReason: vi.fn().mockResolvedValue({ ...complaint, id: "n" }),
    updateReason: vi.fn().mockResolvedValue(complaint),
    deleteReason: vi.fn().mockResolvedValue(undefined),
    watchReasonDeleteImpact: watchImpact(async (reasonId) =>
      impactOf(reasons.find((reason) => reason.id === reasonId)!),
    ),
    reorderReasons: vi.fn().mockResolvedValue(undefined),
    getSettings: vi.fn().mockResolvedValue({
      maxBillComp: null,
      revision: 4,
    }),
    saveSettings: vi.fn(async (settings: unknown) => settings),
    ...overrides,
  } as unknown as FakeApi;
  if (!("background" in overrides)) (api as { background: unknown }).background = api;
  return api;
}

async function settle(el: AdjustmentReasonsScreen): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await el.updateComplete;
}

async function mount(api: FakeApi): Promise<AdjustmentReasonsScreen> {
  const host = document.createElement("div");
  applyTokens(host);
  document.body.appendChild(host);
  hosts.push(host);
  const el = document.createElement(
    "dashboard-adjustment-reasons-screen",
  ) as AdjustmentReasonsScreen;
  el.api = api as unknown as AdjustmentsApi;
  host.appendChild(el);
  await settle(el);
  return el;
}

function find(el: AdjustmentReasonsScreen, selector: string): HTMLElement | null {
  function search(root: ParentNode): HTMLElement | null {
    const match = root.querySelector<HTMLElement>(selector);
    if (match) return match;
    for (const child of root.querySelectorAll("*")) {
      if (child.shadowRoot) {
        const found = search(child.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  }
  return search(el.shadowRoot!);
}

function table(el: AdjustmentReasonsScreen, kind = "void"): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-kind="${kind}"] [data-test="reasons"]`)!;
}

function rowKeys(el: AdjustmentReasonsScreen): string[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr[data-reason]")].map((row) =>
    row.getAttribute("data-reason")!,
  );
}

async function press(el: AdjustmentReasonsScreen, test: string): Promise<void> {
  const button = find(el, `[data-test="${test}"]`);
  expect(button, test).not.toBeNull();
  const menu = button!.closest("wt-row-actions");
  if (menu) menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
  button!.click();
  await settle(el);
}

function modal(el: AdjustmentReasonsScreen): HTMLElement | null {
  return el.shadowRoot!.querySelector("wt-modal");
}

type Named = HTMLElement & { value: string; error?: string; checked?: boolean };
function field(el: AdjustmentReasonsScreen, name: string): Named {
  const found = el.shadowRoot!.querySelector<Named>(`[name="${name}"]`);
  expect(found, name).not.toBeNull();
  return found!;
}

async function type(el: AdjustmentReasonsScreen, name: string, value: string): Promise<void> {
  const input = field(el, name).shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(el);
}

async function choose(el: AdjustmentReasonsScreen, name: string, value: string): Promise<void> {
  await chooseOption(field(el, name), value);
  await settle(el);
}

function actionBox(el: AdjustmentReasonsScreen, action: string): HTMLInputElement {
  return el.shadowRoot!.querySelector<HTMLInputElement>(
    `input[name="actions"][value="${action}"]`,
  )!;
}

async function clearActions(el: AdjustmentReasonsScreen) {
  for (const action of ["comp", "discount_percent", "discount_amount"])
    await toggleAction(el, action);
}

async function toggleAction(el: AdjustmentReasonsScreen, action: string): Promise<void> {
  actionBox(el, action).click();
  await settle(el);
}

function noteSwitch(el: AdjustmentReasonsScreen): HTMLInputElement {
  return field(el, "noteRequired").shadowRoot!.querySelector("input")!;
}

/** The message shown beside a field: a text or price field's own error, or the line under a group. */
function besideField(el: AdjustmentReasonsScreen, key: string): string {
  const input = el.shadowRoot!.querySelector<Named>(
    `wt-input[name="${key}"], wt-price-input[name="${key}"], wt-combobox[name="${key}"], wt-segmented-control[name="${key}"]`,
  );
  if (input) return input.error ?? "";
  return el.shadowRoot!.querySelector(`[data-field-error="${key}"]`)?.textContent?.trim() ?? "";
}

function readAlert(el: AdjustmentReasonsScreen) {
  return (
    el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim() ?? ""
  );
}

function alert(el: AdjustmentReasonsScreen): string {
  return (
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '.reason-lists wt-banner[variant="floating-dismissible"]',
    )?.message ?? ""
  );
}

/** The open form's one message, shown in the dialog's footer above the buttons. */
async function bottom(el: AdjustmentReasonsScreen): Promise<string> {
  const actions = modal(el)!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

function button(el: AdjustmentReasonsScreen, test: string): HTMLElement & { disabled: boolean } {
  return find(el, `[data-test="${test}"]`) as HTMLElement & { disabled: boolean };
}

/** The help-mode bubble a field holds in its help slot. */
function helpTip(el: AdjustmentReasonsScreen, name: string): HTMLElement {
  const tip = field(el, name).querySelector<HTMLElement>(":scope > wt-help-tooltip");
  expect(tip, name).not.toBeNull();
  return tip!;
}

describe("the reasons list", () => {
  it("joins a reason’s alternative methods in Basque", async () => {
    setLocale("eu-ES");
    const el = await mount(fakeApi());
    expect(text(table(el, "comp").querySelector('tr[data-reason="c"] .reason-detail')!)).toContain(
      " edo ",
    );
  });

  /** Each reason's translations differ from its staff name, so a cell reading either shows which. */
  const reason = (fields: Partial<AdjustmentReason> & Pick<AdjustmentReason, "id" | "name">) =>
    ({
      names: { en: `${fields.name} for guests`, es: `${fields.name} for guests (es)` },
      kind: "void",
      actions: ["cancel"],
      maxPercentBp: null,
      maxAmount: null,
      noteRequired: false,
      position: 0,
      ...fields,
    }) satisfies AdjustmentReason;
  const pictureReasons = (): AdjustmentReason[] => [
    reason({ id: "e", name: "Entry error", position: 0 }),
    reason({ id: "x", name: "Other", noteRequired: true, position: 1 }),
    reason({
      id: "c",
      name: "Complaint",
      kind: "comp",
      actions: ["comp"],
      maxAmount: "30.00",
      position: 2,
    }),
    reason({
      id: "s",
      name: "Staff meal",
      kind: "comp",
      actions: ["discount_percent"],
      maxPercentBp: 5000,
      position: 3,
    }),
  ];
  const text = (node: Element) => node.textContent!.replace(/[ \t\n\r]+/g, " ").trim();
  const headers = (wrap: HTMLElement) =>
    [...wrap.querySelectorAll("thead tr > *")].slice(1, -1).map(text);

  it("gives cancellations and discounts separate lists, each searchable by staff name", async () => {
    const el = await mount(fakeApi({ listReasons: vi.fn().mockResolvedValue(pictureReasons()) }));
    const rowsIn = (kind: string) =>
      [...el.shadowRoot!.querySelectorAll(`[data-kind="${kind}"] tr[data-reason]`)].map((row) =>
        row.getAttribute("data-reason"),
      );
    expect(rowsIn("void")).toEqual(["e", "x"]);
    expect(rowsIn("comp")).toEqual(["c", "s"]);
    expect(el.shadowRoot!.querySelector('[data-kind="comp"] .hint')?.textContent).toContain(
      "Past a reason's limits, staff who can't approve discounts need an approver's PIN.",
    );

    await type(el, "search", "complaint");
    expect(rowsIn("void")).toEqual([]);
    expect(rowsIn("comp")).toEqual(["c"]);
  });

  it.each([
    {
      locale: "en",
      cancel: "Cancel reasons",
      discount: "Discount reasons",
      name: "Name",
      approval: "When it needs approval",
      note: "Note required",
      method: "Free",
      limits: ["Up to €30.00 on a bill", "Up to 50% off an item"],
    },
    {
      locale: "es",
      cancel: ES["adjustments.list.void"],
      discount: ES["adjustments.list.comp"],
      name: ES["adjustments.column.name"],
      approval: ES["adjustments.column.approval"],
      note: ES["adjustments.note_required"],
      method: actionChoice("comp", "es").split(" (")[0],
      limits: [
        ES["adjustments.limit_amount"].replace("{amount}", "30,00\u00a0€"),
        ES["adjustments.limit_percent"].replace("{percent}", "50"),
      ],
    },
  ])("draws the two lists with staff names and discount limits in $locale", async (words) => {
    setLocale(words.locale);
    const el = await mount(fakeApi({ listReasons: vi.fn().mockResolvedValue(pictureReasons()) }));
    const cancel = table(el);
    const discount = table(el, "comp");
    for (const [wrap, heading] of [
      [cancel, words.cancel],
      [discount, words.discount],
    ] as const) {
      expect(wrap.classList.contains("table-wrap")).toBe(true);
      expect(wrap.getAttribute("tabindex")).toBe("0");
      expect(wrap.getAttribute("role")).toBe("region");
      expect(wrap.getAttribute("aria-label")).toBe(heading);
      expect(wrap.textContent).not.toContain("for guests");
    }
    expect(headers(cancel)).toEqual([words.name]);
    expect(headers(discount)).toEqual([words.name, words.approval]);
    expect(rowKeys(el)).toEqual(["e", "x", "c", "s"]);
    expect(text(cancel.querySelector('tr[data-reason="x"] wt-lozenge')!)).toBe(words.note);
    expect(text(discount.querySelector('tr[data-reason="c"] .reason-detail')!)).toBe(words.method);
    expect([...discount.querySelectorAll("td.approval-column")].map(text)).toEqual(words.limits);
    const menu = discount.querySelector('tr[data-reason="c"] td.actions-cell wt-row-actions')!;
    expect(menu.getAttribute("label")).toBe(`${t("adjustments.column.actions")}: Complaint`);
    expect(menu.querySelector('[data-test="edit-c"]')).not.toBeNull();
  });

  it("puts the Note required badge 8 px after the reason's name", async () => {
    const el = await mount(fakeApi({ listReasons: vi.fn().mockResolvedValue(pictureReasons()) }));
    const cell = table(el).querySelector('tr[data-reason="x"] td.name-cell')!;
    const name = cell.querySelector("strong")!.getBoundingClientRect();
    const badge = cell.querySelector("wt-lozenge")!.getBoundingClientRect();
    expect(Math.abs(badge.left - name.right - 8)).toBeLessThanOrEqual(0.5);
    expect((cell as HTMLElement).innerText.trim()).toMatch(/^Other\s+Note required$/);
  });

  it("keeps a discount row with the Note required badge as tall as one without, its name as high", async () => {
    const discount = (fields: Pick<AdjustmentReason, "id" | "name" | "noteRequired">) =>
      reason({ kind: "comp", actions: ["comp"], maxAmount: "30.00", ...fields });
    const el = await mount(
      fakeApi({
        listReasons: vi
          .fn()
          .mockResolvedValue([
            discount({ id: "c", name: "Complaint", noteRequired: true }),
            discount({ id: "s", name: "Staff meal", noteRequired: false }),
          ]),
      }),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const row = (key: string) => table(el, "comp").querySelector(`tr[data-reason="${key}"]`)!;
    expect(row("c").querySelector("wt-lozenge")).not.toBeNull();
    const offset = (key: string) =>
      row(key).querySelector("strong")!.getBoundingClientRect().top -
      row(key).getBoundingClientRect().top;
    expect(Math.abs(offset("c") - offset("s"))).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(row("c").getBoundingClientRect().height - row("s").getBoundingClientRect().height),
    ).toBeLessThanOrEqual(0.5);
  });

  it("keeps a discount's Note required badge clear of the line under the name, every row as tall", async () => {
    const discount = (fields: Pick<AdjustmentReason, "id" | "name" | "noteRequired">) =>
      reason({ kind: "comp", actions: ["comp"], maxAmount: "30.00", ...fields });
    const el = await mount(
      fakeApi({
        listReasons: vi
          .fn()
          .mockResolvedValue([
            discount({ id: "c", name: "Complaint", noteRequired: true }),
            discount({ id: "s", name: "Staff meal", noteRequired: false }),
          ]),
      }),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const row = (key: string) => table(el, "comp").querySelector(`tr[data-reason="${key}"]`)!;
    const badge = row("c").querySelector("wt-lozenge")!.getBoundingClientRect();
    const detail = (key: string) =>
      row(key).querySelector(".reason-detail")!.getBoundingClientRect();
    expect(badge.bottom).toBeLessThanOrEqual(detail("c").top + 0.5);
    const detailOffset = (key: string) => detail(key).top - row(key).getBoundingClientRect().top;
    expect(Math.abs(detailOffset("c") - detailOffset("s"))).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(row("c").getBoundingClientRect().height - row("s").getBoundingClientRect().height),
    ).toBeLessThanOrEqual(0.5);
  });

  it("starts a Note required badge that wraps on a narrow screen flush under the name, clear of it", async () => {
    const el = await mount(
      fakeApi({
        listReasons: vi
          .fn()
          .mockResolvedValue([
            reason({ id: "r", name: "Returned food after ordering", noteRequired: true }),
          ]),
      }),
    );
    el.parentElement!.style.width = "390px";
    await settle(el);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const cell = table(el).querySelector('tr[data-reason="r"] td.name-cell')!;
    const name = cell.querySelector("strong")!.getBoundingClientRect();
    const badge = cell.querySelector("wt-lozenge")!.getBoundingClientRect();
    expect(badge.top).toBeGreaterThan(name.top);
    expect(Math.abs(badge.left - name.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(badge.top - name.bottom - 8)).toBeLessThanOrEqual(0.5);
  });

  it("shows each discount limit on its own line, and labels a zero limit as Always", async () => {
    const el = await mount(
      fakeApi({
        listReasons: vi.fn().mockResolvedValue([employee, { ...retired, maxAmount: "0.00" }]),
      }),
    );
    const rows = table(el, "comp").querySelectorAll("td.approval-column");
    expect([...rows[0]!.children].map(text)).toEqual([
      "Up to 30% off an item",
      "Up to €20.00 on a bill",
    ]);
    expect(text(rows[1]!)).toBe("Always needs approval");
  });

  it("shows an empty discount list and takes the Add kind from its section", async () => {
    const el = await mount(fakeApi({ listReasons: vi.fn().mockResolvedValue([entryError]) }));
    expect(table(el, "comp")).toBeNull();
    const section = el.shadowRoot!.querySelector('[data-kind="comp"]')!;
    expect(text(section.querySelector(".table-wrap .empty-read-message")!)).toBe("No reasons yet.");
    expect(el.shadowRoot!.querySelector(".toolbar wt-button")).toBeNull();
    await press(el, "add-void");
    expect(modal(el)!.getAttribute("heading")).toBe("Add cancel reason");
    expect(field(el, "kind").value).toBe("void");
    await choose(el, "kind", "comp");
    expect.soft(modal(el)!.getAttribute("heading")).toBe("Add discount reason");
    expect(
      ["comp", "discount_percent", "discount_amount"].map(
        (action) => actionBox(el, action).checked,
      ),
    ).toEqual([true, true, true]);
  });

  it("opens Edit from the row menu", async () => {
    const el = await mount(fakeApi());
    expect(find(el, '[data-test="edit-c"]')!.closest("td.actions-cell")).not.toBeNull();
    await press(el, "edit-c");
    expect(modal(el)!.getAttribute("heading")).toBe("Edit discount reason");
    expect(field(el, "name").value).toBe("Complaint");
  });

  it("opens a saved reason from a row link even if the pointer moves before release", async () => {
    history.replaceState(null, "", "/adjustment-reasons");
    const el = await mount(fakeApi());
    const link = find(el, 'a[data-test="open-c"]')!;
    expect(link?.getAttribute("href")).toBe("/adjustment-reasons/reason/c");
    expect(link.tabIndex).toBe(0);
    expect(find(el, 'a[data-test="edit-c"]')?.getAttribute("href")).toBe(
      "/adjustment-reasons/reason/c",
    );
    await userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 60, y: 12 },
      targetPosition: { x: 72, y: 12 },
    });
    await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/c");
    expect(field(el, "name").value).toBe("Complaint");
    history.back();
    await expect.poll(() => modal(el)).toBeNull();
    expect(location.pathname).toBe("/adjustment-reasons");
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(link);
  });

  it("opens a copied cancel reason once the list arrives and closes it in place", async () => {
    history.replaceState(null, "", "/adjustment-reasons?previous=1");
    history.pushState(null, "", "/adjustment-reasons/reason/e?keep=1#keep");
    let deliver!: (rows: AdjustmentReason[]) => void;
    const read = new Promise<AdjustmentReason[]>((resolve) => (deliver = resolve));
    const el = await mount(fakeApi({ listReasons: vi.fn(() => read) }));
    expect(modal(el)).toBeNull();
    deliver(reasons);
    await expect.poll(() => modal(el)?.getAttribute("heading")).toBe("Edit cancel reason");
    expect(field(el, "name").value).toBe("Entry error");
    await press(el, "cancel-editor");
    await expect.poll(() => modal(el)).toBeNull();
    expect(location.pathname + location.search + location.hash).toBe(
      "/adjustment-reasons?keep=1#keep",
    );
  });

  it("keeps a copied address through a failed read and clears it once the list proves it missing", async () => {
    history.replaceState(null, "", "/adjustment-reasons/reason/missing");
    const liveData = new LiveData();
    const listReasons = vi
      .fn()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValue(reasons);
    const el = await mount(fakeApi({ listReasons, liveData }));
    await expect.poll(() => readAlert(el)).toBe(t("adjustments.load_error"));
    expect(location.pathname).toBe("/adjustment-reasons/reason/missing");
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      ),
    ).toBeNull();
    liveData.invalidate([{ type: "adjustment_reasons" }]);
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
            'wt-banner[variant="floating-dismissible"]',
          )?.message,
      )
      .toBe("This reason is no longer available.");
    const root = el.shadowRoot!;
    const panel = root.querySelector('wt-banner[variant="floating-dismissible"]')!;
    const headings = root.querySelector('[data-kind="void"] thead')!;
    expect(getComputedStyle(panel).position).toBe("absolute");
    await expect
      .poll(() => panel.getBoundingClientRect().top)
      .toBeGreaterThanOrEqual(headings.getBoundingClientRect().bottom);
    expect(location.pathname).toBe("/adjustment-reasons");
    expect(modal(el)).toBeNull();
    expect(rowKeys(el)).toContain("e");
    await press(el, "add-void");
    await expect
      .poll(() => root.querySelector('wt-banner[variant="floating-dismissible"]'))
      .toBeNull();
  });

  it("opens a reason still listed after a failed background read", async () => {
    history.replaceState(null, "", "/adjustment-reasons");
    const liveData = new LiveData();
    const listReasons = vi
      .fn()
      .mockResolvedValueOnce(reasons)
      .mockRejectedValue(new Error("Offline"));
    const el = await mount(fakeApi({ listReasons, liveData }));
    liveData.invalidate([{ type: "adjustment_reasons" }]);
    await expect.poll(() => readAlert(el)).toBe(t("adjustments.load_error"));
    await press(el, "edit-c");
    await expect.poll(() => modal(el)?.getAttribute("heading")).toBe("Edit discount reason");
    expect(field(el, "name").value).toBe("Complaint");
  });

  it("closes the delete question when Forward opens a saved reason", async () => {
    history.replaceState(null, "", "/adjustment-reasons");
    const el = await mount(fakeApi());
    await press(el, "edit-c");
    await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/c");
    history.back();
    await expect.poll(() => modal(el)).toBeNull();
    await press(el, "delete-d");
    expect(find(el, '[data-test="delete-reason"]')).not.toBeNull();
    history.forward();
    await expect.poll(() => modal(el)?.getAttribute("heading")).toBe("Edit discount reason");
    expect(find(el, '[data-test="delete-reason"]')).toBeNull();
    expect(field(el, "name").value).toBe("Complaint");
  });

  it("returns to the list after saving a linked reason, even if its refresh beats Back", async () => {
    history.replaceState(null, "", "/adjustment-reasons");
    const updated = { ...complaint, name: "Written complaint" };
    const listReasons = vi
      .fn()
      .mockResolvedValueOnce(reasons)
      .mockResolvedValue([entryError, updated, employee, retired]);
    const el = await mount(
      fakeApi({ listReasons, updateReason: vi.fn().mockResolvedValue(updated) }),
    );
    await press(el, "edit-c");
    await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/c");
    await type(el, "name", updated.name);
    const back = vi.spyOn(history, "back").mockImplementation(() => {});
    try {
      await press(el, "save-editor");
      await expect
        .poll(() => find(el, '[data-test="open-c"]')?.getAttribute("aria-label"))
        .toBe(`${t("adjustments.edit")}: Written complaint`);
      expect(back).toHaveBeenCalledOnce();
      expect(modal(el)).toBeNull();
    } finally {
      back.mockRestore();
    }
    history.back();
    await expect.poll(() => location.pathname).toBe("/adjustment-reasons");
    expect(modal(el)).toBeNull();
  });

  async function clickRowBlank(el: AdjustmentReasonsScreen, id: string): Promise<HTMLElement> {
    const row = el.shadowRoot!.querySelector<HTMLElement>(`tr[data-reason="${id}"]`)!;
    const opener = row.querySelector<HTMLElement>(`[data-test="open-${id}"]`);
    expect(opener, "the row's link").not.toBeNull();
    const { button, click } = await rowBlankSpot(row.querySelector("td.name-cell")!, (box) => ({
      x: box.width - 6,
      y: box.height / 2,
    }));
    expect(button).toBe(opener);
    await click();
    await settle(el);
    return opener!;
  }

  it("opens Edit from a click on a row's blank space, named for the row", async () => {
    const el = await mount(fakeApi());
    const opener = await clickRowBlank(el, "c");
    expect(opener.getAttribute("aria-label")).toBe(`${t("adjustments.edit")}: Complaint`);
    expect(el.shadowRoot!.querySelectorAll("wt-modal")).toHaveLength(1);
    expect(modal(el)!.getAttribute("heading")).toBe("Edit discount reason");
    expect(field(el, "name").value).toBe("Complaint");
  });

  it("opens Edit once from a click on the row menu cell's blank space", async () => {
    const el = await mount(fakeApi());
    const row = el.shadowRoot!.querySelector<HTMLElement>('tr[data-reason="c"]')!;
    const cell = row.querySelector<HTMLElement>("td.actions-cell")!;
    const rect = cell.getBoundingClientRect();
    const position = { x: rect.width / 2, y: rect.height - 2 };
    const link = cell.querySelector<HTMLAnchorElement>("a[href]");
    expect(link?.getAttribute("href")).toBe("/adjustment-reasons/reason/c");
    expect(link?.tabIndex).toBe(-1);
    expect(el.shadowRoot!.elementFromPoint(rect.left + position.x, rect.top + position.y)).toBe(
      link,
    );
    await userEvent.click(cell, { position });
    await settle(el);
    expect(el.shadowRoot!.querySelectorAll("wt-modal")).toHaveLength(1);
    expect(modal(el)!.getAttribute("heading")).toBe("Edit discount reason");
    expect(field(el, "name").value).toBe("Complaint");
  });

  it("does only the row menu's own action from the menu", async () => {
    const el = await mount(fakeApi());
    const menu = el.shadowRoot!.querySelector('tr[data-reason="c"] wt-row-actions')!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await settle(el);
    expect(modal(el)).toBeNull();
    await userEvent.click(find(el, '[data-test="delete-c"]')!);
    await settle(el);
    expect(el.shadowRoot!.querySelector('wt-delete-dialog[data-test="delete-reason"]')).not.toBe(
      null,
    );
    expect(modal(el)).toBeNull();
  });

  it("hands focus back to the clicked row's button when the editor closes, in a browser that does not focus a clicked button", async () => {
    const el = await mount(fakeApi());
    // Stands in for a browser that does not focus a clicked button: the editor then has nothing of its own to return to.
    el.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
    const opener = await clickRowBlank(el, "c");
    expect(modal(el)).not.toBeNull();
    expect(el.shadowRoot!.activeElement).not.toBe(opener);
    await press(el, "cancel-editor");
    expect(modal(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(opener);
  });

  it.each(["save-editor", "cancel-editor"])(
    "returns focus to the discount list's Add button after %s",
    async (action) => {
      const api = fakeApi({
        listReasons: vi.fn().mockResolvedValueOnce([entryError]).mockResolvedValue(reasons),
      });
      const el = await mount(api);
      const add = button(el, "add-comp");
      await press(el, "add-comp");
      await type(el, "name", "Birthday");
      await press(el, action);
      expect(modal(el)).toBeNull();
      expect(el.shadowRoot!.activeElement).toBe(add);
      expect(api.createReason).toHaveBeenCalledTimes(action === "save-editor" ? 1 : 0);
    },
  );

  it("reads the list first as the person's own request, and passively after a save", async () => {
    const background = { listReasons: vi.fn().mockResolvedValue(reasons) };
    const api = fakeApi({ background });
    const el = await mount(api);
    expect(api.listReasons).toHaveBeenCalledTimes(1);
    await press(el, "edit-c");
    await type(el, "name", "Guest complaint");
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledOnce();
    expect(api.listReasons).toHaveBeenCalledTimes(1);
    expect(background.listReasons).toHaveBeenCalledTimes(1);
  });

  it("searches every name of a reason, keeping list order", async () => {
    const el = await mount(
      fakeApi({
        listReasons: vi.fn().mockResolvedValue([
          reason({ id: "k", name: "Kitchen complaint", position: 0 }),
          reason({ id: "e", name: "Entry error", position: 1 }),
          reason({
            id: "c",
            name: "Complaint",
            names: { en: "Complaint", es: "Grievance (es)" },
            position: 2,
          }),
          reason({ id: "b", name: "Crème brûlée spilt", position: 3 }),
        ]),
      }),
    );
    const search = field(el, "search");
    expect(search.tagName).toBe("WT-INPUT");
    expect(search.getAttribute("type")).toBe("search");
    expect(search.getAttribute("data-test")).toBe("search");
    expect(el.shadowRoot!.querySelector(".toolbar")!.firstElementChild).toBe(search);
    expect(
      el.shadowRoot!.querySelector("h1")!.nextElementSibling?.classList.contains("toolbar"),
    ).toBe(true);
    const hint = () => text(el.shadowRoot!.querySelector("p.hint")!);
    expect(hint()).toBe(
      "Removing the charge of a dish the kitchen has started or served needs Approve discounts.",
    );

    await type(el, "search", "compl");
    expect(rowKeys(el)).toEqual(["k", "c"]);
    expect(el.shadowRoot!.querySelector(".reason-list .hint")).toBeNull();

    await type(el, "search", "griev");
    expect(rowKeys(el)).toEqual(["c"]);

    await type(el, "search", "CREME");
    expect(rowKeys(el)).toEqual(["b"]);

    await type(el, "search", "zzz");
    expect(rowKeys(el)).toEqual([]);
    expect(text(el.shadowRoot!.querySelector(".table-wrap .empty-read-message")!)).toBe(
      "Nothing matches your search.",
    );
    expect(el.shadowRoot!.querySelector(".reason-list .hint")).toBeNull();

    await type(el, "search", "");
    expect(rowKeys(el)).toEqual(["k", "e", "c", "b"]);
    expect(Array.from(el.shadowRoot!.querySelectorAll(".empty-read-message"), text)).toEqual([
      "No reasons yet.",
    ]);
    expect(hint()).toBe(
      "Removing the charge of a dish the kitchen has started or served needs Approve discounts.",
    );
  });

  it("says when no reasons match in Spanish", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    expect(field(el, "search").getAttribute("label")).toBe(ES["adjustments.search"]);
    await type(el, "search", "compl");
    expect(el.shadowRoot!.querySelector(".reason-list .hint")).toBeNull();
    await type(el, "search", "zzz");
    expect(text(el.shadowRoot!.querySelector(".table-wrap .empty-read-message")!)).toBe(
      ES["adjustments.no_matches"],
    );
  });

  it("keeps the row menu on screen at phone width", async () => {
    const el = await mount(
      fakeApi({
        listReasons: vi.fn().mockResolvedValue(
          pictureReasons().map((reason) => ({
            ...reason,
            name: reason.name + "LongUnbrokenReasonNameForANarrowScreen",
          })),
        ),
      }),
    );
    el.parentElement!.style.width = "390px";
    await settle(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const wrap = table(el);
    expect(wrap.scrollLeft).toBe(0);
    expect(wrap.scrollWidth).toBe(wrap.clientWidth);
    const discount = table(el, "comp");
    expect(discount.querySelector(".approval-column")!.getClientRects()).toHaveLength(0);
    expect(discount.querySelector(".approval-inline")!.getClientRects()).toHaveLength(1);
    expect(discount.querySelector(".approval-inline")!.textContent).toContain(
      "Up to €30.00 on a bill",
    );
    const wrapRight = wrap.getBoundingClientRect().right;
    const menus = [...el.shadowRoot!.querySelectorAll("tbody tr[data-reason] wt-row-actions")];
    expect(menus).toHaveLength(4);
    for (const menu of menus)
      expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(wrapRight + 0.5);
    el.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
    const pinned = [...el.shadowRoot!.querySelectorAll(".actions-cell")];
    expect(pinned).toHaveLength(6);
    for (const cell of pinned) {
      const line = getComputedStyle(cell, "::before");
      expect(line.borderInlineStartStyle).toBe("solid");
      expect(line.borderInlineStartColor).toBe("rgb(1, 2, 3)");
    }
  });

  it("places Save limit beside the bill limit on wide screens and below on phones", async () => {
    const el = await mount(fakeApi());
    const box = field(el, "maxBillComp");
    const save = button(el, "save-limit");
    el.style.width = "1000px";
    expect(save.getBoundingClientRect().left - box.getBoundingClientRect().right).toBe(12);
    el.style.width = "390px";
    expect(save.getBoundingClientRect().left).toBe(box.getBoundingClientRect().left);
    expect(save.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      box.getBoundingClientRect().bottom,
    );
  });

  it("shows shapes for both pending reads without claiming either group is empty", async () => {
    const pending = () => new Promise<never>(() => {});
    const el = await mount(fakeApi({ listReasons: pending, getSettings: pending }));
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelectorAll(".read-list-shapes").length).toBe(2);
    expect(root.querySelector(".empty-read-message")).toBeNull();
  });

  it.each(["listReasons", "getSettings"])(
    "keeps only the failure notice when %s fails while the other read waits",
    async (failed) => {
      const pending = () => new Promise<never>(() => {});
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const mounting = mount(
          fakeApi({
            listReasons: pending,
            getSettings: pending,
            [failed]: vi.fn().mockRejectedValue({ code: "connection.failed" }),
          }),
        );
        await vi.advanceTimersByTimeAsync(6000);
        const root = (await mounting).shadowRoot!;
        expect(root.querySelectorAll(".read-list-shapes")).toHaveLength(1);
        expect(root.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
        expect(root.querySelector('[data-stage="waiting"]')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("retries both failures together then only the remaining failure from the keyboard", async () => {
    const api = fakeApi({ background: fakeApi() });
    api.listReasons.mockRejectedValueOnce({ status: 500 }).mockResolvedValue([]);
    api.getSettings
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockRejectedValueOnce({ status: 500 });
    const el = await mount(api);
    const root = el.shadowRoot!;
    const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]")!;
    expect(root.querySelectorAll("[data-first-read-failed].inline")).toHaveLength(1);
    expect(root.textContent).toContain("Can't reach the box.");
    expect(root.querySelector(".toolbar, .limit")).toBeNull();
    retry().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => root.textContent).toContain(t("adjustments.limit.load_error"));
    await expect.poll(() => root.activeElement).toBe(retry());
    expect(root.querySelectorAll(".reason-list header wt-button")).toHaveLength(2);
    expect(root.querySelectorAll(".empty-read-message")).toHaveLength(2);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    expect(retry()).toBeNull();
    expect(api.listReasons).toHaveBeenCalledTimes(2);
    expect(api.getSettings).toHaveBeenCalledTimes(3);
  });

  it("keeps the typed limit and listed reasons through a live limit failure and retry", async () => {
    const liveData = new LiveData();
    const api = fakeApi({ liveData });
    const el = await mount(api);
    await type(el, "maxBillComp", "42");
    api.getSettings.mockRejectedValueOnce({ status: 500 });
    liveData.invalidate([{ type: "settings.adjustments" }]);
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(root.querySelectorAll("tr[data-reason]")).toHaveLength(reasons.length);
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => root.querySelector("[data-first-read-retry]")).toBeNull();
    expect(root.querySelector("wt-price-input")!.value).toBe("42");
    expect(api.listReasons).toHaveBeenCalledTimes(1);
    expect(api.getSettings).toHaveBeenCalledTimes(3);
  });

  it("says the list could not be loaded", async () => {
    const el = await mount(fakeApi({ listReasons: vi.fn().mockRejectedValue({ code: "x" }) }));
    expect(readAlert(el)).toBe("The cancellations and discounts could not be loaded.");
  });
});

describe("setting the order", () => {
  const mixed = [complaint, entryError, employee, retired];
  const orderedApi = (overrides = {}) =>
    fakeApi({ listReasons: vi.fn().mockResolvedValue(mixed), ...overrides });
  const grip = (el: AdjustmentReasonsScreen, id: string) =>
    el.shadowRoot!.querySelector<HTMLButtonElement>(`[data-test="drag-${id}"]`)!;
  const grips = (el: AdjustmentReasonsScreen) => [
    ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('[data-test^="drag-"]'),
  ];
  const announced = (el: AdjustmentReasonsScreen) =>
    el.shadowRoot!.querySelector('[data-kind="comp"] .reorder-status')!.textContent;
  const hint = (el: AdjustmentReasonsScreen) =>
    el.shadowRoot!.querySelector("p.hint")!.textContent!.replace(/\s+/g, " ").trim();

  async function arrowDown(el: AdjustmentReasonsScreen, id: string): Promise<void> {
    const button = grip(el, id);
    button.focus();
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, composed: true }),
    );
    await el.updateComplete;
  }

  /** Presses on a reason's grip. Each move aims just inside a target row's edge as it rested
   * before the press: a sliding row is drawn away from where it rests, and a row's middle is
   * crossed only while that row is at most twice the dragged row's height. A row's outer edge stays
   * put while the rows between it and the dragged row trade places. */
  function pointerDrag(el: AdjustmentReasonsScreen, id: string, pointerId = 9) {
    const rest = new Map(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-reason]")].map((row) => [
        row.dataset.reason!,
        row.getBoundingClientRect(),
      ]),
    );
    const to = async (clientY: number) => {
      document.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, pointerId, clientY }),
      );
      await el.updateComplete;
    };
    grip(el, id).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId }));
    return {
      down: (target: string) => to(rest.get(target)!.bottom - 1),
      up: (target: string) => to(rest.get(target)!.top + 1),
      release: async () => {
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId }));
        await el.updateComplete;
      },
    };
  }

  /** A save that answers only when the test says so. */
  function heldSave(): { save: ReturnType<typeof vi.fn>; answer: () => void } {
    let answer!: () => void;
    const save = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)))
      .mockResolvedValue(undefined);
    return { save, answer: () => answer() };
  }

  it("moves a reason with the keyboard and saves the whole order at once", async () => {
    const api = orderedApi();
    const el = await mount(api);
    await arrowDown(el, "c");
    await settle(el);
    expect(rowKeys(el)).toEqual(["e", "d", "c", "o"]);
    expect(api.reorderReasons.mock.calls).toEqual([[["d", "e", "c", "o"]]]);
    expect(el.shadowRoot!.activeElement).toBe(grip(el, "c"));
    expect(announced(el)).toBe("Complaint is now 2 of 3.");
    expect(grip(el, "c").getAttribute("aria-label")).toBe("Move reason: Complaint");
  });

  it("keeps the only cancel reason in its list when moved down", async () => {
    const api = orderedApi();
    const el = await mount(api);
    await arrowDown(el, "e");
    expect(rowKeys(el)).toEqual(["e", "c", "d", "o"]);
    expect(grip(el, "e")).toBe(el.shadowRoot!.activeElement);
    expect(api.reorderReasons).not.toHaveBeenCalled();
  });

  it("names the grip and says the move in Spanish", async () => {
    setLocale("es");
    const el = await mount(orderedApi());
    expect(grip(el, "c").getAttribute("aria-label")).toBe(
      `${ES["adjustments.reorder"]}: Complaint`,
    );
    await arrowDown(el, "c");
    await settle(el);
    expect(announced(el)).toBe(
      ES["adjustments.reordered"]
        .replace("{item}", "Complaint")
        .replace("{index}", "2")
        .replace("{total}", "3"),
    );
  });

  it("saves a pointer drag once on drop, leaving the other list alone", async () => {
    const other = { ...entryError, id: "x", name: "Other", position: 4 };
    const api = orderedApi({ listReasons: vi.fn().mockResolvedValue([...mixed, other]) });
    const el = await mount(api);
    const drag = pointerDrag(el, "c");
    const second = pointerDrag(el, "e", 10);
    await second.down("x");
    await second.release();
    await drag.down("d");
    await drag.down("o");
    expect(rowKeys(el)).toEqual(["e", "x", "d", "o", "c"]);
    expect(api.reorderReasons).not.toHaveBeenCalled();
    await drag.release();
    await settle(el);
    expect(api.reorderReasons.mock.calls).toEqual([[["d", "e", "o", "c", "x"]]]);
    expect(rowKeys(el)).toEqual(["e", "x", "d", "o", "c"]);
  });

  it("saves one move at a time", async () => {
    const { save, answer } = heldSave();
    const api = orderedApi({ reorderReasons: save });
    const el = await mount(api);
    await arrowDown(el, "c");
    await arrowDown(el, "c");
    await settle(el);
    expect(rowKeys(el)).toEqual(["e", "d", "o", "c"]);
    expect(save.mock.calls).toEqual([[["d", "e", "c", "o"]]]);
    answer();
    await settle(el);
    expect(save.mock.calls).toEqual([[["d", "e", "c", "o"]], [["d", "e", "o", "c"]]]);
  });

  it("reads the list again after a refused move and says so", async () => {
    const api = orderedApi({ reorderReasons: vi.fn().mockRejectedValue({ code: "x" }) });
    const el = await mount(api);
    expect(api.listReasons).toHaveBeenCalledTimes(1);
    await arrowDown(el, "c");
    await settle(el);
    expect(alert(el)).toBe("The new order could not be saved.");
    const banner = el.shadowRoot!.querySelector(".reason-lists wt-banner")!;
    const heading = el.shadowRoot!.querySelector('[data-kind="comp"] thead')!;
    const gap = banner.getBoundingClientRect().top - heading.getBoundingClientRect().bottom;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(1);
    banner.dispatchEvent(new CustomEvent("wt-close"));
    await settle(el);
    expect(alert(el)).toBe("");
    expect(api.listReasons).toHaveBeenCalledTimes(2);
    expect(rowKeys(el)).toEqual(["e", "c", "d", "o"]);
  });

  it("sends no move queued behind a refused one", async () => {
    let refuse!: (error: unknown) => void;
    const save = vi.fn(() => new Promise<void>((_, reject) => (refuse = reject)));
    const api = orderedApi({ reorderReasons: save });
    const el = await mount(api);
    await arrowDown(el, "c");
    await arrowDown(el, "c");
    expect(save).toHaveBeenCalledTimes(1);
    refuse({ code: "x" });
    await settle(el);
    expect(alert(el)).toBe("The new order could not be saved.");
    expect(rowKeys(el)).toEqual(["e", "c", "d", "o"]);
    expect(save).toHaveBeenCalledTimes(1);
    await type(el, "search", "compl");
    expect(alert(el)).toBe("");
  });

  it("keeps saying the move was refused when the list cannot be read again either", async () => {
    const api = orderedApi({
      listReasons: vi.fn().mockResolvedValueOnce(reasons).mockRejectedValue({ code: "x" }),
      reorderReasons: vi.fn().mockRejectedValue({ code: "x" }),
    });
    const el = await mount(api);
    await arrowDown(el, "c");
    await settle(el);
    expect(api.listReasons).toHaveBeenCalledTimes(2);
    expect(alert(el)).toBe("The new order could not be saved.");
  });

  it("holds a live list while a later move is unanswered, after a save answered once the screen had gone", async () => {
    const liveData = new LiveData();
    const { save, answer } = heldSave();
    const api = orderedApi({ liveData, reorderReasons: save });
    const el = await mount(api);
    try {
      await arrowDown(el, "c");
      const host = el.parentElement!;
      el.remove();
      answer();
      await new Promise((resolve) => setTimeout(resolve, 0));
      host.append(el);
      await settle(el);
      let release!: () => void;
      save.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
      await arrowDown(el, "c");
      expect(rowKeys(el)).toEqual(["e", "d", "c", "o"]);
      const reads = api.listReasons.mock.calls.length;
      liveData.invalidate([{ type: "adjustment_reasons" }]);
      await vi.waitFor(() => expect(api.listReasons.mock.calls.length).toBeGreaterThan(reads));
      await settle(el);
      expect(rowKeys(el)).toEqual(["e", "d", "c", "o"]);
      release();
      await settle(el);
    } finally {
      liveData.clear();
    }
  });

  it("holds a live list while a move is unanswered, then reads again", async () => {
    const liveData = new LiveData();
    const { save, answer } = heldSave();
    const api = orderedApi({ liveData, reorderReasons: save });
    const el = await mount(api);
    try {
      await arrowDown(el, "c");
      const reads = api.listReasons.mock.calls.length;
      liveData.invalidate([{ type: "adjustment_reasons" }]);
      await vi.waitFor(() => expect(api.listReasons.mock.calls.length).toBeGreaterThan(reads));
      await settle(el);
      expect(rowKeys(el)).toEqual(["e", "d", "c", "o"]);
      api.listReasons.mockResolvedValue([retired, employee, entryError, complaint]);
      answer();
      await vi.waitFor(() => expect(rowKeys(el)).toEqual(["e", "o", "d", "c"]));
    } finally {
      liveData.clear();
    }
  });

  it("reads again after a drag put back where it started, if a list arrived while it was held", async () => {
    const liveData = new LiveData();
    const api = orderedApi({ liveData });
    const el = await mount(api);
    try {
      const drag = pointerDrag(el, "c");
      await drag.down("d");
      expect(rowKeys(el)).toEqual(["e", "d", "c", "o"]);
      const reads = api.listReasons.mock.calls.length;
      api.listReasons.mockResolvedValue([retired, entryError, employee, complaint]);
      liveData.invalidate([{ type: "adjustment_reasons" }]);
      await vi.waitFor(() => expect(api.listReasons.mock.calls.length).toBeGreaterThan(reads));
      await settle(el);
      expect(rowKeys(el)).toEqual(["e", "d", "c", "o"]);
      await drag.up("c");
      expect(rowKeys(el)).toEqual(["e", "c", "d", "o"]);
      await drag.release();
      await vi.waitFor(() => expect(rowKeys(el)).toEqual(["e", "o", "d", "c"]));
      expect(api.reorderReasons).not.toHaveBeenCalled();
    } finally {
      liveData.clear();
    }
  });

  it.each(["c", "e"])(
    "holds a live list while grip %s is pressed, then shows it on release",
    async (id) => {
      const liveData = new LiveData();
      const api = orderedApi({ liveData });
      const el = await mount(api);
      try {
        const drag = pointerDrag(el, id);
        const reads = api.listReasons.mock.calls.length;
        api.listReasons.mockResolvedValue([retired, employee, entryError, complaint]);
        liveData.invalidate([{ type: "adjustment_reasons" }]);
        await vi.waitFor(() => expect(api.listReasons.mock.calls.length).toBeGreaterThan(reads));
        await settle(el);
        expect(rowKeys(el)).toEqual(["e", "c", "d", "o"]);
        await drag.release();
        await vi.waitFor(() => expect(rowKeys(el)).toEqual(["e", "o", "d", "c"]));
        expect(api.reorderReasons).not.toHaveBeenCalled();
      } finally {
        liveData.clear();
      }
    },
  );

  it("forgets a move answered after the screen has gone", async () => {
    let refuse!: (error: unknown) => void;
    const save = vi.fn(() => new Promise<void>((_, reject) => (refuse = reject)));
    const api = orderedApi({ reorderReasons: save });
    const el = await mount(api);
    await arrowDown(el, "c");
    const host = el.parentElement!;
    el.remove();
    refuse({ code: "x" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    host.append(el);
    await settle(el);
    expect(alert(el)).toBe("");
  });

  it("disables the grips and hides the approval rule while searching", async () => {
    const el = await mount(orderedApi());
    expect(grips(el).map((button) => button.disabled)).toEqual([false, false, false, false]);
    expect(hint(el)).toBe(
      "Removing the charge of a dish the kitchen has started or served needs Approve discounts.",
    );

    await type(el, "search", "o");
    expect(grips(el).length).toBeGreaterThan(0);
    expect(grips(el).every((button) => button.disabled)).toBe(true);
    expect(el.shadowRoot!.querySelector(".reason-list .hint")).toBeNull();

    await type(el, "search", "   ");
    expect(grips(el).map((button) => button.disabled)).toEqual([false, false, false, false]);
    expect(hint(el)).toBe(
      "Removing the charge of a dish the kitchen has started or served needs Approve discounts.",
    );

    await type(el, "search", "");
    expect(grips(el).map((button) => button.disabled)).toEqual([false, false, false, false]);
    expect(hint(el)).toBe(
      "Removing the charge of a dish the kitchen has started or served needs Approve discounts.",
    );
  });

  it("labels the grip column", async () => {
    const el = await mount(orderedApi());
    const first = table(el).querySelector("thead tr")!.firstElementChild!;
    expect(first.tagName).toBe("TH");
    expect(first.textContent!.trim()).toBe("Move reason");
  });
});

describe("the editor", () => {
  it("starts a discount on Always and saves the zero amount only", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "add-comp");
    expect(field(el, "kind").value).toBe("comp");
    const approval = el.shadowRoot!.querySelector<Named>('wt-segmented-control[name="approval"]');
    expect(approval, "shared Approval bar").not.toBeNull();
    const group = approval!.shadowRoot!.querySelector('[role="radiogroup"]')!;
    const hintText = () =>
      approval!.shadowRoot!.getElementById(group.getAttribute("aria-describedby")!)?.textContent;
    expect(group.getAttribute("aria-label")).toBe("When it needs approval");
    const choices = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
    expect(choices.map((button) => [button.value, button.textContent?.trim()])).toEqual([
      ["always", "Always"],
      ["limits", "Only past these limits"],
    ]);
    const [alwaysChoice, limitsChoice] = choices;
    expect(approval!.value).toBe("always");
    expect(hintText()).toBe("Staff who can't approve discounts need an approver's PIN every time.");
    expect(el.shadowRoot!.querySelector('[name="maxAmount"]')).toBeNull();

    limitsChoice!.click();
    await settle(el);
    expect(hintText()).toBe(
      "Leave a limit blank for none. The limit for all discounts on a bill applies too.",
    );
    expect(field(el, "maxPercent")).toBeVisible();
    expect(field(el, "maxAmount")).toBeVisible();
    alwaysChoice!.click();
    await settle(el);
    expect(
      ["comp", "discount_percent", "discount_amount"].map(
        (action) => actionBox(el, action).checked,
      ),
    ).toEqual([true, true, true]);
    await type(el, "name", "Birthday");
    await press(el, "save-editor");
    expect(api.createReason.mock.calls[0]?.[0]).toMatchObject({
      maxAmount: "0",
      maxPercentBp: null,
    });
  });

  it("shows Always for a stored zero percent and rejects zero under the limits choice", async () => {
    const api = fakeApi({
      listReasons: vi.fn().mockResolvedValue([{ ...employee, maxPercentBp: 0 }]),
    });
    const el = await mount(api);
    await press(el, "edit-d");
    expect(field(el, "approval").value).toBe("always");
    await choose(el, "approval", "limits");
    expect(field(el, "maxAmount").value).toBe("");
    await type(el, "maxPercent", "0");
    await type(el, "maxAmount", "0");
    await press(el, "save-editor");
    expect(api.updateReason).not.toHaveBeenCalled();
    expect(besideField(el, "maxPercent")).toBe("Enter more than 0, or choose Always.");
    expect(besideField(el, "maxAmount")).toBe("Enter more than 0, or choose Always.");
  });

  it("refuses Free under a 50% item limit", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, "maxPercent", "50");
    await press(el, "save-editor");
    expect(api.updateReason).not.toHaveBeenCalled();
    expect(besideField(el, "maxPercent")).toBe(
      "Free takes 100% off: raise this limit or untick Free.",
    );
    expect(button(el, "save-editor").disabled).toBe(true);
    await type(el, "maxPercent", "100");
    expect(besideField(el, "maxPercent")).toBe("");
    await type(el, "maxPercent", "50");
    await toggleAction(el, "comp");
    expect(besideField(el, "maxPercent")).toBe("");
    await press(el, "save-editor");
    expect(api.updateReason.mock.calls[0]![1]).toMatchObject({
      actions: ["discount_percent"],
      maxPercentBp: 5000,
    });
  });

  it("refuses Free under an item limit in Spanish", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    await press(el, "edit-c");
    await type(el, "maxPercent", "50");
    await press(el, "save-editor");
    expect(besideField(el, "maxPercent")).toBe(ES["adjustments.error.free_over_limit"]);
  });

  it("locks the kind while a save is in flight", async () => {
    const api = fakeApi({ updateReason: vi.fn(() => new Promise<AdjustmentReason>(() => {})) });
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect((field(el, "kind") as Named & { disabled: boolean }).disabled).toBe(true);
  });

  it.each([
    ["en", "Kind", ["Cancel", "Discount"]],
    ["es", ES["adjustments.field.kind"], [kindName("void", "es"), kindName("comp", "es")]],
  ] as const)(
    "asks for the kind first, as a segmented choice, in %s",
    async (locale, label, words) => {
      setLocale(locale);
      const el = await mount(fakeApi());
      await press(el, "edit-c");
      const kind = field(el, "kind") as Named & {
        label: string;
        options: { value: string; label: string }[];
      };
      expect(kind.tagName).toBe("WT-SEGMENTED-CONTROL");
      expect(kind.label).toBe(label);
      expect(kind.options).toEqual([
        { value: "void", label: words[0] },
        { value: "comp", label: words[1] },
      ]);
      expect(kind.value).toBe("comp");
      const form = modal(el)!.querySelector(".form")!;
      expect(form.firstElementChild).toBe(kind);
    },
  );

  it("shows only Kind, Name and Note required for a Void reason, with the Approve discounts line", async () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["en", "es"] });
    const el = await mount(fakeApi());
    await press(el, "edit-e");
    expect(field(el, "kind").value).toBe("void");
    expect(field(el, "name").value).toBe("Entry error");
    expect(field(el, "names-es").value).toBe("Keyed by mistake (es)");
    for (const name of ["applyRoles", "approverRoles", "maxPercent", "maxAmount"]) {
      expect(el.shadowRoot!.querySelector(`[name="${name}"]`), name).toBeNull();
    }
    expect(el.shadowRoot!.querySelector('input[name="actions"]')).toBeNull();
    expect(noteSwitch(el)).not.toBeNull();
    const describedBy = noteSwitch(el).getAttribute("aria-describedby")!;
    expect(
      field(el, "noteRequired").shadowRoot!.getElementById(describedBy)!.textContent!.trim(),
    ).toBe("The till asks for the note with “Say why”.");
    expect(modal(el)!.querySelector('[data-test="note-hint"]')).toBeNull();
    expect(modal(el)!.querySelector('[data-test="void-rule"]')!.textContent!.trim()).toBe(
      "Removing the charge of a dish the kitchen has started or served needs Approve discounts.",
    );
  });

  it("says the Void reason's lines in Spanish", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    await press(el, "edit-e");
    const describedBy = noteSwitch(el).getAttribute("aria-describedby")!;
    expect(
      field(el, "noteRequired").shadowRoot!.getElementById(describedBy)?.textContent?.trim(),
    ).toBe(ES["adjustments.field.note_required_void_hint"]);
    expect(modal(el)!.querySelector('[data-test="void-rule"]')!.textContent!.trim()).toBe(
      "Quitar el cargo de un plato que la cocina ya ha empezado o servido requiere Aprobar descuentos.",
    );
  });

  it.each([
    [
      "en",
      ["Most off one item", "Most off one bill, with this reason"],
      ["Free (100%)", "A percentage", "An amount"],
      "How it can be taken off",
      "Note required",
    ],
    [
      "es",
      [ES["adjustments.field.max_percent"], ES["adjustments.field.max_amount"]],
      [
        actionChoice("comp", "es"),
        actionChoice("discount_percent", "es"),
        actionChoice("discount_amount", "es"),
      ],
      ES["adjustments.field.actions"],
      ES["adjustments.field.note_required"],
    ],
  ] as const)(
    "shows the offers and both limits for a Comp reason (%s)",
    async (locale, labels, offers, offersLabel, noteLabel) => {
      setLocale(locale);
      const el = await mount(fakeApi());
      await press(el, "edit-c");
      const order = [...modal(el)!.querySelectorAll<Named & { label: string }>("[name]")]
        .map((each) => each.getAttribute("name"))
        .filter((name, index, all) => all.indexOf(name) === index);
      expect(order).toEqual([
        "kind",
        "name",
        "names-en",
        "actions",
        "approval",
        "maxPercent",
        "maxAmount",
        "noteRequired",
      ]);
      expect(
        ["maxPercent", "maxAmount"].map(
          (name) => (field(el, name) as Named & { label: string }).label,
        ),
      ).toEqual(labels);
      expect(
        ["comp", "discount_percent", "discount_amount"].map((action) =>
          actionBox(el, action).closest("label")!.textContent!.trim(),
        ),
      ).toEqual(offers);
      expect(modal(el)!.querySelector("fieldset.offers legend")!.textContent).toContain(
        offersLabel,
      );
      expect((field(el, "noteRequired") as Named & { label: string }).label).toBe(noteLabel);
      expect(modal(el)!.querySelector('[data-test="void-rule"]')).toBeNull();
      expect(modal(el)!.querySelector('[data-test="note-hint"]')).toBeNull();
    },
  );

  it.each([
    [
      "en",
      "No limit",
      "Counts every discount on the item.",
      "Counts the discounts with this reason on the bill.",
    ],
    [
      "es",
      ES["adjustments.no_limit"],
      ES["adjustments.field.max_percent_hint"],
      ES["adjustments.field.max_amount_hint"],
    ],
  ] as const)(
    "hints both limits and says an empty one is no limit (%s)",
    async (locale, none, item, bill) => {
      setLocale(locale);
      const el = await mount(fakeApi());
      await press(el, "edit-c");
      const percent = field(el, "maxPercent") as Named & { placeholder: string };
      const money = field(el, "maxAmount") as Named & { placeholder: string };
      expect([percent.placeholder, helpTip(el, "maxPercent").textContent!.trim()]).toEqual([
        none,
        item,
      ]);
      expect([money.placeholder, helpTip(el, "maxAmount").textContent!.trim()]).toEqual([
        none,
        bill,
      ]);
    },
  );

  it.each([
    [
      "en",
      [
        [
          "maxBillComp",
          "About most off one bill, all discounts",
          "0 means every discount on a bill needs approval.",
        ],
        ["maxPercent", "About most off one item", "Counts every discount on the item"],
        [
          "maxAmount",
          "About most off one bill, with this reason",
          "Counts the discounts with this reason on the bill.",
        ],
      ],
    ],
    [
      "es",
      [
        ["maxBillComp", ES["adjustments.limit.help_label"], ES["adjustments.limit.hint"]],
        [
          "maxPercent",
          ES["adjustments.field.max_percent_help_label"],
          ES["adjustments.field.max_percent_hint"],
        ],
        [
          "maxAmount",
          ES["adjustments.field.max_amount_help_label"],
          ES["adjustments.field.max_amount_hint"],
        ],
      ],
    ],
  ] as const)(
    "explains each limit in a help-mode bubble, not in a hint the placeholder hides (%s)",
    async (locale, fields) => {
      setLocale(locale);
      const el = await mount(fakeApi());
      await press(el, "edit-c");
      for (const [name, label, words] of fields) {
        const box = field(el, name) as Named & { updateComplete: Promise<unknown> };
        await box.updateComplete;
        expect(box.hasAttribute("hint"), name).toBe(false);
        expect(box.shadowRoot!.querySelector("[data-hint]"), name).toBeNull();
        const tip = helpTip(el, name);
        expect(tip.getAttribute("slot")).toBe("help");
        expect(tip.getAttribute("mode")).toBe("help-mode");
        expect(tip.dataset.test).toBe(`${name}-help`);
        expect(tip.getAttribute("aria-label")).toBe(label);
        expect(tip.textContent!.trim()).toContain(words);
      }
    },
  );

  it("clears the Comp fields when the kind changes to Void, and sends none", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await choose(el, "kind", "void");
    expect(el.shadowRoot!.querySelector('[name="applyRoles"]')).toBeNull();
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledWith("c", {
      name: "Complaint",
      names: { en: "Guest complaint", es: "Guest complaint (es)" },
      kind: "void",
      actions: ["cancel"],
      maxPercentBp: null,
      maxAmount: null,
      noteRequired: true,
    });
  });

  it("starts a Void reason turned Comp with nothing chosen, so it must be filled in", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await choose(el, "kind", "void");
    await choose(el, "kind", "comp");
    expect(actionBox(el, "comp").checked).toBe(false);
    expect(field(el, "approval").value).toBe("always");
    expect(el.shadowRoot!.querySelector('[name="maxAmount"]')).toBeNull();
    await press(el, "save-editor");
    expect(api.updateReason).not.toHaveBeenCalled();
    expect(besideField(el, "actions")).toBe("");
  });

  it("sends kind and limits", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-e");
    await choose(el, "kind", "comp");
    await toggleAction(el, "discount_amount");
    await choose(el, "approval", "limits");
    await type(el, "maxAmount", "12");
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledTimes(1);
    expect(api.updateReason.mock.calls[0]).toEqual([
      "e",
      {
        name: "Entry error",
        names: { en: "Keyed by mistake", es: "Keyed by mistake (es)" },
        kind: "comp",
        actions: ["discount_amount"],
        maxPercentBp: null,
        maxAmount: "12",
        noteRequired: false,
      },
    ]);
  });

  it.each([
    [false, "kind", "A venue keeps at least one cancel reason."],
    [true, "noteRequired", "A venue keeps at least one cancel reason that asks for a note."],
  ] as const)(
    "shows void_required under Kind, and under Note required with withNote (withNote=%s)",
    async (withNote, under, message) => {
      const el = await mount(
        fakeApi({
          updateReason: vi
            .fn()
            .mockRejectedValue({ code: "adjustment_reason.void_required", params: { withNote } }),
        }),
      );
      await press(el, "edit-e");
      await type(el, "name", "Wrong key");
      await press(el, "save-editor");
      expect(besideField(el, under)).toBe(message);
      expect(besideField(el, under === "kind" ? "noteRequired" : "kind")).toBe("");
      expect(await bottom(el)).toBe("");
      expect(button(el, "save-editor").disabled).toBe(false);
    },
  );

  it.each([
    [false, ES["adjustments.error.void_required"]],
    [true, ES["adjustments.error.void_required_note"]],
  ] as const)("says void_required in Spanish (withNote=%s)", async (withNote, message) => {
    setLocale("es");
    const el = await mount(
      fakeApi({
        updateReason: vi
          .fn()
          .mockRejectedValue({ code: "adjustment_reason.void_required", params: { withNote } }),
      }),
    );
    await press(el, "edit-e");
    await type(el, "name", "Error");
    await press(el, "save-editor");
    expect(besideField(el, withNote ? "noteRequired" : "kind")).toBe(message);
  });

  it("opens with every field of the reason, each with a semantic name", async () => {
    const el = await mount(fakeApi());
    await press(el, "edit-c");
    expect(modal(el)!.getAttribute("heading")).toBe("Edit discount reason");
    expect(field(el, "name").value).toBe("Complaint");
    expect(field(el, "names-en").value).toBe("Guest complaint");
    expect(field(el, "names-en").getAttribute("label")).toBe("Name · English");
    expect(modal(el)!.querySelector('[name="names-es"]')).toBeNull();
    expect(actionBox(el, "cancel")).toBeNull();
    expect(actionBox(el, "comp").checked).toBe(true);
    expect(actionBox(el, "discount_percent").checked).toBe(true);
    expect(actionBox(el, "discount_amount").checked).toBe(false);
    expect(field(el, "maxPercent").value).toBe("");
    expect(field(el, "maxAmount").value).toBe("30.00");
    expect(noteSwitch(el).checked).toBe(true);
    for (const input of modal(el)!.querySelectorAll(
      "wt-segmented-control, wt-input, wt-price-input, wt-combobox, input, wt-switch",
    )) {
      expect(input.getAttribute("name"), input.outerHTML).toMatch(/^[a-zA-Z]+(-[a-z]+)?$/);
    }
  });

  it("saves every field of an edit, then closes and reloads the list", async () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["en", "es"] });
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, "name", "Guest complaint ");
    await type(el, "names-es", "Serious complaint (es)");
    await toggleAction(el, "comp");
    await toggleAction(el, "discount_amount");
    await type(el, "maxPercent", "12,5");
    await type(el, "maxAmount", "45,5");
    noteSwitch(el).click();
    await settle(el);
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledWith("c", {
      name: "Guest complaint",
      names: { en: "Guest complaint", es: "Serious complaint (es)" },
      kind: "comp",
      actions: ["discount_percent", "discount_amount"],
      maxPercentBp: 1250,
      maxAmount: "45.5",
      noteRequired: false,
    });
    expect(modal(el)).toBeNull();
    expect(api.listReasons).toHaveBeenCalledTimes(2);
  });

  it("keeps every change made before the screen redraws", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    actionBox(el, "comp").click();
    actionBox(el, "discount_percent").click();
    actionBox(el, "discount_amount").click();
    const input = field(el, "names-en").shadowRoot!.querySelector("input")!;
    input.value = "Complaint about food";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await settle(el);
    await press(el, "save-editor");
    expect(api.updateReason.mock.calls[0]![1]).toMatchObject({
      actions: ["discount_amount"],
      names: { en: "Complaint about food", es: "Guest complaint (es)" },
    });
  });

  it("creates a reason; blank limits and blank translations are sent as none", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "add-comp");
    expect(modal(el)!.getAttribute("heading")).toBe("Add discount reason");
    await type(el, "name", "Birthday");
    await choose(el, "approval", "limits");
    await toggleAction(el, "discount_percent");
    await toggleAction(el, "discount_amount");
    await press(el, "save-editor");
    expect(api.createReason).toHaveBeenCalledWith({
      name: "Birthday",
      names: {},
      kind: "comp",
      actions: ["comp"],
      maxPercentBp: null,
      maxAmount: null,
      noteRequired: false,
    });
    expect(modal(el)).toBeNull();
  });

  it("keeps a translation in a language the venue no longer offers", async () => {
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    expect(el.shadowRoot!.querySelector('[name="names-es"]')).toBeNull();
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(api.updateReason.mock.calls[0]![1].names).toEqual({
      en: "Guest complaint",
      es: "Guest complaint (es)",
    });
  });

  it("explains an invalid submission beside each field, keeping the values", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "add-comp");
    await choose(el, "approval", "limits");
    await type(el, "maxPercent", "150");
    await type(el, "maxAmount", "12.345");
    await clearActions(el);
    await press(el, "save-editor");
    expect(api.createReason).not.toHaveBeenCalled();
    const expected = {
      name: EMPTY_REQUIRED,
      actions: "",
      maxPercent: "Enter a percentage above 0 and up to 100, with at most two decimals.",
      maxAmount: "Enter an amount above 0 with at most two decimals, such as 30.00.",
    };
    expect(await bottom(el)).toBe("");
    for (const [key, message] of Object.entries(expected)) {
      expect(besideField(el, key), key).toBe(message);
    }
    expect(field(el, "maxPercent").value).toBe("150");
    expect(modal(el)).not.toBeNull();
  });

  it.each([
    ["maxPercent", "abc", "Enter a percentage above 0 and up to 100, with at most two decimals."],
    ["maxAmount", "abc", "Enter an amount above 0 with at most two decimals, such as 30.00."],
  ])("refuses %s %j before sending anything", async (name, value, message) => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, name, value);
    await press(el, "save-editor");
    expect(besideField(el, name)).toBe(message);
    expect(api.updateReason).not.toHaveBeenCalled();
  });

  it.each([
    ["name", "name", "en", "Use at most 500 characters."],
    ["names-es", "names", "en", "Use at most 500 characters."],
    ["name", "name", "es", "Usa como máximo 500 caracteres."],
    ["names-en", "names", "es", "Usa como máximo 500 caracteres."],
  ])(
    "refuses a %s over 500 characters beside %s in %s, holding Save until it is 500",
    async (input, shownBeside, locale, message) => {
      setLocale(locale);
      if (input === "names-es")
        setContentLanguages({ defaultLanguage: "es", languages: ["en", "es"] });
      const api = fakeApi();
      const el = await mount(api);
      await press(el, "edit-c");
      await type(el, input, ` ${"a".repeat(501)} `);
      await press(el, "save-editor");
      expect(besideField(el, shownBeside)).toBe(message);
      expect(await bottom(el)).toBe("");
      expect(button(el, "save-editor").disabled).toBe(true);
      expect(api.updateReason).not.toHaveBeenCalled();
      await type(el, input, ` ${"a".repeat(500)} `);
      expect(besideField(el, shownBeside)).toBe("");
      expect(button(el, "save-editor").disabled).toBe(false);
      await press(el, "save-editor");
      const sent = api.updateReason.mock.calls[0]![1] as {
        name: string;
        names: Record<string, string>;
      };
      const language = input.replace("names-", "");
      expect(input === "name" ? sent.name : sent.names[language]).toBe("a".repeat(500));
    },
  );

  it("sends a whole number without decimals or leading zeros, as the route reads it", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-d");
    await type(el, "maxPercent", "7");
    await type(el, "maxAmount", "030");
    await press(el, "save-editor");
    expect(api.updateReason.mock.calls[0]![1]).toMatchObject({
      maxPercentBp: 700,
      maxAmount: "30",
    });
  });

  it("opens a reason with no limits with both limit fields empty", async () => {
    const el = await mount(
      fakeApi({ listReasons: vi.fn().mockResolvedValue([{ ...complaint, maxAmount: null }]) }),
    );
    await press(el, "edit-c");
    expect(field(el, "maxPercent").value).toBe("");
    expect(field(el, "maxAmount").value).toBe("");
  });

  it("sends one save while it is in flight, and Escape does not close the editor meanwhile", async () => {
    let finish!: (value: AdjustmentReason) => void;
    const api = fakeApi({
      updateReason: vi.fn(() => new Promise<AdjustmentReason>((resolve) => (finish = resolve))),
    });
    const el = await mount(api);
    await press(el, "edit-c");
    field(el, "name").focus();
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    const save = find(el, '[data-test="save-editor"]') as HTMLElement & { disabled: boolean };
    expect(save.disabled).toBe(true);
    save.click();
    await settle(el);
    await userEvent.keyboard("{Escape}");
    await settle(el);
    expect(modal(el)).not.toBeNull();
    expect(api.updateReason).toHaveBeenCalledTimes(1);
    finish(complaint);
    await settle(el);
    expect(modal(el)).toBeNull();
  });

  it("clears a field's error once the field is corrected and saved", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "add-comp");
    await type(el, "names-en", "Birthday guest");
    await clearActions(el);
    await press(el, "save-editor");
    expect(besideField(el, "name")).toBe(EMPTY_REQUIRED);
    await type(el, "name", "Birthday");
    await toggleAction(el, "comp");
    await press(el, "save-editor");
    expect(api.createReason).toHaveBeenCalledTimes(1);
  });

  it("puts the server's refusal of a field beside that field", async () => {
    const el = await mount(
      fakeApi({
        updateReason: vi.fn().mockRejectedValue({
          code: "management.request_invalid",
          params: { field: "maxPercentBp" },
        }),
      }),
    );
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    const message = "Enter a percentage above 0 and up to 100, with at most two decimals.";
    expect(besideField(el, "maxPercent")).toBe(message);
    expect(await bottom(el)).toBe("");
    expect(modal(el)).not.toBeNull();
  });

  it.each([
    ["management.request_invalid", "names", "Check the names in each language."],
    ["management.request_invalid", "kind", "Choose Cancel or Discount."],
    ["management.request_invalid", "noteRequired", "Choose whether staff must write a note."],
    ["adjustment_reason.invalid", "name", "Enter a name."],
    ["adjustment_reason.invalid", "names", "Check the names in each language."],
  ])("puts the %s refusal of %s beside it", async (code, fieldName, message) => {
    const el = await mount(
      fakeApi({
        updateReason: vi.fn().mockRejectedValue({ code, params: { field: fieldName } }),
      }),
    );
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(besideField(el, fieldName)).toBe(message);
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(false);
  });

  it.each([
    ["name", "en", "Use at most 500 characters."],
    ["names", "en", "Use at most 500 characters."],
    ["name", "es", "Usa como máximo 500 caracteres."],
    ["names", "es", "Usa como máximo 500 caracteres."],
  ])(
    "says the server's length limit beside the %s it refused (%s)",
    async (fieldName, locale, message) => {
      setLocale(locale);
      const el = await mount(
        fakeApi({
          updateReason: vi.fn().mockRejectedValue({
            code: "adjustment_reason.invalid",
            params: { field: fieldName, maxLength: 500 },
          }),
        }),
      );
      await press(el, "edit-c");
      await type(el, "name", "Edited complaint");
      await press(el, "save-editor");
      expect(besideField(el, fieldName)).toBe(message);
      expect(await bottom(el)).toBe("");
    },
  );

  it("shows a name already in use beside the name", async () => {
    const el = await mount(
      fakeApi({
        createReason: vi.fn().mockRejectedValue({
          code: "adjustment_reason.name_taken",
          params: { name: "Complaint" },
        }),
      }),
    );
    await press(el, "add-comp");
    await type(el, "name", "Complaint");
    await toggleAction(el, "comp");
    await press(el, "save-editor");
    expect(besideField(el, "name")).toBe("Another reason already has this name");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(false);
    expect(modal(el)).not.toBeNull();
  });

  it("explains any other refusal above Save and keeps the editor open", async () => {
    const el = await mount(
      fakeApi({
        updateReason: vi
          .fn()
          .mockRejectedValue({ code: "adjustment_reason.not_found", params: { reasonId: "c" } }),
      }),
    );
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(await bottom(el)).toBe("That reason could not be found. It may have been removed");
    expect(modal(el)).not.toBeNull();
  });

  it("closes a saved editor when refreshing the list fails, and says the list could not load", async () => {
    const api = fakeApi({
      listReasons: vi.fn().mockResolvedValueOnce(reasons).mockRejectedValue({ code: "x" }),
    });
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledTimes(1);
    expect(modal(el)).toBeNull();
    expect(readAlert(el)).toBe("The cancellations and discounts could not be loaded.");
  });

  it("closes on Cancel without saving", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await press(el, "cancel-editor");
    expect(modal(el)).toBeNull();
    const menu = el.shadowRoot!.activeElement;
    expect(menu?.tagName).toBe("WT-ROW-ACTIONS");
    expect(menu?.getAttribute("label")).toBe("Actions: Complaint");
    expect(api.updateReason).not.toHaveBeenCalled();
  });

  it("fills the limits with the dashboard's decimal mark, and sends them back unchanged", async () => {
    setLocale("es");
    const api = fakeApi({
      listReasons: vi
        .fn()
        .mockResolvedValue([{ ...complaint, actions: ["discount_percent"], maxPercentBp: 1250 }]),
    });
    const el = await mount(api);
    await press(el, "edit-c");
    expect(field(el, "maxPercent").value).toBe("12,5");
    expect(field(el, "maxAmount").value).toBe("30,00");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(api.updateReason.mock.calls[0]![1]).toMatchObject({
      maxPercentBp: 1250,
      maxAmount: "30.00",
    });
  });

  it.each([
    ["en", "Most off one bill, with this reason", "30.00", "before"],
    ["es", ES["adjustments.field.max_amount"], "30,00", "after"],
  ])(
    "shows the %s limit on a bill as a money field, the euro sign in it and not in its label",
    async (locale, label, value, side) => {
      setLocale(locale);
      const el = await mount(fakeApi());
      await press(el, "edit-c");
      const money = field(el, "maxAmount") as Named & {
        label: string;
        updateComplete: Promise<unknown>;
      };
      await money.updateComplete;
      expect(money.tagName).toBe("WT-PRICE-INPUT");
      expect(money.label).toBe(label);
      expect(money.value).toBe(value);
      const sign = money.shadowRoot!.querySelector("[part=currency]");
      expect(sign?.textContent).toBe("€");
      expect(money.shadowRoot!.querySelector("button")).toBeNull();
      const amount = money.shadowRoot!.querySelector<HTMLInputElement>("[part=amount]")!;
      const box = typedTextBox(amount);
      const signBox = sign!.getBoundingClientRect();
      const gap = side === "before" ? box.left - signBox.right : signBox.left - box.right;
      expect(gap).toBeGreaterThanOrEqual(-1);
      expect(gap).toBeLessThan(12);
      expect(helpTip(el, "maxAmount").textContent!.trim()).toBe(
        locale === "en"
          ? "Counts the discounts with this reason on the bill."
          : ES["adjustments.field.max_amount_hint"],
      );
    },
  );

  it("closes on Escape without saving", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    field(el, "name").focus();
    // Chromium delivers the native dialog's close event with the next animation frame, which can
    // come after the key press resolves and after `settle`.
    const closed = new Promise<void>((resolve) =>
      modal(el)!.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await settle(el);
    expect(modal(el)).toBeNull();
    expect(api.updateReason).not.toHaveBeenCalled();
  });

  it("saves when Enter is pressed in a text field", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    const input = field(el, "name").shadowRoot!.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await settle(el);
    expect(api.updateReason).toHaveBeenCalledTimes(1);
  });
});

describe("the editor's messages", () => {
  it("says nothing and keeps Save working before the first press, even with a field wrong", async () => {
    const el = await mount(fakeApi());
    await press(el, "add-comp");
    await choose(el, "approval", "limits");
    await type(el, "maxPercent", "150");
    for (const key of ["name", "actions", "maxPercent"]) expect(besideField(el, key), key).toBe("");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
  });

  it("marks the fields on a failed press, focuses the first and holds Save", async () => {
    const el = await mount(fakeApi());
    await press(el, "add-comp");
    await type(el, "names-en", "Birthday guest");
    await clearActions(el);
    await press(el, "save-editor");
    expect(besideField(el, "name")).toBe(EMPTY_REQUIRED);
    expect(besideField(el, "actions")).toBe("");
    const group = actionBox(el, "comp").closest("fieldset")!;
    expect(group.getAttribute("aria-describedby")).toBe("error-actions");
    const description = group.querySelector<HTMLElement>("#error-actions")!;
    expect(description.hidden).toBe(true);
    expect(description.textContent).toBe("Choose at least one action.");
    expect(getComputedStyle(group.querySelector("legend")!).color).toBe(
      getComputedStyle(group.querySelector(".required")!).color,
    );
    expect(actionBox(el, "comp").getAttribute("aria-invalid")).toBe("true");
    expect(await bottom(el)).toBe("");
    expect(el.shadowRoot!.activeElement).toBe(field(el, "name"));
    expect(button(el, "save-editor").disabled).toBe(true);
    expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
  });

  it("focuses the first action when the actions are the first thing wrong", async () => {
    const el = await mount(fakeApi());
    await press(el, "edit-c");
    await toggleAction(el, "comp");
    await toggleAction(el, "discount_percent");
    await press(el, "save-editor");
    expect(el.shadowRoot!.activeElement).toBe(actionBox(el, "comp"));
  });

  it("re-checks on every change: fixing every field brings Save back, breaking one holds it again", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "add-comp");
    await type(el, "names-en", "Birthday guest");
    await clearActions(el);
    await press(el, "save-editor");
    await type(el, "name", "Birthday");
    expect(besideField(el, "name")).toBe("");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(true);
    await toggleAction(el, "comp");
    expect(besideField(el, "actions")).toBe("");
    expect(actionBox(el, "comp").getAttribute("aria-invalid")).toBe("false");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(false);
    await choose(el, "approval", "limits");
    await type(el, "maxPercent", "150");
    expect(besideField(el, "maxPercent")).toBe(
      "Enter a percentage above 0 and up to 100, with at most two decimals.",
    );
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(true);
    await type(el, "maxPercent", "100");
    expect(button(el, "save-editor").disabled).toBe(false);
    await press(el, "save-editor");
    expect(api.createReason).toHaveBeenCalledTimes(1);
  });

  it("keeps Save working after the server refuses a field, and keeps the refusal until that field changes", async () => {
    const el = await mount(
      fakeApi({
        updateReason: vi.fn().mockRejectedValue({
          code: "management.request_invalid",
          params: { field: "maxPercentBp" },
        }),
      }),
    );
    await press(el, "edit-d");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(button(el, "save-editor").disabled).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(field(el, "maxPercent"));
    await type(el, "name", "Complaints");
    expect(besideField(el, "maxPercent")).toBe(
      "Enter a percentage above 0 and up to 100, with at most two decimals.",
    );
    expect(button(el, "save-editor").disabled).toBe(false);
    await type(el, "maxPercent", "20");
    expect(besideField(el, "maxPercent")).toBe("");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(false);
    await press(el, "save-editor");
    expect(besideField(el, "maxPercent")).toBe(
      "Enter a percentage above 0 and up to 100, with at most two decimals.",
    );
    expect(await bottom(el)).toBe("");
  });

  it("marks the main language field when the server refuses the names", async () => {
    const el = await mount(
      fakeApi({
        updateReason: vi
          .fn()
          .mockRejectedValue({ code: "adjustment_reason.invalid", params: { field: "names" } }),
      }),
    );
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(el.shadowRoot!.activeElement).toBe(field(el, "names-en"));
    await type(el, "names-en", "Serious complaint");
    expect(besideField(el, "names")).toBe("");
    expect(button(el, "save-editor").disabled).toBe(false);
  });

  it("says a refusal that names no field above Save and keeps Save working, until the next press", async () => {
    const api = fakeApi({
      updateReason: vi.fn().mockRejectedValueOnce({ code: "server.internal" }),
    });
    const el = await mount(api);
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(await bottom(el)).toBe("Request unsuccessful, please try again.");
    expect(button(el, "save-editor").disabled).toBe(false);
    for (const key of ["name", "actions", "maxPercent", "maxAmount"]) {
      expect(besideField(el, key), key).toBe("");
    }
    await type(el, "name", "");
    expect(await bottom(el)).toBe("Request unsuccessful, please try again.");
    await press(el, "save-editor");
    expect(await bottom(el)).toBe("");
    await type(el, "name", "Complaint corrected");
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledTimes(2);
    expect(modal(el)).toBeNull();
  });

  it("starts again when the editor is reopened", async () => {
    const el = await mount(
      fakeApi({ updateReason: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    );
    await press(el, "add-comp");
    await type(el, "names-en", "Birthday guest");
    await press(el, "save-editor");
    await press(el, "cancel-editor");
    await press(el, "add-comp");
    expect(besideField(el, "name")).toBe("");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save-editor").disabled).toBe(true);
    await press(el, "cancel-editor");
    await press(el, "edit-c");
    await type(el, "name", "Edited complaint");
    await press(el, "save-editor");
    expect(await bottom(el)).toBe("Request unsuccessful, please try again.");
    await press(el, "cancel-editor");
    await press(el, "edit-c");
    expect(await bottom(el)).toBe("");
  });

  it("marks a field in Spanish when the dashboard does", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    await press(el, "add-comp");
    await type(el, "names-en", "Birthday guest");
    await press(el, "save-editor");
    expect(besideField(el, "name")).toBe(EMPTY_REQUIRED);
    expect(await bottom(el)).toBe("");
  });
});

describe("deleting a reason", () => {
  type Dialog = HTMLElementTagNameMap["wt-delete-dialog"];
  const dialog = (el: AdjustmentReasonsScreen) =>
    el.shadowRoot!.querySelector<Dialog>('wt-delete-dialog[data-test="delete-reason"]');
  const inDialog = (el: AdjustmentReasonsScreen, selector: string) =>
    dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
  const confirm = (el: AdjustmentReasonsScreen) => inDialog(el, '[data-test="delete-confirm"]');
  const alert = (el: AdjustmentReasonsScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      '.reason-lists wt-banner[variant="floating-dismissible"]',
    )?.message;
  const refusal = (withNote: number | boolean): DeleteImpactRefusal => ({
    code: "adjustment_reason.void_required",
    params: { withNote: withNote ? 1 : 0 },
    targets: [],
  });

  async function confirmed(el: AdjustmentReasonsScreen): Promise<void> {
    await confirm(el).updateComplete;
    confirm(el).click();
    await settle(el);
  }

  it.each(["saved", "refused"] as const)(
    "shows the %s delete result after Forward",
    async (answer) => {
      history.replaceState(null, "", "/adjustment-reasons");
      let deliver!: () => void;
      let refuse!: (error: unknown) => void;
      const pending = new Promise<void>((resolve, reject) => {
        deliver = resolve;
        refuse = reject;
      });
      const api = fakeApi({
        deleteReason: vi.fn(() => pending),
        listReasons: vi
          .fn()
          .mockResolvedValueOnce(reasons)
          .mockResolvedValue([entryError, employee, retired]),
      });
      const el = await mount(api);
      await press(el, "edit-c");
      await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/c");
      history.back();
      await expect.poll(() => modal(el)).toBeNull();
      await press(el, "delete-c");
      await confirmed(el);
      expect(api.deleteReason).toHaveBeenCalledExactlyOnceWith("c");
      history.forward();
      await expect.poll(() => location.pathname).toBe("/adjustment-reasons/reason/c");
      expect(dialog(el)?.submitting).toBe(true);
      expect(modal(el)).toBeNull();

      if (answer === "refused") {
        refuse({ code: "server.internal" });
        await expect
          .poll(() => dialog(el)?.actionError)
          .toBe(tf("adjustments.delete_error", { reason: codeMessage("server.internal") }));
        inDialog(el, '[data-test="delete-cancel"]').click();
        await expect.poll(() => modal(el)?.getAttribute("heading")).toBe("Edit discount reason");
        expect(field(el, "name").value).toBe("Complaint");
      } else {
        deliver();
        await expect
          .poll(
            () =>
              el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
                'wt-banner[variant="floating-dismissible"]',
              )?.message,
          )
          .toBe("This reason is no longer available.");
        expect(location.pathname).toBe("/adjustment-reasons");
        expect(rowKeys(el)).not.toContain("c");
        expect(modal(el)).toBeNull();
      }
    },
  );

  it.each([
    { deleted: "c", after: [entryError, employee, retired], focus: "Actions: Employee discount" },
    { deleted: "o", after: [entryError, complaint, employee], focus: "Actions: Employee discount" },
  ])(
    "asks before deleting, names the reason, then deletes and reloads ($deleted, focus $focus)",
    async ({ deleted, after, focus }) => {
      const api = fakeApi({
        listReasons: vi.fn().mockResolvedValueOnce(reasons).mockResolvedValue(after),
      });
      const el = await mount(api);
      await press(el, `delete-${deleted}`);
      expect(api.watchReasonDeleteImpact).toHaveBeenCalledWith(
        expect.anything(),
        deleted,
        expect.any(Function),
      );
      const name = reasons.find((reason) => reason.id === deleted)!.name;
      const modal = dialog(el)!.shadowRoot!.querySelector("wt-modal") as HTMLElement & {
        heading: string;
      };
      expect(modal.heading).toBe(`Delete ${name}?`);
      expect(dialog(el)!.shadowRoot!.querySelector("[data-target]")).toBeNull();
      expect(confirm(el).disabled).toBe(false);
      expect(api.deleteReason).not.toHaveBeenCalled();
      await confirmed(el);
      expect(api.deleteReason).toHaveBeenCalledTimes(1);
      expect(api.deleteReason).toHaveBeenCalledWith(deleted);
      expect(dialog(el)).toBeNull();
      expect(api.listReasons).toHaveBeenCalledTimes(2);
      expect(rowKeys(el)).toEqual(after.map((reason) => reason.id));
      const focused = el.shadowRoot!.activeElement;
      expect(focused?.getAttribute("label")).toBe(focus);
    },
  );

  it("moves focus to Add discount reason when the last discount reason is deleted", async () => {
    const api = fakeApi({
      listReasons: vi
        .fn()
        .mockResolvedValueOnce([entryError, complaint])
        .mockResolvedValue([entryError]),
    });
    const el = await mount(api);
    await press(el, "delete-c");
    await confirmed(el);
    expect(rowKeys(el)).toEqual(["e"]);
    expect(el.shadowRoot!.activeElement?.getAttribute("data-test")).toBe("add-comp");
  });

  const buttonText = (el: AdjustmentReasonsScreen, test: string) =>
    inDialog(el, `[data-test="${test}"]`)?.textContent?.trim();

  /** The refused question is drawn like the Units in-use refusal: the shared window's own list. */
  async function expectRefusedLook(
    el: AdjustmentReasonsScreen,
    heading: string,
    key: StringKey,
  ): Promise<void> {
    const element = dialog(el)!;
    const root = element.shadowRoot!;
    const modal = root.querySelector("wt-modal") as HTMLElement & { heading: string };
    expect(modal.heading).toBe(heading);
    expect(modal.getAttribute("size")).toBe("compact");
    expect(element.hasAttribute("data-blocked")).toBe(false);
    expect(getComputedStyle(element).getPropertyValue("--wt-modal-compact-width")).toBe(
      getComputedStyle(el).getPropertyValue("--wt-modal-compact-width"),
    );
    expect(element.closeOnly).toBe(false);
    expect(root.querySelector("[data-target]")).toBeNull();
    expect(root.querySelector('slot[name="blocked-detail"]')).toBeNull();
    expect(element.querySelector('[slot="blocked-detail"]')).toBeNull();
    const group = root.querySelector('[data-group="refusals"]')!;
    expect(group.querySelector("h3")?.textContent?.trim()).toBe(t("adjustments.delete_refusals"));
    expect([...group.querySelectorAll("li")].map((li) => li.textContent?.trim())).toEqual([t(key)]);
    expect(root.querySelector("[data-note], [data-irreversible], [data-group=ends]")).toBeNull();
    expect(buttonText(el, "delete-cancel")).toBe(t("adjustments.cancel"));
    expect(buttonText(el, "delete-secondary")).toBe(t("adjustments.add.void"));
    const viewport: [number, number] = [innerWidth, innerHeight];
    await page.viewport(1280, 800);
    const [cancelBox, secondBox, deleteBox] = ["cancel", "secondary", "confirm"].map((name) =>
      inDialog(el, `[data-test="delete-${name}"]`).getBoundingClientRect(),
    ) as [DOMRect, DOMRect, DOMRect];
    await page.viewport(...viewport);
    expect(secondBox.left).toBeGreaterThanOrEqual(cancelBox.right);
    expect(deleteBox.left).toBeGreaterThanOrEqual(secondBox.right);
    expect(secondBox.top).toBeCloseTo(cancelBox.top, 0);
    expect(deleteBox.top).toBeCloseTo(cancelBox.top, 0);
    expect(buttonText(el, "delete-confirm")).toBe(t("adjustments.delete"));
    expect(confirm(el).disabled).toBe(true);
    expect(root.querySelector("[data-first-read-retry]")).toBeNull();
    expect(`${root.textContent}${element.textContent}`).not.toContain("then delete this one");
  }

  it("opens a replacement cancel reason with Note required after the impact refuses deletion", async () => {
    const el = await mount(
      fakeApi({
        watchReasonDeleteImpact: watchImpact(async () => impactOf(entryError, [refusal(1)])),
      }),
    );
    await press(el, "delete-e");
    await expectRefusedLook(el, "Delete Entry error?", "adjustments.delete_only_void_note");
    await userEvent.click(
      inDialog(el, '[data-test="delete-secondary"]').shadowRoot!.querySelector("button")!,
    );
    await settle(el);
    expect(dialog(el)).toBeNull();
    expect(field(el, "kind").value).toBe("void");
    expect(noteSwitch(el).checked).toBe(true);
  });

  it.each([
    [0, "adjustments.delete_only_void", "This is the venue's only cancel reason."],
    [
      1,
      "adjustments.delete_only_void_note",
      "This is the venue's only cancel reason that asks for a note.",
    ],
  ] as const)(
    "says only what failed when the last cancel reason cannot be deleted (withNote %s)",
    async (withNote, key, english) => {
      const api = fakeApi({
        watchReasonDeleteImpact: watchImpact(async () => impactOf(entryError, [refusal(withNote)])),
      });
      const el = await mount(api);
      await press(el, "delete-e");
      await expectRefusedLook(el, "Delete Entry error?", key);
      expect(t(key)).toBe(english);
      expect([
        buttonText(el, "delete-cancel"),
        buttonText(el, "delete-secondary"),
        buttonText(el, "delete-confirm"),
      ]).toEqual(["Cancel", "Add cancel reason", "Delete"]);
      expect(
        dialog(el)!.shadowRoot!.querySelector('[data-group="refusals"] h3')?.textContent?.trim(),
      ).toBe("Can't be deleted yet");
      confirm(el).shadowRoot!.querySelector("button")!.click();
      await settle(el);
      expect(api.deleteReason).not.toHaveBeenCalled();
    },
  );

  it.each([
    [true, "adjustments.delete_only_void_note"],
    [false, "adjustments.delete_only_void"],
  ] as const)(
    "keeps the question open and says what failed after a refused delete (withNote %s)",
    async (withNote, key) => {
      const api = fakeApi({
        deleteReason: vi
          .fn()
          .mockRejectedValue({ code: "adjustment_reason.void_required", params: { withNote } }),
      });
      const el = await mount(api);
      await press(el, "delete-e");
      await confirmed(el);
      await expectRefusedLook(el, "Delete Entry error?", key);
      expect(dialog(el)!.submitting).toBe(false);
      expect(api.deleteReason).toHaveBeenCalledTimes(1);
      expect(rowKeys(el)).toContain("e");
      await userEvent.click(
        inDialog(el, '[data-test="delete-secondary"]').shadowRoot!.querySelector("button")!,
      );
      await settle(el);
      expect(dialog(el)).toBeNull();
      expect(field(el, "kind").value).toBe("void");
      expect(noteSwitch(el).checked).toBe(withNote);
    },
  );

  it("hands keyboard focus to Cancel when the server refuses a Delete pressed with Enter", async () => {
    let refuse!: (reason: unknown) => void;
    const api = fakeApi({
      deleteReason: vi.fn(() => new Promise<void>((_, reject) => (refuse = reject))),
    });
    const el = await mount(api);
    await press(el, "delete-e");
    await confirm(el).updateComplete;
    const deleteButton = confirm(el).shadowRoot!.querySelector("button")!;
    deleteButton.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(dialog(el)!.submitting).toBe(true));

    refuse({ code: "adjustment_reason.void_required", params: { withNote: false } });
    await settle(el);
    expect(dialog(el)!.submitting).toBe(false);
    expect(deleteButton.disabled).toBe(true);
    const cancelButton = inDialog(el, '[data-test="delete-cancel"]').shadowRoot!.querySelector(
      "button",
    );
    await vi.waitFor(() => {
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      expect(focused).toBe(cancelButton);
    });
  });

  it("keeps a question whose Delete is on its way when a fresh read finds the reason gone", async () => {
    const liveData = new LiveData();
    let finish!: () => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(impactOf(complaint))
      .mockRejectedValue({ code: "adjustment_reason.not_found" });
    const api = fakeApi({
      liveData,
      watchReasonDeleteImpact: watchImpact(read),
      deleteReason: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))),
    });
    const el = await mount(api);
    try {
      await press(el, "delete-c");
      await confirmed(el);
      liveData.invalidate([{ type: "adjustment_reasons" }]);
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await settle(el);
      expect(dialog(el)).not.toBeNull();
      expect(alert(el)).toBeUndefined();
      finish();
      await settle(el);
      expect(dialog(el)).toBeNull();
      expect(alert(el)).toBeUndefined();
    } finally {
      liveData.clear();
    }
  });

  it("drops a delete accepted after the screen has gone", async () => {
    let finish!: () => void;
    const api = fakeApi({
      deleteReason: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))),
    });
    const el = await mount(api);
    await press(el, "delete-c");
    await confirmed(el);
    el.remove();
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.listReasons).toHaveBeenCalledTimes(1);
  });

  it("explains a delete refused for another cause", async () => {
    const api = fakeApi({ deleteReason: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const el = await mount(api);
    await press(el, "delete-c");
    await confirmed(el);
    expect(dialog(el)!.actionError).toBe(
      tf("adjustments.delete_error", { reason: codeMessage("server.internal") }),
    );
  });

  it("says why the question could not be read, and reads it again on Try again", async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(impactOf(complaint));
    const el = await mount(fakeApi({ watchReasonDeleteImpact: watchImpact(read) }));
    await press(el, "delete-c");
    expect(dialog(el)!.readError).toBe(
      tf("adjustments.delete_load_error", { reason: codeMessage("server.internal") }),
    );
    expect(confirm(el).disabled).toBe(true);
    inDialog(el, "[data-first-read-retry]").click();
    await settle(el);
    expect(read).toHaveBeenCalledTimes(2);
    expect(dialog(el)!.readError).toBe("");
    expect(confirm(el).disabled).toBe(false);
  });

  it("closes the question when the reason was deleted elsewhere", async () => {
    const api = fakeApi({
      watchReasonDeleteImpact: watchImpact(() =>
        Promise.reject({ code: "adjustment_reason.not_found" }),
      ),
    });
    const el = await mount(api);
    await press(el, "delete-c");
    expect(dialog(el)).toBeNull();
    expect(alert(el)).toBe(codeMessage("adjustment_reason.not_found"));
    expect(api.listReasons).toHaveBeenCalledTimes(2);
  });

  it("closes the question when the reason was deleted between the read and the confirm", async () => {
    const api = fakeApi({
      deleteReason: vi.fn().mockRejectedValue({ code: "adjustment_reason.not_found" }),
    });
    const el = await mount(api);
    await press(el, "delete-c");
    await confirmed(el);
    expect(dialog(el)).toBeNull();
    expect(alert(el)).toBe(codeMessage("adjustment_reason.not_found"));
    expect(api.listReasons).toHaveBeenCalledTimes(2);
  });

  it("sends one Delete while it is on its way", async () => {
    let finish!: () => void;
    const api = fakeApi({
      deleteReason: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))),
    });
    const el = await mount(api);
    await press(el, "delete-c");
    await confirm(el).updateComplete;
    confirm(el).click();
    confirm(el).click();
    await settle(el);
    expect(dialog(el)!.submitting).toBe(true);
    confirm(el).click();
    inDialog(el, '[data-test="delete-cancel"]').click();
    await settle(el);
    expect(api.deleteReason).toHaveBeenCalledTimes(1);
    expect(dialog(el)).not.toBeNull();
    finish();
    await settle(el);
    expect(dialog(el)).toBeNull();
  });

  it("drops a delete answered after its question was replaced", async () => {
    let refuse!: (error: unknown) => void;
    const api = fakeApi({
      deleteReason: vi
        .fn()
        .mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject))),
    });
    const el = await mount(api);
    await press(el, "delete-c");
    await confirmed(el);
    el.remove();
    hosts.at(-1)!.appendChild(el);
    await settle(el);
    await press(el, "delete-d");
    refuse({ code: "adjustment_reason.not_found" });
    await settle(el);
    expect(dialog(el)!.impact!.target.id).toBe("d");
    expect(dialog(el)!.actionError).toBe("");
    expect(alert(el)).toBeUndefined();
  });

  it("offers Delete after Edit in the row menu", async () => {
    const el = await mount(fakeApi());
    const menu = el.shadowRoot!.querySelector('tr[data-reason="c"] wt-row-actions')!;
    const actions = menu.querySelectorAll(":scope > :is(a[href], wt-button)");
    expect([...actions].map((item) => item.textContent!.trim())).toEqual(["Edit…", "Delete…"]);
  });
});

describe("the bill comp limit", () => {
  const LIMIT_INVALID = "Enter an amount of 0 or more with at most two decimals, such as 40.00.";
  const limit = (el: AdjustmentReasonsScreen) => field(el, "maxBillComp");
  const section = (el: AdjustmentReasonsScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="limit"]')!;
  const limitBottom = (el: AdjustmentReasonsScreen) =>
    section(el)
      .querySelector("wt-form-actions")!
      .shadowRoot!.querySelector("[data-error]")
      ?.textContent?.trim() ?? "";

  const saved = (el: AdjustmentReasonsScreen) =>
    el.shadowRoot!.querySelector('[data-test="limit-saved"]')?.textContent?.trim() ?? "";
  const withLimit = (maxBillComp: string | null, over: Record<string, unknown> = {}) =>
    fakeApi({
      getSettings: vi.fn().mockResolvedValue({ maxBillComp, revision: 4 }),
      ...over,
    });
  const body = (maxBillComp: string | null) => ({
    maxBillComp,
    revision: 4,
  });

  it("saves naming the revision its draft started from, even after a live update", async () => {
    const liveData = new LiveData();
    const api = withLimit("40.00", { liveData });
    const el = await mount(api);
    try {
      await type(el, "maxBillComp", "25");
      api.getSettings.mockResolvedValue({ ...body("50.00"), revision: 5 });
      liveData.invalidate([{ type: "settings.adjustments" }]);
      await expect.poll(() => api.getSettings.mock.calls.length).toBe(2);
      await el.updateComplete;
      expect(limit(el).value).toBe("25");
      await press(el, "save-limit");
      expect(api.saveSettings).toHaveBeenCalledWith(body("25.00"));
    } finally {
      liveData.clear();
    }
  });

  it("after a save it keeps editing on, the next save names the revision that save returned", async () => {
    const liveData = new LiveData();
    let resolve!: (value: unknown) => void;
    const result = new Promise((done) => {
      resolve = done;
    });
    const api = withLimit("40.00", {
      liveData,
      saveSettings: vi
        .fn()
        .mockReturnValueOnce(result)
        .mockImplementation(async (value) => value),
    });
    const el = await mount(api);
    try {
      await type(el, "maxBillComp", "25");
      await press(el, "save-limit");
      await type(el, "maxBillComp", "30");
      api.getSettings.mockResolvedValue({ ...body("25.00"), revision: 5 });
      resolve({ ...body("25.00"), revision: 5 });
      await expect.poll(() => api.getSettings.mock.calls.length).toBe(2);
      api.getSettings.mockResolvedValue({ ...body("50.00"), revision: 6 });
      liveData.invalidate([{ type: "settings.adjustments" }]);
      await expect.poll(() => api.getSettings.mock.calls.length).toBe(3);
      await el.updateComplete;
      await press(el, "save-limit");
      expect(api.saveSettings).toHaveBeenLastCalledWith({ ...body("30.00"), revision: 5 });
    } finally {
      liveData.clear();
    }
  });

  it("keeps the draft and explains a clash, then saves over it", async () => {
    const api = withLimit("40.00");
    api.saveSettings.mockRejectedValueOnce({
      code: "settings.out_of_date",
      params: { module: "adjustments", revision: 5 },
    });
    const el = await mount(api);
    await type(el, "maxBillComp", "25");
    api.getSettings.mockResolvedValue({ ...body("50.00"), revision: 5 });
    await press(el, "save-limit");
    await expect.poll(() => api.getSettings.mock.calls.length).toBe(2);
    await el.updateComplete;
    expect(limit(el).value).toBe("25");
    expect(limitBottom(el)).toBe(codeMessage("settings.out_of_date"));
    await press(el, "save-limit");
    expect(api.saveSettings).toHaveBeenLastCalledWith({ ...body("25.00"), revision: 5 });
  });

  it("keeps the clash revision across a later live update and more typing", async () => {
    const liveData = new LiveData();
    const api = withLimit("40.00", { liveData });
    api.saveSettings.mockRejectedValueOnce({
      code: "settings.out_of_date",
      params: { module: "adjustments", revision: 5 },
    });
    const el = await mount(api);
    try {
      await type(el, "maxBillComp", "25");
      api.getSettings.mockResolvedValue({ ...body("50.00"), revision: 5 });
      await press(el, "save-limit");
      await expect.poll(() => api.getSettings.mock.calls.length).toBe(2);
      api.getSettings.mockResolvedValue({ ...body("60.00"), revision: 6 });
      liveData.invalidate([{ type: "settings.adjustments" }]);
      await expect.poll(() => api.getSettings.mock.calls.length).toBe(3);
      await type(el, "maxBillComp", "30");
      await press(el, "save-limit");
      expect(api.saveSettings).toHaveBeenLastCalledWith({ ...body("30.00"), revision: 5 });
    } finally {
      liveData.clear();
    }
  });

  it.each([
    {
      locale: "en",
      heading: "All discounts on one bill",
      label: "Most off one bill, all discounts",
      placeholder: "No limit",
      hint: "Leave blank for no limit. 0 means every discount on a bill needs approval.",
      value: "40.00",
      save: "Save limit",
    },
    {
      locale: "es",
      heading: ES["adjustments.limit.heading"],
      label: ES["adjustments.limit.field"],
      placeholder: ES["adjustments.no_limit"],
      hint: ES["adjustments.limit.hint"],
      value: "40,00",
      save: ES["adjustments.limit.save"],
    },
  ])(
    "in $locale, shows the saved amount and who can approve past it, labelled and hinted",
    async ({ locale, heading, label, placeholder, hint, value, save }) => {
      setLocale(locale);
      const el = await mount(withLimit("40.00"));
      expect(section(el).querySelector("h2")!.textContent!.trim()).toBe(heading);
      const input = limit(el) as Named & {
        label: string;
        placeholder: string;
        updateComplete: Promise<unknown>;
      };
      await input.updateComplete;
      expect(input.tagName).toBe("WT-PRICE-INPUT");
      expect(input.value).toBe(value);
      expect(input.label).toBe(label);
      expect(input.placeholder).toBe(placeholder);
      expect(helpTip(el, "maxBillComp").textContent!.trim()).toBe(hint);
      expect(input.shadowRoot!.querySelector("[part=currency]")).not.toBeNull();
      expect(section(el).querySelector('[data-test="limit-explained"]')).toBeNull();
      expect(button(el, "save-limit").textContent!.trim()).toBe(save);
    },
  );

  it("shows an empty amount when the venue sets no limit", async () => {
    const el = await mount(withLimit(null));
    expect(limit(el).value).toBe("");
  });

  it("shows euros for a Spanish amount but not for the no-limit placeholder", async () => {
    setLocale("es");
    const el = await mount(withLimit(null));
    const root = limit(el).shadowRoot!;
    const sign = () => root.querySelector("[part=currency]")!;
    expect(sign().checkVisibility({ visibilityProperty: true })).toBe(false);
    const input = root.querySelector("input")!;
    await userEvent.click(input);
    await userEvent.keyboard("12,5");
    expect(input.value).toBe("12,5");
    expect(sign().checkVisibility({ visibilityProperty: true })).toBe(true);
    await userEvent.clear(input);
    expect(sign().checkVisibility({ visibilityProperty: true })).toBe(false);
  });

  it("saves a €40.00 bill limit", async () => {
    const api = withLimit(null);
    const el = await mount(api);
    await type(el, "maxBillComp", "40");
    await press(el, "save-limit");
    expect(api.saveSettings.mock.calls[0]![0]).toEqual({
      maxBillComp: "40.00",
      revision: 4,
    });
    expect(api.getSettings).toHaveBeenCalledTimes(2);
    expect(saved(el)).toBe("Limit saved.");
    expect(limitBottom(el)).toBe("");
  });

  it.each([
    ["40", "40.00"],
    ["12,5", "12.50"],
    ["12.34", "12.34"],
    ["0.01", "0.01"],
    ["007", "7.00"],
    [" 7 ", "7.00"],
  ])("saves %j as %j", async (typed, money) => {
    const api = withLimit(null);
    const el = await mount(api);
    await type(el, "maxBillComp", typed);
    await press(el, "save-limit");
    expect(api.saveSettings).toHaveBeenCalledWith(body(money));
  });

  it("clears the amount to no limit", async () => {
    const api = withLimit("40.00");
    const el = await mount(api);
    await type(el, "maxBillComp", "");
    await press(el, "save-limit");
    expect(api.saveSettings).toHaveBeenCalledWith(body(null));
  });

  it("shows the limit the refresh reads after a save", async () => {
    const api = withLimit(null, {
      getSettings: vi.fn().mockResolvedValueOnce(body(null)).mockResolvedValue(body("25.00")),
    });
    const el = await mount(api);
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    expect(limit(el).value).toBe("25.00");
  });

  it("reads the limit first as the person's own request, and passively after a save", async () => {
    const background = { getSettings: vi.fn().mockResolvedValue(body("15.00")) };
    const api = fakeApi({ background });
    const el = await mount(api);
    expect(api.getSettings).toHaveBeenCalledTimes(1);
    await type(el, "maxBillComp", "16");
    await press(el, "save-limit");
    expect(background.getSettings).toHaveBeenCalledTimes(1);
  });

  it("says nothing and keeps Save working before the first press, even with the value wrong", async () => {
    const el = await mount(withLimit(null));
    await type(el, "maxBillComp", "abc");
    expect(besideField(el, "maxBillComp")).toBe("");
    expect(limitBottom(el)).toBe("");
    expect(button(el, "save-limit").disabled).toBe(false);
  });

  it.each(["12.345", "abc", "-5", "1e2", "1234567890"])(
    "refuses %j beside the field, focuses it, and holds Save until it is fixed",
    async (typed) => {
      const api = withLimit(null);
      const el = await mount(api);
      await type(el, "maxBillComp", typed);
      await press(el, "save-limit");
      expect(api.saveSettings).not.toHaveBeenCalled();
      expect(besideField(el, "maxBillComp")).toBe(LIMIT_INVALID);
      expect(limitBottom(el)).toBe("");
      expect(el.shadowRoot!.activeElement).toBe(limit(el));
      expect(button(el, "save-limit").disabled).toBe(true);
      expect(limit(el).value).toBe(typed);
      await type(el, "maxBillComp", "20");
      expect(besideField(el, "maxBillComp")).toBe("");
      expect(limitBottom(el)).toBe("");
      expect(button(el, "save-limit").disabled).toBe(false);
      await press(el, "save-limit");
      expect(api.saveSettings).toHaveBeenCalledWith(body("20.00"));
    },
  );

  it.each([["maxBillComp", LIMIT_INVALID]])(
    "maps a refusal naming %s to its field, keeps Save working, and clears it on a change",
    async (named, message) => {
      const el = await mount(
        withLimit(null, {
          saveSettings: vi.fn().mockRejectedValue({
            code: "management.request_invalid",
            params: { field: named },
          }),
        }),
      );
      await type(el, "maxBillComp", "20");
      await press(el, "save-limit");
      expect(besideField(el, named)).toBe(message);
      expect(limitBottom(el)).toBe("");
      expect(el.shadowRoot!.activeElement).toBe(field(el, named));
      expect(button(el, "save-limit").disabled).toBe(false);
      expect(saved(el)).toBe("");
      await type(el, "maxBillComp", "25");
      expect(besideField(el, named)).toBe("");
      expect(limitBottom(el)).toBe("");
      await press(el, "save-limit");
      expect(besideField(el, named)).toBe(message);
      expect(limitBottom(el)).toBe("");
    },
  );

  it("says any other refusal above Save, keeps Save working, and says it until the next press", async () => {
    const api = withLimit(null, {
      saveSettings: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(body("20.00")),
    });
    const el = await mount(api);
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    expect(limitBottom(el)).toBe("Request unsuccessful, please try again.");
    expect(besideField(el, "maxBillComp")).toBe("");
    expect(button(el, "save-limit").disabled).toBe(false);
    await press(el, "save-limit");
    expect(limitBottom(el)).toBe("");
    expect(api.saveSettings).toHaveBeenCalledTimes(2);
  });

  it("treats a failed refresh after a save as a load failure, not a failed save", async () => {
    const api = withLimit(null, {
      getSettings: vi.fn().mockResolvedValueOnce(body(null)).mockRejectedValue({ code: "x" }),
    });
    const el = await mount(api);
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
    expect(limitBottom(el)).toBe("");
    expect(readAlert(el)).toBe("The bill’s discount limit could not be loaded.");
    expect(alert(el)).toBe("");
    expect(limit(el).value).toBe("20.00");
  });

  it("says the limit could not be loaded, apart from the reasons, and offers no field", async () => {
    const el = await mount(
      withLimit(null, { getSettings: vi.fn().mockRejectedValue({ code: "x" }) }),
    );
    expect(readAlert(el)).toBe("The bill’s discount limit could not be loaded.");
    expect(alert(el)).toBe("");
    expect(el.shadowRoot!.querySelector('[name="maxBillComp"]')).toBeNull();
    expect(el.shadowRoot!.querySelector('[name="billApproverRoles"]')).toBeNull();
    expect(rowKeys(el)).toEqual(["e", "c", "d", "o"]);
  });

  it("sends one save while it is in flight, holding the amount field", async () => {
    let finish!: (value: unknown) => void;
    const api = withLimit(null, {
      saveSettings: vi.fn(() => new Promise((resolve) => (finish = resolve))),
    });
    const el = await mount(api);
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    expect(button(el, "save-limit").disabled).toBe(true);
    expect((limit(el) as Named & { disabled: boolean }).disabled).toBe(true);
    await press(el, "save-limit");
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
    finish(body("20.00"));
    await settle(el);
    expect(button(el, "save-limit").disabled).toBe(true);
    expect((limit(el) as Named & { disabled: boolean }).disabled).toBe(false);
  });

  it("saves when Enter is pressed in the amount", async () => {
    const api = withLimit(null);
    const el = await mount(api);
    await type(el, "maxBillComp", "20");
    const input = limit(el).shadowRoot!.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await settle(el);
    expect(api.saveSettings).toHaveBeenCalledWith(body("20.00"));
  });

  it("says nothing of a wrong value typed after a save until Save is pressed again", async () => {
    const el = await mount(withLimit(null));
    await type(el, "maxBillComp", "abc");
    await press(el, "save-limit");
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    await type(el, "maxBillComp", "abc");
    expect(besideField(el, "maxBillComp")).toBe("");
    expect(limitBottom(el)).toBe("");
    expect(button(el, "save-limit").disabled).toBe(false);
  });

  it("drops the could-not-load alert once a later read of the limit succeeds", async () => {
    const api = withLimit(null, {
      getSettings: vi
        .fn()
        .mockResolvedValueOnce(body(null))
        .mockRejectedValueOnce({ code: "x" })
        .mockResolvedValue(body("25.00")),
    });
    const el = await mount(api);
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    expect(readAlert(el)).toBe("The bill’s discount limit could not be loaded.");
    await type(el, "maxBillComp", "25");
    await press(el, "save-limit");
    expect(readAlert(el)).toBe("");
    expect(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).toBeNull();
  });

  it("drops the saved note once the amount changes again", async () => {
    const el = await mount(withLimit(null));
    await type(el, "maxBillComp", "20");
    await press(el, "save-limit");
    expect(saved(el)).toBe("Limit saved.");
    await type(el, "maxBillComp", "25");
    expect(saved(el)).toBe("");
    await press(el, "save-limit");
    expect(saved(el)).toBe("Limit saved.");
    await type(el, "maxBillComp", "30");
    expect(saved(el)).toBe("");
  });
});

for (const locale of ["en", "es"]) {
  it(`decimal input percentage limits follow ${locale}`, async () => {
    setLocale(locale);
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-d");
    const control = field(el, "maxPercent") as Named & { updateComplete: Promise<unknown> };
    await control.updateComplete;
    const native = control.shadowRoot!.querySelector("input")!;
    native.focus();
    for (const separator of [".", ","]) {
      await type(el, "maxPercent", `12${separator}50`);
      await control.updateComplete;
      expect(native.value).toBe(locale === "es" ? "12,50" : "12.50");
    }
    native.blur();
    await control.updateComplete;
    expect(native.value).toBe(locale === "es" ? "12,5" : "12.5");
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledWith(
      "d",
      expect.objectContaining({ maxPercentBp: 1250 }),
    );
  });
}

it.each([
  ["en-GB", "Valencian"],
  ["es-ES", "Valenciano"],
])("names Valencian within the reason label in %s", async (locale, name) => {
  setContentLanguages({ defaultLanguage: "ca-ES-valencia", languages: ["ca-ES-valencia"] });
  const el = await mount(fakeApi());
  setLocale(locale!);
  await press(el, "edit-c");
  expect(field(el, "names-ca-ES-valencia").getAttribute("label")).toContain(name);
});

describe("permission-based limits", () => {
  it.each([false, true])(
    "creates a Comp reason with a zero limit (kind round trip=%s)",
    async (roundTrip) => {
      const api = fakeApi();
      const el = await mount(api);
      await press(el, "add-comp");
      if (roundTrip) {
        await choose(el, "kind", "void");
        await choose(el, "kind", "comp");
      }
      await type(el, "name", "Celebration");
      await press(el, "save-editor");
      expect(api.createReason).toHaveBeenCalledWith({
        name: "Celebration",
        names: {},
        kind: "comp",
        actions: ["comp", "discount_percent", "discount_amount"],
        maxPercentBp: null,
        maxAmount: "0",
        noteRequired: false,
      });
    },
  );

  it("saves Always as a zero amount limit", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await press(el, "edit-c");
    await choose(el, "approval", "always");
    expect(button(el, "save-editor").disabled).toBe(false);
    await press(el, "save-editor");
    expect(api.updateReason).toHaveBeenCalledWith("c", {
      name: complaint.name,
      names: complaint.names,
      kind: "comp",
      actions: complaint.actions,
      maxPercentBp: null,
      maxAmount: "0",
      noteRequired: true,
    });
  });

  it("shows no role fields", async () => {
    const el = await mount(fakeApi());
    await press(el, "edit-c");
    expect(modal(el)!.querySelector('[name="applyRoles"], [name="approverRoles"]')).toBeNull();
    expect(el.shadowRoot!.querySelector('[name="billApproverRoles"]')).toBeNull();
  });

  it("a zero bill limit is valid", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await type(el, "maxBillComp", "0.00");
    expect(button(el, "save-limit").disabled).toBe(false);
    await press(el, "save-limit");
    expect(api.saveSettings).toHaveBeenCalledWith({ maxBillComp: "0.00", revision: 4 });
  });
});

it("enables Save when a suggestion is rejected without changing the name", async () => {
  const api = fakeApi();
  const el = await mount(api);
  const reviewedNames = {
    edits: [{ language: "es", text: "Guest complaint (es)", suggestionId: "offer" }],
  };
  let reject!: () => void;
  let reviewed = false;
  el.nameTranslations = () => ({
    review: () => (reviewed ? { reviewedNames } : {}),
    render(_languages, _name, names, _busy, change) {
      reject = () => {
        reviewed = true;
        change(names);
      };
      return html``;
    },
  });
  await press(el, "edit-c");
  expect(button(el, "save-editor").disabled).toBe(true);
  reject();
  await el.updateComplete;
  expect(button(el, "save-editor").disabled).toBe(false);
  await press(el, "save-editor");
  expect(api.updateReason).toHaveBeenCalledWith("c", expect.objectContaining({ reviewedNames }));
});

it("keeps only the main language field when regional versions are enabled", async () => {
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "en-US", "es"] });
  const el = await mount(fakeApi());
  await press(el, "edit-c");
  expect(find(el, '[name="names-en"]')).not.toBeNull();
  expect(find(el, '[name="names-es"]')).toBeNull();
  expect(find(el, '[name="names-en-US"]')).toBeNull();
});
