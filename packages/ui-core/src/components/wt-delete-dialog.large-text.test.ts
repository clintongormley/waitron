import { afterEach, beforeEach, expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DeleteImpact } from "../delete-impact.js";
import type { DeleteDialogCopy, WtDeleteDialog } from "../index.js";
import { cleanup, host, loadPhoneFont, mount, PHONE_FONT } from "../test-helpers.js";
import type { WtButton } from "./wt-button.js";
import "./wt-delete-dialog.js";

const impact: DeleteImpact = {
  target: { id: "unit-1", name: "Bottle" },
  refusals: [],
  ends: [],
  removes: [],
};

/** Cancel, a second choice and Delete, as the Dashboard words them. */
const words = [
  ["English", "Cancel", "Show products", "Delete"],
  ["Spanish", "Cancelar", "Añadir motivo de cancelación", "Eliminar"],
  ["Catalan", "Cancel·la", "Afegeix un motiu de cancel·lació", "Elimina"],
  ["Valencian", "Cancel·la", "Afig un motiu de cancel·lació", "Elimina"],
  ["Galician", "Cancela", "Engade un motivo de cancelación", "Elimina"],
] as const;

let viewport: [number, number];

beforeEach(async () => {
  viewport = [innerWidth, innerHeight];
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
});

afterEach(async () => {
  cleanup();
  document.documentElement.style.fontSize = "";
  await page.viewport(...viewport);
});

async function open(
  width: number,
  percent: number,
  copy: Partial<DeleteDialogCopy>,
  state: Partial<WtDeleteDialog> = {},
): Promise<WtDeleteDialog> {
  await page.viewport(width, 844);
  document.documentElement.style.fontSize = `${percent}%`;
  const el = (await mount("<wt-delete-dialog></wt-delete-dialog>")) as WtDeleteDialog;
  host.style.setProperty("--wt-font-family", PHONE_FONT);
  el.copy = {
    heading: "Delete Bottle?",
    nameInHeading: true,
    refusals: "",
    ends: "",
    removes: "",
    irreversible: "This can't be undone.",
    cancel: "Cancel",
    confirm: "Delete",
    retry: "Try again",
    loading: "Loading",
    item: () => "",
    refusal: () => "",
    ...copy,
  };
  el.impact = impact;
  Object.assign(el, state, { open: true });
  await settle(el);
  return el;
}

async function settle(el: WtDeleteDialog): Promise<void> {
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  for (const each of buttons(el)) await each.updateComplete;
}

const buttons = (el: WtDeleteDialog) => [
  ...el.shadowRoot!.querySelectorAll<WtButton>("wt-form-actions wt-button"),
];

const boxOf = (el: WtDeleteDialog, name: string) =>
  el.shadowRoot!.querySelector(`[data-test="delete-${name}"]`)!.getBoundingClientRect();

const rowOf = (el: WtDeleteDialog) =>
  el.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect();

/** Every button stands inside the row with its words inside it, and none covers another. */
function expectNoneCutOff(el: WtDeleteDialog): void {
  const row = rowOf(el);
  const boxes = buttons(el).map((each) => {
    const box = each.getBoundingClientRect();
    const text = document.createRange();
    text.selectNodeContents(each);
    const drawn = text.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(row.left - 0.5);
    expect(box.right).toBeLessThanOrEqual(row.right + 0.5);
    expect(box.bottom).toBeLessThanOrEqual(row.bottom + 0.5);
    expect(drawn.width).toBeGreaterThan(0);
    expect(drawn.left).toBeGreaterThanOrEqual(box.left);
    expect(drawn.right).toBeLessThanOrEqual(box.right);
    return box;
  });
  for (const [at, box] of boxes.entries())
    for (const later of boxes.slice(at + 1))
      expect(later.left >= box.right || later.top >= box.bottom).toBe(true);
  const body = el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!;
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
}

for (const [language, cancel, secondary, confirm] of words) {
  test.each([320, 390])(
    `${language} at %i px and double-size text: Cancel leads the first line and Delete ends the last`,
    async (width) => {
      for (const state of [{}, { submitting: true }]) {
        for (const second of [undefined, secondary]) {
          const el = await open(width, 200, { cancel, confirm, secondary: second }, state);
          const row = rowOf(el);
          expectNoneCutOff(el);
          expect(boxOf(el, "cancel").left).toBeCloseTo(row.left, 0);
          expect(boxOf(el, "confirm").right).toBeCloseTo(row.right, 0);
          for (const other of buttons(el).slice(1))
            expect(other.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(
              boxOf(el, "cancel").bottom - 0.5,
            );
          cleanup();
        }
      }
    },
  );
}

test("at 200% text and 320 px Delete stands alone under Cancel, at its own width", async () => {
  const el = await open(320, 200, { cancel: "Cancelar", confirm: "Eliminar" });
  const cancel = boxOf(el, "cancel");
  const confirm = boxOf(el, "confirm");
  expect(confirm.top).toBeCloseTo(cancel.bottom + 8, 0);
  expect(confirm.right).toBeCloseTo(rowOf(el).right, 0);
  expect(confirm.width).toBeLessThan(rowOf(el).width - 20);
  expect(cancel.width).toBeLessThan(rowOf(el).width - 20);
});

test("a refused delete's Try again wraps like Delete", async () => {
  const el = await open(
    320,
    200,
    { cancel: "Cancelar", retry: "Volver a intentar", refused: () => ({ heading: "", lines: [] }) },
    { impact: { ...impact, refusals: [{ code: "in_use", params: {}, targets: [] }] } },
  );
  expectNoneCutOff(el);
  expect(boxOf(el, "cancel").left).toBeCloseTo(rowOf(el).left, 0);
  expect(boxOf(el, "refused-retry").top).toBeCloseTo(boxOf(el, "cancel").bottom + 8, 0);
  expect(boxOf(el, "refused-retry").right).toBeCloseTo(rowOf(el).right, 0);
});

test.each([
  [320, 200],
  [390, 200],
  [390, 100],
  [1280, 100],
])("a lone Cancel stays at the row's right at %i px and text size %i", async (width, percent) => {
  const el = await open(width, percent, { cancel: "Close" }, { closeOnly: true });
  expect(buttons(el)).toHaveLength(1);
  expectNoneCutOff(el);
  expect(boxOf(el, "cancel").right).toBeCloseTo(rowOf(el).right, 0);
  expect(boxOf(el, "cancel").left).toBeGreaterThan(rowOf(el).left + 20);
});

test.each([320, 390, 1280])(
  "at normal text and %i px the choices share one line, Cancel left and the others right",
  async (width) => {
    for (const secondary of width < 390 ? [undefined] : [undefined, "Edit"]) {
      const el = await open(width, 100, { secondary });
      const row = rowOf(el);
      const cancel = boxOf(el, "cancel");
      const confirm = boxOf(el, "confirm");
      expect(cancel.left).toBeCloseTo(row.left, 0);
      expect(confirm.right).toBeCloseTo(row.right, 0);
      expect(confirm.top).toBeCloseTo(cancel.top, 0);
      if (secondary) {
        expect(boxOf(el, "secondary").right).toBeCloseTo(confirm.left - 8, 0);
        expect(boxOf(el, "secondary").top).toBeCloseTo(cancel.top, 0);
      }
      cleanup();
    }
  },
);

test("the keyboard goes from Cancel to the second choice and then Delete", async () => {
  const el = await open(320, 200, { secondary: "Show products" });
  const focused = () => el.shadowRoot!.activeElement?.getAttribute("data-test");
  await expect.poll(focused).toBe("delete-cancel");
  await userEvent.keyboard("{Tab}");
  expect(focused()).toBe("delete-secondary");
  await userEvent.keyboard("{Tab}");
  expect(focused()).toBe("delete-confirm");
});
