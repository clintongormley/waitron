import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { WtCombobox } from "@waitron/ui/src/components/wt-combobox.js";
import type { Station } from "../api/kitchen-api.js";
import "./station-choice-dialog.js";
import { moveRefusalKey, type TillStationChoiceDialog } from "./station-choice-dialog.js";

const stations: Station[] = [
  {
    id: "grill",
    name: "Grill",
    isDefault: true,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "default" as const,
  },
  {
    id: "bar",
    name: "Upstairs bar",
    isDefault: false,
    active: true,
    open: false,
    byHand: null,
    sendsTo: null,
    why: "closed_by_hand" as const,
  },
];

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount(properties: Partial<TillStationChoiceDialog> = {}) {
  return (
    await mountWidget<TillStationChoiceDialog>("till-station-choice-dialog", {
      stations,
      dishName: "Paella",
      ...properties,
    })
  ).el;
}

const root = (el: TillStationChoiceDialog) => el.shadowRoot!;
const select = (el: TillStationChoiceDialog) =>
  root(el).querySelector<WtCombobox>('wt-combobox[name="station"]')!;
const selectLabel = (el: TillStationChoiceDialog) => select(el).label;
const options = (el: TillStationChoiceDialog) =>
  select(el).options.map((option) => [
    option.value,
    option.label,
    option.value === select(el).value,
  ]);
const displayed = (el: TillStationChoiceDialog) =>
  select(el).shadowRoot!.querySelector(".trigger .value")?.textContent?.trim();
async function choose(el: TillStationChoiceDialog, index: number): Promise<void> {
  select(el).shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
  await select(el).updateComplete;
  select(el).shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')[index]!.click();
  await el.updateComplete;
}
const submit = (el: TillStationChoiceDialog) =>
  root(el).querySelector<HTMLButtonElement>("[data-submit]")!;

describe("till-station-choice-dialog", () => {
  it.each([
    ["make-at", 390, "en"],
    ["make-at", 1280, "en"],
    ["move", 390, "en"],
    ["move", 1280, "en"],
    ["make-at", 390, "es"],
  ] as const)(
    "keeps station dialog width and footer positions stable: %s at %ipx in %s",
    async (mode, width, locale) => {
      onTestFinished(async () => {
        setLocale("en");
        await resetPage();
      });
      await pageAt(width, 900);
      setLocale(locale);
      const el = await mount({ mode });
      const dialog = root(el).querySelector("wt-dialog")!;
      await dialog.updateComplete;
      await select(el).updateComplete;
      const native = dialog.shadowRoot!.querySelector("dialog")!;
      const buttons = [...root(el).querySelectorAll("wt-button")];
      await Promise.all(buttons.map((button) => button.updateComplete));
      const drawn = [
        native,
        ...buttons.map((button) => button.shadowRoot!.querySelector("button")!),
      ];
      const before = drawn.map((node) => node.getBoundingClientRect());
      expect(native.open).toBe(true);
      expect(window.innerWidth).toBe(width);
      for (const index of [1, 2]) {
        await choose(el, index);
        await select(el).updateComplete;
        await dialog.updateComplete;
        expect(select(el).value).toBe(index === 1 ? "grill" : "bar");
        drawn.forEach((node, i) => {
          const box = node.getBoundingClientRect();
          expect(box.width).toBeGreaterThan(0);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
          for (const key of ["width", "x", "y"] as const)
            expect(
              Math.abs(box[key] - before[i]![key]),
              `${node.tagName} ${key}`,
            ).toBeLessThanOrEqual(1);
        });
        const body = dialog.shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
        expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
        expect(document.body.scrollWidth).toBeLessThanOrEqual(width);
      }
    },
  );

  it("starts Make at on the line's chosen station and can return to routing rules", async () => {
    const el = await mount({ mode: "make-at", currentStationId: "bar" });
    expect(displayed(el)).toBe("Upstairs bar (closed)");
    const heard: unknown[] = [];
    el.addEventListener("station-chosen", (event) => heard.push((event as CustomEvent).detail));
    await choose(el, 0);
    submit(el).click();
    expect(heard).toEqual([{ stationId: null }]);
  });
  it("uses the shared field primitive for station choice", async () => {
    const el = await mount();
    expect(root(el).querySelector('wt-combobox[name="station"]')).not.toBeNull();
    expect(root(el).querySelector('select[name="station"]')).toBeNull();
  });

  it("offers rules and marks a closed station when choosing where to make a dish", async () => {
    const el = await mount({ mode: "make-at" });
    expect(selectLabel(el)).toBe("Make at");
    expect(options(el)[0]).toEqual([expect.any(String), "Where the rules send it", true]);
    expect(options(el)[0]![0]).not.toBe("");
    expect(options(el).slice(1)).toEqual([
      ["grill", "Grill", false],
      ["bar", "Upstairs bar (closed)", false],
    ]);
    expect(displayed(el)).toBe("Where the rules send it");
    expect(submit(el).textContent?.trim()).toBe("Save");
    expect(submit(el).disabled).toBe(true);
    const chosen: unknown[] = [];
    el.addEventListener("station-chosen", (event) => chosen.push((event as CustomEvent).detail));
    submit(el).click();
    expect(chosen).toEqual([]);
  });

  it("marks the current station and holds Move until a different one is chosen", async () => {
    const el = await mount({ mode: "move", currentStationId: "grill" });
    expect(selectLabel(el)).toBe("Move to");
    expect(options(el)).toEqual([
      ["grill", "Grill (now)", true],
      ["bar", "Upstairs bar (closed)", false],
    ]);
    expect(displayed(el)).toBe("Grill (now)");
    expect(submit(el).disabled).toBe(true);
    await choose(el, 1);
    expect(submit(el).disabled).toBe(false);
    expect(displayed(el)).toBe("Upstairs bar (closed)");
    const chosen: unknown[] = [];
    el.addEventListener("station-chosen", (event) => chosen.push((event as CustomEvent).detail));
    submit(el).click();
    expect(chosen).toEqual([{ stationId: "bar" }]);
    el.busy = true;
    await el.updateComplete;
    expect(submit(el).disabled).toBe(true);
  });

  it("asks for a choice when the previous station is no longer listed", async () => {
    const el = await mount({ mode: "move", currentStationId: "removed" });
    expect(options(el)[0]).toEqual([expect.any(String), "Choose a station", true]);
    expect(options(el)[0]![0]).not.toBe("");
    expect(displayed(el)).toBe("Choose a station");
    expect(submit(el).disabled).toBe(true);
    await choose(el, 1);
    expect(submit(el).disabled).toBe(false);
  });

  it.each([
    ["busy", { currentStationId: "grill", selected: "bar", busy: true }],
    ["no station chosen", { currentStationId: "removed" }],
    ["the current station chosen", { currentStationId: "grill" }],
  ] as const)("refuses a Move submit from the button host with %s", async (_, properties) => {
    const el = await mount({ mode: "move", ...properties });
    const chosen: unknown[] = [];
    el.addEventListener("station-chosen", (event) => chosen.push((event as CustomEvent).detail));

    submit(el).click();

    expect(chosen).toEqual([]);
  });

  it("sends a Move submit from the button host after busy ends", async () => {
    const el = await mount({
      mode: "move",
      currentStationId: "grill",
      selected: "bar",
      busy: true,
    });
    const chosen: unknown[] = [];
    el.addEventListener("station-chosen", (event) => chosen.push((event as CustomEvent).detail));
    el.busy = false;
    await el.updateComplete;

    submit(el).click();

    expect(chosen).toEqual([{ stationId: "bar" }]);
  });

  it("speaks Spanish and emits close on Cancel", async () => {
    setLocale("es");
    const el = await mount({ mode: "move", currentStationId: "grill" });
    expect(selectLabel(el)).toBe("Pasar a");
    expect(options(el)[0]).toEqual(["grill", "Grill (ahora)", true]);
    expect(submit(el).textContent?.trim()).toBe("Pasar");
    let closed = false;
    el.addEventListener("close", () => (closed = true));
    root(el).querySelector<HTMLButtonElement>("[data-cancel]")!.click();
    expect(closed).toBe(true);
  });

  it.each([
    [
      "ticket.already_started",
      "Work on this item has already started, so it stays where it is",
      "Este artículo ya se ha empezado a preparar, así que se queda donde está",
    ],
    ["working_order.not_open", "This order has been discarded", "Este pedido se ha descartado"],
    [
      "working_order.already_collected",
      "This order has already been handed over",
      "Este pedido ya se ha entregado",
    ],
    [
      "tab.line_not_found",
      "This item is no longer on this bill",
      "Este artículo ya no está en esta cuenta",
    ],
    ["ticket.not_sent", "This item has not been sent yet", "Este artículo aún no se ha enviado"],
    [
      "ticket.made_here",
      "This item is made here at the till, so it has no ticket at a station to move",
      "Este artículo se prepara aquí en la caja, así que no tiene comanda en ninguna estación que pasar",
    ],
  ])("shows the move-specific refusal %s at the bottom", async (code, english, spanish) => {
    const el = await mount({ mode: "move", currentStationId: "grill", refusal: code });
    const body = root(el).querySelector("[data-body]")!;
    expect(body.lastElementChild?.textContent?.trim()).toBe(english);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(body.lastElementChild?.textContent?.trim()).toBe(spanish);
  });

  it.each([
    [
      "ticket.already_started",
      "Work has already started on an item in this order, so nothing was moved",
      "Ya se ha empezado a preparar un artículo de este pedido, así que no se ha pasado nada",
    ],
    [
      "tab.line_not_found",
      "An item is no longer on this order, so nothing was moved",
      "Un artículo ya no está en este pedido, así que no se ha pasado nada",
    ],
    [
      "ticket.not_sent",
      "An item in this order has not been sent yet, so nothing was moved",
      "Un artículo de este pedido aún no se ha enviado, así que no se ha pasado nada",
    ],
    [
      "ticket.made_here",
      "An item in this order is made here at the till, so nothing was moved",
      "Un artículo de este pedido se prepara aquí en la caja, así que no se ha pasado nada",
    ],
    ["working_order.not_open", "This order has been discarded", "Este pedido se ha descartado"],
    [
      "working_order.already_collected",
      "This order has already been handed over",
      "Este pedido ya se ha entregado",
    ],
  ])(
    "moving a whole order, shows the refusal %s as the order's",
    async (code, english, spanish) => {
      const el = await mount({ mode: "move", wholeOrder: true, refusal: code });
      const body = root(el).querySelector("[data-body]")!;
      expect(body.lastElementChild?.textContent?.trim()).toBe(english);
      setLocale("es");
      el.requestUpdate();
      await el.updateComplete;
      expect(body.lastElementChild?.textContent?.trim()).toBe(spanish);
    },
  );

  it("uses the shared sentence for another refusal", async () => {
    const el = await mount({ mode: "move", refusal: "station.not_found" });
    expect(root(el).querySelector("[data-body]")?.lastElementChild?.textContent?.trim()).toBe(
      codeMessage("station.not_found"),
    );
  });

  it.each([false, true])(
    "has no sentence of its own for a code naming an inherited property (whole order: %s)",
    (wholeOrder) => {
      expect(moveRefusalKey("constructor", wholeOrder)).toBeUndefined();
    },
  );

  it.each([false, true])(
    "shows the shared sentence for a refusal coded `constructor` (whole order: %s)",
    async (wholeOrder) => {
      const el = await mount({ mode: "move", wholeOrder, refusal: "constructor" });
      expect(root(el).querySelector("[data-body]")?.lastElementChild?.textContent?.trim()).toBe(
        codeMessage("constructor"),
      );
    },
  );
});

it.each([false, true])(
  "explains an extra move refusal in the dialog (whole order: %s)",
  async (wholeOrder) => {
    const el = await mount({
      mode: "move",
      wholeOrder,
      currentStationId: "grill",
      refusal: "ticket.extra_not_movable",
    });
    await choose(el, 1);
    expect(root(el).querySelector("[data-body]")?.lastElementChild?.textContent?.trim()).toBe(
      "Extras cannot be moved separately",
    );
    expect(submit(el).disabled).toBe(false);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(root(el).querySelector("[data-body]")?.lastElementChild?.textContent?.trim()).toBe(
      "Los extras no se pueden pasar por separado",
    );
    setLocale("en");
  },
);

it.each([
  { mode: "make-at", action: "move_station.save", width: 390 },
  { mode: "make-at", action: "move_station.save", width: 1024 },
  { mode: "move", action: "move_station.move", width: 390 },
  { mode: "move", action: "move_station.move", width: 1024 },
] as const)(
  "$mode puts Cancelar at the window's left and its main action at the right on the shared row, at $width px",
  async ({ mode, action, width }) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const el = await mount({ mode });
    sizeActionsAsTheTill(el);
    const row = root(el).querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(() => expectActionsSideBySide(row, [es["action.cancel"], es[action]]), 5_000);
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-cancel]"));
  },
);
