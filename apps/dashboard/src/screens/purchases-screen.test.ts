import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { codeMessage } from "../i18n/codes.js";
import { regimeName } from "../i18n/domain.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { PurchaseInvoice } from "../api/reporting-api.js";
import type { PurchaseList } from "../widgets/purchase-list.js";
import type { PurchaseForm } from "../widgets/purchase-form.js";
import { PurchasesScreen } from "./purchases-screen.js";

const invoices: PurchaseInvoice[] = [
  {
    id: "pi-1",
    supplierTaxId: "B12345678",
    supplierName: "Westfield Distribution Ltd",
    supplierInvoiceNumber: "F-2026/001",
    issuedOn: "2026-08-10",
    receivedOn: "2026-08-12",
    total: "121.00",
    regime: "general",
    deductibleProportion: "100.00",
    note: null,
    lines: [{ rate: "21.00", base: "100.00", tax: "21.00", kind: "ordinary" }],
  },
];

function createDetail(overrides: Record<string, unknown> = {}) {
  return {
    header: {
      supplierTaxId: "B1",
      supplierName: "New Supplier",
      supplierInvoiceNumber: "N-1",
      issuedOn: "2026-08-01",
      receivedOn: "2026-08-02",
      total: "12.10",
      regime: "general" as const,
      deductibleProportion: "100.00",
      note: null,
    },
    lines: [{ rate: "21.00", base: "10.00", tax: "2.10", kind: "ordinary" as const }],
    ...overrides,
  };
}

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listPurchaseInvoices: vi.fn().mockResolvedValue(invoices),
    createPurchaseInvoice: vi.fn().mockResolvedValue({ ...invoices[0], id: "pi-new" }),
    updatePurchaseInvoice: vi.fn().mockResolvedValue(undefined),
    deletePurchaseInvoice: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: PurchasesScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const list = (el: PurchasesScreen): PurchaseList | null =>
  el.shadowRoot!.querySelector("dashboard-purchase-list");
it.each(["gl-ES", "eu-ES"] as const)(
  "shows the purchase tax regime in %s on a phone",
  async (locale) => {
    await page.viewport(390, 844);
    setLocale(locale);
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    const regimes = () =>
      list(el)
        ?.shadowRoot?.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector("[data-test=regime]")
        ?.textContent?.trim();
    await expect.poll(regimes).toBe(regimeName("general", locale));
    expect(regimes()).not.toBe(regimeName("general", "en-GB"));
  },
);

it("returns lost list focus to Add purchase and respects focus moved elsewhere", async () => {
  const { el, host } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
    api: stubApi(),
  });
  await expect
    .poll(() => list(el)?.shadowRoot?.querySelector("[data-test=edit-pi-1]"))
    .toBeTruthy();
  const button = list(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-pi-1]")!;
  button.focus();
  expect(list(el)!.shadowRoot!.activeElement).toBe(button);

  host.style.inlineSize = "390px";
  await expect.poll(() => list(el)?.shadowRoot?.querySelector("wt-data-table")).toBeTruthy();
  expect(el.shadowRoot!.activeElement?.getAttribute("data-test")).toBe("add-purchase");

  const listRoot = list(el)!.shadowRoot!;
  const table = listRoot.querySelector("wt-data-table")!;
  table.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!.focus();
  expect(listRoot.activeElement).toBe(table);
  const elsewhere = document.createElement("button");
  host.append(elsewhere);
  let focusBeforeHandoff: Element | null = null;
  const moveFocus = {
    hostUpdated: () => {
      el.removeController(moveFocus);
      focusBeforeHandoff = listRoot.activeElement;
      elsewhere.focus();
    },
  };
  el.addController(moveFocus);
  host.style.inlineSize = "1280px";
  await expect.poll(() => listRoot.querySelector("wt-card")).toBeTruthy();
  expect(focusBeforeHandoff).toBe(table);
  expect(document.activeElement).toBe(elsewhere);
});

const form = (el: PurchasesScreen): PurchaseForm =>
  el.shadowRoot!.querySelector("dashboard-purchase-form")!;

const readPanel = (el: PurchasesScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=load-error]");
const readMessage = (el: PurchasesScreen) =>
  readPanel(el)?.querySelector("[role=alert]")?.textContent?.trim();
const retryRead = (el: PurchasesScreen) =>
  readPanel(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;

/** The form's one message about a failed submission, or "" when it shows none. */
async function bottomOf(form: PurchaseForm): Promise<string> {
  await form.updateComplete;
  const actions = form.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

function emitFromChild(child: Element, type: string, detail: unknown): void {
  child.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

const deleteDialog = (el: PurchasesScreen) => el.shadowRoot!.querySelector("wt-delete-dialog")!;
const inDelete = (el: PurchasesScreen, selector: string) =>
  deleteDialog(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
const deleteError = (el: PurchasesScreen) =>
  deleteDialog(el).shadowRoot!.querySelector("wt-form-actions")!.error;

async function askToDelete(el: PurchasesScreen): Promise<void> {
  emitFromChild(list(el)!, "delete-purchase", { id: "pi-1" });
  await el.updateComplete;
  await deleteDialog(el).updateComplete;
  expect(deleteDialog(el).open).toBe(true);
}

async function fillForm(el: PurchasesScreen): Promise<void> {
  const add = form(el);
  const { header, lines } = createDetail();
  const values: Record<string, string> = {
    "supplier-tax-id": header.supplierTaxId,
    "supplier-name": header.supplierName,
    "supplier-invoice-number": header.supplierInvoiceNumber,
    "issued-on": header.issuedOn,
    "received-on": header.receivedOn,
    total: header.total,
    "line-rate-0": lines[0]!.rate,
    "line-base-0": lines[0]!.base,
    "line-tax-0": lines[0]!.tax,
  };
  for (const [test, value] of Object.entries(values))
    add
      .shadowRoot!.querySelector(`[data-test=${test}]`)!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await add.updateComplete;
}

async function pressSave(el: PurchasesScreen): Promise<void> {
  const save = form(el).shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!;
  await form(el).updateComplete;
  await userEvent.click(save);
}

async function createThroughForm(el: PurchasesScreen): Promise<void> {
  if (!form(el).open) {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
  }
  await fillForm(el);
  await pressSave(el);
}

async function updateThroughForm(el: PurchasesScreen, note: string): Promise<void> {
  if (!form(el).open) {
    emitFromChild(list(el)!, "edit-purchase", { id: "pi-1" });
    await el.updateComplete;
  }
  await fillForm(el);
  form(el)
    .shadowRoot!.querySelector("[data-test=note]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: note } }));
  await pressSave(el);
}

afterEach(cleanupWidgets);

describe("purchase addresses", () => {
  const address = "/purchases/purchase/pi-1";

  it("keeps a copied invoice closed without Manage purchases even with a loaded list", async () => {
    history.replaceState(null, "", address);
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
      canManage: false,
    });
    await expect.poll(() => list(el)?.invoices).toEqual(invoices);
    expect(form(el).open).toBe(false);
  });

  it("opens a copied purchase over the list and closes to Purchases in place", async () => {
    history.replaceState(null, "", address);
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await expect.poll(() => form(el).invoice?.supplierInvoiceNumber).toBe("F-2026/001");
    expect(list(el)?.invoices).toEqual(invoices);
    const dialog = form(el).shadowRoot!.querySelector("wt-dialog")!;
    await expect.poll(() => dialog.shadowRoot!.querySelector("dialog")?.open).toBe(true);
    const back = vi.spyOn(history, "back");
    onTestFinished(() => back.mockRestore());
    const cancel = form(el).shadowRoot!.querySelector("[data-test=cancel]");
    expect(cancel).toBeTruthy();
    await userEvent.click(cancel!);
    await expect.poll(() => location.pathname).toBe("/purchases");
    expect(back).not.toHaveBeenCalled();
    expect(form(el).open).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));

    emitFromChild(list(el)!, "edit-purchase", { id: "pi-1" });
    await expect.poll(() => location.pathname).toBe(address);
    expect(form(el).open).toBe(true);
  });

  it("pushes one step for wide Edit and returns focus on Back", async () => {
    history.replaceState(null, "", "/purchases");
    const { el, host } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    host.style.inlineSize = "1280px";
    const edit = () => list(el)?.shadowRoot?.querySelector<HTMLElement>("[data-test=edit-pi-1]");
    await expect.poll(edit).toBeTruthy();
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await userEvent.click(edit()!);
    expect(location.pathname).toBe(address);
    expect(push).toHaveBeenCalledTimes(1);
    expect(form(el).open).toBe(true);
    history.back();
    await expect.poll(() => form(el).open).toBe(false);
    await expect.poll(() => list(el)?.shadowRoot?.activeElement).toBe(edit());
    expect(location.pathname).toBe("/purchases");
  });

  it("clears a missing purchase after a successful list read", async () => {
    history.replaceState(null, "", "/purchases/purchase/missing");
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await expect.poll(() => location.pathname).toBe("/purchases");
    expect(list(el)?.invoices).toEqual(invoices);
    expect(form(el).open).toBe(false);
    const notice =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>("wt-banner[role=alert]");
    expect(notice?.message).toBe(codeMessage("purchase.not_found"));
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
  });

  it("explains a refused purchase read without offering a retry", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi({
        listPurchaseInvoices: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
      }),
      canManage: false,
    });
    await expect.poll(() => readMessage(el)).toBeTruthy();
    expect.soft(readMessage(el)).toBe("You don’t have permission to see purchase invoices.");
    expect(retryRead(el)).toBeNull();
  });

  it("keeps a copied address through a refused list read and opens it after retry", async () => {
    history.replaceState(null, "", address);
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi({
        listPurchaseInvoices: vi
          .fn()
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockResolvedValueOnce(invoices),
      }),
    });
    await expect.poll(() => readMessage(el)).toBe(t("purchase.load_error"));
    expect(location.pathname).toBe(address);
    expect(form(el).open).toBe(false);
    await userEvent.click(retryRead(el));
    await expect.poll(() => form(el).invoice?.id).toBe("pi-1");
    expect(location.pathname).toBe(address);
  });

  it("waits for retry instead of opening a stale invoice from a failed refresh", async () => {
    history.replaceState(null, "", "/purchases");
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listPurchaseInvoices: vi
          .fn()
          .mockResolvedValueOnce(invoices)
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockResolvedValueOnce(invoices),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await expect.poll(() => list(el)?.invoices).toEqual(invoices);
    liveData.invalidate([{ type: "purchase_invoices", id: "pi-1" }]);
    await expect.poll(() => readMessage(el)).toBe(t("purchase.load_error"));

    history.pushState(null, "", address);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await el.updateComplete;
    expect(form(el).open).toBe(false);
    expect(list(el)?.invoices).toEqual(invoices);
    expect(location.pathname).toBe(address);
    await userEvent.click(retryRead(el));
    await expect.poll(() => form(el).invoice?.id).toBe("pi-1");
  });
});

describe("purchases-screen", () => {
  it("loads and lists the invoices on connect", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(list(el)!.invoices).toEqual(invoices);
  });

  it("shows an empty purchase list only after the first answer", async () => {
    let answer!: (value: PurchaseInvoice[]) => void;
    const pending = new Promise<PurchaseInvoice[]>((resolve) => (answer = resolve));
    const api = stubApi({ listPurchaseInvoices: vi.fn().mockReturnValue(pending) });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(list(el)).toBeNull();
    expect(root.querySelector("[data-test=no-invoices]")).toBeNull();
    expect(root.querySelector("[data-test=add-purchase]")).not.toBeNull();
    await vi.waitFor(() => expect(root.querySelector("wt-placeholder")).not.toBeNull());
    answer([]);
    await flush(el);
    expect(root.querySelector("[data-test=no-invoices] .empty-read-message")?.textContent).toBe(
      t("purchase.empty"),
    );
    expect(root.querySelector("wt-placeholder")).toBeNull();
  });

  it("shows the failed-load panel when the load fails, and Try again loads the list", async () => {
    let answer!: (value: PurchaseInvoice[]) => void;
    const read = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(new Promise<PurchaseInvoice[]>((resolve) => (answer = resolve)));
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi({ listPurchaseInvoices: read }),
    });
    await flush(el);
    expect(readMessage(el)).toBe(t("purchase.load_error"));
    expect(list(el)).toBeNull();
    retryRead(el).click();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(retryRead(el).loading).toBe(false));
    expect(readMessage(el)).toBe(t("purchase.load_error"));
    retryRead(el).click();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(readMessage(el)).toBe(t("purchase.load_error"));
    expect(retryRead(el).loading).toBe(true);
    answer(invoices);
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    expect(readPanel(el)).toBeNull();
  });

  it.each([
    ["moves focus from Try again to the heading", null, "h1"],
    ["leaves focus the person moved", "[data-test=add-purchase]", "[data-test=add-purchase]"],
  ])("%s when the retried list loads", async (_case, moveTo, expected) => {
    let answer!: (value: PurchaseInvoice[]) => void;
    const read = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(new Promise<PurchaseInvoice[]>((resolve) => (answer = resolve)));
    const api = Object.assign(stubApi({ listPurchaseInvoices: read }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(readPanel(el)).not.toBeNull());
    retryRead(el).focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(root.activeElement).toBe(retryRead(el));
    if (moveTo !== null) root.querySelector<HTMLElement>(moveTo)!.focus();
    answer(invoices);
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    expect(root.activeElement).toBe(root.querySelector(expected));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("moves focus from a Try again not pressed to the heading when the list loads by itself", async () => {
    const liveData = new LiveData();
    const read = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(invoices);
    const api = Object.assign(stubApi({ listPurchaseInvoices: read }), { liveData });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(readPanel(el)).not.toBeNull());
    retryRead(el).focus();
    liveData.refresh();
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    expect(root.activeElement).toBe(root.querySelector("h1"));
  });

  it.each(["answers", "fails", "is dropped because the screen left the page"])(
    "waits on Try again for a refresh already in flight, which %s",
    async (end) => {
      let answer!: (value: PurchaseInvoice[]) => void;
      let refuse!: (error: unknown) => void;
      const liveData = new LiveData();
      const read = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockReturnValueOnce(
          new Promise<PurchaseInvoice[]>((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
        )
        .mockResolvedValue(invoices);
      const api = Object.assign(stubApi({ listPurchaseInvoices: read }), { liveData });
      const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
      await vi.waitFor(() => expect(readPanel(el)).not.toBeNull());
      liveData.refresh();
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      retryRead(el).click();
      await flush(el);
      expect(read).toHaveBeenCalledTimes(2);
      expect(retryRead(el).loading).toBe(true);
      if (end === "answers") answer(invoices);
      else if (end === "fails") refuse({ code: "server.internal" });
      else el.remove();
      await flush(el);
      if (el.isConnected) await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
      expect(read).toHaveBeenCalledTimes(end === "fails" ? 3 : 2);
    },
  );

  it("leaves a waiting Try again to the read a finished create starts", async () => {
    let answer!: (value: PurchaseInvoice[]) => void;
    const liveData = new LiveData();
    const read = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(new Promise<PurchaseInvoice[]>(() => {}))
      .mockReturnValueOnce(new Promise<PurchaseInvoice[]>((resolve) => (answer = resolve)))
      .mockResolvedValue([]);
    const api = Object.assign(stubApi({ listPurchaseInvoices: read }), { liveData });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await vi.waitFor(() => expect(readPanel(el)).not.toBeNull());
    liveData.refresh();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    retryRead(el).click();
    await flush(el);
    expect(retryRead(el).loading).toBe(true);
    await createThroughForm(el);
    await vi.waitFor(() => expect(form(el).open).toBe(false));
    await flush(el);
    expect(api.createPurchaseInvoice).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledTimes(3);
    expect(retryRead(el).loading).toBe(true);
    answer(invoices);
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("keeps the failed-load panel after Add is opened and closed", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi({
        listPurchaseInvoices: vi.fn().mockRejectedValue({ code: "server.internal" }),
      }),
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
    form(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(form(el).open).toBe(false);
    expect(readMessage(el)).toBe(t("purchase.load_error"));
    expect(retryRead(el)).not.toBeNull();
  });

  it("opens the form for a create when Add is clicked", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(form(el).open).toBe(false);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
    expect(form(el).invoice).toBeNull();
  });

  it("creates an invoice from the form's detail, then closes and reloads", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await createThroughForm(el);
    await flush(el);
    expect(api.createPurchaseInvoice).toHaveBeenCalledWith(createDetail());
    expect(form(el).open).toBe(false);
    expect(api.listPurchaseInvoices).toHaveBeenCalledTimes(2);
  });

  it("opens the form pre-filled when the list asks to edit an invoice", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await flush(el);
    emitFromChild(list(el)!, "edit-purchase", { id: "pi-1" });
    await el.updateComplete;
    expect(form(el).open).toBe(true);
    expect(form(el).invoice).toEqual(invoices[0]);
  });

  it("drops an edit event for an unknown id (stale event)", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await flush(el);
    emitFromChild(list(el)!, "edit-purchase", { id: "nope" });
    await el.updateComplete;
    expect(form(el).open).toBe(false);
  });

  it("saves the invoice without reopening it when the refreshed list answers before Back", async () => {
    history.replaceState(null, "", "/purchases");
    const api = stubApi();
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    const patch = { ...createDetail(), header: { ...createDetail().header, note: "corrected" } };
    const back = vi.spyOn(history, "back").mockImplementation(() => {});
    onTestFinished(() => back.mockRestore());

    emitFromChild(list(el)!, "edit-purchase", { id: "pi-1" });
    await expect.poll(() => form(el).open).toBe(true);
    await updateThroughForm(el, "corrected");
    await expect.poll(() => back.mock.calls.length).toBe(1);
    await flush(el);
    expect(api.updatePurchaseInvoice).toHaveBeenCalledWith("pi-1", patch);
    expect(api.listPurchaseInvoices).toHaveBeenCalledTimes(2);
    expect(location.pathname).toBe("/purchases/purchase/pi-1");
    expect(form(el).open).toBe(false);

    back.mockRestore();
    history.back();
    await expect.poll(() => location.pathname).toBe("/purchases");
  });

  it("asks in the shared delete dialog, then deletes the invoice and reloads", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await userEvent.click(list(el)!.shadowRoot!.querySelector("[data-test=delete-pi-1]")!);
    await el.updateComplete;
    await vi.waitFor(() => expect(deleteDialog(el).open).toBe(true));
    expect(api.deletePurchaseInvoice).not.toHaveBeenCalled();
    const dialog = deleteDialog(el);
    expect(dialog.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
      fill("purchase.delete_question", { number: "F-2026/001" }),
    );
    expect(dialog.shadowRoot!.querySelector(".summary")!.textContent).toBe(
      fill("purchase.delete_text", { supplier: "Westfield Distribution Ltd" }),
    );
    expect(dialog.shadowRoot!.querySelector("[data-irreversible]")!.textContent).toBe(
      t("action.delete_warning"),
    );
    expect(inDelete(el, "[data-test=delete-cancel]").textContent!.trim()).toBe(t("action.cancel"));
    expect(inDelete(el, "[data-test=delete-confirm]").textContent!.trim()).toBe(t("action.delete"));
    let reloaded!: () => void;
    vi.mocked(api.listPurchaseInvoices).mockReturnValue(
      new Promise((resolve) => {
        reloaded = () => resolve([]);
      }),
    );
    const modalClosed = new Promise((resolve) =>
      dialog.shadowRoot!.querySelector("wt-modal")!.addEventListener("wt-close", resolve, {
        once: true,
      }),
    );
    inDelete(el, "[data-test=delete-confirm]").click();
    await flush(el);
    expect(api.deletePurchaseInvoice).toHaveBeenCalledWith("pi-1");
    expect(api.listPurchaseInvoices).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(deleteDialog(el).open).toBe(false));
    await modalClosed;
    reloaded();
    await vi.waitFor(() => expect(list(el)).toBeNull());
    await expect
      .poll(() => el.shadowRoot!.activeElement)
      .toBe(el.shadowRoot!.querySelector("[data-test=add-purchase]"));
  });

  it("moves focus to Add invoice after deleting the first of two invoices", async () => {
    const second = { ...invoices[0]!, id: "pi-2", supplierInvoiceNumber: "F-2026/002" };
    const api = stubApi({
      listPurchaseInvoices: vi.fn().mockResolvedValue([invoices[0]!, second]),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await vi.waitFor(() => expect(list(el)?.invoices).toHaveLength(2));
    await list(el)!.updateComplete;
    await userEvent.click(list(el)!.shadowRoot!.querySelector("[data-test=delete-pi-1]")!);
    await vi.waitFor(() => expect(deleteDialog(el).open).toBe(true));
    vi.mocked(api.listPurchaseInvoices).mockResolvedValue([second]);
    inDelete(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual([second]));
    await expect
      .poll(() => el.shadowRoot!.activeElement)
      .toBe(el.shadowRoot!.querySelector("[data-test=add-purchase]"));
  });

  it("leaves focus where the person moved it while the delete's reload ran", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await askToDelete(el);
    let reloaded!: () => void;
    let reloadAsked!: () => void;
    const reloading = new Promise<void>((resolve) => (reloadAsked = resolve));
    vi.mocked(api.listPurchaseInvoices).mockImplementation(() => {
      reloadAsked();
      return new Promise((resolve) => {
        reloaded = () => resolve([]);
      });
    });
    inDelete(el, "[data-test=delete-confirm]").click();
    await reloading;
    await vi.waitFor(() => expect(deleteDialog(el).open).toBe(false));
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    onTestFinished(() => elsewhere.remove());
    elsewhere.focus();
    reloaded();
    await vi.waitFor(() => expect(list(el)).toBeNull());
    await flush(el);
    await flush(el);
    expect(document.activeElement).toBe(elsewhere);
  });

  it.each([
    ["its number changes", [{ ...invoices[0]!, supplierInvoiceNumber: "CORRECTED-92" }]],
    ["its supplier changes", [{ ...invoices[0]!, supplierName: "Eastfield Foods SL" }]],
    ["it is gone", []],
  ])("closes the delete question when a refresh shows %s", async (_change, refreshed) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    await askToDelete(el);
    vi.mocked(api.listPurchaseInvoices).mockResolvedValue(refreshed);
    liveData.invalidate([{ type: "purchase_invoices", id: "pi-1" }]);
    await vi.waitFor(() => expect(api.listPurchaseInvoices).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(deleteDialog(el).open).toBe(false);
    deleteDialog(el).dispatchEvent(
      new CustomEvent("wt-delete-confirm", {
        detail: { id: "pi-1" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(api.deletePurchaseInvoice).not.toHaveBeenCalled();
  });

  it("keeps the delete question open through a refresh that leaves its invoice as asked", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    await askToDelete(el);
    vi.mocked(api.listPurchaseInvoices).mockResolvedValue([
      { ...invoices[0]!, total: "242.00", note: "checked" },
      { ...invoices[0]!, id: "pi-2", supplierInvoiceNumber: "F-2026/002" },
    ]);
    liveData.invalidate([{ type: "purchase_invoices", id: "pi-2" }]);
    await vi.waitFor(() => expect(list(el)?.invoices).toHaveLength(2));
    await flush(el);
    expect(deleteDialog(el).open).toBe(true);
    inDelete(el, "[data-test=delete-confirm]").click();
    await flush(el);
    expect(api.deletePurchaseInvoice).toHaveBeenCalledWith("pi-1");
  });

  it("keeps the delete question open through a refresh while its delete is being sent", async () => {
    let finish!: () => void;
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        deletePurchaseInvoice: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        ),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    await askToDelete(el);
    inDelete(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() => expect(api.deletePurchaseInvoice).toHaveBeenCalledOnce());
    vi.mocked(api.listPurchaseInvoices).mockResolvedValue([]);
    liveData.invalidate([{ type: "purchase_invoices", id: "pi-1" }]);
    await vi.waitFor(() => expect(list(el)).toBeNull());
    await flush(el);
    expect(deleteDialog(el).open).toBe(true);
    expect(deleteDialog(el).submitting).toBe(true);
    finish();
    await vi.waitFor(() => expect(deleteDialog(el).open).toBe(false));
  });

  const renumbered = [{ ...invoices[0]!, supplierInvoiceNumber: "CORRECTED-92" }];
  it.each([
    ["renumbering", "Delete", renumbered],
    ["renumbering", "Add", renumbered],
    ["renumbering", "Edit", renumbered],
    ["the last invoice disappears", "Close", []],
  ])("floats the refusal after %s and clears on %s", async (_change, action, refreshed) => {
    let refuse!: () => void;
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        deletePurchaseInvoice: vi.fn(
          () =>
            new Promise<void>((_resolve, reject) => {
              refuse = () => reject({ code: "purchase.not_found" });
            }),
        ),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    const root = el.shadowRoot!;
    const banner = () => root.querySelector("wt-banner");
    const readAlert = () => root.querySelector("[data-test=load-error] [role=alert]");
    const read = vi.mocked(api.listPurchaseInvoices);
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    await askToDelete(el);
    inDelete(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() => expect(api.deletePurchaseInvoice).toHaveBeenCalledOnce());
    read.mockResolvedValue(refreshed);
    liveData.invalidate([{ type: "purchase_invoices", id: "pi-1" }]);
    await vi.waitFor(() => expect(list(el)?.invoices ?? []).toEqual(refreshed));
    const firstCard =
      list(el)?.shadowRoot!.querySelector("wt-card") ??
      root.querySelector("[data-test=no-invoices]")!;
    const cardTop = firstCard.getBoundingClientRect().top;
    if (action === "Close") {
      read.mockRejectedValue({ code: "server.internal" });
      liveData.refresh();
      await vi.waitFor(() =>
        expect(readAlert()?.textContent?.trim()).toBe(t("purchase.load_error")),
      );
    }
    expect(deleteDialog(el).open).toBe(true);
    const closed = new Promise((resolve) =>
      deleteDialog(el)
        .shadowRoot!.querySelector("wt-modal")!
        .addEventListener("wt-close", resolve, {
          once: true,
        }),
    );
    refuse();
    await closed;
    await vi.waitFor(() => expect(deleteDialog(el).submitting).toBe(false));
    expect(deleteDialog(el).open).toBe(false);
    expect(banner()?.message).toBe(codeMessage("purchase.not_found"));
    expect(readAlert()).toBeNull();
    expect(firstCard.getBoundingClientRect().top).toBeCloseTo(cardTop, 0);
    expect(banner()!.getBoundingClientRect().bottom).toBeGreaterThan(cardTop);
    expect(banner()!.getBoundingClientRect().top).toBeLessThan(
      firstCard.getBoundingClientRect().bottom,
    );

    if (action === "Delete") {
      read.mockRejectedValue({ code: "server.internal" });
      liveData.refresh();
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
      await flush(el);
      expect(readAlert()).toBeNull();
      expect(banner()?.message).toBe(codeMessage("purchase.not_found"));
    }
    if (action === "Close" || action === "Delete") {
      read.mockResolvedValue(refreshed);
      liveData.refresh();
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4));
      await flush(el);
      expect(readAlert()).toBeNull();
      expect(banner()?.message).toBe(codeMessage("purchase.not_found"));
    }

    deleteDialog(el).dispatchEvent(
      new CustomEvent("wt-delete-confirm", {
        detail: { id: "pi-1" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(api.deletePurchaseInvoice).toHaveBeenCalledOnce();
    if (action === "Close") {
      const button = banner()!.shadowRoot!.querySelector("wt-icon-button")!;
      expect(button.label).toBe(t("action.close"));
      await userEvent.click(button);
      expect(root.querySelector("[data-test=no-invoices]")).toBe(firstCard);
      expect(root.activeElement).toBe(root.querySelector("h1"));
      await userEvent.keyboard("{Tab}");
      expect(root.activeElement).toBe(root.querySelector("[data-test=add-purchase]"));
    } else if (action === "Delete") {
      await askToDelete(el);
    } else {
      const button =
        action === "Add"
          ? root.querySelector<HTMLElement>("[data-test=add-purchase]")!
          : list(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-pi-1]")!;
      button.click();
      await el.updateComplete;
      expect(form(el).open).toBe(true);
    }
    expect(root.querySelector("[role=alert]")).toBeNull();
  });

  it("shows the failed-load panel again once a refused delete's banner is closed", async () => {
    let refuse!: (error: unknown) => void;
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        deletePurchaseInvoice: vi.fn(
          () => new Promise<void>((_resolve, reject) => (refuse = reject)),
        ),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    const banner = () => el.shadowRoot!.querySelector("wt-banner");
    const read = vi.mocked(api.listPurchaseInvoices);
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    await askToDelete(el);
    inDelete(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() => expect(api.deletePurchaseInvoice).toHaveBeenCalledOnce());
    read.mockResolvedValue(renumbered);
    liveData.refresh();
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(renumbered));
    read.mockRejectedValue({ code: "server.internal" });
    liveData.refresh();
    await vi.waitFor(() => expect(readMessage(el)).toBe(t("purchase.load_error")));
    refuse({ code: "purchase.not_found" });
    await vi.waitFor(() => expect(banner()?.message).toBe(codeMessage("purchase.not_found")));
    expect(readPanel(el)).toBeNull();
    await vi.waitFor(() => expect(deleteDialog(el).submitting).toBe(false));
    await userEvent.click(banner()!.shadowRoot!.querySelector("wt-icon-button")!);
    await el.updateComplete;
    expect(banner()).toBeNull();
    expect(readMessage(el)).toBe(t("purchase.load_error"));
  });

  it("keeps a failed refresh's panel above the invoices while a delete question opens", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    vi.mocked(api.listPurchaseInvoices).mockRejectedValue({ code: "server.internal" });
    liveData.invalidate([{ type: "purchase_invoices", id: "pi-1" }]);
    await vi.waitFor(() => expect(readMessage(el)).toBe(t("purchase.load_error")));
    expect(list(el)?.invoices).toEqual(invoices);
    const notice = readPanel(el)!.querySelector(".first-read-notice")!;
    const card = list(el)!.shadowRoot!.querySelector("wt-card")!;
    expect(
      card.getBoundingClientRect().top - notice.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    await askToDelete(el);
    expect(readMessage(el)).toBe(t("purchase.load_error"));
  });

  it("sends nothing when the delete dialog's Cancel is pressed", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await askToDelete(el);
    inDelete(el, "[data-test=delete-cancel]").click();
    await flush(el);
    expect(deleteDialog(el).open).toBe(false);
    expect(api.deletePurchaseInvoice).not.toHaveBeenCalled();
    expect(api.listPurchaseInvoices).toHaveBeenCalledOnce();
  });

  it("shows the delete as running until the server answers", async () => {
    let finish!: () => void;
    const api = stubApi({
      deletePurchaseInvoice: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await askToDelete(el);
    inDelete(el, "[data-test=delete-confirm]").click();
    await el.updateComplete;
    await deleteDialog(el).updateComplete;
    expect(deleteDialog(el).submitting).toBe(true);
    expect(inDelete(el, "[data-test=delete-confirm]").loading).toBe(true);
    expect(inDelete(el, "[data-test=delete-cancel]").disabled).toBe(true);
    finish();
    await vi.waitFor(() => expect(deleteDialog(el).open).toBe(false));
  });

  it("keeps the form open and says a create refusal in its bottom message, not on the page", async () => {
    const api = stubApi({
      createPurchaseInvoice: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
    await createThroughForm(el);
    await flush(el);
    expect(form(el).open).toBe(true);
    expect(await bottomOf(form(el))).toBe(codeMessage("server.internal", "es-ES"));
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("keeps the form open and says an update refusal above Save, not on the page", async () => {
    const api = stubApi({
      updatePurchaseInvoice: vi.fn().mockRejectedValue({ code: "purchase.not_found" }),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    emitFromChild(list(el)!, "edit-purchase", { id: "pi-1" });
    await el.updateComplete;
    await updateThroughForm(el, "x");
    await flush(el);
    expect(form(el).open).toBe(true);
    expect(await bottomOf(form(el))).toBe(codeMessage("purchase.not_found", "es-ES"));
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("puts a refusal naming a field under that field of the form", async () => {
    const api = stubApi({
      createPurchaseInvoice: vi.fn().mockRejectedValue({
        code: "purchase.invalid",
        params: { reason: "proportion_out_of_range" },
      }),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
    await createThroughForm(el);
    await flush(el);
    await form(el).updateComplete;
    expect(api.createPurchaseInvoice).toHaveBeenCalledExactlyOnceWith(createDetail());
    expect(
      form(el).shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "[data-test=deductible-proportion]",
      )!.error,
    ).toBe(codeMessage("purchase.invalid", "es-ES"));
    expect(await bottomOf(form(el))).toBe("");
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(
      form(el).shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-test=confirm]",
      )!.disabled,
    ).toBe(false);
  });

  it("does not carry a refusal into the form's next opening", async () => {
    const api = stubApi({
      createPurchaseInvoice: vi.fn().mockRejectedValue({ code: "purchase.duplicate" }),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
    await createThroughForm(el);
    await flush(el);
    expect(await bottomOf(form(el))).toBe("");
    for (const key of ["supplier-tax-id", "supplier-invoice-number"])
      expect(
        form(el).shadowRoot!.querySelector<HTMLElement & { error: string }>(`[data-test=${key}]`)!
          .error,
      ).toBe(codeMessage("purchase.duplicate", "es-ES"));

    form(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await el.updateComplete;
    emitFromChild(list(el)!, "edit-purchase", { id: "pi-1" });
    await el.updateComplete;
    expect(await bottomOf(form(el))).toBe("");
    for (const key of ["supplier-tax-id", "supplier-invoice-number"])
      expect(
        form(el).shadowRoot!.querySelector<HTMLElement & { error: string }>(`[data-test=${key}]`)!
          .error,
      ).toBe("");
  });

  it("closes the form after a successful create whose refresh fails, and says the load failure on the page", async () => {
    const api = stubApi({
      listPurchaseInvoices: vi
        .fn()
        .mockResolvedValueOnce(invoices)
        .mockRejectedValueOnce({ code: "server.internal" }),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!.click();
    await el.updateComplete;
    await createThroughForm(el);
    await flush(el);
    expect(api.createPurchaseInvoice).toHaveBeenCalledTimes(1);
    expect(form(el).open).toBe(false);
    expect(await bottomOf(form(el))).toBe("");
    expect(readMessage(el)).toBe(t("purchase.load_error"));
  });

  it("shows a refused delete inside the dialog, which stays open", async () => {
    const api = stubApi({
      deletePurchaseInvoice: vi.fn().mockRejectedValue({ code: "purchase.not_found" }),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await askToDelete(el);
    inDelete(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() =>
      expect(deleteError(el)).toBe(codeMessage("purchase.not_found", "es-ES")),
    );
    expect(deleteDialog(el).open).toBe(true);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(api.listPurchaseInvoices).toHaveBeenCalledOnce();
    await deleteDialog(el).updateComplete;
    expect(inDelete(el, "[data-test=delete-confirm]").disabled).toBe(false);
  });

  it("single-flights create: a second create while one is in flight is dropped", async () => {
    let resolve!: () => void;
    const createPurchaseInvoice = vi.fn().mockImplementation(
      () =>
        new Promise<PurchaseInvoice>((r) => {
          resolve = () => r({ ...invoices[0]!, id: "pi-new" });
        }),
    );
    const api = stubApi({ createPurchaseInvoice });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await createThroughForm(el);
    expect(createPurchaseInvoice).toHaveBeenCalledTimes(1);
    emitFromChild(form(el), "create-purchase", createDetail());
    await el.updateComplete;
    expect(createPurchaseInvoice).toHaveBeenCalledTimes(1);
    resolve();
    await flush(el);
  });

  it("passes the busy flag down to the form while a create is in flight", async () => {
    let resolve!: () => void;
    const createPurchaseInvoice = vi
      .fn()
      .mockImplementation(
        () =>
          new Promise<PurchaseInvoice>((r) => (resolve = () => r({ ...invoices[0]!, id: "x" }))),
      );
    const api = stubApi({ createPurchaseInvoice });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await createThroughForm(el);
    await el.updateComplete;
    expect(form(el).busy).toBe(true);
    resolve();
    await flush(el);
    expect(form(el).busy).toBe(false);
  });

  it("renders exactly one h1 (its own title)", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("h1").length).toBe(1);
  });
});

it("refreshes displayed invoices when their data changes elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-purchases-screen",
    { api },
  );
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["invoices"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.listPurchaseInvoices).mockResolvedValue([]);
  liveData.invalidate([{ type: "purchase_invoices", id: "changed-elsewhere" }]);
  await vi.waitFor(() => expect(rows()).toEqual([]));
  expect(api.listPurchaseInvoices).toHaveBeenCalledTimes(2);
});

describe("purchases-screen — single-flight and dismissal", () => {
  it("drops a duplicate update event after Save starts the held write", async () => {
    let resolve!: () => void;
    const api = stubApi({
      updatePurchaseInvoice: vi.fn(
        () =>
          new Promise<void>((done) => {
            resolve = done;
          }),
      ),
    });
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    await updateThroughForm(el, "corrected");
    expect(api.updatePurchaseInvoice).toHaveBeenCalledTimes(1);
    emitFromChild(form(el), "update-purchase", {
      id: "pi-1",
      patch: { ...createDetail(), header: { ...createDetail().header, note: "corrected" } },
    });
    await flush(el);
    expect(api.updatePurchaseInvoice).toHaveBeenCalledTimes(1);
    resolve();
    await flush(el);
  });

  it("deletes at most once when the dialog's confirm fires twice", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    await flush(el);
    emitFromChild(list(el)!, "delete-purchase", { id: "pi-1" });
    await askToDelete(el);
    const confirm = new CustomEvent("wt-delete-confirm", {
      detail: { id: "pi-1" },
      bubbles: true,
      composed: true,
    });
    deleteDialog(el).dispatchEvent(confirm);
    deleteDialog(el).dispatchEvent(new CustomEvent(confirm.type, confirm));
    await flush(el);
    expect(api.deletePurchaseInvoice).toHaveBeenCalledTimes(1);
  });

  it("closes the form when it is dismissed, and Add opens it again", async () => {
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", {
      api: stubApi(),
    });
    await flush(el);
    const add = el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-purchase]")!;
    add.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
    // Closing the form closes its native dialog, whose own close lands a task later; waiting for
    // it keeps this test about the reopen alone.
    const nativeClose = new Promise((resolve) =>
      form(el).shadowRoot!.querySelector("wt-dialog")!.addEventListener("wt-close", resolve, {
        once: true,
      }),
    );
    form(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(form(el).open).toBe(false);
    await nativeClose;
    add.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
  });
});

it("clears a failed load's message once the server answers again", async () => {
  const liveData = new LiveData();
  const api = Object.assign(
    stubApi({
      listPurchaseInvoices: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(invoices),
    }),
    { liveData },
  );
  const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
  await vi.waitFor(() => expect(readMessage(el)).toBe(readStateCopy("es-ES").unreachable));
  expect(readPanel(el)!.querySelector("[data-stage=unreachable]")).not.toBeNull();
  liveData.refresh();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull());
  expect(list(el)!.invoices).toEqual(invoices);
});

it.each(["connection.failed", "server.internal"])(
  "keeps a failed delete's message through a re-read failing with %s and the reads' recovery",
  async (rereadCode) => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        deletePurchaseInvoice: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PurchasesScreen>("dashboard-purchases-screen", { api });
    const alert = () => el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim();
    await vi.waitFor(() => expect(list(el)?.invoices).toEqual(invoices));
    vi.mocked(api.listPurchaseInvoices).mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(alert()).toBe(readStateCopy("es-ES").unreachable));
    await askToDelete(el);
    inDelete(el, "[data-test=delete-confirm]").click();
    await vi.waitFor(() => expect(api.deletePurchaseInvoice).toHaveBeenCalledOnce());
    await flush(el);
    vi.mocked(api.listPurchaseInvoices).mockRejectedValue({ code: rereadCode });
    liveData.refresh();
    await vi.waitFor(() => expect(api.listPurchaseInvoices).toHaveBeenCalledTimes(3));
    await flush(el);
    vi.mocked(api.listPurchaseInvoices).mockResolvedValue([
      ...invoices,
      { ...invoices[0]!, id: "pi-2" },
    ]);
    liveData.refresh();
    await vi.waitFor(() => expect(list(el)?.invoices).toHaveLength(2));
    await flush(el);
    expect(deleteDialog(el).open).toBe(true);
    expect(deleteError(el)).toBe(codeMessage("connection.failed"));
  },
);

let previousLocale: string;
beforeEach(async () => {
  await page.viewport(1280, 900);
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));
