import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { PaymentProviderRow, ReaderRow } from "../api/payments-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { PaymentsScreen } from "./payments-screen.js";
import "./payments-screen.js";

const reader: ReaderRow = {
  printsOwnSlipAutomatically: false,
  id: "counter",
  provider: "acme",
  name: "Counter",
  active: true,
  canEnable: true,
  profiles: [],
  usedBy: [],
};

function api(readers: ReaderRow[] = [reader], overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getPaymentSettings: vi.fn().mockResolvedValue({
      tipsEnabled: false,
      testProviders: false,
      testProvidersAvailable: false,
      revision: 0,
    }),
    listPaymentProviders: vi.fn().mockResolvedValue([]),
    listReaders: vi.fn().mockResolvedValue(readers),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    readerStatus: vi.fn().mockResolvedValue({ online: false }),
    availableReaders: vi.fn().mockResolvedValue([]),
    listStuckBillPayments: vi.fn().mockResolvedValue([]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds: vi.fn().mockResolvedValue([]),
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}

beforeEach(() => {
  setLocale("en");
  history.replaceState(null, "", "/payments");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe("Card readers tools", () => {
  it.each([
    {
      readers: [reader],
      providers: [{ providerId: "acme", state: "not_connected" }],
    },
  ])(
    "keeps reader controls and provider setup available without connected providers ($readers)",
    async ({ readers, providers }) => {
      const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
        api: api(readers, { listPaymentProviders: vi.fn().mockResolvedValue(providers) }),
        panels: [],
        onboardingIntent: "prepare",
      });
      await vi.waitFor(() =>
        expect(
          el
            .shadowRoot!.querySelector("wt-data-table")
            ?.shadowRoot?.querySelector(".table-loading"),
        ).toBeNull(),
      );
      expect(el.shadowRoot!.querySelector("wt-tabs")).toBeNull();
      const settings = el.shadowRoot!.querySelector("dashboard-payments-settings");
      expect(settings).not.toBeNull();
      const section = el.shadowRoot!.querySelector("[data-test=readers-section]")!;
      expect(section.querySelector("wt-data-table")?.getAttribute("aria-label")).toBe(
        "Card readers",
      );
      expect(settings!.nextElementSibling).toBe(section);
      expect(el.shadowRoot!.querySelector("h2")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=refresh-readers]")).toBeNull();
      const connect = el.shadowRoot!.querySelector<HTMLElement>("[data-test=connect-provider]")!;
      expect(connect.getAttribute("variant")).toBe("secondary");
      const link = page.getByRole("link", { name: "Connect a card provider" });
      await expect
        .element(link)
        .toHaveAttribute("href", "/modules/view/card-providers/state/all/return-to/card-readers");
      expect(el.shadowRoot!.querySelector("[data-test=card-provider-needed]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=add-reader]")).toBeNull();
    },
  );

  it("puts one box in the table's place when no provider is connected and there are no readers", async () => {
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([], {
        listPaymentProviders: vi
          .fn()
          .mockResolvedValue([{ providerId: "acme", state: "not_connected" }]),
      }),
      panels: [],
      onboardingIntent: "prepare",
    });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector("[data-test=card-provider-needed]")).not.toBeNull(),
    );
    const region = page.getByRole("region", { name: "Connect your card provider first" });
    expect(region.elements()).toHaveLength(1);
    const box = root.querySelector("[data-test=card-provider-needed]")!;
    const heading = box.querySelector("h2")!;
    expect(heading.textContent!.trim()).toBe("Connect your card provider first");
    expect(heading.slot).toBe("header");
    const body = box.querySelector("p")!;
    const probe = document.createElement("span");
    probe.style.fontSize = "var(--wt-font-size-lg)";
    probe.style.fontWeight = "var(--wt-font-weight-bold)";
    body.append(probe);
    const style = getComputedStyle(heading);
    expect(style.color).toBe(getComputedStyle(body).color);
    expect(style.fontSize).toBe(getComputedStyle(probe).fontSize);
    expect(style.fontWeight).toBe(getComputedStyle(probe).fontWeight);
    probe.remove();
    expect(box.querySelector("p")?.textContent?.trim()).toBe(
      "Card readers take card payments at the till. Connect your SumUp or Stripe account, then come back here to add your readers.",
    );
    const connect = box.querySelector<HTMLElement>("[data-test=connect-provider]")!;
    expect(connect.getAttribute("variant")).toBe("primary");
    const link = page.getByRole("link", { name: "Connect a card provider" });
    await expect
      .element(link)
      .toHaveAttribute("href", "/modules/view/card-providers/state/all/return-to/card-readers");
    expect(root.querySelector("wt-data-table")).toBeNull();
    expect(root.querySelector("[data-test=add-reader]")).toBeNull();
    expect(root.querySelector("dashboard-payments-settings")).not.toBeNull();
    expect(root.querySelector("dashboard-other-card-machines")).not.toBeNull();
  });

  it("keeps the table, not the box, while the reader read is pending and after it fails", async () => {
    let reject!: (reason: unknown) => void;
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([], {
        listReaders: vi.fn(
          () =>
            new Promise<ReaderRow[]>((_resolve, no) => {
              reject = no;
            }),
        ),
      }),
      panels: [],
    });
    const root = el.shadowRoot!;
    const table = () => root.querySelector("wt-data-table");
    await vi.waitFor(() =>
      expect(table()?.shadowRoot?.querySelector(".table-loading")).toBeInstanceOf(HTMLElement),
    );
    await vi.waitFor(() =>
      expect(root.querySelector("[data-test=connect-provider]")).not.toBeNull(),
    );
    expect(root.querySelector("[data-test=card-provider-needed]")).toBeNull();
    expect(table()).not.toBeNull();
    reject({ code: "server.internal" });
    await vi.waitFor(() =>
      expect(table()?.shadowRoot?.querySelector("[data-first-read-retry]")).toBeInstanceOf(
        HTMLElement,
      ),
    );
    expect(root.querySelector("[data-test=card-provider-needed]")).toBeNull();
  });

  it("keeps the table, not the box, while Try again reads an empty list again", async () => {
    const liveData = new LiveData();
    let answer!: (rows: ReaderRow[]) => void;
    const listReaders = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockImplementationOnce(
        () =>
          new Promise<ReaderRow[]>((resolve) => {
            answer = resolve;
          }),
      );
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([], { liveData, listReaders } as Partial<DashboardApi>),
      panels: [],
    });
    const root = el.shadowRoot!;
    const box = () => root.querySelector("[data-test=card-provider-needed]");
    const table = () => root.querySelector("wt-data-table");
    await vi.waitFor(() => expect(box()).toBeInstanceOf(HTMLElement));
    liveData.refresh();
    await vi.waitFor(() =>
      expect(table()?.shadowRoot?.querySelector("[data-first-read-retry]")).toBeInstanceOf(
        HTMLElement,
      ),
    );
    expect(box()).toBeNull();
    const retry = table()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      '[data-stage="unreachable"] [data-first-read-retry]',
    )!;
    retry.click();
    await vi.waitFor(() => expect(listReaders).toHaveBeenCalledTimes(3));
    await el.updateComplete;
    expect(box()).toBeNull();
    await table()!.updateComplete;
    expect(table()!.shadowRoot!.querySelector("[data-first-read-retry]")).toBe(retry);
    expect(retry.loading).toBe(true);
    expect(table()!.shadowRoot!.querySelector(".empty")).toBeNull();
    answer([]);
    await vi.waitFor(() => expect(box()).toBeInstanceOf(HTMLElement));
    expect(table()).toBeNull();
  });

  it("closes the provider choice, focusing Connect a card provider, once no provider is connected", async () => {
    const liveData = new LiveData();
    const listPaymentProviders = vi
      .fn()
      .mockResolvedValueOnce([
        { providerId: "acme", state: "connected" },
        { providerId: "zeta", state: "connected" },
      ])
      .mockResolvedValue([
        { providerId: "acme", state: "not_connected" },
        { providerId: "zeta", state: "not_connected" },
      ]);
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([], { liveData, listPaymentProviders } as Partial<DashboardApi>),
      panels: [],
    });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(
        root
          .querySelector("[data-test=add-reader]")
          ?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.disabled,
      ).toBe(false),
    );
    root.querySelector<HTMLElement>("[data-test=add-reader]")!.click();
    await vi.waitFor(() =>
      expect(root.querySelector("[data-test=choose-reader-provider]")).toBeInstanceOf(HTMLElement),
    );
    liveData.refresh();
    await vi.waitFor(() =>
      expect(root.querySelector("[data-test=card-provider-needed]")).toBeInstanceOf(HTMLElement),
    );
    await vi.waitFor(() =>
      expect(root.querySelector("[data-test=choose-reader-provider]")).toBeNull(),
    );
    const connect = root.querySelector<HTMLElement>(
      "[data-test=card-provider-needed] [data-test=connect-provider]",
    )!;
    await vi.waitFor(() => expect(root.activeElement).toBe(connect));
  });

  it("keeps the provider choice open, with the one choice left, when a second provider disconnects", async () => {
    const liveData = new LiveData();
    const listPaymentProviders = vi
      .fn()
      .mockResolvedValueOnce([
        { providerId: "acme", state: "connected" },
        { providerId: "zeta", state: "connected" },
      ])
      .mockResolvedValue([
        { providerId: "acme", state: "connected" },
        { providerId: "zeta", state: "not_connected" },
      ]);
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([], { liveData, listPaymentProviders } as Partial<DashboardApi>),
      panels: [],
    });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(
        root
          .querySelector("[data-test=add-reader]")
          ?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.disabled,
      ).toBe(false),
    );
    root.querySelector<HTMLElement>("[data-test=add-reader]")!.click();
    const choice = () => root.querySelector("[data-test=choose-reader-provider]");
    await vi.waitFor(() =>
      expect(choice()?.querySelector("[data-test=add-reader-zeta]")).toBeInstanceOf(HTMLElement),
    );
    liveData.refresh();
    await vi.waitFor(() => expect(listPaymentProviders).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(choice()?.querySelector("[data-test=add-reader-zeta]")).toBeNull(),
    );
    expect(choice()).toBeInstanceOf(HTMLElement);
    expect(
      [...choice()!.querySelectorAll("[data-test^=add-reader-]")].map((button) =>
        button.getAttribute("data-test"),
      ),
    ).toEqual(["add-reader-acme"]);
  });

  it.each([
    { focus: "on Try again", expected: "connect" },
    { focus: "nowhere", expected: "nothing" },
    { focus: "moved to the title while the read was open", expected: "title" },
  ] as const)(
    "focuses $expected when Try again finds no readers, with focus $focus",
    async ({ focus, expected }) => {
      const liveData = new LiveData();
      let answer!: (rows: ReaderRow[]) => void;
      const listReaders = vi
        .fn()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockImplementationOnce(
          () =>
            new Promise<ReaderRow[]>((resolve) => {
              answer = resolve;
            }),
        );
      const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
        api: api([], { liveData, listReaders } as Partial<DashboardApi>),
        panels: [],
      });
      const root = el.shadowRoot!;
      const box = () => root.querySelector("[data-test=card-provider-needed]");
      await vi.waitFor(() => expect(box()).toBeInstanceOf(HTMLElement));
      liveData.refresh();
      const retry = () =>
        root
          .querySelector("wt-data-table")
          ?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
      await vi.waitFor(() => expect(retry()).toBeInstanceOf(HTMLElement));
      if (focus !== "nowhere") retry()!.focus();
      retry()!.click();
      await vi.waitFor(() => expect(listReaders).toHaveBeenCalledTimes(3));
      const title = root.querySelector<HTMLElement>("h1")!;
      if (focus === "moved to the title while the read was open") title.focus();
      answer([]);
      await vi.waitFor(() => expect(box()).toBeInstanceOf(HTMLElement));
      const connect = box()!.querySelector<HTMLElement>("[data-test=connect-provider]")!;
      if (expected === "connect") await vi.waitFor(() => expect(root.activeElement).toBe(connect));
      else {
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(root.activeElement).toBe(expected === "title" ? title : null);
      }
    },
  );

  it("says there are no readers yet, with Add beside the title, once a provider is connected", async () => {
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([], {
        listPaymentProviders: vi
          .fn()
          .mockResolvedValue([{ providerId: "acme", state: "connected" }]),
      }),
      panels: [],
    });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(
        root
          .querySelector("[data-test=add-reader]")
          ?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.disabled,
      ).toBe(false),
    );
    const table = root.querySelector("wt-data-table")!;
    await vi.waitFor(() =>
      expect(table.shadowRoot!.querySelector(".empty")?.textContent).toContain(
        "No card readers yet.",
      ),
    );
    const hint = table.querySelector("[slot=empty-action]");
    expect(hint?.textContent?.trim()).toBe("Press Add a card reader to pair your first one.");
    expect(root.querySelector("[data-test=card-provider-needed]")).toBeNull();
    expect(root.querySelector("[data-test=connect-provider]")).toBeNull();
  });
});

const readerReads = [
  "getPaymentSettings",
  "listPaymentProviders",
  "listReaders",
  "listReaderHolders",
  "readerStatus",
] as const;
const recoveryReads = [
  "listStuckBillPayments",
  "listStuckTenderRefunds",
  "listStuckBillRefunds",
  "listAbandonedRefunds",
  "listHeldPayments",
] as const;

it.each(["readers", "checks"] as const)(
  "loads only the initial reads owned by the %s page",
  async (surface) => {
    const client = api();
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: client,
      panels: [],
      surface,
      onboardingIntent: "prepare",
    });
    const allowed = surface === "readers" ? readerReads : recoveryReads;
    const excluded = surface === "readers" ? recoveryReads : readerReads;
    await vi.waitFor(() => {
      for (const name of allowed) expect(client[name]).toHaveBeenCalledTimes(1);
    });
    await Promise.all(allowed.map((name) => vi.mocked(client[name]).mock.results[0]!.value));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    for (const name of excluded) expect(client[name]).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe(
      surface === "checks" ? "Check card payments" : "Card readers",
    );
    expect(el.shadowRoot!.querySelector("[data-test=readers-section]") !== null).toBe(
      surface === "readers",
    );
    const comparison = page.getByRole("button", { name: t("payments.backup.title"), exact: true });
    expect(comparison.elements()).toHaveLength(surface === "checks" ? 1 : 0);
  },
);

const connected: PaymentProviderRow = { providerId: "acme", state: "connected" };

it("opens discovery from the top Add a card reader for the only connected provider, without a panel", async () => {
  const client = api([], {
    listPaymentProviders: vi
      .fn()
      .mockResolvedValue([connected, { providerId: "zeta", state: "not_connected" }]),
  });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: client,
    panels: [],
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() =>
    expect(
      root
        .querySelector("[data-test=add-reader]")
        ?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.disabled,
    ).toBe(false),
  );
  await vi.waitFor(() => expect(root.querySelector("wt-data-table")).not.toBeNull());
  const add = root.querySelector<HTMLElement>("[data-test=add-reader]")!;
  expect(
    add.compareDocumentPosition(root.querySelector("wt-data-table")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(root.querySelector("[data-test=connect-provider]")).toBeNull();
  add.click();
  await vi.waitFor(() => expect(root.querySelector("[data-test=reader-discovery]")).not.toBeNull());
  expect(client.availableReaders).toHaveBeenCalledExactlyOnceWith("acme");
  expect(root.querySelector("[data-test=choose-reader-provider]")).toBeNull();
});

it("asks which connected provider to discover", async () => {
  const client = api([], {
    listPaymentProviders: vi
      .fn()
      .mockResolvedValue([
        connected,
        { ...connected, providerId: "zeta" },
        { providerId: "other", state: "not_connected" },
      ]),
  });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: client,
    panels: [],
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() =>
    expect(
      root
        .querySelector("[data-test=add-reader]")
        ?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.disabled,
    ).toBe(false),
  );
  root.querySelector<HTMLElement>("[data-test=add-reader]")!.click();
  await el.updateComplete;
  const choice = root.querySelector("[data-test=choose-reader-provider]")!;
  expect(choice).not.toBeNull();
  expect(client.availableReaders).not.toHaveBeenCalled();
  expect(choice.querySelector("[data-test=add-reader-other]")).toBeNull();
  expect(choice.querySelector("a")).toBeNull();
  choice.querySelector<HTMLElement>("[data-test=add-reader-zeta]")!.click();
  await vi.waitFor(() => expect(root.querySelector("[data-test=reader-discovery]")).not.toBeNull());
  expect(client.availableReaders).toHaveBeenCalledExactlyOnceWith("zeta");
  expect(root.querySelector("[data-test=choose-reader-provider]")).toBeNull();
});

it("returns focus to Add a card reader when the provider choice is cancelled", async () => {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: api([], {
      listPaymentProviders: vi
        .fn()
        .mockResolvedValue([connected, { ...connected, providerId: "zeta" }]),
    }),
    panels: [],
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() =>
    expect(
      root
        .querySelector("[data-test=add-reader]")
        ?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.disabled,
    ).toBe(false),
  );
  const add = root.querySelector<HTMLElement>("[data-test=add-reader]")!;
  add.focus();
  add.click();
  await vi.waitFor(() =>
    expect(root.querySelector("[data-test=choose-reader-provider]")).toBeInstanceOf(HTMLElement),
  );
  root
    .querySelector<HTMLElement>("[data-test=choose-reader-provider] wt-button[slot=cancel]")!
    .click();
  await vi.waitFor(() =>
    expect(root.querySelector("[data-test=choose-reader-provider]")).toBeNull(),
  );
  await vi.waitFor(() => expect(root.activeElement).toBe(add));
});

it("keeps Add unavailable while the provider read is pending or failed, without claiming there are no providers", async () => {
  let reject!: (reason: unknown) => void;
  const client = api([], {
    listPaymentProviders: vi.fn(
      () =>
        new Promise<PaymentProviderRow[]>((_resolve, no) => {
          reject = no;
        }),
    ),
  });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: client,
    panels: [],
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() => expect(client.listPaymentProviders).toHaveBeenCalled());
  const add = () =>
    root
      .querySelector("[data-test=add-reader]")
      ?.shadowRoot?.querySelector<HTMLButtonElement>("button");
  expect(add()?.disabled).toBe(true);
  expect(root.querySelector("[data-test=connect-provider]")).toBeNull();
  reject({ code: "server.internal" });
  await vi.waitFor(() => expect(root.querySelector("[role=alert]")).not.toBeNull());
  expect(add()?.disabled).toBe(true);
  expect(root.querySelector("[data-test=connect-provider]")).toBeNull();
  expect(client.availableReaders).not.toHaveBeenCalled();
});

it.each([
  { state: "connected", note: false },
  { state: "not_connected", note: true },
] as const)(
  "places other card machines after the readers and tells them SumUp is $state",
  async ({ state, note }) => {
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: api([reader], {
        listPaymentProviders: vi.fn().mockResolvedValue([{ providerId: "sumup", state }]),
        getOtherCardMachines: vi.fn().mockResolvedValue({
          otherCardMachines: [{ id: "m1", name: "Terrace", paysInto: "connected_account" }],
          revision: 0,
        }),
      }),
      panels: [],
      onboardingIntent: "prepare",
    });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("dashboard-payments-settings")).not.toBeNull(),
    );
    const machines = el.shadowRoot!.querySelector("dashboard-other-card-machines")!;
    const section = el.shadowRoot!.querySelector("[data-test=readers-section]")!;
    expect(el.shadowRoot!.querySelector("dashboard-payments-settings")!.nextElementSibling).toBe(
      section,
    );
    expect(section.nextElementSibling).toBe(machines);
    await vi.waitFor(() => expect(machines.sumUpConnected).toBe(!note));
    await vi.waitFor(() => expect(machines.shadowRoot!.querySelector("wt-input")).not.toBeNull());
    await vi.waitFor(() =>
      expect(machines.shadowRoot!.textContent!.includes("SumUp is not connected")).toBe(note),
    );
  },
);

it("says nothing about SumUp's connection while the provider read is pending or failed", async () => {
  let reject!: (reason: unknown) => void;
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: api([reader], {
      listPaymentProviders: vi.fn(
        () =>
          new Promise<PaymentProviderRow[]>((_resolve, no) => {
            reject = no;
          }),
      ),
      getOtherCardMachines: vi.fn().mockResolvedValue({
        otherCardMachines: [{ id: "m1", name: "Terrace", paysInto: "connected_account" }],
        revision: 0,
      }),
    }),
    panels: [],
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() =>
    expect(
      root.querySelector("dashboard-other-card-machines")?.shadowRoot?.querySelector("wt-input"),
    ).not.toBeNull(),
  );
  const machines = root.querySelector("dashboard-other-card-machines")!;
  await machines.updateComplete;
  expect(machines.shadowRoot!.textContent).not.toContain("SumUp is not connected");
  reject({ code: "server.internal" });
  await vi.waitFor(() => expect(root.querySelector("[role=alert]")).not.toBeNull());
  await machines.updateComplete;
  expect(machines.shadowRoot!.textContent).not.toContain("SumUp is not connected");
});

it("drops the SumUp note when a later provider read fails", async () => {
  const liveData = new LiveData();
  const listPaymentProviders = vi
    .fn()
    .mockResolvedValueOnce([{ providerId: "sumup", state: "not_connected" }])
    .mockRejectedValue({ code: "server.internal" });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: api([reader], {
      liveData,
      listPaymentProviders,
      getOtherCardMachines: vi.fn().mockResolvedValue({
        otherCardMachines: [{ id: "m1", name: "Terrace", paysInto: "connected_account" }],
        revision: 0,
      }),
    } as Partial<DashboardApi>),
    panels: [],
  });
  const root = el.shadowRoot!;
  const note = () =>
    root.querySelector("dashboard-other-card-machines")?.shadowRoot?.textContent ?? "";
  await vi.waitFor(() => expect(note()).toContain("SumUp is not connected"));
  liveData.refresh();
  await vi.waitFor(() => expect(listPaymentProviders).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(root.querySelector("[role=alert]")).not.toBeNull());
  await vi.waitFor(() => expect(note()).not.toContain("SumUp is not connected"));
});

it("leaves the same section's gap between each heading and what is drawn above it", async () => {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: api([reader], {
      getPaymentSettings: vi.fn().mockResolvedValue({
        tipsEnabled: false,
        testProviders: true,
        testProvidersAvailable: true,
        revision: 0,
      }),
      getOtherCardMachines: vi.fn().mockResolvedValue({ otherCardMachines: [], revision: 0 }),
    }),
    panels: [],
    onboardingIntent: "prepare",
  });
  const root = el.shadowRoot!;
  const inside = (host: string, selector: string) =>
    root.querySelector(host)?.shadowRoot?.querySelector(selector) ?? null;
  await vi.waitFor(() => {
    expect(inside("dashboard-payments-settings", "wt-form-actions wt-button")).not.toBeNull();
    expect(inside("dashboard-other-card-machines", "h2")).not.toBeNull();
  });
  const readers = root.querySelector("[data-test=readers-section]")!.getBoundingClientRect();
  const settingsSave = inside(
    "dashboard-payments-settings",
    "wt-form-actions wt-button",
  )!.getBoundingClientRect();
  const machinesHeading = inside("dashboard-other-card-machines", "h2")!.getBoundingClientRect();
  const sectionGap = Number.parseFloat(
    getComputedStyle(el).getPropertyValue("--wt-space-5").trim() || "NaN",
  );
  expect(sectionGap).toBeGreaterThan(0);
  expect(readers.top - settingsSave.bottom).toBe(sectionGap);
  expect(machinesHeading.top - readers.bottom).toBe(sectionGap);
});

it("leaves the same section's gap above the readers when the test-accounts box shows a settings refusal", async () => {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: api([reader], {
      getPaymentSettings: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      getOtherCardMachines: vi.fn().mockResolvedValue({ otherCardMachines: [], revision: 0 }),
    }),
    panels: [],
    onboardingIntent: "prepare",
  });
  const root = el.shadowRoot!;
  const inside = (selector: string) =>
    root.querySelector("dashboard-payments-settings")?.shadowRoot?.querySelector(selector) ?? null;
  await vi.waitFor(() => {
    expect(
      inside('[data-test=read-error] [data-stage="failed"] [data-first-read-retry]'),
    ).not.toBeNull();
    expect(root.querySelector("[data-test=readers-section]")).not.toBeNull();
  });
  expect(inside("wt-form-actions")).toBeNull();
  const readers = root.querySelector("[data-test=readers-section]")!.getBoundingClientRect();
  const notice = inside("[data-test=read-error]")!.getBoundingClientRect();
  const sectionGap = Number.parseFloat(
    getComputedStyle(el).getPropertyValue("--wt-space-5").trim() || "NaN",
  );
  expect(sectionGap).toBeGreaterThan(0);
  expect(readers.top - notice.bottom).toBe(sectionGap);
});

it("puts the test-accounts box straight under the simulated banner, at the top of the page", async () => {
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: api([reader], {
      getPaymentSettings: vi.fn().mockResolvedValue({
        tipsEnabled: false,
        testProviders: false,
        testProvidersAvailable: true,
        revision: 0,
      }),
    }),
    panels: [],
    onboardingIntent: "prepare",
  });
  const root = el.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("[data-test=simulator-banner]")).not.toBeNull());
  const settings = root.querySelector("dashboard-payments-settings")!;
  expect(root.querySelector("[data-test=simulator-banner]")!.nextElementSibling).toBe(settings);
  expect(settings.nextElementSibling).toBe(root.querySelector("[data-test=readers-section]"));
  await vi.waitFor(() =>
    expect(settings.shadowRoot!.querySelector("h2")?.textContent).toBe("Settings"),
  );
});

it.each(["demo", "live", undefined] as const)(
  "on a box set up for %s, draws no test-accounts box and never reads payment settings",
  async (onboardingIntent) => {
    const client = api([reader]);
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api: client,
      panels: [],
      onboardingIntent,
    });
    await vi.waitFor(() => expect(client.listReaders).toHaveBeenCalled());
    await vi.mocked(client.listReaders).mock.results[0]!.value;
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=readers-section]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-payments-settings")).toBeNull();
    expect(client.getPaymentSettings).not.toHaveBeenCalled();
  },
);
