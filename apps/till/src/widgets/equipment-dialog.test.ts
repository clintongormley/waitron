import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cameraFilming } from "@waitron/ui/test/qr-camera.js";
import type { WtCombobox } from "@waitron/ui";
import { cleanupWidgets, mountWidget, shownOptions } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import "./equipment-dialog.js";
import type { TillEquipmentDialog } from "./equipment-dialog.js";
import type {
  DeviceEquipment,
  EquipmentChange,
  EquipmentItem,
  EquipmentRole,
  RoleEquipment,
} from "../api/device-session-api.js";

afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});
beforeEach(() => setLocale("en"));

function item(id: string, name: string, extra: Partial<EquipmentItem> = {}): EquipmentItem {
  return { id, name, portable: false, available: true, busy: false, heldBy: null, ...extra };
}

const P1 = item("P1", "Counter printer");
const P2 = item("P2", "Bar printer");
const PP = item("PP", "Portable printer", { portable: true });
const R1 = item("R1", "Reader one", { portable: true });
const R2 = item("R2", "Reader two", { portable: true });
const D1 = item("D1", "Counter drawer");
const A4 = item("A4", "Office HP", { kind: "a4" });
const BAR = { deviceId: "dev-bar", deviceName: "Bar till", personName: "Ana" };

/** A role following its profile's default, resolving to the default unless told otherwise. */
function onDefault(
  role: EquipmentRole,
  fallback: EquipmentItem | null,
  choices: EquipmentItem[],
  resolved: EquipmentItem | null = fallback?.heldBy === null ? fallback : null,
): RoleEquipment {
  return {
    role,
    selection: "default",
    chosenId: null,
    resolved: resolved === null ? null : { ...resolved },
    chosen: null,
    default: fallback,
    choices,
  };
}

/** A role on an item chosen on this device. */
function onItem(
  role: EquipmentRole,
  chosen: EquipmentItem,
  choices: EquipmentItem[],
  fallback: EquipmentItem | null = null,
): RoleEquipment {
  return {
    role,
    selection: "item",
    chosenId: chosen.id,
    resolved: chosen.heldBy === null ? { ...chosen } : null,
    chosen,
    default: fallback,
    choices,
  };
}

function resolvedOf(
  role: RoleEquipment["resolved"],
): { id: string; name: string; available: boolean } | null {
  return role === null ? null : { id: role.id, name: role.name, available: role.available };
}

/** The five roles in the server's order: receipt, slip, drawer, invoice, reader. */
function equipment(roles: Partial<Record<EquipmentRole, RoleEquipment>> = {}): DeviceEquipment {
  const all: RoleEquipment[] = [
    roles.receipt ?? onItem("receipt", P1, [P1, P2], P1),
    roles.payment_slip ?? onDefault("payment_slip", PP, [PP]),
    roles.cash_drawer ?? onDefault("cash_drawer", D1, [D1]),
    roles.invoice ?? onDefault("invoice", A4, [A4, { ...P1, kind: "receipt" }]),
    roles.card_terminal ?? onDefault("card_terminal", R1, [R1, R2]),
  ];
  return { roles: all.map((role) => ({ ...role, resolved: resolvedOf(role.resolved) })) };
}

async function mountDialog(props: Partial<TillEquipmentDialog> = {}): Promise<TillEquipmentDialog> {
  const { el } = await mountWidget<TillEquipmentDialog>("till-equipment-dialog", {
    open: true,
    equipment: equipment(),
    ...props,
  });
  return el;
}

const combobox = (el: TillEquipmentDialog, name: string) =>
  el.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`);
const row = (el: TillEquipmentDialog, role: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-equipment-row="${role}"]`);
const resolvedText = (el: TillEquipmentDialog, role: string) =>
  row(el, role)?.querySelector("[data-equipment-resolved]")?.textContent?.trim();
const contextText = (el: TillEquipmentDialog, role: string) =>
  row(el, role)?.querySelector("[data-equipment-context]")?.textContent?.trim();
const optionLabels = (box: WtCombobox) => box.options.map((option) => option.label);
const optionDetails = (box: WtCombobox) => box.options.map((option) => option.trailing);
const confirmation = (el: TillEquipmentDialog) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-equipment-confirm]");
const bottom = (el: TillEquipmentDialog) =>
  el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;

function changes(el: TillEquipmentDialog): EquipmentChange[] {
  const seen: EquipmentChange[] = [];
  el.addEventListener("equipment-change", (event) =>
    seen.push((event as CustomEvent<EquipmentChange>).detail),
  );
  return seen;
}

const save = () => page.getByRole("button", { name: "Save", exact: true });
const cancel = () => page.getByRole("button", { name: "Cancel", exact: true });

describe("till-equipment-dialog", () => {
  it.each([
    ["en", "This device's hardware"],
    ["es", es["equipment.title"]],
    ["ca-ES", "Equipament d’aquest dispositiu"],
    ["ca-ES-valencia", "Equipament d’este dispositiu"],
  ] as const)("names this device's hardware in the window (%s)", async (locale, title) => {
    setLocale(locale);
    await mountDialog();
    const heading = page.getByRole("heading", { name: title, exact: true });
    await expect.element(heading).toBeVisible();
    await expect.element(heading).toMatchTextContent(title);
  });

  it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "explains an empty hardware list in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mountDialog({ capabilities: ["take-orders"] });
      const message = el.shadowRoot!.querySelector(".empty-read-message")?.textContent;
      expect(message).toBe(t("equipment.empty"));
      expect(message).not.toBe(t("equipment.empty", "en-GB"));
    },
  );

  it("shows the equipment roles in the order staff use them", async () => {
    const el = await mountDialog({
      equipment: equipment({ cash_drawer: onDefault("cash_drawer", null, [D1]) }),
    });

    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-equipment-row]")];
    expect(rows.map((each) => each.dataset.equipmentRow)).toEqual([
      "receipt",
      "payment_slip",
      "card_terminal",
      "cash_drawer",
      "invoice",
    ]);
    expect(
      rows.map((each) => each.querySelector("[data-equipment-label]")!.textContent!.trim()),
    ).toEqual([
      t("equipment.receipt"),
      t("equipment.payment_slip"),
      t("equipment.card_terminal"),
      t("equipment.cash_drawer"),
      t("equipment.invoice"),
    ]);
    expect(combobox(el, "receiptPrinterId")!.label).toBe(t("equipment.receipt"));
    expect(combobox(el, "paymentSlipPrinterId")).not.toBeNull();
    expect(combobox(el, "cardReaderId")).not.toBeNull();
    expect(combobox(el, "cashDrawerPrinterId")).not.toBeNull();
    expect(combobox(el, "invoicePrinterId")).not.toBeNull();
  });

  it("names the invoice printer row, and marks its A4 printers, in English and Spanish", async () => {
    const el = await mountDialog();

    expect(row(el, "invoice")!.querySelector("[data-equipment-label]")!.textContent!.trim()).toBe(
      "Invoice printer",
    );
    expect(optionLabels(combobox(el, "invoicePrinterId")!)).toEqual([
      "Inherit: Office HP",
      "Office HP",
      "Counter printer",
    ]);
    expect(optionDetails(combobox(el, "invoicePrinterId")!)).toEqual(["A4", "A4", "receipt paper"]);
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(row(el, "invoice")!.querySelector("[data-equipment-label]")!.textContent!.trim()).toBe(
      es["equipment.invoice"],
    );
    expect(optionLabels(combobox(el, "invoicePrinterId")!).slice(1)).toEqual([
      "Office HP",
      "Counter printer",
    ]);
    expect(optionDetails(combobox(el, "invoicePrinterId")!)).toEqual([
      "A4",
      "A4",
      "papel de ticket",
    ]);
  });

  it("picking an invoice printer sends it for the invoice role, and a refusal naming it shows under that row", async () => {
    const el = await mountDialog();
    const seen = changes(el);

    await chooseOption(combobox(el, "invoicePrinterId")!, "P1");
    await save().click();
    expect(seen).toEqual([
      { role: "invoice", selection: { id: "P1" }, via: "list", takeOver: false },
    ]);
    el.error = { code: "device.binding_invalid", field: "invoicePrinterId" };
    await el.updateComplete;
    const field = combobox(el, "invoicePrinterId")!;
    expect(field.invalid).toBe(true);
    expect(field.disabled).toBe(true);
    expect(bottom(el)).toBe("");

    el.answered(seen[0]!, { error: codeMessage("device.binding_invalid") });
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(field);
  });

  it("omits repeated names and status for ordinary fixed and inherited choices", async () => {
    const el = await mountDialog();

    expect(resolvedText(el, "receipt")).toBeUndefined();
    expect(contextText(el, "receipt")).toBeUndefined();
    expect(contextText(el, "card_terminal")).toBeUndefined();
  });

  it("leaves out a role with nothing to choose, nothing chosen and no default", async () => {
    const el = await mountDialog({
      equipment: equipment({ cash_drawer: onDefault("cash_drawer", null, []) }),
    });

    expect(row(el, "cash_drawer")).toBeNull();
    expect(row(el, "receipt")).not.toBeNull();
  });

  it("lists the cash drawer only on a profile that may open one", async () => {
    const without = await mountDialog({ capabilities: ["print-receipt"] });
    expect(row(without, "cash_drawer")).toBeNull();
    expect(row(without, "receipt")).not.toBeNull();
    expect(row(without, "card_terminal")).toBeNull();
    expect(row(without, "invoice")).not.toBeNull();
    expect(row(without, "payment_slip")).not.toBeNull();
    const allowed = await mountDialog({ capabilities: ["open-cash-drawer"] });
    expect(allowed.shadowRoot!.querySelectorAll("[data-equipment-row]")).toHaveLength(1);
    expect(row(allowed, "cash_drawer")).not.toBeNull();
  });

  it("Inherit shows what it resolves to, and None where the profile has no default", async () => {
    const el = await mountDialog({
      equipment: equipment({ cash_drawer: onDefault("cash_drawer", null, [D1]) }),
    });

    const reader = combobox(el, "cardReaderId")!;
    expect(reader.options[0]).toEqual({
      value: "",
      label: "Inherit: Reader one",
      valueLabel: "Reader one",
      inherited: true,
    });
    expect(reader.value).toBe("");
    expect(reader.inheritedSuffix).toBe("inherited");
    expect(optionLabels(combobox(el, "cashDrawerPrinterId")!)[0]).toBe("Inherit: None");
    const receipt = combobox(el, "receiptPrinterId")!;
    expect(receipt.options.map((option) => option.value)).toEqual(["", "P1", "P2"]);
    expect(receipt.value).toBe("P1");
  });

  it("lists a printer role's default first, then the others by name", async () => {
    setLocale("es");
    const [kitchen, zeta, beta, alley] = ["Kitchen", "Zeta", "beta", "Alley"].map((name) =>
      item(name, name),
    );
    const el = await mountDialog({
      equipment: equipment({
        payment_slip: onDefault("payment_slip", zeta!, [kitchen!, zeta!, beta!, alley!]),
      }),
    });
    expect(await shownOptions(combobox(el, "paymentSlipPrinterId")!)).toEqual([
      "Heredar: Zeta",
      "Zeta",
      "Alley",
      "beta",
      "Kitchen",
    ]);
  });

  it("names a free portable printer and takes it through Inherit only on Save", async () => {
    const el = await mountDialog({
      equipment: equipment({ receipt: onDefault("receipt", PP, [PP], null) }),
    });
    const picker = combobox(el, "receiptPrinterId")!;
    const seen = changes(el);
    expect(picker.options[0]?.valueLabel).toBe("Portable printer");
    expect(contextText(el, "receipt")).toBe("Free to choose");
    await page.getByRole("combobox", { name: t("equipment.receipt") }).click();
    await page.getByRole("option", { name: "Inherit: Portable printer" }).click();
    expect(seen).toEqual([]);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    expect(seen).toEqual([{ role: "receipt", selection: "default", via: "list", takeOver: false }]);
    el.equipment = equipment({ receipt: onDefault("receipt", PP, [PP]) });
    await el.updateComplete;
    expect(picker.options[0]?.valueLabel).toBe("Portable printer");
  });

  it("an unavailable portable default receipt printer is called neither switched off nor free to choose", async () => {
    const off = { ...PP, kind: "receipt" as const, available: false };
    const el = await mountDialog({
      equipment: equipment({ receipt: onDefault("receipt", off, [off], null) }),
    });

    expect(row(el, "receipt")).not.toBeNull();
    expect(contextText(el, "receipt")).toBeUndefined();
    const picker = combobox(el, "receiptPrinterId")!;
    expect(picker.options[0]?.valueLabel).toBe("Portable printer");
    expect(optionDetails(picker)[0]).toBe("receipt paper");
  });

  it("a held item is labelled with its holder, and a held default says who carries it", async () => {
    const held = { ...PP, heldBy: BAR };
    const el = await mountDialog({
      equipment: equipment({ payment_slip: onDefault("payment_slip", held, [P2, held]) }),
    });

    expect(optionLabels(combobox(el, "paymentSlipPrinterId")!)).toEqual([
      "Inherit: None",
      "Portable printer",
      "Bar printer",
    ]);
    expect(optionDetails(combobox(el, "paymentSlipPrinterId")!)).toEqual([
      undefined,
      "busy",
      undefined,
    ]);
    expect(resolvedText(el, "payment_slip")).toBeUndefined();
    expect(contextText(el, "payment_slip")).toBe(
      t("equipment.held_by_person")
        .replace("{item}", "Portable printer")
        .replace("{device}", "Bar till")
        .replace("{person}", "Ana"),
    );
  });

  it("names only the device when nobody is signed in on it", async () => {
    const held = { ...PP, heldBy: { ...BAR, personName: null } };
    const el = await mountDialog({
      equipment: equipment({ payment_slip: onDefault("payment_slip", held, [held]) }),
    });

    expect(contextText(el, "payment_slip")).toBe(
      t("equipment.held_by").replace("{item}", "Portable printer").replace("{device}", "Bar till"),
    );
  });

  it.each([
    [{}, "Free to choose", true],
    [{ heldBy: BAR }, "Reader one is carried by Bar till (Ana)", false],
    [{ busy: true }, "Reader one, busy", false],
    [{ available: false }, "Reader one is switched off", false],
  ])(
    "shows the default reader status and lets staff claim it when free (%o)",
    async (status, message, free) => {
      const reader = { ...R1, ...status };
      const card_terminal = onDefault(
        "card_terminal",
        reader,
        reader.available ? [reader] : [],
        null,
      );
      const el = await mountDialog({ equipment: equipment({ card_terminal }) });
      const seen = changes(el);

      expect(resolvedText(el, "card_terminal")).toBeUndefined();
      expect(contextText(el, "card_terminal")).toBe(message);
      await page.getByRole("combobox", { name: t("equipment.card_terminal") }).click();
      await page
        .getByRole("option", { name: reader.heldBy ? "Inherit: None" : "Inherit: Reader one" })
        .click();
      expect(seen).toEqual([]);
      const save = page.getByRole("button", { name: "Save", exact: true });
      if (free) await save.click();
      else await expect.element(save).toBeDisabled();
      expect(seen).toEqual(
        free ? [{ role: "card_terminal", selection: "default", via: "list", takeOver: false }] : [],
      );
    },
  );

  it("a busy reader is labelled busy", async () => {
    const busy = { ...R2, busy: true };
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onDefault("card_terminal", R1, [R1, busy]) }),
    });

    expect(optionLabels(combobox(el, "cardReaderId")!)[2]).toBe(
      t("equipment.option_busy").replace("{item}", "Reader two"),
    );
  });

  it("a busy reader another device carries is labelled busy and cannot be picked", async () => {
    const heldAndBusy = { ...R2, heldBy: BAR, busy: true };
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onDefault("card_terminal", R1, [R1, heldAndBusy]) }),
    });
    const seen = changes(el);

    expect(optionLabels(combobox(el, "cardReaderId")!)[2]).toBe(
      t("equipment.option_busy").replace("{item}", "Reader two"),
    );
    expect(combobox(el, "cardReaderId")!.options[2]).toMatchObject({ value: "R2", disabled: true });
    await expect.element(save()).toBeDisabled();
    expect(seen).toEqual([]);
  });

  it("picking a held item asks first, and Save sends the confirmed takeover", async () => {
    const held = { ...R2, heldBy: BAR };
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onDefault("card_terminal", R1, [R1, held]) }),
    });
    const seen = changes(el);
    const reader = combobox(el, "cardReaderId")!;

    await chooseOption(reader, "R2");
    await el.updateComplete;

    expect(seen).toEqual([]);
    expect(confirmation(el)!.textContent).toContain(
      t("equipment.take_question_person")
        .replace("{item}", "Reader two")
        .replace("{device}", "Bar till")
        .replace("{person}", "Ana"),
    );
    confirmation(el)!.querySelector<HTMLElement>("[data-equipment-cancel]")!.click();
    await el.updateComplete;
    expect(confirmation(el)).toBeNull();
    expect(seen).toEqual([]);
    expect(reader.value).toBe("");

    await chooseOption(reader, "R2");
    await el.updateComplete;
    confirmation(el)!.querySelector<HTMLElement>("[data-equipment-take]")!.click();
    await el.updateComplete;

    expect(seen).toEqual([]);
    await save().click();
    expect(seen).toEqual([
      { role: "card_terminal", selection: { id: "R2" }, via: "list", takeOver: true },
    ]);
    expect(confirmation(el)).toBeNull();
  });

  it("asks without a person's name when nobody is signed in on the holder", async () => {
    const held = { ...R2, heldBy: { ...BAR, personName: null } };
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onDefault("card_terminal", R1, [R1, held]) }),
    });

    await chooseOption(combobox(el, "cardReaderId")!, "R2");
    await el.updateComplete;

    expect(confirmation(el)!.textContent).toContain(
      t("equipment.take_question").replace("{item}", "Reader two").replace("{device}", "Bar till"),
    );
  });

  it("puts the list back when the question is dismissed", async () => {
    const held = { ...R2, heldBy: BAR };
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onDefault("card_terminal", R1, [R1, held]) }),
    });
    const seen = changes(el);

    await chooseOption(combobox(el, "cardReaderId")!, "R2");
    await el.updateComplete;
    confirmation(el)!.dispatchEvent(new CustomEvent("wt-close"));
    await el.updateComplete;

    expect(confirmation(el)).toBeNull();
    expect(combobox(el, "cardReaderId")!.value).toBe("");
    expect(seen).toEqual([]);
  });

  it("drops only the removed reader on refresh and saves the remaining printer", async () => {
    const el = await mountDialog();
    const seen = changes(el);
    await chooseOption(combobox(el, "receiptPrinterId")!, "P2");
    await chooseOption(combobox(el, "cardReaderId")!, "R2");
    el.equipment = equipment({ card_terminal: onDefault("card_terminal", R1, [R1]) });
    await el.updateComplete;
    await page.getByRole("button", { name: "Save", exact: true }).click();
    el.answered(seen[0]!, equipment({ receipt: onItem("receipt", P2, [P1, P2]) }));
    await vi.waitFor(() => expect(!el.open || seen.length > 1).toBe(true));
    expect(seen).toEqual([
      { role: "receipt", selection: { id: "P2" }, via: "list", takeOver: false },
    ]);
  });

  it("keeps a printer pick pending across a refresh and sends it only on Save", async () => {
    const el = await mountDialog();
    const seen = changes(el);
    const picker = combobox(el, "receiptPrinterId")!;

    await chooseOption(picker, "P2");
    expect(seen).toEqual([]);

    el.equipment = equipment({ receipt: onDefault("receipt", P1, [P1, P2]) });
    await el.updateComplete;
    expect(picker.value).toBe("P2");

    await page.getByRole("button", { name: "Save", exact: true }).click();
    expect(confirmation(el)).toBeNull();
    expect(seen).toEqual([
      { role: "receipt", selection: { id: "P2" }, via: "list", takeOver: false },
    ]);
  });

  it("Cancel discards a pending choice and closes the list", async () => {
    const el = await mountDialog();
    const seen = changes(el);
    el.addEventListener("close", () => (el.open = false));

    await chooseOption(combobox(el, "receiptPrinterId")!, "P2");
    expect(seen).toEqual([]);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect.poll(() => el.open).toBe(false);

    el.open = true;
    await el.updateComplete;
    expect(combobox(el, "receiptPrinterId")!.value).toBe("P1");
    expect(seen).toEqual([]);
  });

  it.each([{ error: "printer.not_found" }, undefined])(
    "stops Save at a refused or unanswered choice (%o)",
    async (answer) => {
      const el = await mountDialog();
      const seen = changes(el);

      await chooseOption(combobox(el, "receiptPrinterId")!, "P2");
      await chooseOption(combobox(el, "cardReaderId")!, "R2");
      expect(seen).toEqual([]);
      const save = page.getByRole("button", { name: "Save", exact: true });
      await save.click();
      expect(seen.map((change) => change.role)).toEqual(["receipt"]);
      el.answered(seen[0]!, answer);

      await expect.element(save).toBeEnabled();
      expect(seen.map((change) => change.role)).toEqual(["receipt"]);
      expect(combobox(el, "cardReaderId")!.value).toBe("R2");
    },
  );

  it("choosing Inherit sends the role back to its default", async () => {
    const el = await mountDialog();
    const seen = changes(el);

    await chooseOption(combobox(el, "receiptPrinterId")!, "");
    await save().click();

    expect(seen).toEqual([{ role: "receipt", selection: "default", via: "list", takeOver: false }]);
  });

  it("keeps a refused printer choice available to change or retry", async () => {
    const el = await mountDialog();
    const picker = combobox(el, "receiptPrinterId")!;
    const seen = changes(el);

    await chooseOption(picker, "P2");
    await save().click();
    el.error = { code: "server.internal" };
    el.answered(seen[0]!, { error: codeMessage("server.internal") });
    await expect.element(save()).toBeEnabled();

    expect(picker.value).toBe("P2");
    expect(bottom(el)).toBe(codeMessage("server.internal"));
  });

  it("a reader.payment_in_progress refusal shows under the reader row", async () => {
    const el = await mountDialog();

    el.error = { code: "reader.payment_in_progress" };
    await el.updateComplete;

    const reader = combobox(el, "cardReaderId")!;
    expect(reader.error).toBe(codeMessage("reader.payment_in_progress"));
    expect(combobox(el, "receiptPrinterId")!.error).toBe("");
    await reader.updateComplete;
    const field = reader.shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!;
    const scan = row(el, "card_terminal")!.querySelector<HTMLElement>("[data-equipment-scan]")!;
    const error = reader.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
    const midpoint = (box: DOMRect) => box.top + box.height / 2;
    expect(midpoint(field.getBoundingClientRect())).toBeCloseTo(
      midpoint(scan.getBoundingClientRect()),
    );
    expect(error.getBoundingClientRect().right).toBeCloseTo(scan.getBoundingClientRect().right);
    expect(bottom(el)).toBe("");
  });

  it.each([
    ["receiptPrinterId", "device.binding_invalid"],
    ["paymentSlipPrinterId", "device.equipment_held"],
    ["cashDrawerPrinterId", "device.binding_invalid"],
    ["cardReaderId", "device.binding_invalid"],
    ["invoicePrinterId", "device.binding_invalid"],
  ])(
    "shows a refusal naming %s under that field, and focuses it with an empty footer",
    async (field, code) => {
      const el = await mountDialog();

      el.error = { code, field };
      await el.updateComplete;

      expect(combobox(el, field)!.error).toBe(codeMessage(code));
      expect(combobox(el, field)!.invalid).toBe(true);
      expect(bottom(el)).toBe("");
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(combobox(el, field)));
    },
  );

  it("shows a refusal naming no field it shows at the bottom in its own words", async () => {
    const el = await mountDialog({
      equipment: equipment({ cash_drawer: onDefault("cash_drawer", null, []) }),
    });

    el.error = { code: "device.binding_invalid", field: "cashDrawerPrinterId" };
    await el.updateComplete;

    expect(combobox(el, "receiptPrinterId")!.error).toBe("");
    expect(bottom(el)).toBe(codeMessage("device.binding_invalid"));
  });

  it.each([
    ["receipt", "receiptPrinterId"],
    ["payment_slip", "paymentSlipPrinterId"],
    ["cash_drawer", "cashDrawerPrinterId"],
    ["invoice", "invoicePrinterId"],
  ] as const)(
    "an unavailable receipt printer chosen for %s is drawn with its paper alone, and no sentence above it",
    async (role, field) => {
      const off = { ...P2, kind: "receipt" as const, available: false };
      const el = await mountDialog({
        equipment: equipment({ [role]: onItem(role, off, [P1], P1) }),
      });

      expect(combobox(el, field)!.value).toBe("P2");
      expect(combobox(el, field)!.options.at(-1)).toEqual({
        value: "P2",
        fixed: true,
        label: "Bar printer",
        trailing: "receipt paper",
      });
      expect(contextText(el, role)).toBeUndefined();
    },
  );

  it("a switched-off chosen A4 printer stays shown as chosen, marked switched off", async () => {
    const off = { ...A4, available: false };
    const el = await mountDialog({
      equipment: equipment({ invoice: onItem("invoice", off, [P1], P1) }),
    });

    const picker = combobox(el, "invoicePrinterId")!;
    expect(picker.value).toBe("A4");
    expect(picker.options[0]?.valueLabel).toBe("Counter printer");
    expect(picker.options.at(-1)).toEqual({
      value: "A4",
      fixed: true,
      label: "Office HP",
      trailing: "A4 · switched off",
    });
    expect(resolvedText(el, "invoice")).toBeUndefined();
    expect(contextText(el, "invoice")).toBe(
      t("equipment.printer_switched_off").replace("{item}", "Office HP"),
    );
  });

  it("an A4 printer inherited for invoices says it is switched off above its row and after its paper", async () => {
    const off = { ...A4, available: false };
    const el = await mountDialog({
      equipment: equipment({ invoice: onDefault("invoice", off, [P1]) }),
    });

    expect(combobox(el, "invoicePrinterId")!.options[0]).toEqual({
      value: "",
      inherited: true,
      label: "Inherit: Office HP",
      valueLabel: "Office HP",
      trailing: "A4 · switched off",
    });
    expect(contextText(el, "invoice")).toBe("Office HP is switched off");
  });

  it("Inherit on a role with its own choice reads the profile default's paper after its name", async () => {
    const counter = { ...P1, kind: "receipt" as const };
    const el = await mountDialog({
      equipment: equipment({ receipt: onItem("receipt", P2, [counter, P2], counter) }),
    });

    expect(combobox(el, "receiptPrinterId")!.options[0]).toEqual({
      value: "",
      inherited: true,
      label: "Inherit: Counter printer",
      valueLabel: "Counter printer",
      trailing: "receipt paper",
    });
  });

  it.each([
    ["receipt", "receipt", "receipt paper", "receiptPrinterId"],
    ["invoice", "a4", "A4 · switched off", "invoicePrinterId"],
  ] as const)(
    "Inherit on %s with its own choice draws an unavailable %s profile default as %s",
    async (role, kind, trailing, field) => {
      const counter = { ...P1, kind, available: false };
      const el = await mountDialog({
        equipment: equipment({ [role]: onItem(role, P2, [P2], counter) }),
      });

      expect(combobox(el, field)!.options[0]).toEqual({
        value: "",
        inherited: true,
        label: "Inherit: Counter printer",
        valueLabel: "Counter printer",
        trailing,
      });
    },
  );

  it("in Spanish, a chosen receipt printer both unavailable and held elsewhere reads busy", async () => {
    setLocale("es-ES");
    const offAndHeld = { ...PP, kind: "receipt" as const, available: false, heldBy: BAR };
    const el = await mountDialog({
      equipment: equipment({ receipt: onItem("receipt", offAndHeld, [P1], P1) }),
    });

    expect(combobox(el, "receiptPrinterId")!.options.at(-1)).toEqual({
      value: "PP",
      fixed: true,
      label: "Portable printer",
      trailing: "papel de ticket · ocupada",
    });
  });

  it("in Spanish, a switched-off A4 printer's state and sentence are feminine and a switched-off reader's sentence masculine", async () => {
    setLocale("es-ES");
    const el = await mountDialog({
      equipment: equipment({
        invoice: onItem("invoice", { ...A4, available: false }, [P1], P1),
        card_terminal: onItem("card_terminal", { ...R2, available: false }, [R1], R1),
      }),
    });

    expect(combobox(el, "invoicePrinterId")!.options.at(-1)!.trailing).toBe("A4 · desactivada");
    expect(contextText(el, "invoice")).toBe(
      es["equipment.printer_switched_off"].replace("{item}", "Office HP"),
    );
    expect(contextText(el, "card_terminal")).toBe(
      es["equipment.switched_off"].replace("{item}", "Reader two"),
    );
  });

  it("a switched-off chosen reader stays shown as chosen, its row still a sentence with no paper", async () => {
    const off = { ...R2, available: false };
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onItem("card_terminal", off, [R1], R1) }),
    });

    expect(combobox(el, "cardReaderId")!.options.at(-1)).toEqual({
      value: "R2",
      fixed: true,
      label: t("equipment.switched_off").replace("{item}", "Reader two"),
    });
  });

  it("an explicit choice another device now holds shows as held, resolving None", async () => {
    const held = { ...PP, heldBy: BAR };
    const el = await mountDialog({
      equipment: equipment({ receipt: onItem("receipt", held, [P1, held], P1) }),
    });

    expect(combobox(el, "receiptPrinterId")!.value).toBe("PP");
    expect(resolvedText(el, "receipt")).toBe(t("equipment.none_printer"));
    expect(contextText(el, "receipt")).toBe(
      t("equipment.held_by_person")
        .replace("{item}", "Portable printer")
        .replace("{device}", "Bar till")
        .replace("{person}", "Ana"),
    );
  });

  it("in Spanish, a printer with nothing names it Ninguna and a card reader Ninguno", async () => {
    setLocale("es-ES");
    const held = { ...PP, heldBy: BAR };
    const el = await mountDialog({
      equipment: equipment({
        receipt: onItem("receipt", held, [P1, held], P1),
        card_terminal: onDefault("card_terminal", null, [R1]),
      }),
    });

    expect(resolvedText(el, "receipt")).toBe("Ninguna");
    expect(combobox(el, "cardReaderId")!.options[0]?.valueLabel).toBe("Ninguno");
    expect(combobox(el, "paymentSlipPrinterId")!.options[0]?.valueLabel).toBe("Portable printer");
  });

  it("in Spanish, a printer role's inherited nothing reads Ninguna", async () => {
    setLocale("es-ES");
    const el = await mountDialog({
      equipment: equipment({ payment_slip: onDefault("payment_slip", null, [PP]) }),
    });

    expect(combobox(el, "paymentSlipPrinterId")!.options[0]?.valueLabel).toBe("Ninguna");
  });

  it("a printer deleted elsewhere, picked from a stale list, is refused and gone once the list is read again", async () => {
    const el = await mountDialog();
    const picker = combobox(el, "receiptPrinterId")!;
    const seen = changes(el);

    await chooseOption(picker, "P2");
    await save().click();
    el.error = { code: "printer.not_found" };
    el.answered(seen[0]!, { error: codeMessage("printer.not_found") });
    await expect.element(save()).toBeEnabled();
    expect(bottom(el)).toBe(codeMessage("printer.not_found"));

    el.equipment = equipment({ receipt: onItem("receipt", P1, [P1], P1) });
    await el.updateComplete;

    const refreshed = combobox(el, "receiptPrinterId")!;
    expect(refreshed.options.map((option) => option.value)).not.toContain("P2");
    expect(optionLabels(refreshed).join(" ")).not.toContain("Bar printer");
    expect(resolvedText(el, "receipt")).toBeUndefined();
    expect(refreshed.value).toBe("P1");
    await expect.element(save()).toBeDisabled();
  });

  it("a chosen printer deleted elsewhere reads as Inherit once the list is read again, with no switched-off or held entry for it", async () => {
    const el = await mountDialog({
      equipment: equipment({ receipt: onItem("receipt", P2, [P1, P2], P1) }),
    });
    expect(combobox(el, "receiptPrinterId")!.value).toBe("P2");

    el.equipment = equipment({ receipt: onDefault("receipt", P1, [P1]) });
    await el.updateComplete;

    const refreshed = combobox(el, "receiptPrinterId")!;
    expect(refreshed.value).toBe("");
    expect(refreshed.options.map((option) => option.value)).not.toContain("P2");
    expect(optionLabels(refreshed).join(" ")).not.toContain("Bar printer");
    expect(resolvedText(el, "receipt")).toBeUndefined();
    expect(contextText(el, "receipt") ?? "").not.toContain("Bar printer");
  });

  it.each(["en", "es"] as const)(
    "a reader deleted elsewhere, picked from a stale list, is refused in %s and gone once the list is read again",
    async (locale) => {
      setLocale(locale);
      try {
        const el = await mountDialog();
        const picker = combobox(el, "cardReaderId")!;
        const seen = changes(el);

        await chooseOption(picker, "R2");
        const action = page.getByRole("button", { name: t("equipment.save"), exact: true });
        await action.click();
        el.error = { code: "reader.not_found" };
        el.answered(seen[0]!, { error: codeMessage("reader.not_found") });
        await expect.element(action).toBeEnabled();

        expect(seen).toEqual([
          { role: "card_terminal", selection: { id: "R2" }, via: "list", takeOver: false },
        ]);
        expect(picker.value).toBe("R2");
        expect(picker.error).toBe("");
        expect(bottom(el)).toBe(codeMessage("reader.not_found"));
        expect(bottom(el)).toContain(
          locale === "en" ? "no card reader it can use" : "no tiene un lector de tarjetas",
        );

        el.equipment = equipment({ card_terminal: onDefault("card_terminal", R1, [R1]) });
        el.error = null;
        await el.updateComplete;

        const refreshed = combobox(el, "cardReaderId")!;
        expect(refreshed.options.map((option) => option.value)).toEqual(["", "R1"]);
        expect(optionLabels(refreshed).join(" ")).not.toContain("Reader two");
        expect(contextText(el, "card_terminal")).toBeUndefined();
        expect(refreshed.value).toBe("");
        await expect.element(action).toBeDisabled();
      } finally {
        setLocale("en");
      }
    },
  );

  it("a chosen reader deleted elsewhere reads as Inherit once the list is read again, with no switched-off or held entry for it", async () => {
    const el = await mountDialog({
      equipment: equipment({ card_terminal: onItem("card_terminal", R2, [R1, R2], R1) }),
    });
    expect(combobox(el, "cardReaderId")!.value).toBe("R2");

    el.equipment = equipment({ card_terminal: onDefault("card_terminal", R1, [R1]) });
    await el.updateComplete;

    const refreshed = combobox(el, "cardReaderId")!;
    expect(refreshed.value).toBe("");
    expect(refreshed.options.map((option) => option.value)).not.toContain("R2");
    expect(optionLabels(refreshed).join(" ")).not.toContain("Reader two");
    expect(refreshed.options[0]?.valueLabel).toBe("Reader one");
    expect(contextText(el, "card_terminal") ?? "").not.toContain("Reader two");
  });

  it("sends nothing when the current choice is picked again", async () => {
    const el = await mountDialog();
    const seen = changes(el);

    await chooseOption(combobox(el, "receiptPrinterId")!, "P1");

    expect(seen).toEqual([]);
  });

  it("offers Scan on the receipt, slip and reader rows, not the cash drawer or the invoice printer", async () => {
    const el = await mountDialog();

    const scans = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-equipment-scan]")];
    expect(
      scans.map((each) => each.closest<HTMLElement>("[data-equipment-row]")!.dataset.equipmentRow),
    ).toEqual(["receipt", "payment_slip", "card_terminal"]);
    expect(scans[0]!.textContent!.trim()).toBe(t("equipment.scan"));
  });

  it("offers no Scan where the browser has no camera access", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    try {
      const el = await mountDialog();
      expect(el.shadowRoot!.querySelector("[data-equipment-scan]")).toBeNull();
    } finally {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
  });

  it("Scan films for that row's kind, and a scanned label is sent as a scan", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const el = await mountDialog();
    const seen = changes(el);

    row(el, "card_terminal")!.querySelector<HTMLElement>("[data-equipment-scan]")!.click();
    await el.updateComplete;
    await page.getByRole("button", { name: "Scan QR code", exact: true }).click();
    const scanner = el.shadowRoot!.querySelector("till-equipment-scanner")!;
    expect(scanner.kind).toBe("reader");
    expect(combobox(el, "receiptPrinterId")).toBeNull();
    scanner.dispatchEvent(
      new CustomEvent("equipment-scanned", { detail: { id: "R2" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;

    expect(seen).toEqual([
      { role: "card_terminal", selection: { id: "R2" }, via: "scan", takeOver: false },
    ]);
    expect(el.shadowRoot!.querySelector("till-equipment-scanner")).toBeNull();
    expect(combobox(el, "cardReaderId")).not.toBeNull();
  });

  it("a printer row's Scan films for a printer, and Cancel returns to the list sending nothing", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const el = await mountDialog();
    const seen = changes(el);

    row(el, "payment_slip")!.querySelector<HTMLElement>("[data-equipment-scan]")!.click();
    await el.updateComplete;
    await page.getByRole("button", { name: "Scan QR code", exact: true }).click();
    expect(el.shadowRoot!.querySelector("till-equipment-scanner")!.kind).toBe("printer");
    await cancel().click();
    await el.updateComplete;

    expect(el.shadowRoot!.querySelector("till-equipment-scanner")).toBeNull();
    expect(combobox(el, "paymentSlipPrinterId")).not.toBeNull();
    expect(seen).toEqual([]);
  });

  it.each(["Cancel", "a lost camera"] as const)(
    "shows a foreign QR label in the footer and clears it with %s",
    async (ending) => {
      const camera = cameraFilming("foreign hardware label");
      vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
      try {
        const el = await mountDialog();
        const seen = changes(el);
        row(el, "receipt")!.querySelector<HTMLElement>("[data-equipment-scan]")!.click();

        await page.getByRole("button", { name: "Scan QR code", exact: true }).click();
        const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
        const footerAlert = () => dialog.shadowRoot!.querySelector('[data-error][role="alert"]');
        await expect
          .poll(() => footerAlert()?.textContent?.trim(), { timeout: 3_000 })
          .toBe(t("equipment.scan_not_ours"));
        const refusal = page.getByRole("alert");
        expect(refusal.all()).toHaveLength(1);
        const button = cancel();
        await expect.element(button).toBeVisible();
        expect(button.element().getBoundingClientRect().top).toBeGreaterThan(
          footerAlert()!.getBoundingClientRect().bottom,
        );
        if (ending === "Cancel") await button.click();
        else camera.stream.getVideoTracks()[0]!.dispatchEvent(new Event("ended"));
        await expect.element(refusal).not.toBeInTheDocument();
        expect(seen).toEqual([]);
      } finally {
        camera.stop();
      }
    },
  );

  it("opens on the list again after it was closed while scanning", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const el = await mountDialog();
    row(el, "receipt")!.querySelector<HTMLElement>("[data-equipment-scan]")!.click();
    await el.updateComplete;

    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;

    expect(el.shadowRoot!.querySelector("till-equipment-scanner")).toBeNull();
    expect(combobox(el, "receiptPrinterId")).not.toBeNull();
  });

  it("draws nothing while closed, or before the equipment is known", async () => {
    expect((await mountDialog({ open: false })).shadowRoot!.querySelector("wt-dialog")).toBeNull();
    const unknown = await mountDialog({ equipment: null });
    expect(unknown.shadowRoot!.querySelector("[data-equipment-row]")).toBeNull();
  });

  it("closes when the dialog is dismissed", async () => {
    const el = await mountDialog();
    let closed = 0;
    el.addEventListener("close", () => (closed += 1));

    el.shadowRoot!.querySelector("wt-dialog")!.dispatchEvent(new CustomEvent("wt-close"));

    expect(closed).toBe(1);
  });

  it("closes from its Cancel button", async () => {
    const el = await mountDialog();
    let closed = 0;
    el.addEventListener("close", () => (closed += 1));

    await cancel().click();

    await expect.poll(() => closed).toBe(1);
  });
});
