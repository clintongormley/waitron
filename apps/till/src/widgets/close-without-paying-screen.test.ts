import { formatRecentMinute } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget, panelBackButton } from "./test-helpers.js";
import { clockTime, fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { galicianCorrections } from "../i18n/strings/corrections-gl.js";
import "./close-without-paying-screen.js";
import type { TillCloseWithoutPaying } from "./close-without-paying-screen.js";
import type { CloseDish, CloseWithoutPayingView } from "../api/client.js";

afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});
/** The evening of the fixtures' receipt. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T21:00:00.000Z") });
  setLocale("en");
});

const dish = (name: string, amount: string | null, over: Partial<CloseDish> = {}): CloseDish => ({
  lineId: `line-${name}`,
  name,
  quantity: "1.000",
  amount,
  chargeKept: false,
  ...over,
});

/** Board b1 frame 2: Steak and Beer served, two dishes sent, a flan held, nothing paid. */
const servedView = (over: Partial<CloseWithoutPayingView> = {}): CloseWithoutPayingView => ({
  ending: "unpaid",
  receipt: null,
  served: { total: "24.50", dishes: [dish("Steak", "22.00"), dish("Beer", "2.50")] },
  sent: {
    total: "18.00",
    dishes: [dish("Croquettes", "9.50"), dish("Mixed salad", "8.50")],
    cancelSlip: true,
  },
  held: { total: "6.00", dishes: [dish("Flan", "6.00")], cancelSlip: false },
  payments: [],
  paid: "0.00",
  tips: "0.00",
  unpaid: "24.50",
  correctedReceiptPrints: false,
  needs: [],
  refusal: null,
  shown: "shown-1",
  ...over,
});

const printed = {
  number: "S/412",
  issuedAt: "2026-12-09T20:06:00.000Z",
  printedAt: "2026-12-09T20:46:00.000Z",
};

/** Board b1 frame 3: nothing served, so the bill is cancelled. */
const cancelView = (over: Partial<CloseWithoutPayingView> = {}) =>
  servedView({
    ending: "cancel",
    served: { total: "0.00", dishes: [] },
    unpaid: "0.00",
    ...over,
  });

async function mount(over: Partial<TillCloseWithoutPaying> = {}) {
  const { el } = await mountWidget<TillCloseWithoutPaying>("till-close-without-paying", {
    view: servedView(),
    backLabel: "Bill 1",
    billName: "Bill 1",
    ...over,
  });
  return el;
}

const root = (el: TillCloseWithoutPaying) => el.shadowRoot!;
const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "")
    .replace(/\u2060/g, "")
    .replace(/\s+/g, " ")
    .trim();
/** Each group's heading and, after a bar, its total. */
const headings = (el: TillCloseWithoutPaying) =>
  [...root(el).querySelectorAll("wt-course-heading")].map((heading) => {
    const total = heading.querySelector("[slot=end]");
    return `${text(heading).replace(text(total), "").trim()} | ${text(total)}`;
  });
const rows = (el: TillCloseWithoutPaying, group: string) => [
  ...root(el).querySelectorAll(`[data-group="${group}"] [data-dish]`),
];
/** A row's quantity, name and price, as a person reads them across. */
const rowText = (row: Element | undefined) =>
  [...row!.querySelectorAll(".row-qty, .row-name, .row-price")].map(text).join(" ");
const struck = (row: Element) => row.querySelector("s")?.textContent ?? null;
const price = (row: Element) => text(row.querySelector(".row-price"));
const totals = (el: TillCloseWithoutPaying) =>
  [...root(el).querySelectorAll("[data-totals] > div")].map(text);
const footButtons = (el: TillCloseWithoutPaying) => [
  ...root(el).querySelectorAll<HTMLElement & { disabled: boolean; variant: string }>(
    "wt-foot-button-bar wt-button",
  ),
];
const main = (el: TillCloseWithoutPaying) =>
  root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean; variant: string }>(
    "[data-close-confirm]",
  )!;
const refusalLine = (el: TillCloseWithoutPaying) => text(root(el).querySelector("[data-error]"));
const status = (el: TillCloseWithoutPaying) => text(root(el).querySelector("[data-close-status]"));

describe("till-close-without-paying", () => {
  it("is titled Close without paying, with the bill's name to go back", async () => {
    const el = await mount({ backLabel: "No. 41" });
    const bar = root(el).querySelector<HTMLElement & { heading: string; backLabel: string }>(
      "wt-top-bar",
    )!;
    expect(bar.heading).toBe("Close without paying");
    expect(bar.backLabel).toBe("No. 41");
  });

  it("lists served, sent and held dishes, each group with its total, without a cancel slip note", async () => {
    const el = await mount();

    expect(headings(el)).toEqual([
      "Served · stays on the bill | €24.50",
      "Sent · comes off | −€18.00",
      "Held · comes off | −€6.00",
    ]);
    expect(root(el).textContent).not.toContain("A cancel slip is sent.");
    expect(rows(el, "served").map(rowText)).toEqual(["Steak €22.00", "Beer €2.50"]);
  });

  it("strikes through the prices of the dishes coming off, and only theirs", async () => {
    const el = await mount();

    expect(rows(el, "served").map(struck)).toEqual([null, null]);
    expect(rows(el, "sent").map(struck)).toEqual(["€9.50", "€8.50"]);
    expect(rows(el, "held").map(struck)).toEqual(["€6.00"]);
    expect(text(rows(el, "held")[0]!.querySelector("[data-price-was]"))).toBe("Was");
  });

  it("marks Served alone with a check, and draws each group's name dark beside its grey state", async () => {
    const el = await mount();
    const heading = (group: string) =>
      root(el).querySelector(`[data-group="${group}"] wt-course-heading`)!;
    const color = (node: Element | null) => getComputedStyle(node!).color;

    expect(heading("served").querySelectorAll('wt-icon[name="check"]')).toHaveLength(1);
    expect(heading("sent").querySelector("wt-icon")).toBeNull();
    expect(heading("held").querySelector("wt-icon")).toBeNull();
    const servedName = rows(el, "served")[0]!.querySelector(".row-name");
    for (const group of ["served", "sent", "held"]) {
      expect(color(heading(group).querySelector(".course-name"))).toBe(color(servedName));
      expect(color(heading(group).querySelector(".group-detail"))).not.toBe(color(servedName));
    }
  });

  it("greys the quantity, name and total of what comes off, and nothing that stays", async () => {
    const el = await mount();
    const color = (node: Element | null) => getComputedStyle(node!).color;
    const muted = color(root(el).querySelector('[data-group="sent"] .group-detail'));
    const servedRow = rows(el, "served")[0]!;

    expect(servedRow.querySelector(".row-qty")).toBeNull();
    expect(color(servedRow.querySelector(".row-name"))).not.toBe(muted);
    expect(color(root(el).querySelector('[data-group="served"] .group-total'))).not.toBe(muted);
    for (const row of [...rows(el, "sent"), ...rows(el, "held")]) {
      expect(row.querySelector(".row-qty")).toBeNull();
      expect(color(row.querySelector(".row-name"))).toBe(muted);
    }
    for (const group of ["sent", "held"])
      expect(color(root(el).querySelector(`[data-group="${group}"] .group-total`))).toBe(muted);
  });

  it("keeps a dish's price unstruck when its charge stays, and shows none for a dish never priced", async () => {
    const el = await mount({
      view: servedView({
        sent: {
          total: "0.00",
          dishes: [dish("Set menu dessert", "0.00", { chargeKept: true })],
          cancelSlip: false,
        },
        held: { total: "0.00", dishes: [dish("Flan", null, { lineId: null })], cancelSlip: true },
      }),
    });

    const [kept] = rows(el, "sent");
    expect(struck(kept!)).toBeNull();
    expect(price(kept!)).toBe("€0.00");
    const [unpriced] = rows(el, "held");
    expect(rowText(unpriced)).toBe("Flan");
    expect(root(el).textContent).not.toContain("A cancel slip is sent.");
  });

  it("shows a weighed dish's quantity as the till writes it", async () => {
    const el = await mount({
      view: servedView({
        served: {
          total: "7.00",
          dishes: [dish("Octopus", "7.00", { quantity: "0.350", unitName: { en: "kg" } })],
        },
      }),
    });
    expect(text(rows(el, "served")[0]!.querySelector(".row-name"))).toBe("Octopus 0.35 kg");
  });

  it("leaves out a group with no dishes", async () => {
    const el = await mount({ view: cancelView() });
    expect(headings(el)).toEqual(["Sent · comes off | −€18.00", "Held · comes off | −€6.00"]);
  });

  it("with nothing paid shows Unpaid alone and records that figure, with no line above the button", async () => {
    const el = await mount();

    expect(status(el)).toBe("");
    expect(totals(el)).toEqual(["Unpaid €24.50"]);
    expect(text(main(el))).toBe("Record €24.50 unpaid");
    expect(main(el).variant).toBe("primary");
    expect(main(el).disabled).toBe(false);
    expect(footButtons(el)).toHaveLength(1);
    expect(text(root(el).querySelector("wt-foot-button-bar [slot=message]"))).toBe("");
  });

  it("with a printed receipt and money taken shows the receipt, served, paid and unpaid, and says a corrected receipt prints", async () => {
    const printedAt = "2026-12-09T20:46:00.000Z";
    const el = await mount({
      view: servedView({
        receipt: { number: "S/412", issuedAt: "2026-12-09T20:06:00.000Z", printedAt },
        held: { total: "0.00", dishes: [], cancelSlip: false },
        payments: [{ method: "card", amount: "20.00" }],
        paid: "20.00",
        unpaid: "4.50",
        correctedReceiptPrints: true,
      }),
    });

    expect(status(el)).toBe(`Receipt S/412 · printed at ${clockTime(Date.parse(printedAt))}`);
    expect(totals(el)).toEqual(["Served €24.50", "Paid −€20.00", "Unpaid €4.50"]);
    expect(text(main(el))).toBe("Record €4.50 unpaid");
    expect(text(root(el).querySelector("[data-corrected-receipt]"))).toBe(
      "A corrected receipt prints.",
    );
    expect(root(el).querySelector("[data-error]")).toBeNull();
  });

  it("says issued, not printed, for a receipt the box issued without printing it", async () => {
    const time = clockTime(Date.parse(printed.issuedAt));
    const view = servedView({ receipt: { ...printed, printedAt: null } });

    expect(status(await mount({ view }))).toBe(`Receipt S/412 · issued at ${time}`);
    setLocale("es");
    expect(status(await mount({ view }))).toBe(`Ticket S/412 · emitido a las ${time}`);
  });

  it("gives the day of an earlier day's receipt, in every language", async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 9));
    const issuedAt = new Date(2026, 11, 9, 20, 46).toISOString();
    const receipt = { ...printed, issuedAt, printedAt: issuedAt };
    const lines = async () => [
      status(await mount({ view: servedView({ receipt }) })),
      status(await mount({ view: servedView({ receipt: { ...receipt, printedAt: null } }) })),
    ];
    const english = [
      "Receipt S/412 · printed: Yesterday 20:46",
      "Receipt S/412 · issued: Yesterday 20:46",
    ];
    expect(await lines()).toEqual(english);
    for (const language of ["es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]) {
      setLocale(language);
      const when = formatRecentMinute(issuedAt, language);
      const said = ["receipt_on", "receipt_issued_on"] as const;
      const own = said.map((key) =>
        fill(t(`close_without_paying.${key}`), { number: "S/412", when }),
      );
      expect(await lines()).toEqual(own);
      expect(own).not.toContain(fill(english[0]!.replace("Yesterday 20:46", "{when}"), { when }));
    }
  });

  it("names the payment method only when every payment shares it", async () => {
    const paidBy = async (payments: CloseWithoutPayingView["payments"]) =>
      status(await mount({ view: servedView({ payments, paid: "30.00", unpaid: "0.00" }) }));

    expect(await paidBy([{ method: "card", amount: "30.00" }])).toBe("Paid €30.00 by card");
    expect(
      await paidBy([
        { method: "cash", amount: "10.00" },
        { method: "cash", amount: "20.00" },
      ]),
    ).toBe("Paid €30.00 by cash");
    expect(
      await paidBy([
        { method: "card", amount: "10.00" },
        { method: "cash", amount: "20.00" },
      ]),
    ).toBe("Paid €30.00");
    expect(await paidBy([{ method: "outside_waitron", amount: "30.00" }])).toBe("Paid €30.00");
  });

  it("cancels a bill nothing was served on, live with no totals or red line when nothing was paid", async () => {
    const el = await mount({ view: cancelView() });

    expect(root(el).querySelector("[data-totals]")).toBeNull();
    expect(text(main(el))).toBe("Cancel Bill 1");
    expect(main(el).variant).toBe("danger");
    expect(root(el).querySelector("[data-error]")).toBeNull();
    expect(footButtons(el).map(text)).toEqual(["Cancel Bill 1"]);
    expect(main(el).disabled).toBe(false);
  });

  it("cancels and refunds what was paid on a printed bill nothing was served on, live with no red line", async () => {
    const el = await mount({
      view: cancelView({
        receipt: printed,
        payments: [{ method: "card", amount: "20.00" }],
        paid: "20.00",
        unpaid: "-20.00",
      }),
    });

    expect(status(el)).toBe(
      `Receipt S/412 · printed at ${clockTime(Date.parse(printed.printedAt))}`,
    );
    expect(totals(el)).toEqual(["Paid €20.00", "Refund €20.00"]);
    expect(text(main(el))).toBe("Cancel and refund €20.00");
    expect(main(el).variant).toBe("danger");
    expect(main(el).disabled).toBe(false);
    expect(root(el).querySelector("[data-error]")).toBeNull();
    expect(footButtons(el).map(text)).toEqual(["Cancel and refund €20.00"]);
  });

  it("puts the corrected receipt's note above the red line, which stays 12 px above the buttons", async () => {
    const el = await mount({ changed: true, view: servedView({ correctedReceiptPrints: true }) });
    const line = root(el).querySelector("wt-foot-button-bar [data-error]")!;
    const bottom = line.getBoundingClientRect().bottom;

    expect(text(line)).toBe(t("close_without_paying.changed"));
    for (const button of root(el).querySelectorAll("wt-foot-button-bar wt-button"))
      expect(button.getBoundingClientRect().top - bottom).toBeCloseTo(12, 0);
    expect(
      root(el).querySelector("[data-corrected-receipt]")!.getBoundingClientRect().bottom,
    ).toBeLessThan(line.getBoundingClientRect().top);
  });

  it("refunds the tips too, shown on their own line between Paid and Refund", async () => {
    const el = await mount({
      view: cancelView({
        receipt: printed,
        payments: [{ method: "card", amount: "20.00" }],
        paid: "20.00",
        tips: "2.00",
        unpaid: "-20.00",
      }),
    });

    expect(totals(el)).toEqual(["Paid €20.00", "Tip €2.00", "Refund €22.00"]);
    expect(text(main(el))).toBe("Cancel and refund €22.00");
    expect(main(el).disabled).toBe(false);
  });

  it("shows the tip above the refund when a printed bill holds only a tip", async () => {
    const el = await mount({ view: cancelView({ receipt: printed, tips: "2.00" }) });

    expect(totals(el)).toEqual(["Tip €2.00", "Refund €2.00"]);
    expect(text(main(el))).toBe("Cancel and refund €2.00");
    expect(main(el).disabled).toBe(false);
  });

  it.each([
    ["payments", { payments: [{ method: "card", amount: "20.00" }], paid: "20.00" }, "€20.00"],
    ["only a tip", { tips: "2.00" }, "€2.00"],
  ])(
    "cancels and refunds a bill with no receipt holding %s, live with no red line",
    async (_, held, refund) => {
      const el = await mount({ view: cancelView({ ...held, unpaid: "-20.00" }) });
      const heard: string[] = [];
      el.addEventListener("confirm", () => heard.push("confirm"));

      expect(root(el).querySelector("[data-error]")).toBeNull();
      expect(footButtons(el).map(text)).toEqual([`Cancel and refund ${refund}`]);
      expect(main(el).disabled).toBe(false);
      main(el).click();
      expect(heard).toEqual(["confirm"]);
    },
  );

  it("shows the box's refusal in red with Back, and the main button unavailable", async () => {
    const el = await mount({
      view: servedView({
        held: { total: "22.00", dishes: [dish("Grilled octopus", "22.00")], cancelSlip: false },
        served: { total: "22.00", dishes: [dish("Steak", "22.00")] },
        payments: [{ method: "card", amount: "30.00" }],
        paid: "30.00",
        unpaid: "-8.00",
        refusal: { code: "bill.served_dishes_paid" },
      }),
    });
    const heard: string[] = [];
    el.addEventListener("confirm", () => heard.push("confirm"));

    expect(refusalLine(el)).toBe("The payments already cover the served dishes.");
    expect(totals(el)).toEqual(["Served €22.00", "Paid −€30.00", "Unpaid €0.00"]);
    expect(footButtons(el).map(text)).toEqual(["Back", "Record unpaid"]);
    expect(main(el).disabled).toBe(true);
    main(el).click();
    expect(heard).toEqual([]);
  });

  it("shows a request's refusal in red with Back, the main button still live", async () => {
    const el = await mount({ refusal: "server.internal" });
    const heard: string[] = [];
    el.addEventListener("confirm", () => heard.push("confirm"));

    expect(refusalLine(el)).toBe("Request unsuccessful, please try again.");
    expect(footButtons(el).map(text)).toEqual(["Back", "Record €24.50 unpaid"]);
    expect(main(el).disabled).toBe(false);
    main(el).click();
    expect(heard).toEqual(["confirm"]);
  });

  it("after a failed first read shows the refusal with Back alone", async () => {
    const el = await mount({ view: null, refusal: "server.internal" });

    expect(refusalLine(el)).toBe("Request unsuccessful, please try again.");
    expect(footButtons(el).map(text)).toEqual(["Back"]);
    expect(root(el).querySelector("[data-close-confirm]")).toBeNull();
  });

  it("words each refusal by what failed", async () => {
    const said = async (refusal: string) => refusalLine(await mount({ refusal }));

    expect(await said("bill.payments_received")).toBe("This bill holds payments.");
    expect(await said("bill.receipt_not_reducible")).toBe(
      "The receipt cannot be corrected to take these dishes off.",
    );
    expect(await said("bill.changed")).toBe("Someone else changed this bill.");
    expect(await said("working_order.out_of_date")).toBe(codeMessage("working_order.out_of_date"));
  });

  it("after someone else's change says so, with Back, and keeps the button live with the fresh figure", async () => {
    const el = await mount({ view: servedView({ unpaid: "22.00" }), changed: true });

    expect(refusalLine(el)).toBe("Someone else changed this bill.");
    expect(footButtons(el).map(text)).toEqual(["Back", "Record €22.00 unpaid"]);
    expect(main(el).disabled).toBe(false);
  });

  it("after someone else's change still says a corrected receipt prints when the fresh figures print one", async () => {
    const el = await mount({
      view: servedView({ receipt: printed, unpaid: "22.00", correctedReceiptPrints: true }),
      changed: true,
    });

    expect(refusalLine(el)).toBe("Someone else changed this bill.");
    expect(text(root(el).querySelector("[data-corrected-receipt]"))).toBe(
      "A corrected receipt prints.",
    );
  });

  describe("after someone else's change, tints what changed (board b3 frame 8)", () => {
    const tinted = (el: TillCloseWithoutPaying) =>
      [...root(el).querySelectorAll("[data-changed]")].map((node) =>
        node.matches("[data-dish]") ? rowText(node) : text(node),
      );
    /** The Beer moved from Served to Sent, so less is unpaid. */
    const moved = servedView({
      served: { total: "22.00", dishes: [dish("Steak", "22.00")] },
      sent: {
        total: "20.50",
        dishes: [dish("Beer", "2.50"), dish("Croquettes", "9.50"), dish("Mixed salad", "8.50")],
        cancelSlip: true,
      },
      unpaid: "22.00",
    });

    it("tints the moved row and the new Unpaid line, and no row that stayed", async () => {
      const el = await mount({ view: moved, replaced: servedView(), changed: true });

      expect(tinted(el)).toEqual(["Beer Was €2.50", "Unpaid €22.00"]);
      const background = (node: Element) => getComputedStyle(node).backgroundColor;
      const [beer, croquettes] = rows(el, "sent");
      expect(background(beer!)).not.toBe(background(croquettes!));
      expect(background(root(el).querySelector(".bottom-line")!)).toBe(background(beer!));
    });

    it("tints a row whose quantity changed in the same group, and a second identical row", async () => {
      const beer = dish("Beer", "2.50", { lineId: null });
      const before = servedView({
        sent: {
          total: "21.50",
          dishes: [dish("Croquettes", "19.00", { quantity: "2.000" }), beer],
          cancelSlip: true,
        },
      });
      const now = servedView({
        sent: {
          total: "14.50",
          dishes: [dish("Croquettes", "9.50"), beer, beer],
          cancelSlip: true,
        },
      });
      const el = await mount({ view: now, replaced: before });

      expect(tinted(el)).toEqual(["Croquettes Was €9.50", "Beer Was €2.50"]);
    });

    it("tints the bottom line when the same figure becomes a refund", async () => {
      const refund = cancelView({
        receipt: printed,
        paid: "24.50",
        payments: [{ method: "cash", amount: "24.50" }],
      });
      const el = await mount({ view: refund, replaced: servedView({ served: refund.served }) });

      expect(tinted(el)).toEqual(["Refund €24.50"]);
    });

    it("tints nothing without the view it replaced", async () => {
      const el = await mount({ view: moved, changed: true });

      expect(tinted(el)).toEqual([]);
    });
  });

  it("asks to confirm from the main button and to go back from Back or the top bar", async () => {
    const el = await mount({ changed: true });
    const heard: string[] = [];
    for (const type of ["confirm", "back"]) el.addEventListener(type, () => heard.push(type));

    main(el).click();
    footButtons(el)[0]!.click();
    panelBackButton(root(el).querySelector("wt-top-bar")!).click();
    await el.updateComplete;

    expect(heard).toEqual(["confirm", "back", "back"]);
  });

  it("while sending shows the main button working and asks nothing more", async () => {
    const el = await mount({ busy: true });
    const heard: string[] = [];
    el.addEventListener("confirm", () => heard.push("confirm"));

    main(el).click();

    expect(main(el).loading).toBe(true);
    expect(heard).toEqual([]);
  });

  it("speaks Spanish", async () => {
    setLocale("es");
    const el = await mount({ view: cancelView(), backLabel: "Cuenta 1", billName: "Cuenta 1" });
    const bar = root(el).querySelector<HTMLElement & { heading: string }>("wt-top-bar")!;

    expect(bar.heading).toBe("Cerrar sin cobrar");
    expect(text(main(el))).toBe("Cancelar Cuenta 1");
  });

  it("speaks Galician", async () => {
    setLocale("gl-ES");
    const el = await mount({ backLabel: "Conta 1" });
    expect(root(el).querySelector<HTMLElement & { heading: string }>("wt-top-bar")!.heading).toBe(
      galicianCorrections["close_without_paying.title"],
    );
    expect(text(main(el))).toBe("Rexistra 24,50 € sen pagar");
    expect(headings(el)[1]).toContain(galicianCorrections["close_without_paying.comes_off"]);
  });
});
