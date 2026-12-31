import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  balanceOf,
  emit,
  flush,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { billOptions, billRow, openPage } from "../test/find-bill-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const noDraft = { draftId: null, draftRevision: null, editorId: null, editorName: null };
const owing = { workingOrderId: "wo-9", total: "30.00" };
const left = (over: object = {}) => ({
  ...billRow({
    ...owing,
    partyId: "party-9",
    orderStatus: "placed",
    collectionStatus: "left_without_paying",
    invoiceNumber: "S/101",
    saleId: "s-101",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "30.00",
  }),
  billNumber: 1,
  edit: { ...noDraft, billId: "wo-9", editorVersion: 3 },
  close: null,
  partyClosed: true as const,
  ...over,
});
const balance = balanceOf({ ...owing, status: "placed", outstanding: "30.00" });
const capabilities = [...till.capabilities, "take-orders"];
const none = { total: "0.00", dishes: [] };
const view = {
  ending: "cancel",
  receipt: { number: "S/101", issuedAt: "2027-01-12T20:00:00.000Z", printedAt: null },
  served: none,
  sent: { ...none, total: "30.00", cancelSlip: false },
  held: { ...none, cancelSlip: false },
  payments: [],
  ...{ paid: "0.00", tips: "0.00", unpaid: "0.00", correctedReceiptPrints: false },
  needs: [],
  refusal: null,
  shown: "shown-1",
};
const root = (el: TillApp) => el.shadowRoot!;
const collection = (el: TillApp) =>
  root(el).querySelector("till-find-bill-dialog")?.shadowRoot ?? null;
const screen = (el: TillApp) => root(el).querySelector("till-close-without-paying");

async function openLeft(row: ReturnType<typeof left>, over: Record<string, unknown> = {}) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
    getFindBill: vi.fn().mockResolvedValue(row),
    getBillBalance: vi.fn().mockResolvedValue(balance),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listTransactions: vi.fn().mockResolvedValue(openPage([row])),
    readCloseWithoutPaying: vi.fn().mockResolvedValue(view),
    closeWithoutPaying: vi.fn().mockResolvedValue({ state: "closed", departures: [] }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(root(el).querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await vi.waitFor(() => expect(collection(el)?.querySelector("[data-pay]")).toBeTruthy());
  return { el, api };
}
const tile = (el: TillApp) => collection(el)!.querySelector<HTMLElement>("[data-cancel-bill]");
const inScreen = (el: TillApp, selector: string) =>
  screen(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!;
async function openScreen(el: TillApp) {
  tile(el)!.click();
  await vi.waitFor(() => expect(screen(el)?.view).toBeTruthy());
  await screen(el)!.updateComplete;
  return screen(el)!.shadowRoot!.querySelector<HTMLElement>("wt-button.main")!;
}

describe("Find a bill's cancel of a bill the box left unpaid", () => {
  it.each([
    ["table bill", {}, { expectedPartyRevision: 7 }],
    ["Counter order", { partyId: null, partyClosed: undefined }, { expectedRevision: 4 }],
  ])(
    "cancels a %s with what the box sent, and lists the bills again",
    async (_, over, revision) => {
      const { el, api } = await openLeft(left({ ...over, cancellable: revision }));
      expect(tile(el)).toMatchObject({ label: "Cancel bill" });
      expect(tile(el)!.querySelector("wt-icon")!.name).toBe("menu-logout");
      expect(collection(el)!.querySelector("[data-reopen-bill]")).toBeNull();
      const main = await openScreen(el);
      expect(inScreen(el, "wt-top-bar")).toMatchObject({ heading: "Cancel bill" });
      expect(main.textContent!.trim()).toBe("Cancel S/101");
      const reads = vi.mocked(api.listTransactions).mock.calls.length;
      main.click();
      await vi.waitFor(() => expect(screen(el)).toBeNull());
      const body = {
        submissionId: expect.any(String),
        ending: "cancel",
        shown: "shown-1",
        ...revision,
        expectedEdits: [{ billId: "wo-9", draftId: null, draftRevision: null, editorVersion: 3 }],
      };
      const sent = vi.mocked(api.closeWithoutPaying).mock.calls;
      expect(sent).toEqual([["wo-9", body, expect.anything()]]);
      await vi.waitFor(() =>
        expect(vi.mocked(api.listTransactions).mock.calls.length).toBeGreaterThan(reads),
      );
    },
  );

  it.each([
    ["es", "Cancelar cuenta"],
    ["ca-ES", "Cancel·la el compte"],
    ["ca-ES-valencia", "Cancel·la el compte"],
    ["gl-ES", "Cancela a conta"],
    ["eu-ES", "Baliogabetu kontua"],
  ])("is named Cancel bill in %s", (language, name) => {
    expect(t("close_without_paying.cancel_bill", language)).toBe(name);
  });

  it("asks somebody with the right to sign in there when the person has none", async () => {
    const { el, api } = await openLeft(left({ cancellable: { expectedPartyRevision: 7 } }), {
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...view, needs: ["sale.void"] }),
      listApprovers: vi.fn().mockResolvedValue([{ id: "p9", displayName: "Marta" }]),
    });
    (await openScreen(el)).click();
    await vi.waitFor(() => expect(root(el).querySelector("[data-close-approval]")).toBeTruthy());
    expect(api.closeWithoutPaying).not.toHaveBeenCalled();
  });

  it("says so when the corrected receipt could not be printed", async () => {
    const receiptPrint = { status: "not_queued", thisDevice: false };
    const { el } = await openLeft(left({ cancellable: { expectedPartyRevision: 7 } }), {
      closeWithoutPaying: vi
        .fn()
        .mockResolvedValue({ state: "open", departures: [], receiptPrint }),
    });
    (await openScreen(el)).click();
    await vi.waitFor(() => expect(screen(el)).toBeNull());
    const errorKey = { unprintedReceipt: expect.any(String), orderGone: false };
    expect(el).toMatchObject({ errorKey });
  });

  it("closes, saying so, when somebody else changed the bill", async () => {
    const changed = Object.assign(new Error(), { code: "party.out_of_date", status: 409 });
    const { el, api } = await openLeft(left({ cancellable: { expectedPartyRevision: 7 } }), {
      closeWithoutPaying: vi.fn().mockRejectedValue(changed),
    });
    const main = await openScreen(el);
    const reads = vi.mocked(api.listTransactions).mock.calls.length;
    main.click();
    await vi.waitFor(() => expect(screen(el)).toBeNull());
    await vi.waitFor(() => expect(el).toMatchObject({ errorKey: "close_without_paying.changed" }));
    expect(root(el).querySelector("till-find-bill-screen")).toBeTruthy();
    expect(vi.mocked(api.listTransactions).mock.calls.length).toBeGreaterThan(reads);
  });

  it.each([
    [1024, 768, 604],
    [390, 844, 0],
  ])("sits with its approval where Pay does on a %i by %i till", async (width, height, inset) => {
    const before = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(width, height);
    const { el } = await openLeft(left({ cancellable: { expectedPartyRevision: 7 } }), {
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...view, needs: ["sale.void"] }),
      listApprovers: vi.fn().mockResolvedValue([{ id: "p9", displayName: "Marta" }]),
    });
    (await openScreen(el)).click();
    const approval = "till-supervisor-override-dialog[data-close-approval]";
    await vi.waitFor(() => expect(root(el).querySelector(approval)).toBeTruthy());
    expect(screen(el)!.panelInset).toBe(inset);
    expect(root(el).querySelector(approval)).toMatchObject({ panelInset: inset });
  });

  const refusal = { code: "bill.payments_received" };
  it.each([
    ["the arrow", null, (el: TillApp) => emit(inScreen(el, "wt-top-bar"), "wt-back")],
    ["Escape", null, () => userEvent.keyboard("{Escape}")],
    ["Back", refusal, (el: TillApp) => inScreen(el, "[data-close-back]").click()],
  ])("goes back by %s to the bill's window, read again", async (_, refused, back) => {
    const { el, api } = await openLeft(left({ cancellable: { expectedPartyRevision: 7 } }), {
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...view, refusal: refused }),
    });
    await openScreen(el);
    await vi.waitFor(() => expect(collection(el)).toBeNull());
    await back(el);
    await vi.waitFor(() => expect(tile(el)).toBeTruthy());
    expect(screen(el)).toBeNull();
    expect(api.getFindBill).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(collection(el)!.activeElement).toBeTruthy());
  });

  it("goes back to the list, read again, when the box never answered the cancel", async () => {
    const { el, api } = await openLeft(left({ cancellable: { expectedPartyRevision: 7 } }), {
      closeWithoutPaying: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    (await openScreen(el)).click();
    await vi.waitFor(() => expect(inScreen(el, "[data-close-back]")).toBeTruthy(), 5000);
    const reads = vi.mocked(api.listTransactions).mock.calls.length;
    inScreen(el, "[data-close-back]").click();
    await vi.waitFor(() =>
      expect(vi.mocked(api.listTransactions).mock.calls.length).toBeGreaterThan(reads),
    );
    expect(screen(el)).toBeNull();
    expect(api.getFindBill).toHaveBeenCalledTimes(1);
  });

  it("is not offered on a bill the box does not let staff cancel", async () => {
    const { el } = await openLeft(left());
    expect(tile(el)).toBeNull();
    expect(collection(el)!.querySelector("[data-reopen-bill]")).toBeTruthy();
  });
});
