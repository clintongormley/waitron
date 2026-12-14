import { afterEach, expect, it, vi } from "vitest";
import { SETUP_MODULES } from "@waitron/dashboard-modules/setup";
import type { LeaveController } from "@waitron/ui";
import type { RecoveryBackupPreview } from "../api/client.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import { masterKeyFieldWords } from "../i18n/master-key-words.js";
import { cleanupWidgets, mountWithLeave } from "../widgets/test-helpers.js";
import { createRecoveryEntry, recoveryBinding } from "./recovery-allocation.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import "./restore-check.js";

const SOURCE_ID = "a1b2c3d4".repeat(8);
const CREATED = new Date(2026, 11, 10, 7, 51).toISOString();

const preview = (overrides: Partial<RecoveryBackupPreview> = {}): RecoveryBackupPreview => ({
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "ES-common",
    timeZone: "Europe/Madrid",
  },
  activationSourceId: SOURCE_ID,
  sourceId: SOURCE_ID,
  createdAt: CREATED,
  environment: "production",
  nodeId: "b00a1fa4-5e6f-4a1b-9c2d-0123456789ab",
  nodeRecoveryKeyName: "2026-11-20 · AZKV",
  taxpayer: { legalName: "Casa Delgado S.L.", taxId: "B12345674" },
  venueName: "Casa Delgado",
  ...overrides,
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
});

async function mount(props: Partial<SetupRestoreCheck> = {}) {
  const checkSource = vi.fn(async () => {});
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
  expect(facts).toContain("Sales and changes made after this will be missing.");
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

it("a backup the box cannot use offers only another backup", async () => {
  const { el } = await mount({ preview: preview({ fiscalSelection: undefined }) });
  expect(text(q(el, "h1"))).toBe("This box cannot restore this backup");
  expect(text(q(el, "[data-test=cannot-reason]"))).toBe(
    "It cannot use the backup's invoicing settings.",
  );
  expect(q(el, "[data-test=cannot-reason] svg")).not.toBeNull();
  const facts = text(q(el, "dl.details"));
  expect(facts).toContain("Casa Delgado S.L. (B12345674)");
  expect(facts).not.toContain("Sales and changes made after this will be missing.");
  expect(q(el, "input[type=checkbox]")).toBeNull();
  expect(buttons(el)).toEqual(["Choose another backup"]);
  expect(q(el, "wt-button")!.getAttribute("variant")).toBe("primary");

  const back = vi.fn();
  el.addEventListener("restore-check-back", back);
  await press(el, "another");
  expect(back).toHaveBeenCalledOnce();
});

it("a Cloud backup the box cannot use goes back to the backup file", async () => {
  const { el } = await mount({ source: "cloud", preview: preview({ fiscalSelection: undefined }) });
  expect(buttons(el)).toEqual(["Back to backup file"]);
});

it("a backup with no master key of its own is one the box cannot restore", async () => {
  const { el } = await mount({ preview: preview({ nodeRecoveryKeyName: undefined }) });
  expect(text(q(el, "h1"))).toBe("This box cannot restore this backup");
});

it("Back leaves the check page", async () => {
  const { el } = await mount();
  const back = vi.fn();
  el.addEventListener("restore-check-back", back);
  await press(el, "back");
  expect(back).toHaveBeenCalledOnce();
});

it("shows the other master key the box asked for, and counts it while empty", async () => {
  const { el } = await mount({ otherKey: { keyName: "2026-12-01 · QF7M" }, kept: true });
  const heading = [...el.shadowRoot!.querySelectorAll("h2")].map((h2) => text(h2));
  expect(heading).toEqual(["This backup needs another master key", "Before you restore"]);
  const field = q<HTMLElement & { error: string }>(el, "wt-master-key-input")!;
  expect(field.error).toBe(masterKeyFieldWords().wrongKey("2026-12-01 · QF7M"));
  await press(el, "restore");
  expect(await bottomOf(el)).toBe("1 field is not valid.");
});

it("a Cloud check page never asks for another master key", async () => {
  const { el } = await mount({ source: "cloud", otherKey: { keyName: "2026-12-01 · QF7M" } });
  expect(q(el, "wt-master-key-input")).toBeNull();
});

it("a location's check page shows no old-box question before the box has asked", async () => {
  const liveSince = new Date(2026, 11, 10, 8, 2).toISOString();
  const { el } = await mount({ source: "location", liveSince, carriedOldBoxGone: true });
  expect(q(el, "[data-test=old-box-heading]")).toBeNull();
  const { el: file } = await mount({ source: "file", liveSince });
  expect(q(file, "[data-test=old-box-heading]")).not.toBeNull();
  await press(file, "restore");
  expect(await bottomOf(file)).toBe("4 fields are not valid.");
});

it("starts ticked when a refused request came back", async () => {
  const { el } = await mount({ kept: true, errorMessage: "The box refused it." });
  expect(TICKS.map((id) => tick(el, id).checked)).toEqual([true, true, true]);
  expect(await bottomOf(el)).toBe("The box refused it.");
});

it("makes the module's entry only for a backup it can use, under a new event each time", () => {
  expect(recoveryBinding(preview({ fiscalSelection: undefined }))).toBeUndefined();
  const binding = recoveryBinding(preview())!;
  expect(binding).toMatchObject({
    module: "fiscal-verifactu",
    action: "restore",
    sourceId: SOURCE_ID,
    targetNodeId: preview().nodeId,
  });
  expect(recoveryBinding(preview())!.eventId).not.toBe(binding.eventId);
  const options = {
    binding,
    prepare: async () => ({}),
    masterKey: "key",
    confirmed: { oldBoxGone: true, soleRecovery: true },
  };
  expect(createRecoveryEntry(preview({ fiscalSelection: undefined }), options)).toBeUndefined();
  expect(createRecoveryEntry(preview({ nodeRecoveryKeyName: undefined }), options)).toBeUndefined();
  expect(
    createRecoveryEntry(
      preview({ fiscalSelection: { ...preview().fiscalSelection!, module: "unknown" } }),
      options,
    ),
  ).toBeUndefined();
  expect(createRecoveryEntry(preview(), options)).toBeInstanceOf(HTMLElement);
});

it("is in the page's language", async () => {
  setLocale("es-ES");
  const { el } = await mount();
  expect(text(q(el, "h1"))).toBe(t("restore.review.heading"));
  expect(text(q(el, "h1"))).toBe("¿Restaurar esta copia de seguridad?");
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

it("reads this browser's invoices once per backup, not at every change", async () => {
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
