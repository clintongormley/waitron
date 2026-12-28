import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import { packWithoutKey, plainPdf, recoveryPackPdf } from "../../test/recovery-pack-pdf.js";
import { afterEach, expect, it, vi } from "vitest";
import type { ModuleRecoveryPreparationRequest } from "@waitron/module/src/setup-contract.js";
import { SETUP_MODULES } from "@waitron/dashboard-modules/setup";
import type { LeaveController } from "@waitron/ui";
import type { WtMasterKeyInput } from "@waitron/ui/src/components/wt-master-key-input.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import { masterKeyFieldWords } from "../i18n/master-key-words.js";
import {
  checkPreview as preview,
  cleanupWidgets,
  fakeRecoveryBox,
  expectRestoreReveals,
  mountWithLeave,
  phoneScreen,
  plain,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import { encodeMasterKeyCode } from "@waitron/shared";
import { en, es, type StringKey } from "../i18n/strings.js";
import {
  canRestore,
  createRecoveryEntry,
  recoveryBinding,
  recoveryEvidence,
} from "./recovery-entry.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import "./restore-check.js";

/** The fiscal module's own words for the countdown; an import would typecheck its sources here. */
const [restoreWaitWords] = Object.values(
  import.meta.glob<Record<"en" | "es", { continuesIn: string }>>(
    "../../../../packages/fiscal-verifactu/src/setup/recovery-hour-words.ts",
    { eager: true, import: "restoreWaitWords" },
  ),
);

const { sourceId: SOURCE_ID, createdAt: CREATED } = preview();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
});

async function mount(props: Partial<SetupRestoreCheck> = {}) {
  const checkSource = vi.fn<(eventId: string) => Promise<void>>(async () => {});
  const prepare = vi.fn(async () => ({}));
  const { el, host, discard } = await mountWithLeave<SetupRestoreCheck>("setup-restore-check", {
    preview: preview(),
    source: "file",
    masterKey: "the page's master key",
    prepare,
    checkSource,
    ...props,
  });
  const shell = host.firstElementChild as HTMLElement & { leave: LeaveController };
  const unsaved = () => shell.leave.coordinator.isDirty([el]);
  return { el, checkSource, prepare, unsaved, discard };
}

const q = <T extends Element = HTMLElement>(el: SetupRestoreCheck, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const text = (node: Node | null | undefined) => node?.textContent?.replace(/\s+/g, " ").trim();
const OTHER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(9));
const TICKS = ["newer", "off", "alone"] as const;
const tick = (el: SetupRestoreCheck, id: (typeof TICKS)[number]) =>
  q<HTMLInputElement>(el, `#restore-before-${id}`)!;
const buttons = (el: SetupRestoreCheck) =>
  [...el.shadowRoot!.querySelectorAll("wt-button")].map((button) => text(button));

async function bottomOf(el: SetupRestoreCheck): Promise<string> {
  const actions = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

async function press(el: SetupRestoreCheck, test: string): Promise<void> {
  q(el, `[data-test=${test}]`)!.click();
  await el.updateComplete;
}

/** Whether closing the browser tab would first ask about unsaved changes. */
function closingAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** The Spanish catalogue's words for `key`, which must differ from the English. */
function spanish(key: StringKey): string {
  expect(es[key], key).not.toBe(en[key]);
  return es[key];
}

function errorUnder(input: HTMLInputElement): string | undefined {
  return text(input.closest("li")!.querySelector(".error"));
}

it("shows whose backup it is, when it was made and what will be missing", async () => {
  const { el } = await mount();
  const h1 = q(el, "h1")!;
  expect(text(h1)).toBe("Restore this backup?");
  expect(h1.getAttribute("tabindex")).toBe("-1");
  expect(text(el.shadowRoot)).toContain(
    "This box gets the menu, staff, settings and sales in this backup. Anything already on it is replaced.",
  );
  const facts = text(q(el, "dl.details"));
  expect(facts).toContain("Casa Delgado");
  expect(facts).toContain("Casa Delgado S.L. (B12345674)");
  expect(facts).toContain(localTime(CREATED, "absolute")!);
  expect(facts).toContain(
    `Sales and changes made after ${localTime(CREATED, "absolute")} are not in this backup.`,
  );
  expect(facts).toContain("The tax agency may not have those sales either.");
  expect(q(el, "wt-disclosure")!.getAttribute("heading")).toBe("More about this backup");

  const group = q(el, "fieldset.tick-list")!;
  expect(text(group.querySelector("legend"))).toBe("Before you restore");
  expect(text(q(el, "h2"))).toBe("Before you restore");
  expect(TICKS.map((id) => text(tick(el, id).closest("label")))).toEqual([
    "No other working box has newer sales.*",
    "The old box and any spare box are switched off.*",
    "Nobody else is setting up or restoring a box for this business.*",
  ]);
  expect(TICKS.every((id) => tick(el, id).required && !tick(el, id).checked)).toBe(true);
  expect(TICKS.every((id) => errorUnder(tick(el, id)) === undefined)).toBe(true);
  expect(q(el, "wt-master-key-input")).toBeNull();
  expect(q(el, "[data-test=old-box-heading]")).toBeNull();
  expect(buttons(el)).toEqual(["Back", "Restore backup"]);
  expect(await bottomOf(el)).toBe("");
});

it("pressing Restore with nothing ticked marks each tick and counts them", async () => {
  const { el, checkSource, prepare } = await mount();
  await press(el, "restore");
  expect(TICKS.map((id) => errorUnder(tick(el, id)))).toEqual([
    "Confirm that no other working box has newer sales.",
    "Confirm that the old box and any spare are switched off.",
    "Confirm that nobody else is setting up or restoring a box for this business.",
  ]);
  expect(TICKS.map((id) => tick(el, id).getAttribute("aria-invalid"))).toEqual([
    "true",
    "true",
    "true",
  ]);
  expect(await bottomOf(el)).toBe("3 fields are not valid.");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(tick(el, "newer")));
  expect(checkSource).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();

  tick(el, "off").click();
  await el.updateComplete;
  expect(errorUnder(tick(el, "off"))).toBeUndefined();
  expect(await bottomOf(el)).toBe("2 fields are not valid.");
});

const restoreDisabled = (el: SetupRestoreCheck) =>
  q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!.disabled;

it("Restore works before the first press, is greyed after a press that fails, and works again once every answer is given", async () => {
  const prepare = fakeBox();
  const checkSource = vi
    .fn<(eventId: string) => Promise<void>>()
    .mockRejectedValueOnce({ code: "restore.stream_source_unchecked" })
    .mockResolvedValue(undefined);
  const { el } = await mount({
    prepare,
    checkSource,
    otherKey: {},
    preview: preview({ successorNodeId: null }),
  });
  const confirmed = confirmations(el);
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  expect(restoreDisabled(el)).toBe(false);
  await press(el, "restore");
  expect(await bottomOf(el)).toBe("4 fields are not valid.");
  await typeMasterKey(el, "");
  await el.updateComplete;
  expect(await bottomOf(el)).toBe("5 fields are not valid.");
  expect(restoreDisabled(el)).toBe(true);
  for (const id of TICKS) {
    tick(el, id).click();
    await el.updateComplete;
    expect(restoreDisabled(el)).toBe(true);
  }
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  expect(restoreDisabled(el)).toBe(true);
  q(el, "[data-test=successor-gone]")!.click();
  await el.updateComplete;
  expect(restoreDisabled(el)).toBe(false);

  await press(el, "restore");
  await vi.waitFor(() => expect(q(el, "[data-test=main]")).not.toBeNull());
  expect(q(el, "[data-test=restore]")).toBeNull();
  expect(checkSource).toHaveBeenCalledOnce();
  await press(el, "main");
  await vi.waitFor(() =>
    expect(
      q<WtMasterKeyInput>(el, "wt-master-key-input")!
        .shadowRoot!.querySelector('[name="master-key"]')!
        .shadowRoot!.querySelector("input")!.value,
    ).toBe(OTHER_KEY),
  );
  expect(restoreDisabled(el)).toBe(false);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
});

it("a backup the box cannot use offers only another backup", async () => {
  const { el } = await mount({ preview: preview({ fiscalSelection: undefined }) });
  expect(text(q(el, "h1"))).toBe("This box cannot restore this backup");
  expect(text(q(el, "[data-test=cannot-reason]"))).toBe(
    "It cannot use the backup's invoicing settings.",
  );
  expect(q(el, "[data-test=cannot-reason] svg")).not.toBeNull();
  const facts = text(q(el, "dl.details"));
  expect(facts).toContain("Casa Delgado S.L. (B12345674)");
  expect(facts).not.toContain("not in this backup");
  expect(q(el, ".loss")).toBeNull();
  expect(q(el, "input[type=checkbox]")).toBeNull();
  expect(buttons(el)).toEqual(["Choose another backup"]);
  expect(q(el, "wt-button")!.getAttribute("variant")).toBe("primary");

  const back = vi.fn();
  const another = vi.fn();
  el.addEventListener("restore-check-back", back);
  el.addEventListener("choose-another-backup", another);
  await press(el, "another");
  expect(another).toHaveBeenCalledOnce();
  expect(back).not.toHaveBeenCalled();
});

it("keeps 12 px between the reason a backup cannot be restored and the button", async () => {
  const { el } = await mount({ preview: preview({ fiscalSelection: undefined }) });
  const button = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "[data-test=another]")!;
  await button.updateComplete;
  await bottomOf(el);
  const sentence = box(el, "[data-test=cannot-reason]");
  expect(button.getBoundingClientRect().top - sentence.bottom).toBe(12);
  expect(sentence.top - box(el, "dl.details").bottom).toBe(24);
});

it("a Cloud backup the box cannot use goes back to the list of copies", async () => {
  const { el } = await mount({ source: "cloud", preview: preview({ fiscalSelection: undefined }) });
  expect(buttons(el)).toEqual(["Choose another backup"]);
  const back = vi.fn();
  const elsewhere = vi.fn();
  el.addEventListener("restore-check-back", back);
  el.addEventListener("choose-another-backup", elsewhere);
  el.addEventListener("setup-goto", elsewhere);
  await press(el, "another");
  expect(back).toHaveBeenCalledOnce();
  expect(elsewhere).not.toHaveBeenCalled();
});

it("a backup with no master key of its own is one the box cannot restore", async () => {
  const { el } = await mount({ preview: preview({ nodeRecoveryKeyName: undefined }) });
  expect(text(q(el, "h1"))).toBe("This box cannot restore this backup");
  expect(text(q(el, "[data-test=cannot-reason]"))).toBe("This backup holds no master key.");
});

it("Back leaves the check page", async () => {
  const { el } = await mount();
  const back = vi.fn();
  el.addEventListener("restore-check-back", back);
  await press(el, "back");
  expect(back).toHaveBeenCalledOnce();
});

/** The control the cursor is in, through the shared components' own shadow roots. */
function cursorIn(el: SetupRestoreCheck): Element | null {
  let at = el.shadowRoot!.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

it("shows the other master key the box asked for, its cursor there and Restore greyed until it is filled", async () => {
  const { el } = await mount({ otherKey: { keyName: "2026-12-01 · QF7M" }, kept: true });
  const heading = [...el.shadowRoot!.querySelectorAll("h2")].map((h2) => text(h2));
  expect(heading).toEqual(["This backup needs another master key", "Before you restore"]);
  const field = q<HTMLElement & { error: string }>(el, "wt-master-key-input")!;
  expect(plain(field.error)).toBe(masterKeyFieldWords().wrongKey("2026-12-01 · QF7M"));
  expect(await bottomOf(el)).toBe("1 field is not valid.");
  expect(restoreDisabled(el)).toBe(true);
  await vi.waitFor(() => expect(cursorIn(el)).toBeInstanceOf(HTMLInputElement));
  expect(el.shadowRoot!.activeElement).toBe(field);
  expect(q<WtMasterKeyInput>(el, "wt-master-key-input")!.keyName).toBe("2026-12-01 · QF7M");
  expect((cursorIn(el) as HTMLInputElement).type).toBe("password");
  expect(TICKS.every((id) => errorUnder(tick(el, id)) === undefined)).toBe(true);

  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  expect(field.error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(restoreDisabled(el)).toBe(false);
});

it("the other master key takes the cursor before the old-box question that came back with it", async () => {
  const { el } = await mount({ otherKey: {}, liveSince: CREATED, kept: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(q(el, "[data-test=old-box-heading]")).not.toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=other-key]"));
});

/** How many lines the words from `first` to `last` in one text of `root` are drawn on. */
function linesOf(root: Node, first: string, last: string): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const from = node.textContent!.indexOf(first);
    const to = node.textContent!.indexOf(last, from);
    if (from < 0 || to < 0) continue;
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to + last.length);
    return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
  }
  throw new Error(`${first} is not drawn`);
}

/** Widths from 260 to 425 px in steps of 5, so the check does not rest on where one font breaks the sentence. */
const PHONE_WIDTHS = Array.from({ length: 34 }, (_, step) => 260 + step * 5);

it("keeps the expected master key's name on one line at widths from 260 to 425 px", async () => {
  setLocale("es-ES");
  const { el } = await mount({ otherKey: { keyName: "2026-12-01 · QF7M" }, kept: true });
  const field = q<WtMasterKeyInput>(el, "wt-master-key-input")!;
  await field.updateComplete;
  expect(field.copy!.wrongKey("2026-12-01 · QF7M")).toBe(field.error);
  const input = field.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "wt-input",
  )!;
  await input.updateComplete;
  const split = PHONE_WIDTHS.filter((width) => {
    el.style.width = `${width}px`;
    return linesOf(input.shadowRoot!, "2026", "QF7M") > 1;
  });
  expect(split).toEqual([]);
});

it("keeps the date the old box last wrote on one line at widths from 260 to 425 px", async () => {
  setLocale("es-ES");
  const { el } = await mount({ liveSince: CREATED });
  const reason = q(el, "[data-test=old-box-reason]")!;
  const [day, , , time] = localTime(CREATED, "absolute")!.split(" ");
  const split = PHONE_WIDTHS.filter((width) => {
    el.style.width = `${width}px`;
    return linesOf(reason, day!, time!) > 1;
  });
  expect(split).toEqual([]);
});

const box = (el: SetupRestoreCheck, selector: string) => q(el, selector)!.getBoundingClientRect();

it("spaces the facts, the folded part and Before you restore as drawn", async () => {
  const { el } = await mount();
  const facts = box(el, "dl.details");
  const more = box(el, "wt-disclosure");
  expect(facts.top - box(el, "h1 + p").bottom).toBe(16);
  expect(more.top - facts.bottom).toBe(0);
  expect(box(el, "[data-test=before-restore]").top - more.bottom).toBe(8);
});

it("spaces the other master key's part as drawn", async () => {
  const { el } = await mount({ otherKey: {}, kept: true });
  const key = box(el, "[data-test=other-key]");
  expect(box(el, "[data-test=other-key-heading]").top - box(el, "wt-disclosure").bottom).toBe(24);
  expect(box(el, "[data-test=before-restore]").top - key.bottom).toBe(24);
});

it("adds no space of its own above the first row or under the last of the opened part", async () => {
  const { el } = await mount();
  const more = q<HTMLElement & { open: boolean; whenSettled(): Promise<void> }>(
    el,
    "wt-disclosure",
  )!;
  more.open = true;
  await more.whenSettled();
  const header = more.shadowRoot!.querySelector(".header")!.getBoundingClientRect();
  const rows = box(el, "wt-disclosure dl");
  expect(rows.height).toBeGreaterThan(0);
  expect(rows.top - header.bottom).toBe(0);
  expect(more.getBoundingClientRect().bottom - rows.bottom).toBe(12);
});

it("a Cloud check page never asks for another master key", async () => {
  const { el } = await mount({ source: "cloud", otherKey: { keyName: "2026-12-01 · QF7M" } });
  expect(q(el, "wt-master-key-input")).toBeNull();
});

it("the old-box question, once the box has asked it, counts as a field to answer", async () => {
  const { el } = await mount({ liveSince: CREATED });
  expect(q(el, "[data-test=old-box-heading]")).not.toBeNull();
  await press(el, "restore");
  expect(await bottomOf(el)).toBe("4 fields are not valid.");
});

it("starts ticked when a refused request came back", async () => {
  const { el } = await mount({ kept: true, errorMessage: "The box refused it." });
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  expect(await bottomOf(el)).toBe("The box refused it.");
});

it("can restore only a backup with a master key, whose invoicing module this box has", () => {
  expect(canRestore(preview())).toBe(true);
  expect(canRestore(preview({ fiscalSelection: undefined }))).toBe(false);
  expect(canRestore(preview({ nodeRecoveryKeyName: undefined }))).toBe(false);
  expect(
    canRestore(preview({ fiscalSelection: { ...preview().fiscalSelection!, module: "unknown" } })),
  ).toBe(false);
});

it("makes the module's entry under a new event each time", () => {
  const backup = preview({ sourceId: "copy", activationSourceId: SOURCE_ID });
  if (!canRestore(backup)) throw new Error("the fixture must be restorable");
  const binding = recoveryBinding(backup);
  expect(binding).toMatchObject({
    module: "fiscal-verifactu",
    action: "restore",
    sourceId: SOURCE_ID,
    targetNodeId: backup.nodeId,
  });
  expect(recoveryBinding(backup).eventId).not.toBe(binding.eventId);
  const entry = createRecoveryEntry(backup, {
    binding,
    prepare: async () => ({}),
    masterKey: "key",
    confirmed: { oldBoxGone: true, soleRecovery: true },
  });
  expect(entry).toBeInstanceOf(HTMLElement);
  const { context } = entry as typeof entry & { context: { binding: unknown } };
  expect(context.binding).toEqual(binding);
});

it("opens with its heading focused, and a language change leaves the focus where the person put it", async () => {
  const { el } = await mount();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
  tick(el, "off").focus();
  setLocale("es-ES");
  await el.updateComplete;
  expect(text(q(el, "h1"))).toBe(spanish("restore.review.heading"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(el.shadowRoot!.activeElement).toBe(tick(el, "off"));
});

it("is in the page's language", async () => {
  setLocale("es-ES");
  const { el } = await mount();
  expect(text(q(el, "h1"))).toBe(t("restore.review.heading"));
  expect(text(q(el, "h1"))).toBe(spanish("restore.review.heading"));
});

it("ticking marks the page unsaved, and discarding clears the ticks", async () => {
  const { el, unsaved, discard } = await mount();
  expect(unsaved()).toBe(false);
  expect(closingAsks()).toBe(false);
  tick(el, "off").click();
  await el.updateComplete;
  expect(unsaved()).toBe(true);
  expect(closingAsks()).toBe(true);
  await discard();
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([false, false, false]);
  expect(unsaved()).toBe(false);
  expect(closingAsks()).toBe(false);
});

it.each(["ABCD", OTHER_KEY])(
  "tracks the first edit to the other key after reattachment and clears %s on Discard",
  async (key) => {
    const { el, unsaved, discard } = await mount({ otherKey: {}, kept: true });
    const parent = el.parentNode!;
    el.remove();
    parent.appendChild(el);
    await el.updateComplete;
    expect(unsaved()).toBe(false);
    await typeMasterKey(el, key);
    await el.updateComplete;
    const input = q<WtMasterKeyInput>(el, "wt-master-key-input")!
      .shadowRoot!.querySelector('[name="master-key"]')!
      .shadowRoot!.querySelector("input")!;
    expect(input.value).toBe(key);
    expect(unsaved()).toBe(true);
    await discard();
    await vi.waitFor(() => expect(input.value).toBe(""));
    expect(unsaved()).toBe(false);
    expect(restoreDisabled(el)).toBe(true);
  },
);

it("a page that came back ticked has nothing unsaved until the person changes it", async () => {
  const { el, unsaved, discard } = await mount({ kept: true });
  expect(unsaved()).toBe(false);
  expect(closingAsks()).toBe(false);
  tick(el, "newer").click();
  await el.updateComplete;
  expect(unsaved()).toBe(true);
  await discard();
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
});

it("reads this browser's invoices again when the backup changes and keeps them when a box is ticked", async () => {
  const fiscal = SETUP_MODULES.find((module) => module.module === "fiscal-verifactu")!;
  const read = vi
    .spyOn(fiscal, "createRecoveryEvidence")
    .mockImplementation(() => Object.assign(document.createElement("div"), { id: "evidence" }));
  const { el } = await mount();
  const evidence = q(el, "#evidence");
  expect(evidence).not.toBeNull();
  tick(el, "off").click();
  await el.updateComplete;
  expect(q(el, "#evidence")).toBe(evidence);
  expect(read).toHaveBeenCalledOnce();
  el.preview = preview({ venueName: "Casa Nueva" });
  await el.updateComplete;
  expect(read).toHaveBeenCalledTimes(2);
});

const [{ observationKey, observation, deviceInvoices }] = Object.values(
  import.meta.glob<{
    observationKey: string;
    observation: { invoiceNumber: string };
    deviceInvoices: (page: SetupRestoreCheck) => Promise<HTMLElement | null>;
  }>("../../../../packages/fiscal-verifactu/src/testing/recovery-hour-fixtures.ts", {
    eager: true,
  }),
);

it("draws the same invoice details in the review as on their own", async () => {
  localStorage.setItem(observationKey, JSON.stringify(observation));
  try {
    const { el } = await mount();
    const inside = (await deviceInvoices(el))!;
    const alone = recoveryEvidence(preview())!;
    el.parentElement!.append(alone);
    await (alone as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const drawn = (section: Element) =>
      ["section", "h4", "p", "dl", "dt", "dd"].map((tag) => {
        const style = getComputedStyle(
          section.matches(tag) ? section : section.querySelector(tag)!,
        );
        return [
          tag,
          style.display,
          style.rowGap,
          style.marginBlockStart,
          style.marginBlockEnd,
          style.marginInlineStart,
          style.color,
          style.fontFamily,
          style.fontSize,
          style.fontWeight,
          style.overflowWrap,
        ];
      });
    expect(drawn(alone.shadowRoot!.querySelector("[data-test=device-invoices]")!)).toEqual(
      drawn(inside),
    );
  } finally {
    localStorage.removeItem(observationKey);
  }
});

it("drops the device's invoices when the backup's taxpayer or environment changes", async () => {
  localStorage.setItem(observationKey, JSON.stringify(observation));
  try {
    const { el } = await mount();
    expect(await deviceInvoices(el)).not.toBeNull();
    el.preview = preview({ taxpayer: { ...preview().taxpayer, taxId: "OTHER" } });
    await el.updateComplete;
    expect(q(el, "vf-device-invoices")).toBeNull();
    el.preview = preview({ environment: "preproduction" });
    await el.updateComplete;
    expect(q(el, "vf-device-invoices")).toBeNull();
    el.preview = preview();
    await el.updateComplete;
    expect((await deviceInvoices(el))!.textContent).toContain(observation.invoiceNumber);
  } finally {
    localStorage.removeItem(observationKey);
  }
});

it("keeps the invoice list through a countdown without rereading it on each tick", async () => {
  localStorage.setItem(observationKey, JSON.stringify(observation));
  try {
    fakeClock();
    const { el } = await mount({ prepare: fakeBox([84_000, "selected"]) });
    await tickAll(el);
    await press(el, "restore");
    await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:24"));
    const read = vi.spyOn(Storage.prototype, "length", "get");
    vi.advanceTimersByTime(2_000);
    expect(await timerOf(el)).toBe("1:22");
    expect(read).not.toHaveBeenCalled();
    await press(el, "cancel");
    expect((await deviceInvoices(el))?.textContent).toContain(observation.invoiceNumber);
  } finally {
    localStorage.removeItem(observationKey);
  }
});

it.each(["missing", "corrupt", "blocked", "available"])(
  "restores with %s invoice storage without using invoices as authority",
  async (kind) => {
    if (kind === "corrupt") localStorage.setItem(observationKey, "{");
    if (kind === "blocked")
      vi.spyOn(Storage.prototype, "length", "get").mockImplementation(() => {
        throw new Error("site data unavailable");
      });
    if (kind === "available") localStorage.setItem(observationKey, JSON.stringify(observation));
    try {
      const prepare = fakeBox();
      const { el } = await mount({ prepare });
      if (kind === "available")
        expect((await deviceInvoices(el))?.textContent).toContain("A-0CNNY/9007199254740993");
      else expect(q(el, "vf-device-invoices")).toBeNull();
      const confirmed = confirmations(el);
      await tickAll(el);
      await press(el, "restore");
      await vi.waitFor(() => expect(confirmed).toHaveLength(1));
      expect(confirmed[0]!.credentials).toEqual({
        recoveryOperation: {
          binding: prepare.mock.calls[0]![0].binding,
          input: {
            allocation: {
              installationIdentity: "0CRHE",
              series: [{ code: "A-0CRHE", purpose: "standard" }],
            },
          },
        },
        nodeRecoverySecret: "the page's master key",
        recoveryContext: { selectedSourceId: SOURCE_ID, oldBoxGone: true, soleRecovery: true },
      });
      expect(JSON.stringify(prepare.mock.calls)).not.toContain("9007199254740993");
      if (kind === "available")
        expect(localStorage.getItem(observationKey)).toBe(JSON.stringify(observation));
    } finally {
      localStorage.removeItem(observationKey);
    }
  },
);

it("lists an invoice another tab of this browser kept after the review opened", async () => {
  const { el } = await mount();
  const parent = el.parentNode!;
  tick(el, "off").click();
  await el.updateComplete;
  try {
    expect(el.shadowRoot!.querySelector("vf-device-invoices")).toBeNull();
    localStorage.setItem(observationKey, JSON.stringify(observation));
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: observationKey,
        newValue: JSON.stringify(observation),
        storageArea: localStorage,
      }),
    );
    await el.updateComplete;
    expect((await deviceInvoices(el))?.textContent).toContain(observation.invoiceNumber);
    expect(tick(el, "off").checked).toBe(true);
    el.remove();
  } finally {
    localStorage.removeItem(observationKey);
  }
  const redraw = vi.spyOn(el, "requestUpdate");
  window.dispatchEvent(
    new StorageEvent("storage", { key: observationKey, storageArea: localStorage }),
  );
  expect(redraw, "a removed review stops listening").not.toHaveBeenCalled();
  redraw.mockRestore();
  parent.appendChild(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("vf-device-invoices")).toBeNull();
});

type Prepare = ReturnType<
  typeof vi.fn<(request: ModuleRecoveryPreparationRequest) => Promise<unknown>>
>;

const fakeBox = (answers?: Array<number | "selected">): Prepare => vi.fn(fakeRecoveryBox(answers));
const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });

/** An old-box check that stays unanswered until `answer` is called. */
function heldCheck() {
  let answer!: () => void;
  const checkSource = vi.fn<(eventId: string) => Promise<void>>(
    () => new Promise<void>((resolve) => (answer = resolve)),
  );
  return { checkSource, answer: () => answer() };
}

type Confirmed = { credentials: { recoveryContext?: unknown }; oldBoxGone: boolean };
function confirmations(el: SetupRestoreCheck): Confirmed[] {
  const seen: Confirmed[] = [];
  el.addEventListener("restore-check-confirmed", (event) =>
    seen.push((event as CustomEvent<Confirmed>).detail),
  );
  return seen;
}
async function tickAll(el: SetupRestoreCheck): Promise<void> {
  for (const id of TICKS) tick(el, id).click();
  await el.updateComplete;
}
const entryOf = (el: SetupRestoreCheck) =>
  q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "vf-recovery-hour");
async function timerOf(el: SetupRestoreCheck): Promise<string | undefined> {
  const entry = entryOf(el);
  if (!entry) return undefined;
  await entry.updateComplete;
  return entry.shadowRoot!.querySelector("[role=timer]")?.textContent?.trim();
}
const eventIdsOf = (prepare: Prepare) =>
  prepare.mock.calls.map(([request]) => request.binding.eventId);

it("three ticks and Restore send the second tick inside the request and leave the top-level answer false", async () => {
  const prepare = fakeBox();
  const { el, checkSource } = await mount({ prepare });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(checkSource).toHaveBeenCalledOnce();
  expect(confirmed[0]!.oldBoxGone).toBe(false);
  expect(confirmed[0]!.credentials.recoveryContext).toEqual({
    selectedSourceId: preview().sourceId,
    oldBoxGone: true,
    soleRecovery: true,
  });
  for (const [request] of prepare.mock.calls)
    expect(request.context).toEqual({
      selectedSourceId: preview().sourceId,
      oldBoxGone: true,
      soleRecovery: true,
    });
  await el.updateComplete;
  expect(confirmed).toHaveLength(1);
});

it("a recent write stops the countdown until Main is chosen and Restore pressed again", async () => {
  const prepare = fakeBox();
  const checkSource = vi.fn(async () => {
    throw { code: "restore.stream_source_live", params: { lastChangeAt: CREATED } };
  });
  const { el } = await mount({ prepare, checkSource });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(q(el, "[data-test=successor-heading]")).not.toBeNull());
  await vi.waitFor(() =>
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=successor-heading]")),
  );
  expect(text(q(el, "[data-test=old-box-reason]"))).toContain(localTime(CREATED, "absolute")!);
  expect(entryOf(el)).toBeNull();
  expect(q(el, "[data-test=restore]")).toBeNull();
  expect(prepare).not.toHaveBeenCalled();

  await press(el, "main");
  expect(text(q(el, "h1"))).toBe("Restore this backup?");
  await press(el, "back");
  expect(q(el, "[data-test=spare]")).not.toBeNull();
  await press(el, "main");
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(checkSource).toHaveBeenCalledTimes(2);
  expect(confirmed[0]!.oldBoxGone).toBe(true);
});

it("a later write needs a fresh answer before the countdown", async () => {
  const lastChangeAt = "2026-09-23T11:59:55.001Z";
  const { el, prepare } = await mount({
    liveSince: "2026-09-23T11:59:55.000Z",
    checkSource: vi.fn().mockRejectedValue({
      code: "restore.stream_source_unchecked",
      params: { reason: "clock", lastChangeAt },
    }),
  });
  await tickAll(el);
  q(el, "[data-test=old-box-gone]")!.click();
  await el.updateComplete;
  await press(el, "restore");
  await vi.waitFor(() =>
    expect(q(el, "[data-test=old-box-reason] time")?.getAttribute("datetime")).toBe(lastChangeAt),
  );
  expect(q(el, "[data-test=main]")).not.toBeNull();
  expect(q(el, "[data-test=restore]")).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
});

it("shows the exact last write when read-only storage prevents the clock check", async () => {
  const lastChangeAt = "2026-09-23T11:59:55.000Z";
  const checkSource = async () => {
    throw { code: "restore.stream_source_unchecked", params: { reason: "clock", lastChangeAt } };
  };
  const { el, prepare } = await mount({ checkSource });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(q(el, "[data-test=successor-heading]")).not.toBeNull());
  const time = q(el, "[data-test=old-box-reason] time");
  expect(time?.getAttribute("datetime")).toBe(lastChangeAt);
  expect(text(time)).toBe(localTime(lastChangeAt, "absolute"));
  expect(prepare).not.toHaveBeenCalled();
});

it("a check the box could not make asks the old-box question too", async () => {
  const checkSource = vi.fn(async () => {
    throw { code: "restore.stream_source_unchecked" };
  });
  const { el, prepare } = await mount({ checkSource });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(q(el, "[data-test=successor-heading]")).not.toBeNull());
  expect(el.liveUnknown).toBe(true);
  const navigate = vi.fn();
  el.addEventListener("setup-goto", navigate);
  await press(el, "spare");
  expect(navigate.mock.calls[0]![0].detail).toEqual({ screen: "connect" });
  const back = vi.fn();
  el.addEventListener("restore-check-back", back);
  await press(el, "back");
  expect(back).toHaveBeenCalledOnce();
  expect(prepare).not.toHaveBeenCalled();
});

it("any other refused check says the request failed and starts nothing", async () => {
  const checkSource = vi.fn(async () => {
    throw { code: "restore.unheard_of" };
  });
  const { el, prepare } = await mount({ checkSource });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () =>
    expect(await bottomOf(el)).toBe("Request unsuccessful, please try again."),
  );
  expect(entryOf(el)).toBeNull();
  expect(q(el, "[data-test=old-box-heading]")).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
});

it("checks the old box when Restore is pressed, before the countdown", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({ prepare, checkSource });
  await tickAll(el);
  await press(el, "restore");
  expect(checkSource).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
  answer();
  await vi.waitFor(() => expect(prepare).toHaveBeenCalled());
  expect(checkSource.mock.invocationCallOrder[0]!).toBeLessThan(
    prepare.mock.invocationCallOrder[0]!,
  );
});

it.each([
  ["Try again", new Error("offline"), "Request unsuccessful, please try again."],
  [
    "Check again",
    { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } },
    "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
  ],
] as const)("puts %s beside Cancel and retries the same restore", async (label, cause, failure) => {
  fakeClock();
  const prepare = fakeBox([92_000]).mockRejectedValueOnce(cause);
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(buttons(el)).toEqual(["Cancel", label]));
  expect(q(el, "[data-test=retry]")!.parentElement).toBe(
    q(el, "[data-test=cancel]")!.parentElement,
  );
  expect(entryOf(el)!.shadowRoot!.querySelector("wt-button")).toBeNull();
  expect(await bottomOf(el)).toBe(failure);
  expect(text(el.shadowRoot)).not.toContain("Keep this page open.");
  q(el, "[data-test=retry]")!.focus();
  await press(el, "retry");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  expect(new Set(eventIdsOf(prepare)).size).toBe(1);
  expect(buttons(el)).toEqual(["Cancel"]);
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
  expect(await bottomOf(el)).toBe("");
  expect(text(el.shadowRoot)).toContain("Keep this page open.");
});

it("shows a final refusal above Cancel without asking to keep the page open", async () => {
  const prepare = fakeBox().mockRejectedValueOnce({
    code: "sif.allocation_invalid",
    params: { reason: "minute_in_use" },
  });
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () =>
    expect(await bottomOf(el)).toBe(
      "Waitron could not restore this box. This is a fault in Waitron.",
    ),
  );
  expect(buttons(el)).toEqual(["Cancel"]);
  expect(text(el.shadowRoot)).not.toContain("Keep this page open.");
  expect(text(entryOf(el)!.shadowRoot)).not.toContain("fault in Waitron");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=cancel]")));
});

it("shows a blocked clock once above Cancel and Check again", async () => {
  const prepare = fakeBox()
    .mockResolvedValueOnce({ id: "challenge" })
    .mockResolvedValueOnce({
      id: "comparison",
      clock: { usable: [], unavailable: [], releaseBlocked: true },
    });
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(buttons(el)).toEqual(["Cancel", "Check again"]));
  const reason = "The box's time is earlier than this Waitron release.";
  expect(await bottomOf(el)).toBe(reason);
  expect(text(entryOf(el)!.shadowRoot)).not.toContain(reason);
});

it("focuses Try again when Yes loses the connection", async () => {
  const prepare = fakeBox()
    .mockResolvedValueOnce({ id: "challenge" })
    .mockResolvedValueOnce({
      id: "comparison",
      clock: {
        usable: ["box", "browser"].map((source) => ({
          source,
          lowerMs: Date.parse(CREATED),
          upperMs: Date.parse(CREATED),
        })),
        unavailable: [],
        secondClock: true,
        disagreement: false,
      },
    })
    .mockRejectedValueOnce(new Error("offline"));
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  const yes = () =>
    entryOf(el)
      ?.shadowRoot?.querySelector("wt-box-time-dialog")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-box-time=yes]");
  await vi.waitFor(() => expect(yes()).toBeTruthy());
  yes()!.focus();
  yes()!.click();
  await vi.waitFor(() => expect(buttons(el)).toEqual(["Cancel", "Try again"]));
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=retry]")));
});

it("returns focus to Try again after another failed attempt", async () => {
  const prepare = fakeBox().mockRejectedValue(new Error("offline"));
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(buttons(el)).toEqual(["Cancel", "Try again"]));
  q(el, "[data-test=retry]")!.focus();
  await press(el, "retry");
  await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=retry]")));
});

it("Close keeps answers and cancels this attempt while waiting for a second clock", async () => {
  fakeClock();
  const prepare = fakeBox().mockRejectedValueOnce({
    code: "sif.allocation_invalid",
    params: { reason: "second_clock_missing" },
  });
  const { el } = await mount({ prepare });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  const dialog = () => entryOf(el)?.shadowRoot!.querySelector("wt-box-time-dialog");
  await vi.waitFor(() => expect(dialog()?.open).toBe(true));
  expect(dialog()!.querySelectorAll("[data-test=clock-wait] li")).toHaveLength(2);
  const list = getComputedStyle(dialog()!.querySelector("ul")!);
  expect(list.paddingInlineStart).toBe("16px");
  expect(list.marginBlockStart).toBe("0px");
  dialog()!.shadowRoot!.querySelector<HTMLElement>("[data-box-time=close]")!.click();
  await vi.waitFor(() => expect(text(q(el, "h1"))).toBe("Restore this backup?"));
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(prepare).toHaveBeenCalledOnce();
  expect(confirmed).toEqual([]);
});

it("Cancel goes back with the ticks kept and nothing sent", async () => {
  fakeClock();
  const prepare = fakeBox([92_000, "selected"]);
  const { el } = await mount({ prepare });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  const h1 = q(el, "h1")!;
  expect(text(h1)).toBe("Getting ready to restore");
  expect(h1.getAttribute("tabindex")).toBe("-1");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(h1));
  expect(text(el.shadowRoot)).toContain("Keep this page open.");
  expect(text(q(el, "dl.details"))).toContain("Casa Delgado S.L. (B12345674)");
  expect(text(q(el, "dl.details"))).not.toContain("not in this backup");
  expect(q(el, ".loss")).toBeNull();
  expect(buttons(el)).toEqual(["Cancel"]);

  await press(el, "cancel");
  const sent = prepare.mock.calls.length;
  expect(text(q(el, "h1"))).toBe("Restore this backup?");
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=restore]")));
  vi.advanceTimersByTime(150_000);
  await el.updateComplete;
  expect(confirmed).toEqual([]);
  expect(prepare).toHaveBeenCalledTimes(sent);
});

it("Restore after Cancel is a new restore event with its own countdown", async () => {
  fakeClock();
  const prepare = fakeBox([92_000, 137_000]);
  const { el, checkSource } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  await press(el, "cancel");
  const first = eventIdsOf(prepare);
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("2:17"));

  const checked = checkSource.mock.calls.map(([eventId]) => eventId);
  expect(checked).toHaveLength(2);
  expect(checked[1]).not.toBe(checked[0]);
  expect(new Set(first)).toEqual(new Set([checked[0]]));
  expect(new Set(eventIdsOf(prepare).slice(first.length))).toEqual(new Set([checked[1]]));
});

it("the waiting page keeps counting when the language changes", async () => {
  fakeClock();
  const prepare = fakeBox([92_000]);
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  const entry = entryOf(el);
  const sent = prepare.mock.calls.length;
  setLocale("es-ES");
  await el.updateComplete;
  vi.advanceTimersByTime(10_000);
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:22"));
  expect(entryOf(el)).toBe(entry);
  expect(text(q(el, "h1"))).toBe(spanish("restore.wait.heading"));
  const { en: english, es: translated } = restoreWaitWords!;
  expect(translated.continuesIn).not.toBe(english.continuesIn);
  expect(text(entry!.shadowRoot)).toContain(translated.continuesIn);
  expect(buttons(el)).toEqual(["Cancelar"]);
  expect(prepare).toHaveBeenCalledTimes(sent);
});

it("removing the page during the countdown sends nothing", async () => {
  fakeClock();
  const prepare = fakeBox([92_000, "selected"]);
  const { el } = await mount({ prepare });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  const sent = prepare.mock.calls.length;
  el.remove();
  vi.advanceTimersByTime(150_000);
  await Promise.resolve();
  expect(confirmed).toEqual([]);
  expect(prepare).toHaveBeenCalledTimes(sent);
});

it("asks for the other master key after the box refused this one", async () => {
  const prepare: Prepare = vi.fn(async () => {
    throw { code: "promotion.break_glass_invalid", params: { keyName: "2026-12-01 · QF7M" } };
  });
  const { el } = await mount({ prepare });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(q(el, "[data-test=other-key-heading]")).not.toBeNull());
  expect(text(q(el, "h1"))).toBe("Restore this backup?");
  expect(text(q(el, "[data-test=other-key-heading]"))).toBe("This backup needs another master key");
  const field = q<HTMLElement & { error: string }>(el, "wt-master-key-input")!;
  expect(plain(field.error)).toBe(masterKeyFieldWords().wrongKey("2026-12-01 · QF7M"));
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=other-key]")));
  const sent = prepare.mock.calls.length;
  expect(restoreDisabled(el)).toBe(true);
  expect(await bottomOf(el)).toBe("1 field is not valid.");
  expect(prepare).toHaveBeenCalledTimes(sent);
  expect(confirmed).toEqual([]);

  prepare.mockImplementation(async () => {
    throw { code: "promotion.break_glass_invalid", params: { keyName: "2026-12-02 · ZX4P" } };
  });
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  expect(await bottomOf(el)).toBe("");
  expect(restoreDisabled(el)).toBe(false);
  await press(el, "restore");
  await vi.waitFor(() =>
    expect(plain(q<HTMLElement & { error: string }>(el, "wt-master-key-input")?.error)).toBe(
      masterKeyFieldWords().wrongKey("2026-12-02 · ZX4P"),
    ),
  );
  expect(prepare.mock.calls.slice(sent).map(([request]) => request.nodeRecoverySecret)).toEqual(
    prepare.mock.calls.slice(sent).map(() => OTHER_KEY),
  );
  expect(prepare.mock.calls.length).toBeGreaterThan(sent);
  expect(await bottomOf(el)).toBe("1 field is not valid.");
});

it("identifies a wrong key without a date on the restore review", async () => {
  const prepare = fakeBox();
  prepare.mockRejectedValueOnce({
    code: "promotion.break_glass_invalid",
    params: { masterKeyId: "1caa45f2d2fe567b", keyNumber: 2 },
    status: 403,
  });
  const { el } = await mount({ prepare, kept: true });
  await press(el, "restore");
  await vi.waitFor(() =>
    expect(q<WtMasterKeyInput>(el, "wt-master-key-input")?.error).toBe("Wrong master key."),
  );
});

it("a refusal without a key name marks the key until it is replaced and Restore succeeds", async () => {
  const prepare = fakeBox();
  prepare.mockRejectedValueOnce({ code: "promotion.break_glass_invalid", params: {}, status: 403 });
  const { el } = await mount({ prepare, kept: true });
  const confirmed = confirmations(el);
  await press(el, "restore");
  await vi.waitFor(() =>
    expect(q<WtMasterKeyInput>(el, "wt-master-key-input")?.error).toBe(
      t("restore.check.master_key"),
    ),
  );
  expect(confirmed).toEqual([]);
  expect(restoreDisabled(el)).toBe(true);
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  expect(q<WtMasterKeyInput>(el, "wt-master-key-input")!.error).toBe("");
  expect(restoreDisabled(el)).toBe(false);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(confirmed[0]!.credentials).toMatchObject({ nodeRecoverySecret: OTHER_KEY });
});

it("a second press while the old box is being checked starts nothing more", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({ prepare, checkSource });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  const restore = q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")!;
  expect(restore.loading).toBe(true);
  await press(el, "restore");
  expect(checkSource).toHaveBeenCalledOnce();
  answer();
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(new Set(eventIdsOf(prepare))).toEqual(new Set([checkSource.mock.calls[0]![0]]));
});

it("a refused check says what the box said, in the shell's words", async () => {
  const checkSource = vi.fn(async () => {
    throw { code: "restore.connection_interrupted" };
  });
  const { el, prepare } = await mount({ checkSource });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(async () =>
    expect(await bottomOf(el)).toBe(t("shell.restore.connection_interrupted")),
  );
  expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")!.loading).toBe(false);
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
});

it("tells the shell once, however often the module says the minute is chosen", async () => {
  const { el } = await mount({ prepare: fakeBox() });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  const entry = entryOf(el)!;
  entry.dispatchEvent(new CustomEvent("recovery-ready", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(confirmed).toHaveLength(1);
});

it("a tick withdrawn while the old box is checked stops the press, and nothing is sent", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({ prepare, checkSource });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  tick(el, "newer").click();
  await el.updateComplete;
  answer();
  await vi.waitFor(() =>
    expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading).toBe(false),
  );
  await el.updateComplete;
  expect(entryOf(el)).toBeNull();
  expect(text(q(el, "h1"))).toBe("Restore this backup?");
  expect(errorUnder(tick(el, "newer"))).toBe(t("restore.review.newer_missing"));
  expect(await bottomOf(el)).toBe("1 field is not valid.");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(prepare).not.toHaveBeenCalled();
  expect(confirmed).toEqual([]);
});

it("a tick withdrawn and put back while the old box is checked needs a new press", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({ prepare, checkSource });
  const confirmed = confirmations(el);
  await tickAll(el);
  await press(el, "restore");
  tick(el, "newer").click();
  await el.updateComplete;
  tick(el, "newer").click();
  await el.updateComplete;
  answer();
  await vi.waitFor(() =>
    expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading).toBe(false),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();

  checkSource.mockResolvedValue(undefined);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(checkSource).toHaveBeenCalledTimes(2);
});

it("the other master key cleared while the old box is checked stops the press", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({
    prepare,
    checkSource,
    otherKey: { keyName: "2026-12-01 · QF7M" },
    kept: true,
  });
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  await press(el, "restore");
  expect(checkSource).toHaveBeenCalledOnce();
  await typeMasterKey(el, "");
  await el.updateComplete;
  answer();
  await vi.waitFor(() =>
    expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading).toBe(false),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
  expect(await bottomOf(el)).toBe("1 field is not valid.");
});

it("the other master key changed while the old box is checked needs a new press, which sends the new key", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({ prepare, checkSource, otherKey: {}, kept: true });
  const confirmed = confirmations(el);
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  await press(el, "restore");
  const newKey = encodeMasterKeyCode(new Uint8Array(16).fill(11));
  await typeMasterKey(el, newKey);
  await el.updateComplete;
  answer();
  await vi.waitFor(() =>
    expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading).toBe(false),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
  expect(await bottomOf(el)).toBe("");

  checkSource.mockResolvedValue(undefined);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(new Set(prepare.mock.calls.map(([request]) => request.nodeRecoverySecret))).toEqual(
    new Set([newKey]),
  );
});

it.each(["a tick", "the replacement's tick", "the other master key"])(
  "tells the old-box check its press has ended once %s changes, and shows no refusal for it",
  async (which) => {
    let refuse!: (cause: unknown) => void;
    let pressCurrent!: () => boolean;
    const checkSource = (_: string, current: () => boolean) => {
      pressCurrent = current;
      return new Promise<void>((_, reject) => (refuse = reject));
    };
    const { el, prepare } = await mount({
      checkSource,
      otherKey: {},
      kept: true,
      preview: preview({ successorNodeId: null }),
    });
    await typeMasterKey(el, OTHER_KEY);
    q(el, "[data-test=successor-gone]")!.click();
    await press(el, "restore");
    expect(pressCurrent()).toBe(true);
    const change = async () => {
      if (which === "the other master key")
        await typeMasterKey(el, encodeMasterKeyCode(new Uint8Array(16).fill(11)));
      else
        q(el, which === "a tick" ? "#restore-before-alone" : "[data-test=successor-gone]")!.click();
      await el.updateComplete;
    };
    await change();
    expect(pressCurrent()).toBe(false);
    if (which !== "the other master key") await change();
    expect(pressCurrent()).toBe(false);
    refuse(new Error("the press ended"));
    await vi.waitFor(() =>
      expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading).toBe(false),
    );
    expect(await bottomOf(el)).toBe("");
    expect(entryOf(el)).toBeNull();
    expect(prepare).not.toHaveBeenCalled();
  },
);

it("a draft discarded while the old box is checked stops the press, and nothing is sent", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el, discard } = await mount({ prepare, checkSource });
  await tickAll(el);
  await press(el, "restore");
  await discard();
  await el.updateComplete;
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([false, false, false]);
  answer();
  await vi.waitFor(() =>
    expect(q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading).toBe(false),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
});

it("Cancel keeps the other master key, so Restore again uses it", async () => {
  fakeClock();
  const prepare: Prepare = vi.fn(async () => {
    throw { code: "promotion.break_glass_invalid", params: { keyName: "2026-12-01 · QF7M" } };
  });
  const { el } = await mount({ prepare });
  await tickAll(el);
  await press(el, "restore");
  await vi.waitFor(() => expect(q(el, "[data-test=other-key-heading]")).not.toBeNull());
  prepare.mockImplementation(fakeBox([92_000]));
  await typeMasterKey(el, OTHER_KEY);
  await el.updateComplete;
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  await press(el, "cancel");
  await vi.waitFor(() => expect(q(el, "[data-test=other-key]")).not.toBeNull());
  const field = q<HTMLElement & { value: string; updateComplete: Promise<unknown> }>(
    el,
    "[data-test=other-key]",
  )!;
  await field.updateComplete;
  expect(field.value).not.toBe("");
  expect(restoreDisabled(el)).toBe(false);
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=restore]")));
  const sent = prepare.mock.calls.length;
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  const secrets = prepare.mock.calls.slice(sent).map(([request]) => request.nodeRecoverySecret);
  expect(secrets.length).toBeGreaterThan(0);
  expect(secrets).toEqual(secrets.map(() => OTHER_KEY));
});

it("a backup whose invoicing module this box lacks is one it cannot restore, and nothing is checked", async () => {
  const { el, checkSource } = await mount({
    preview: preview({ fiscalSelection: { ...preview().fiscalSelection!, module: "unknown" } }),
  });
  expect(text(q(el, "h1"))).toBe("This box cannot restore this backup");
  expect(q(el, "[data-test=restore]")).toBeNull();
  expect(checkSource).not.toHaveBeenCalled();
});

const SUCCESSOR = "b1111111-0000-4000-8000-000000000002";
const successorTick = (el: SetupRestoreCheck) =>
  q<HTMLInputElement>(el, "[data-test=successor-gone]")!;
const restoreLoading = (el: SetupRestoreCheck) =>
  q<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")?.loading;

it.each([
  ["en-GB", "a named replacement", SUCCESSOR, " B111 1111"],
  ["en-GB", "a handover that names no replacement", null, ""],
  ["es-ES", "a named replacement", SUCCESSOR, " B111 1111"],
  ["es-ES", "a handover that names no replacement", null, ""],
])("asks in %s whether the replacement is off after %s", async (locale, _, successorNodeId, id) => {
  setLocale(locale);
  const words = (key: StringKey) => (locale === "es-ES" ? es : en)[key];
  const { el } = await mount({ preview: preview({ successorNodeId }) });
  expect(text(q(el, "[data-test=successor-heading]"))).toBe(words("successor.heading"));
  expect(text(q(el, "#successor-reason"))).toBe(words("successor.reason"));
  expect(q(el, "#successor-reason svg")).not.toBeNull();
  const tick = successorTick(el);
  expect(text(tick.labels![0])).toBe(
    `${words(id ? "successor.gone" : "successor.unknown").replace("{id}", id)}*`,
  );
  expect(tick.required).toBe(true);
  expect(tick.checked).toBe(false);
  expect(errorUnder(tick)).toBeUndefined();
  expect(q(el, "[data-test=old-box-heading]")).toBeNull();
  await press(el, "restore");
  expect(errorUnder(successorTick(el))).toBe(words("successor.problem"));
});

it("asks nothing about a replacement when the box recorded no handover", async () => {
  const { el } = await mount();
  expect(q(el, "[data-test=successor-heading]")).toBeNull();
  expect(successorTick(el)).toBeNull();
});

it.each([
  ["named", SUCCESSOR],
  ["not named", null],
])(
  "Restore waits for the replacement's own tick when it is %s, then sends the answer",
  async (_, successorNodeId) => {
    const prepare = fakeBox();
    const { el, checkSource } = await mount({ prepare, preview: preview({ successorNodeId }) });
    const confirmed = confirmations(el);
    await press(el, "restore");
    expect(await bottomOf(el)).toBe("4 fields are not valid.");
    await tickAll(el);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(successorTick(el).getAttribute("aria-invalid")).toBe("true");
    await press(el, "restore");
    expect(checkSource).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(confirmed).toEqual([]);

    successorTick(el).click();
    await el.updateComplete;
    expect(errorUnder(successorTick(el))).toBeUndefined();
    expect(await bottomOf(el)).toBe("");
    await press(el, "restore");
    await vi.waitFor(() => expect(confirmed).toHaveLength(1));
    expect(confirmed[0]!.oldBoxGone).toBe(false);
    expect(confirmed[0]!.credentials.recoveryContext).toEqual({
      selectedSourceId: preview().sourceId,
      oldBoxGone: true,
      soleRecovery: true,
      successorGone: true,
    });
  },
);

it("the replacement's tick withdrawn while the old box is checked stops the press", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({
    prepare,
    checkSource,
    preview: preview({ successorNodeId: SUCCESSOR }),
  });
  const confirmed = confirmations(el);
  await tickAll(el);
  successorTick(el).click();
  await press(el, "restore");
  expect(checkSource).toHaveBeenCalledOnce();
  successorTick(el).click();
  await el.updateComplete;
  answer();
  await vi.waitFor(() => expect(restoreLoading(el)).toBe(false));
  expect(errorUnder(successorTick(el))).toBe(t("successor.problem"));
  expect(await bottomOf(el)).toBe("1 field is not valid.");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
  expect(confirmed).toEqual([]);
});

it("the replacement's tick withdrawn and put back while the old box is checked needs a new press", async () => {
  const { checkSource, answer } = heldCheck();
  const prepare = fakeBox();
  const { el } = await mount({
    prepare,
    checkSource,
    preview: preview({ successorNodeId: SUCCESSOR }),
  });
  const confirmed = confirmations(el);
  await tickAll(el);
  successorTick(el).click();
  await press(el, "restore");
  successorTick(el).click();
  await el.updateComplete;
  successorTick(el).click();
  await el.updateComplete;
  answer();
  await vi.waitFor(() => expect(restoreLoading(el)).toBe(false));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(entryOf(el)).toBeNull();
  expect(prepare).not.toHaveBeenCalled();

  checkSource.mockResolvedValue(undefined);
  await press(el, "restore");
  await vi.waitFor(() => expect(confirmed).toHaveLength(1));
  expect(checkSource).toHaveBeenCalledTimes(2);
});

it("another review forgets the replacement's answer and its mark, and keeps the other ticks", async () => {
  const { el, checkSource } = await mount({ preview: preview({ successorNodeId: SUCCESSOR }) });
  await tickAll(el);
  await press(el, "restore");
  expect(errorUnder(successorTick(el))).toBe(t("successor.problem"));
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(successorTick(el)));
  successorTick(el).click();
  await el.updateComplete;
  el.preview = preview({ successorNodeId: SUCCESSOR });
  await el.updateComplete;
  expect(successorTick(el).checked).toBe(false);
  expect(errorUnder(successorTick(el))).toBeUndefined();
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  await press(el, "restore");
  expect(await bottomOf(el)).toBe("1 field is not valid.");
  expect(checkSource).not.toHaveBeenCalled();
});

it("a page that came back ticked still asks about the replacement", async () => {
  const { el, unsaved } = await mount({
    kept: true,
    preview: preview({ successorNodeId: SUCCESSOR }),
  });
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  expect(successorTick(el).checked).toBe(false);
  expect(unsaved()).toBe(false);
});

it("the replacement's tick marks the page unsaved, and discarding clears it and its mark", async () => {
  const { el, unsaved, discard } = await mount({
    preview: preview({ successorNodeId: SUCCESSOR }),
  });
  await press(el, "restore");
  expect(unsaved()).toBe(false);
  successorTick(el).click();
  await el.updateComplete;
  expect(unsaved()).toBe(true);
  expect(closingAsks()).toBe(true);
  await discard();
  await el.updateComplete;
  expect(successorTick(el).checked).toBe(false);
  expect(errorUnder(successorTick(el))).toBeUndefined();
  expect(unsaved()).toBe(false);
});

it("Cancel keeps the replacement's answer", async () => {
  fakeClock();
  const prepare = fakeBox([92_000]);
  const { el } = await mount({ prepare, preview: preview({ successorNodeId: SUCCESSOR }) });
  await tickAll(el);
  successorTick(el).click();
  await press(el, "restore");
  await vi.waitFor(async () => expect(await timerOf(el)).toBe("1:32"));
  await press(el, "cancel");
  expect(successorTick(el).checked).toBe(true);
});

it("with no refusal about it, the replacement's question does not take the focus, on its own or beside the old-box question", async () => {
  const asked = { preview: preview({ successorNodeId: SUCCESSOR }) };
  const { el: alone } = await mount(asked);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(alone.shadowRoot!.activeElement).toBe(q(alone, "h1"));
  const { el: both } = await mount({ ...asked, liveSince: CREATED, kept: true });
  expect(successorTick(both)).not.toBeNull();
  await vi.waitFor(() =>
    expect(both.shadowRoot!.activeElement).toBe(q(both, "[data-test=old-box-heading]")),
  );
});

it("a replacement the box found unconfirmed at the send takes the cursor to its heading, with Restore hidden until Main", async () => {
  await phoneScreen(600);
  const { el } = await mount({
    kept: true,
    successorRefused: true,
    errorMessage: "The replacement box is not confirmed as switched off for good.",
    preview: preview({ successorNodeId: SUCCESSOR }),
  });
  const heading = q(el, "[data-test=successor-heading]");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(el.shadowRoot!.activeElement).toBe(heading);
  expect(successorTick(el)).toBeNull();
  expect(q(el, "[data-test=restore]")).toBeNull();
  for (const choice of ["spare", "main"]) {
    const row = q(el, `[data-test=${choice}]`)!.getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(0);
    expect(row.bottom).toBeLessThanOrEqual(
      Math.min(innerHeight, q(el, "wt-form-actions")!.getBoundingClientRect().top),
    );
  }
  await press(el, "main");
  expect(restoreDisabled(el)).toBe(false);
  expect(await bottomOf(el)).toBe("");
});

it("a page that came back for another reason, with a replacement to confirm, opens on its title", async () => {
  const { el } = await mount({
    kept: true,
    errorMessage: "The box could not make the new invoice numbers.",
    preview: preview({ successorNodeId: SUCCESSOR }),
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
});

it.each([
  ["alone", 600],
  ["off", 420],
] as const)(
  "pressing Restore with only the %s tick missing brings its row and error above the held buttons at 390x%i",
  async (missing, height) => {
    await phoneScreen(height);
    const { el } = await mount();
    for (const id of TICKS) if (id !== missing) tick(el, id).click();
    await el.updateComplete;
    window.scrollTo(0, 0);
    await expectRestoreReveals(el, tick(el, missing));
    expect(errorUnder(tick(el, missing))).toBe(t(`restore.review.${missing}_missing`));
  },
);

it("pressing Restore leaves the page where it is when the missing tick's row is already well clear of the buttons", async () => {
  await phoneScreen(420);
  const { el } = await mount();
  for (const id of ["off", "alone"] as const) tick(el, id).click();
  await el.updateComplete;
  window.scrollTo(0, 200);
  expect(window.scrollY).toBe(200);
  await expectRestoreReveals(el, tick(el, "newer"));
  expect(window.scrollY).toBe(200);
});

/** The markup and text of a node and of every shadow root under it. */
function markupWithin(node: Element): string {
  const root = node.shadowRoot;
  if (root === null) return "";
  return [
    root.innerHTML,
    root.textContent,
    ...[...root.querySelectorAll("*")].map(markupWithin),
  ].join("\n");
}

const packName = "2026-10-29 · QZJV";
async function reviewKey(keyName: string) {
  const prepare = fakeBox();
  const { el } = await mount({ otherKey: { keyName }, kept: true, prepare });
  const key = q<WtMasterKeyInput>(el, "wt-master-key-input")!;
  await key.updateComplete;
  const field = key.shadowRoot!.querySelector("wt-input")!;
  await field.updateComplete;
  return { el, prepare, key, field, input: field.shadowRoot!.querySelector("input")! };
}

it.each(["typed", "PDF"])(
  "sends the %s replacement key in printed form without putting it in the markup",
  async (source) => {
    const { el, prepare, key, field, input } = await reviewKey(packName);
    const expected = encodeMasterKeyCode(new Uint8Array(16).fill(1));
    const raw = expected.replaceAll(" ", "");
    expect(key.keyName).toBe(packName);
    expect(field.label).toBe("Master key");
    expect(input.placeholder).toBe("");
    expect(text(key.shadowRoot)).toContain("Choose the recovery pack PDF");
    if (source === "PDF") {
      chooseFiles(key, await recoveryPackPdf(null));
      await key.pdfRead;
      expect(input.value).toBe(expected);
    } else {
      await typeMasterKey(
        el,
        `${raw.slice(0, 9).toLowerCase()}-\t${raw.slice(9, 20)}\n ${raw.slice(20).toLowerCase()}`,
      );
    }
    await el.updateComplete;
    const shown = [el.outerHTML, markupWithin(el)].join("\n");
    expect(shown).toContain('name="master-key"');
    for (const form of [expected, raw]) expect(shown).not.toContain(form);
    const confirmed = confirmations(el);
    await press(el, "restore");
    await vi.waitFor(() => expect(confirmed).toHaveLength(1));
    expect(confirmed[0]!.credentials).toMatchObject({ nodeRecoverySecret: expected });
    expect(new Set(prepare.mock.calls.map(([r]) => r.nodeRecoverySecret))).toEqual(
      new Set([expected]),
    );
  },
);

it.each([
  [
    "a pack for a different key",
    () => recoveryPackPdf(null),
    "2026-09-02 · ABCD",
    "Wrong master key. The expected key is dated 2026-09-02 · ABCD.",
  ],
  [
    "a pack without the key",
    () => packWithoutKey(),
    packName,
    "This recovery pack does not hold the master key. It is on recovery pack 1.",
  ],
  [
    "obsolete archive fields",
    () => packWithoutKey(true),
    packName,
    "This recovery pack PDF is damaged.",
  ],
  ["an ordinary PDF", plainPdf, packName, "This PDF is not a recovery pack."],
] as const)(
  "refuses %s under the replacement key and sends nothing",
  async (_, file, name, line) => {
    const { el, prepare, key, field, input } = await reviewKey(name);
    await typeMasterKey(el, OTHER_KEY);
    await el.updateComplete;
    expect(restoreDisabled(el)).toBe(false);
    expect(field.error).toBe("");
    chooseFiles(key, await file());
    await key.pdfRead;
    expect(plain(field.error)).toBe(line);
    expect(input.value).toBe("");
    expect(restoreDisabled(el)).toBe(true);
    await press(el, "restore");
    expect(prepare).not.toHaveBeenCalled();
  },
);

it("refuses a pack with archiveCode and backupKey for its shape, not its digest", async () => {
  const { readRecoveryPackPdf } = await import("@waitron/recovery-pack/src/read-pack-pdf.js");
  const { RecoveryPackFileError } = await import("@waitron/recovery-pack/src/pack-file.js");
  const bytes = new Uint8Array(await (await packWithoutKey(true)).arrayBuffer());
  await expect(readRecoveryPackPdf(bytes)).rejects.toEqual(new RecoveryPackFileError("shape"));
});
