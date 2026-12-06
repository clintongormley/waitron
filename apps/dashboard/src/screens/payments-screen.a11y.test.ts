import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { html } from "lit";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { CardProviderPanel } from "@waitron/dashboard-kit";
import { registerCatalogue } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { PaymentProviderRow, ReaderRow, ReaderStatusView } from "../api/payments-api.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./payments-screen.js";
import { setLocale, t } from "../i18n/t.js";
import type { PaymentsScreen } from "./payments-screen.js";

// The readers table draws phone rows at 48 rem wide or less; the browser opens narrower than that.
beforeEach(() => page.viewport(1280, 900));
afterEach(cleanupWidgets);
afterEach(() => setLocale("en"));

registerCatalogue({
  en: { "test.acme.name": "Acme Pay", "test.zeta.name": "Zeta Pay" },
  es: { "test.acme.name": "Acme Pay", "test.zeta.name": "Zeta Pay" },
});

const fakePanel = (providerId: string, nameKey: string): CardProviderPanel => ({
  providerId,
  displayNameKey: nameKey,
  strings: { en: {}, es: {} },
  renderConnectForm: (ctx) =>
    html`<button data-test="fake-connect-${providerId}" @click=${() => ctx.onConnected()}>
      connect
    </button>`,
  renderAddReader: (ctx) =>
    html`<button
      data-test="fake-add-reader-${providerId}"
      @click=${() => ctx.onAdded({ id: "r-2", name: "Garden terminal" })}
    >
      add
    </button>`,
});

const PANELS: CardProviderPanel[] = [
  fakePanel("acme", "test.acme.name"),
  fakePanel("zeta", "test.zeta.name"),
];

const PROVIDERS: PaymentProviderRow[] = [
  { providerId: "acme", state: "connected" },
  { providerId: "zeta", state: "not_connected" },
];

const READERS: ReaderRow[] = [
  {
    id: "r-1",
    provider: "acme",
    name: "Front counter",
    active: true,
    canEnable: true,
    printsOwnSlipAutomatically: false,
    profiles: [],
    usedBy: [
      { name: "Bar till", fromProfile: false },
      { name: "Terrace till", fromProfile: true },
    ],
  },
  {
    id: "r-2",
    provider: "acme",
    name: "Terrace",
    active: false,
    canEnable: true,
    printsOwnSlipAutomatically: false,
    profiles: [],
    usedBy: [],
  },
  {
    id: "r-3",
    provider: "acme",
    name: "Patio",
    active: true,
    canEnable: true,
    printsOwnSlipAutomatically: false,
    profiles: [],
    usedBy: [{ name: "Patio till", fromProfile: false }],
  },
];

// A low battery and a last-seen time, so the check meets the warning dot and a relative time.
const STATUSES: Record<string, ReaderStatusView> = {
  "r-1": { printsOwnSlipAutomatically: false, online: true, batteryPercent: 82 },
  "r-3": {
    printsOwnSlipAutomatically: false,
    online: false,
    batteryPercent: 14,
    lastSeenAt: "2026-12-01T09:00:00.000Z",
  },
};

function stubApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}): DashboardApi {
  return {
    listStuckBillPayments: vi.fn().mockResolvedValue([]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds: vi.fn().mockResolvedValue([]),
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    listPaymentProviders: vi.fn().mockResolvedValue(PROVIDERS),
    listReaders: vi.fn().mockResolvedValue(READERS),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    readerStatus: vi.fn((id: string) => Promise.resolve(STATUSES[id] ?? { online: true })),
    disconnectPaymentProvider: vi.fn().mockResolvedValue(undefined),
    availableReaders: vi.fn().mockResolvedValue([
      { providerRef: "v-1", name: "Counter", status: "available", model: "solo", serial: "123" },
      { providerRef: "v-2", name: "Terrace", status: "disabled" },
      { providerRef: "v-3", name: "Bar", status: "added" },
    ]),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: PaymentsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

describe.each(["light", "dark"] as const)("payments-screen a11y (%s theme)", (theme) => {
  it.each(["en", "es-ES"])(
    "shows partial-refund amounts and confirmation accessibly (%s)",
    async (locale) => {
      setLocale(locale);
      const { el, host } = await mountWidget<PaymentsScreen>(
        "dashboard-payments-screen",
        {
          api: stubApi({
            releasePartialRefund: vi.fn().mockRejectedValue({
              code: "payment.outcome_unknown",
              params: { reason: "refund_reference_missing" },
            }),
            listStuckBillPayments: vi.fn().mockResolvedValue([
              {
                billPaymentId: "bp-1",
                workingOrderId: "wo-1",
                orderNumber: 12,
                label: "Terrace 3",
                source: "device",
                deviceId: "device-1",
                deviceName: "Bar till",
                provider: "acme",
                providerState: "partially_refunded",
                method: "card",
                applied: "12.50",
                tip: "0.00",
                startedAt: "2026-09-26T10:05:00.000Z",
                retention: { remaining: "8.50", applied: "8.00", tip: "0.50", outstanding: "2.00" },
                partialRefund: {
                  paymentId: "pay-1",
                  captured: "12.50",
                  refunded: "4.00",
                  remaining: "8.50",
                },
              },
            ]),
          }),
          panels: PANELS,
          surface: "checks",
        },
        theme,
      );
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=partial-refund-pay-1]")).not.toBeNull();
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=retain-partial-pay-1]")!.click();
      await flush(el);
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel-partial-refund]")!.click();
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=release-partial-pay-1]")!.click();
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=partial-refund-dialog]")).not.toBeNull();
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-partial-refund]")!.click();
      await flush(el);
      expect(
        el.shadowRoot!.querySelector("[data-test=bill-action-result]")!.getAttribute("role"),
      ).toBe("alert");
      expect(el.shadowRoot!.querySelector("[data-test=bill-action-result]")!.textContent).toContain(
        t("payments.partial.reference_missing"),
      );
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    { locale: "en", automatic: false },
    { locale: "en", automatic: true },
    { locale: "es-ES", automatic: false },
    { locale: "es-ES", automatic: true },
  ])("the $locale reader slip setting=$automatic is accessible", async ({ locale, automatic }) => {
    setLocale(locale);
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi({
          listReaders: vi
            .fn()
            .mockResolvedValue([{ ...READERS[0]!, printsOwnSlipAutomatically: automatic }]),
        }),
        panels: PANELS,
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=edit-r-1]")!
      .click();
    await flush(el);
    const toggle = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "[data-test=reader-own-slip]",
    )!;
    await toggle.updateComplete;
    expect(toggle.shadowRoot!.querySelector("input")!.checked).toBe(automatic);
    await expectNoA11yViolations(host);
  });

  it.each(["en", "es-ES"])(
    "renders the %s provider and reader sections accessibly",
    async (locale) => {
      setLocale(locale);
      const { el, host } = await mountWidget<PaymentsScreen>(
        "dashboard-payments-screen",
        { api: stubApi(), panels: PANELS },
        theme,
      );
      await flush(el);
      await expectNoA11yViolations(host);
    },
  );

  it.each(["en", "es-ES"])(
    "renders the first visit, with no card provider and no readers, accessibly (%s)",
    async (locale) => {
      setLocale(locale);
      const { el, host } = await mountWidget<PaymentsScreen>(
        "dashboard-payments-screen",
        {
          api: stubApi({
            listPaymentProviders: vi.fn().mockResolvedValue([]),
            listReaders: vi.fn().mockResolvedValue([]),
          }),
          panels: PANELS,
        },
        theme,
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=card-provider-needed]")).not.toBeNull(),
      );
      await flush(el);
      await expectNoA11yViolations(host);
    },
  );

  it("renders the readers and Add a card reader accessibly", async () => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi(),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
        simulatedCardPayments: true,
      },
      theme,
    );
    await flush(el);
    const cells = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    await vi.waitFor(() => {
      expect(cells.querySelector("[data-test=reader-battery-r-3]")?.textContent).toBe("14%");
      expect(cells.querySelector("[data-test=reader-seen-r-3] wt-relative-time")).not.toBeNull();
      expect(cells.querySelector("dashboard-inherited-mark")).not.toBeNull();
      expect(cells.querySelector("[data-test=reader-use-r-2]")?.textContent).toBe("None");
    });
    expect(el.shadowRoot!.querySelector("[data-test=inherited-note]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the readers as phone rows accessibly", async () => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi(),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
        simulatedCardPayments: true,
      },
      theme,
    );
    el.style.width = "390px";
    await flush(el);
    const cells = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    await vi.waitFor(() => {
      expect(cells.querySelectorAll('[part~="phone-row-detail"]').length).toBeGreaterThan(0);
      expect(cells.querySelector("[part~=phone-row-detail] wt-relative-time")).not.toBeNull();
      expect(cells.querySelector("dashboard-inherited-mark")).not.toBeNull();
    });
    await expectNoA11yViolations(host);
  });

  it.each(["loading", "failed"] as const)(
    "renders the readers list %s accessibly",
    async (state) => {
      const { el, host } = await mountWidget<PaymentsScreen>(
        "dashboard-payments-screen",
        {
          api: stubApi({
            listReaders:
              state === "loading"
                ? vi.fn(() => new Promise(() => {}))
                : vi.fn().mockRejectedValue({ code: "connection.failed" }),
          }),
          request: vi.fn() as unknown as PaymentsScreen["request"],
          panels: PANELS,
        },
        theme,
      );
      await flush(el);
      const table = el.shadowRoot!.querySelector("[data-test=readers-section] wt-data-table")!;
      await vi.waitFor(() =>
        expect(
          table.shadowRoot!.querySelector(
            state === "loading" ? ".table-loading wt-placeholder" : "[data-first-read-failed]",
          ),
        ).not.toBeNull(),
      );
      await expectNoA11yViolations(host);
    },
  );

  it.each(["provider choice", "discovery", "edit", "details"])(
    "renders the %s dialog accessibly",
    async (mode) => {
      const { el, host } = await mountWidget<PaymentsScreen>(
        "dashboard-payments-screen",
        {
          api: stubApi(
            mode === "provider choice"
              ? {
                  listPaymentProviders: vi
                    .fn()
                    .mockResolvedValue(
                      PROVIDERS.map((provider) => ({ ...provider, state: "connected" })),
                    ),
                }
              : {},
          ),
          request: vi.fn() as unknown as PaymentsScreen["request"],
          panels: PANELS,
        },
        theme,
      );
      await flush(el);
      const root =
        mode === "discovery" || mode === "provider choice"
          ? el.shadowRoot!
          : el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
      root
        .querySelector<HTMLElement>(
          mode === "discovery" || mode === "provider choice"
            ? "[data-test=add-reader]"
            : `[data-test=${mode}-r-1]`,
        )!
        .click();
      await flush(el);
      if (mode === "provider choice")
        expect(el.shadowRoot!.querySelector("[data-test=choose-reader-provider]")).not.toBeNull();
      await expectNoA11yViolations(host);
    },
  );

  const deleteImpact = (refused: boolean) => ({
    target: { id: "r-1", name: "Front counter" },
    refusals: refused
      ? [
          {
            code: "reader.payment_in_progress",
            params: { readerId: "r-1" },
            targets: [{ id: "device-2", name: "Till 2" }],
          },
        ]
      : [],
    ends: [{ key: "provider_pairing", count: 1, targets: [{ id: "acme", name: "acme" }] }],
    removes: [{ key: "device_reader", count: 2, targets: [{ id: "d-1", name: "Bar till" }] }],
  });

  async function openReaderDelete(api: DashboardApi) {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      { api, request: vi.fn() as unknown as PaymentsScreen["request"], panels: PANELS },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=delete-r-1]")!
      .click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await dialog.updateComplete;
    expect(dialog.open).toBe(true);
    return { el, host, dialog };
  }

  it.each(["en", "es-ES"] as const)(
    "renders the delete dialog loading, read, after a failed read and after a refused delete accessibly (%s)",
    async (locale) => {
      setLocale(locale);
      let answer!: (value: unknown) => void;
      const impact = deleteImpact(false);
      const { el, host, dialog } = await openReaderDelete(
        stubApi({
          getReaderDeleteImpact: vi
            .fn()
            .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
            .mockRejectedValueOnce({ code: "connection.failed" })
            .mockResolvedValue(impact),
          deleteReader: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        }),
      );
      expect(dialog.loading).toBe(true);
      await expectNoA11yViolations(host);

      answer(impact);
      await flush(el);
      expect(dialog.loading).toBe(false);
      await expectNoA11yViolations(host);

      dialog.dispatchEvent(new CustomEvent("wt-delete-retry", { bubbles: true, composed: true }));
      await flush(el);
      expect(dialog.readError).not.toBe("");
      await expectNoA11yViolations(host);

      dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-retry]")!.click();
      await flush(el);
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
      await flush(el);
      expect(dialog.actionError).not.toBe("");
      await expectNoA11yViolations(host);
    },
  );

  it.each(["en", "es-ES"] as const)(
    "renders the delete dialog refused by its impact accessibly (%s)",
    async (locale) => {
      setLocale(locale);
      const { host, dialog } = await openReaderDelete(
        stubApi({ getReaderDeleteImpact: vi.fn().mockResolvedValue(deleteImpact(true)) }),
      );
      expect(dialog.impact?.refusals).toHaveLength(1);
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    ["en", "provider_registration_kept"],
    ["es-ES", "provider_registration_kept"],
    ["en", "provider_registration_stays"],
    ["es-ES", "provider_registration_stays"],
  ] as const)(
    "renders the delete dialog saying the reader stays registered at the provider accessibly (%s, %s)",
    async (locale, key) => {
      setLocale(locale);
      const { host, dialog } = await openReaderDelete(
        stubApi({
          getReaderDeleteImpact: vi.fn().mockResolvedValue({
            ...deleteImpact(false),
            ends: [
              {
                key,
                count: 1,
                targets: [{ id: "acme", name: "acme" }],
              },
            ],
            removes: [],
          }),
        }),
      );
      expect(dialog.shadowRoot!.querySelectorAll("li")).toHaveLength(1);
      await expectNoA11yViolations(host);
    },
  );

  it("renders the rename dialog with Save quiet, then with a change, accessibly", async () => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi(),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=edit-r-1]")!
      .click();
    await flush(el);
    const save = el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-reader]")!;
    expect(save.getAttribute("variant")).toBe("secondary");
    expect(save.hasAttribute("disabled")).toBe(true);
    await expectNoA11yViolations(host);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-reader-name]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Garden" } }),
    );
    await flush(el);
    expect(save.getAttribute("variant")).toBe("primary");
    expect(save.hasAttribute("disabled")).toBe(false);
    await expectNoA11yViolations(host);
  });

  it.each([
    {
      used: "a device and device profiles",
      reader: { ...READERS[0]!, profiles: ["Waiter", "Deli till"] },
      line: "reader-used-by-profiles",
    },
    {
      used: "nothing",
      reader: { ...READERS[0]!, usedBy: [], profiles: [] },
      line: "reader-used-by-none",
    },
  ])("renders the edit dialog of a reader used by $used accessibly", async ({ reader, line }) => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi({ listReaders: vi.fn().mockResolvedValue([reader]) }),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
        canChangeProfiles: true,
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=edit-r-1]")!
      .click();
    await flush(el);
    expect(el.shadowRoot!.querySelector(`[data-test=${line}]`)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reader-device-profiles]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders a reader's QR label accessibly", async () => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi(),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=qr-label-r-1]")!
      .click();
    await flush(el);
    await vi.waitFor(() => {
      const label = el.shadowRoot!.querySelector("dashboard-equipment-qr-label");
      if (!label?.shadowRoot?.querySelector("[data-test=equipment-label-qr]"))
        throw new Error("label");
    });
    await expectNoA11yViolations(host);
  });

  it("renders bill recovery rows and the manager attestation form accessibly", async () => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi({
          listStuckBillPayments: vi.fn().mockResolvedValue([
            {
              billPaymentId: "bp-1",
              workingOrderId: "wo-1",
              orderNumber: 12,
              label: "Terrace 3",
              source: "device",
              deviceId: "device-1",
              deviceName: "Bar till",
              method: "card",
              applied: "12.50",
              tip: "0.00",
              startedAt: "2026-09-26T10:05:00.000Z",
              provider: "acme",
              providerState: "failed",
            },
          ]),
          listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
          listStuckBillRefunds: vi.fn().mockResolvedValue([]),
        }),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
        surface: "checks",
      },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=check-bill-payment-bp-1]")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=bill-check-dialog]")!.dispatchEvent(
      new CustomEvent("wt-close"),
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=attest-bill-payment-bp-1]")!.click();
    await flush(el);
    const record = el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-bill-attest]")!;
    expect(record.getAttribute("variant")).toBe("secondary");
    expect(record.hasAttribute("disabled")).toBe(true);
    await expectNoA11yViolations(host);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=bill-attest-note]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Provider confirmed" } }),
    );
    await flush(el);
    expect(record.getAttribute("variant")).toBe("primary");
    expect(record.hasAttribute("disabled")).toBe(false);
    await expectNoA11yViolations(host);
    record.click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it.each(["en", "es-ES"] as const)(
    "renders the held card payments list accessibly (%s)",
    async (locale) => {
      setLocale(locale);
      const { el, host } = await mountWidget<PaymentsScreen>(
        "dashboard-payments-screen",
        {
          api: stubApi({
            listHeldPayments: vi.fn().mockResolvedValue([
              {
                paymentId: "h-1",
                paymentRef: "pi_1",
                provider: "acme",
                orderNumber: 57,
                settledAt: "2026-07-01T19:40:00.000Z",
                amount: "10.00",
                providerAmount: "12.50",
              },
            ]),
          }),
          request: vi.fn() as unknown as PaymentsScreen["request"],
          panels: PANELS,
          surface: "checks",
        },
        theme,
      );
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=held-payment-h-1]")).not.toBeNull();
      await expectNoA11yViolations(host);
    },
  );

  it("renders the Record what was done dialog accessibly, empty, refused and filled", async () => {
    const { el, host } = await mountWidget<PaymentsScreen>(
      "dashboard-payments-screen",
      {
        api: stubApi({
          listHeldPayments: vi.fn().mockResolvedValue([
            {
              paymentId: "h-1",
              paymentRef: "pi_1",
              provider: "acme",
              orderNumber: 57,
              settledAt: "2026-07-01T19:40:00.000Z",
              amount: "10.00",
              providerAmount: "12.50",
            },
          ]),
          recordHeldOutcome: vi.fn().mockRejectedValue({ code: "pin.invalid" }),
        }),
        request: vi.fn() as unknown as PaymentsScreen["request"],
        panels: PANELS,
        surface: "checks",
      },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=record-held-h-1]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=held-outcome-dialog]")).not.toBeNull();
    await expectNoA11yViolations(host);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=held-outcome-pin]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "1234" } }),
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-held-outcome]")!.click();
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "[data-test=held-outcome-outcome]",
      )!.error,
    ).not.toBe("");
    await expectNoA11yViolations(host);
    await chooseOption(
      el.shadowRoot!.querySelector("[data-test=held-outcome-outcome]")!,
      "refunded_at_provider",
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-held-outcome]")!.click();
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[data-test=held-outcome-pin]")!
        .error,
    ).not.toBe("");
    await expectNoA11yViolations(host);
  });
});
