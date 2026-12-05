import { html } from "lit";
import type { WtFormActions } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveData, registerCatalogue } from "@waitron/dashboard-kit";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { ReaderRow } from "../api/payments-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale } from "../i18n/t.js";
import type { PaymentsScreen } from "./payments-screen.js";
import "./payments-screen.js";

const reader: ReaderRow = {
  printsOwnSlipAutomatically: false,
  id: "counter",
  provider: "acme",
  name: "Counter",
  active: true,
  canEnable: true,
  deviceCount: 0,
  deviceNames: [],
};
registerCatalogue({ en: { "test.acme": "Acme Pay" }, es: { "test.acme": "Acme Pay" } });
function client(rows = [reader], canUnpair = true, overrides: Partial<DashboardApi> = {}) {
  return Object.assign({
    listPaymentProviders: vi
      .fn()
      .mockResolvedValue([{ providerId: "acme", state: "connected", canUnpair }]),
    listReaders: vi.fn().mockResolvedValue(rows),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    readerStatus: vi.fn().mockResolvedValue({ online: false }),
    listStuckBillPayments: vi.fn().mockResolvedValue([]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds: vi.fn().mockResolvedValue([]),
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    unpairReader: vi.fn().mockResolvedValue(undefined),
    liveData: new LiveData(),
    ...overrides,
  }) as unknown as DashboardApi;
}
const q = (el: PaymentsScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);
const cell = (el: PaymentsScreen, selector: string) =>
  q(el, "wt-data-table")!.shadowRoot!.querySelector<HTMLElement>(selector);
async function mount(api = client()) {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    panels: [
      {
        providerId: "acme",
        displayNameKey: "test.acme",
        strings: { en: {}, es: {} },
        renderConnectForm: () => html``,
        renderAddReader: () => html``,
      },
    ],
  });
  await vi.waitFor(() => expect(cell(el, "[data-test=details-counter]")).not.toBeNull());
  return el;
}
async function open(el: PaymentsScreen) {
  cell(el, "[data-test=unpair-counter]")!.click();
  await el.updateComplete;
}
async function press(el: PaymentsScreen, selector: string) {
  expect(q(el, selector), `Missing action ${selector}`).not.toBeNull();
  q(el, selector)!.click();
  await el.updateComplete;
}
beforeEach(() => {
  setLocale("en");
  history.replaceState(null, "", "/payments/view/readers");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe("direct provider Unpair", () => {
  it("confirms Unpair for an active reader and cancels without writing", async () => {
    const api = client();
    const el = await mount(api);
    expect(cell(el, "[data-test=disable-counter]")).toBeNull();
    await open(el);
    expect(api.unpairReader).not.toHaveBeenCalled();
    expect(q(el, "[data-test=reader-editor]")?.getAttribute("heading")).toContain("Counter");
    expect(q(el, "[data-test=confirm-unpair]")?.getAttribute("variant")).toBe("danger");
    await press(el, "[data-test=close-reader-editor]");
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.unpairReader).not.toHaveBeenCalled();
  });

  it("unpairs and closes before a failed refresh", async () => {
    const api = client();
    const el = await mount(api);
    await open(el);
    vi.mocked(api.listReaders).mockRejectedValue({ code: "server.internal" });
    await press(el, "[data-test=confirm-unpair]");
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.unpairReader).toHaveBeenCalledExactlyOnceWith("counter");
    await vi.waitFor(() =>
      expect(cell(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
        "Couldn't load your card readers. Request unsuccessful, please try again.",
      ),
    );
  });

  it.each(["en", "es-ES"])(
    "explains irreversible unpairing and uses its route (%s)",
    async (locale) => {
      setLocale(locale);
      const api = client();
      const el = await mount(api);
      await open(el);
      const body = q(el, "[data-test=reader-editor]")!.textContent!;
      expect(body).toContain(locale === "en" ? "cannot be undone" : "no se puede deshacer");
      expect(body).toContain(locale === "en" ? "pairing code" : "código de vinculación");
      await press(el, "[data-test=confirm-unpair]");
      await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
      expect(api.unpairReader).toHaveBeenCalledExactlyOnceWith("counter");
      await open(el);
    },
  );

  it.each([{ paired: true }, { paired: false }])(
    "offers Unpair only for a paired reader ($paired)",
    async ({ paired }) => {
      const api = client([{ ...reader, active: false, canEnable: paired }]);
      const el = await mount(api);
      await el.updateComplete;
      expect(cell(el, "[data-test=disable-counter]")).toBeNull();
      if (!paired) {
        expect(cell(el, "[data-test=unpair-counter]")).toBeNull();
        return;
      }
      cell(el, "[data-test=unpair-counter]")!.click();
      await el.updateComplete;
      expect(api.unpairReader).not.toHaveBeenCalled();
      expect(q(el, "[data-test=reader-editor]")!.textContent).toContain("cannot be undone");
      await press(el, "[data-test=confirm-unpair]");
      await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
      expect(api.unpairReader).toHaveBeenCalledExactlyOnceWith("counter");
    },
  );

  it("keeps a refused Unpair visible and permits a retry", async () => {
    const api = client([reader], true, {
      unpairReader: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(undefined),
    });
    const el = await mount(api);
    await open(el);
    await press(el, "[data-test=confirm-unpair]");
    await vi.waitFor(async () =>
      expect(
        (
          await formMessageOf(q(el, "[data-test=reader-editor] wt-form-actions")! as WtFormActions)
        )?.textContent?.trim(),
      ).toBe(codeMessage("server.internal")),
    );
    expect(q(el, "[data-test=confirm-unpair]")!.hasAttribute("disabled")).toBe(false);
    await press(el, "[data-test=confirm-unpair]");
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.unpairReader).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["en", "The provider did not confirm the unpairing. The reader is still available; try again."],
    [
      "es",
      "El proveedor no confirmó la desvinculación. El lector sigue disponible; inténtalo de nuevo.",
    ],
  ] as const)(
    "says in %s that an active reader whose Unpair failed is still available",
    async (locale, text) => {
      setLocale(locale);
      const api = client([reader], true, {
        unpairReader: vi.fn().mockRejectedValue({ code: "reader.unpair_failed" }),
      });
      const el = await mount(api);
      await open(el);
      await press(el, "[data-test=confirm-unpair]");
      await vi.waitFor(async () =>
        expect(
          (
            await formMessageOf(
              q(el, "[data-test=reader-editor] wt-form-actions")! as WtFormActions,
            )
          )?.textContent?.trim(),
        ).toBe(text),
      );
    },
  );

  it("keeps the shared wording when Unpair of an inactive reader fails", async () => {
    const api = client([{ ...reader, active: false }], true, {
      unpairReader: vi.fn().mockRejectedValue({ code: "reader.unpair_failed" }),
    });
    const el = await mount(api);
    await el.updateComplete;
    cell(el, "[data-test=unpair-counter]")!.click();
    await el.updateComplete;
    await press(el, "[data-test=confirm-unpair]");
    await vi.waitFor(async () =>
      expect(
        (
          await formMessageOf(q(el, "[data-test=reader-editor] wt-form-actions")! as WtFormActions)
        )?.textContent?.trim(),
      ).toBe(codeMessage("reader.unpair_failed")),
    );
  });

  it("prevents duplicate Unpair submits while the request is pending", async () => {
    let done!: () => void;
    const api = client([reader], true, {
      unpairReader: vi.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          done = resolve;
        }),
      ),
    });
    const el = await mount(api);
    await open(el);
    await press(el, "[data-test=confirm-unpair]");
    expect(q(el, "[data-test=confirm-unpair]")!.hasAttribute("disabled")).toBe(true);
    await press(el, "[data-test=confirm-unpair]");
    expect(api.unpairReader).toHaveBeenCalledTimes(1);
    done();
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
  });

  it.each(["success", "failure"])(
    "ignores an old disable's late %s after closing and reopening",
    async (outcome) => {
      let done!: () => void;
      let fail!: (error: unknown) => void;
      const pending = new Promise<void>((resolve, reject) => {
        done = resolve;
        fail = reject;
      });
      const api = client([reader], true, { unpairReader: vi.fn().mockReturnValue(pending) });
      const el = await mount(api);
      await open(el);
      await press(el, "[data-test=confirm-unpair]");
      await press(el, "[data-test=close-reader-editor]");
      await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
      await open(el);
      if (outcome === "success") done();
      else fail({ code: "server.internal" });
      await pending.catch(() => undefined);
      await el.updateComplete;
      await vi.waitFor(() =>
        expect(q(el, "[data-test=confirm-unpair]")!.hasAttribute("disabled")).toBe(false),
      );
      expect(q(el, "[data-test=reader-editor]")).not.toBeNull();
      expect(
        await formMessageOf(q(el, "[data-test=reader-editor] wt-form-actions")! as WtFormActions),
      ).toBeNull();
    },
  );
});
