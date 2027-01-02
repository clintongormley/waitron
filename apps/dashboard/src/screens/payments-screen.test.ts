import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { html } from "lit";
import type { CardProviderPanel } from "@waitron/dashboard-kit";
import {
  createRequest,
  LiveData,
  readFailureText,
  registerCatalogue,
  type FetchLike,
} from "@waitron/dashboard-kit";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { regionalDashboardCatalogues } from "../i18n/strings.js";
import { guideHref } from "../help-guide.js";
import { formatRecentMinute } from "../date-utils.js";
import type { DashboardApi } from "../api/client.js";
import type {
  OtherCardMachinesView,
  PaymentProviderRow,
  ReaderRow,
  ReaderStatusView,
} from "../api/payments-api.js";
import { cleanupWidgets, computedColour, mountWidget } from "../widgets/test-helpers.js";
import { rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  chooseOptions,
  expectRowMenusOnScreen,
  formMessageOf,
  tableSearchInput,
} from "@waitron/ui/src/test-helpers.js";
import "./payments-screen.js";
import { PaymentsScreen } from "./payments-screen.js";
import { formatEquipmentCode, formatRelativeTime } from "@waitron/shared";
import type { WtDialog } from "@waitron/ui";
import { decodeQrImage } from "../testing/decode-qr.js";
import type { EquipmentQrLabel } from "../widgets/equipment-qr-label.js";

beforeEach(() => setLocale("en"));
// The readers table draws phone rows at 48 rem wide or less; the browser opens narrower than that.
beforeEach(() => page.viewport(1280, 900));
const clearReaderView = () => sessionStorage.removeItem("waitron.payments.readers.table");
beforeEach(() => {
  localStorage.removeItem("waitron.payments.readers.table:columns");
  clearReaderView();
});
afterEach(cleanupWidgets);
afterEach(clearReaderView);

registerCatalogue({
  en: { "test.acme.name": "Acme Pay", "test.zeta.name": "Zeta Pay", "test.pattern.name": "Pay $&" },
  es: { "test.acme.name": "Acme Pay", "test.zeta.name": "Zeta Pay", "test.pattern.name": "Pay $&" },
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
    html`<div data-test="fake-add-reader-${providerId}">
      <button
        data-test="fake-added-${providerId}"
        @click=${() => ctx.onAdded({ id: "r-2", name: "Garden terminal" })}
      >
        added
      </button>
      <button data-test="fake-close-${providerId}" @click=${() => ctx.onClose()}>close</button>
    </div>`,
});

const PANELS: CardProviderPanel[] = [
  fakePanel("acme", "test.acme.name"),
  fakePanel("zeta", "test.zeta.name"),
];

const PROVIDERS: PaymentProviderRow[] = [
  { providerId: "acme", state: "connected" },
  { providerId: "zeta", state: "not_connected" },
];

// The Provider column shows only while more than one provider is connected.
const BOTH_CONNECTED: PaymentProviderRow[] = PROVIDERS.map((provider) => ({
  ...provider,
  state: "connected",
}));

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
      { name: "Terrace till", fromProfile: false },
    ],
  },
];

const NINE_READERS: ReaderRow[] = Array.from({ length: 9 }, (_, index) => ({
  ...READERS[0]!,
  id: `r-${index + 1}`,
  name: `Reader ${index + 1}`,
}));

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listPaymentProviders: vi.fn().mockResolvedValue(PROVIDERS),
    listReaders: vi.fn().mockResolvedValue(READERS),
    listReaderHolders: vi.fn().mockResolvedValue([]),
    readerStatus: vi
      .fn()
      .mockResolvedValue({ printsOwnSlipAutomatically: false, online: true } as ReaderStatusView),
    disconnectPaymentProvider: vi.fn().mockResolvedValue(undefined),
    saveReader: vi.fn().mockResolvedValue(undefined),
    availableReaders: vi.fn().mockResolvedValue([]),
    adoptReader: vi.fn().mockResolvedValue({ id: "r-2", status: "paired" }),
    listStuckBillPayments: vi.fn().mockResolvedValue([]),
    listStuckTenderRefunds: vi.fn().mockResolvedValue([]),
    listStuckBillRefunds: vi.fn().mockResolvedValue([]),
    listAbandonedRefunds: vi.fn().mockResolvedValue([]),
    listHeldPayments: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}

// The browser answers a Web Lock request asynchronously, and where Web Locks exist a status read
// asks for one before it starts. Every request this document makes is tracked, so a test can wait
// until each one is either granted or queued behind one of this document's own callbacks that
// still holds its lock. No timer is involved, so the wait also works under fake timers.
const lockManager = navigator.locks;
const requestLock = lockManager.request.bind(lockManager);
const waitingLocks = new Set<{ name: string }>();
const heldLocks = new Map<string, number>();
let lockWatchers: (() => void)[] = [];

function lockStateChanged(): void {
  const watchers = lockWatchers;
  lockWatchers = [];
  for (const watcher of watchers) watcher();
}

Object.defineProperty(lockManager, "request", {
  configurable: true,
  value: (
    name: string,
    optionsOrCallback: LockOptions | LockGrantedCallback<unknown>,
    maybeCallback?: LockGrantedCallback<unknown>,
  ) => {
    const options = typeof optionsOrCallback === "function" ? {} : optionsOrCallback;
    const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback!;
    const waiting = { name };
    const stopWaiting = () => {
      waitingLocks.delete(waiting);
      lockStateChanged();
    };
    waitingLocks.add(waiting);
    options.signal?.addEventListener("abort", stopWaiting);
    const granted = requestLock(name, options, async (lock) => {
      heldLocks.set(name, (heldLocks.get(name) ?? 0) + 1);
      stopWaiting();
      try {
        return await callback(lock);
      } finally {
        heldLocks.set(name, heldLocks.get(name)! - 1);
        lockStateChanged();
      }
    });
    granted.then(stopWaiting, stopWaiting);
    return granted;
  },
});
afterAll(() => Reflect.deleteProperty(lockManager, "request"));

// Checked only after a task boundary, so pending microtasks have run: a callback giving its lock
// back, or a read about to make its request, is not mistaken for a settled state.
async function lockGrantsSettled(): Promise<void> {
  for (;;) {
    await nextTask();
    if (![...waitingLocks].some(({ name }) => !heldLocks.get(name))) return;
    await new Promise<void>((resolve) => lockWatchers.push(resolve));
  }
}

/** The next task, by a route fake timers leave alone. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

async function flush(el: PaymentsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await lockGrantsSettled();
  await el.updateComplete;
}

async function waitForReaderStatusCalls(
  readerStatus: DashboardApi["readerStatus"],
  count: number,
): Promise<void> {
  await vi.waitFor(() => expect(readerStatus).toHaveBeenCalledTimes(count));
}

async function mount(
  api: DashboardApi = stubApi(),
  props: Partial<PaymentsScreen> = {},
): Promise<{ el: PaymentsScreen; host: HTMLElement; api: DashboardApi }> {
  const mounted = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    request: vi.fn() as unknown as PaymentsScreen["request"],
    panels: PANELS,
    ...props,
  });
  await flush(mounted.el);
  return { ...mounted, api };
}

function liveApi(overrides: Partial<DashboardApi> = {}): DashboardApi & { liveData: LiveData } {
  return Object.assign(stubApi(overrides), { liveData: new LiveData() });
}

const q = (el: PaymentsScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);

const qProfile = (el: PaymentsScreen, selector: string) =>
  el
    .shadowRoot!.querySelector("dashboard-equipment-profile-picker")
    ?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;

// The readers data-table renders its cells (row menu, status span) inside its OWN shadow root, so
// a cell selector reaches through the `<wt-data-table>` element the screen hosts.
const qCell = (el: PaymentsScreen, selector: string) =>
  el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelector<HTMLElement>(selector);

const headers = (el: PaymentsScreen) =>
  [...el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelectorAll("thead th")].map(
    (th) => th.textContent!.replace(/[▲▼]/g, "").trim(),
  );

const detailsDialog = (el: PaymentsScreen) =>
  el.shadowRoot!.querySelector("dashboard-reader-details-dialog");
const detailsPart = (el: PaymentsScreen, test: string) =>
  detailsDialog(el)?.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`) ?? null;
const detailsText = (el: PaymentsScreen, test: string) =>
  detailsPart(el, test)?.textContent?.replace(/\s+/g, " ").trim();

describe("payments-screen", () => {
  it("opens without a secure-context random UUID API", async () => {
    const own = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
    Object.defineProperty(crypto, "randomUUID", { configurable: true, value: undefined });
    try {
      expect(() => new PaymentsScreen()).not.toThrow();
      const { el } = await mount();
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online");
    } finally {
      if (own) Object.defineProperty(crypto, "randomUUID", own);
      else Reflect.deleteProperty(crypto, "randomUUID");
    }
  });

  it.each([
    ["en", "Used by", "None"],
    ["es-ES", "Usado por", "Ninguno"],
  ])("shows every configured device name, in %s", async (locale, heading, none) => {
    const readers = [
      { ...READERS[0]!, id: "none", name: "Unused", usedBy: [] },
      {
        ...READERS[0]!,
        id: "two",
        name: "Two tills",
        usedBy: [
          { name: "Bar till", fromProfile: false },
          { name: "Terrace till", fromProfile: false },
        ],
      },
      {
        ...READERS[0]!,
        id: "many",
        name: "Many tills",
        usedBy: [
          { name: "Bar till", fromProfile: false },
          { name: "Terrace till", fromProfile: false },
          { name: "Counter", fromProfile: false },
          { name: "Garden", fromProfile: false },
          { name: "Upstairs", fromProfile: false },
        ],
      },
    ];
    const { el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue(readers) }));
    setLocale(locale);
    el.requestUpdate();
    await flush(el);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.shadowRoot!.querySelector("thead")!.textContent).toContain(heading);
    expect(qCell(el, "[data-test=reader-use-none]")!.textContent).toBe(none);
    expect(qCell(el, "[data-test=reader-use-two]")!.textContent).toBe("Bar till, Terrace till");
    expect(qCell(el, "[data-test=reader-use-many]")!.textContent).toBe(
      "Bar till, Terrace till, Counter, Garden, Upstairs",
    );
    expect(qCell(el, "[data-test=reader-use-many]")!.hasAttribute("title")).toBe(false);
  });

  it("keeps provider setup and state badges off the connected readers page", async () => {
    const { el, api } = await mount();
    expect(api.listPaymentProviders).toHaveBeenCalled();
    expect(q(el, "[data-test=provider-acme]")).toBeNull();
    expect(q(el, "[data-test=provider-state-acme]")).toBeNull();
    expect(q(el, "[data-test=provider-state-zeta]")).toBeNull();
    expect(q(el, "[data-test=fake-connect-zeta]")).toBeNull();
    expect(q(el, "[data-test=disconnect-acme]")).toBeNull();
    expect(q(el, "[data-test=connect-provider]")).toBeNull();
  });

  it("names the provider choices from the registered catalogue", async () => {
    const { el } = await mount(
      stubApi({
        listPaymentProviders: vi
          .fn()
          .mockResolvedValue(PROVIDERS.map((provider) => ({ ...provider, state: "connected" }))),
      }),
    );
    q(el, "[data-test=add-reader]")!.click();
    await flush(el);
    expect(q(el, "[data-test=add-reader-acme]")?.textContent).toContain("Acme Pay");
    expect(q(el, "[data-test=add-reader-zeta]")?.textContent).toContain("Zeta Pay");
  });

  it("renders the readers in a data table with name/provider/status/default-count/actions", async () => {
    const { el, api } = await mount(
      stubApi({ listPaymentProviders: vi.fn().mockResolvedValue(BOTH_CONNECTED) }),
    );

    expect(api.listReaders).toHaveBeenCalled();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    expect(table.shadowRoot!.querySelector("[aria-label]")).not.toBeNull();
    const body = table.shadowRoot!.querySelector("tbody")!;
    expect(body.textContent).toContain("Front counter");
    expect(body.textContent).toContain("Acme Pay");
    expect(body.textContent).toContain("Bar till, Terrace till");
    expect(api.readerStatus).toHaveBeenCalledWith("r-1");
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toContain("Online");
    expect(qCell(el, "[data-test=delete-r-1]")).not.toBeNull();
  });

  it("shows the Galician reader action and connection state", async () => {
    setLocale("gl-ES");
    const { el } = await mount();
    expect(q(el, "[data-test=add-reader]")?.textContent?.trim()).toBe(
      "Engade un lector de tarxetas",
    );
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("En liña");
  });

  it.each(["ca-ES", "ca-ES-valencia"] as const)("words the reader list in %s", async (locale) => {
    setLocale(locale);
    const words: Readonly<Record<string, string>> = {
      ...regionalDashboardCatalogues["ca-ES"],
      ...regionalDashboardCatalogues[locale],
    };
    const { el } = await mount();
    expect
      .soft(q(el, "[data-test=add-reader]")?.textContent?.trim())
      .toBe(words["payments.add_reader"]);
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
      words["payments.reader_status_online"],
    );
    expect(headers(el)).toContain("Usat per");
    expect(qCell(el, "[data-test=delete-r-1]")?.textContent?.trim()).toBe("Elimina…");
  });

  it("offers Delete directly and removes Disable, Enable and the status filter", async () => {
    const { el } = await mount();
    expect(qCell(el, "[data-test=delete-r-1]")?.textContent?.trim()).toBe("Delete…");
    expect(qCell(el, "[data-test=disable-r-1]")).toBeNull();
    expect(qCell(el, "[data-test=enable-r-1]")).toBeNull();
    expect(q(el, "wt-combobox[name=reader-status-filter]")).toBeNull();
  });

  it("offers the reader columns but the name and the actions in a translated column chooser, and remembers a hidden one", async () => {
    // In Spanish, because the table's own default label is the English "Columns".
    setLocale("es-ES");
    const { el } = await mount(
      stubApi({
        listPaymentProviders: vi.fn().mockResolvedValue(BOTH_CONNECTED),
        listReaders: vi.fn().mockResolvedValue(NINE_READERS),
      }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = table.shadowRoot!;
    expect(root.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
      tableDefaultWords(currentLocale()).customiseColumns,
    );
    expect(root.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
      "Personalizar columnas",
    );
    expect(
      [...root.querySelectorAll<HTMLInputElement>("input[data-column]")].map((box) => [
        box.dataset.column,
        box.checked,
      ]),
    ).toEqual([
      ["provider", true],
      ["status", true],
      ["battery", true],
      ["usedBy", true],
      ["lastSeen", true],
    ]);
    const before = headers(el);
    expect(before).toContain(t("payments.reader_col_provider"));
    const box = root.querySelector<HTMLInputElement>('input[data-column="provider"]')!;
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await table.updateComplete;
    expect(headers(el)).toEqual(
      before.filter((text) => text !== t("payments.reader_col_provider")),
    );
    expect(JSON.parse(localStorage.getItem("waitron.payments.readers.table:columns")!)).toEqual({
      provider: false,
    });
  });

  it("opens a connected provider's add-reader dialog and reloads readers on add", async () => {
    const { el, api } = await mount();
    (api.listReaders as ReturnType<typeof vi.fn>).mockClear();

    q(el, "[data-test=add-reader]")!.click();
    await flush(el);
    q(el, "[data-test=pair-new-reader]")!.click();
    await flush(el);
    expect(q(el, "[data-test=fake-add-reader-acme]")).not.toBeNull();

    q(el, "[data-test=fake-added-acme]")!.click();
    await flush(el);
    expect(api.listReaders).toHaveBeenCalled();
  });

  it("keeps discovery closed when successful pairing also emits close", async () => {
    const panel = {
      ...PANELS[0]!,
      renderAddReader: (ctx: Parameters<CardProviderPanel["renderAddReader"]>[0]) =>
        html`<button
          data-test="pair-success-and-close"
          @click=${() => {
            ctx.onAdded({ id: "r-2", name: "Garden terminal" });
            ctx.onClose();
          }}
        >
          Done
        </button>`,
    };
    const { el, api } = await mount(
      stubApi({
        listReaderProfileChoices: vi.fn().mockResolvedValue([
          { id: "till", name: "Till", eligible: true },
          { id: "kitchen", name: "Kitchen", eligible: false },
        ]),
        assignReaderProfiles: vi.fn().mockResolvedValue(undefined),
      }),
      { panels: [panel] },
    );
    q(el, "[data-test=add-reader]")!.click();
    await flush(el);
    q(el, "[data-test=pair-new-reader]")!.click();
    await flush(el);
    q(el, "[data-test=pair-success-and-close]")!.click();
    await flush(el);
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
    expect(api.availableReaders).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(qProfile(el, "[data-test=equipment-profile-till]")).not.toBeNull(),
    );
    expect((qProfile(el, "[data-test=equipment-profile-till]") as HTMLInputElement).checked).toBe(
      true,
    );
    expect(
      (qProfile(el, "[data-test=equipment-profile-kitchen]") as HTMLInputElement).disabled,
    ).toBe(true);
    qProfile(el, "[data-test=save-equipment-profiles]")!.click();
    await vi.waitFor(() =>
      expect(api.assignReaderProfiles).toHaveBeenCalledExactlyOnceWith("r-2", ["till"]),
    );
  });

  it("offers profiles for each reader from the current provider dialog", async () => {
    let pair!: Parameters<CardProviderPanel["renderAddReader"]>[0];
    const panel: CardProviderPanel = {
      ...PANELS[0]!,
      renderAddReader: (ctx) => {
        pair = ctx;
        return html``;
      },
    };
    const assignReaderProfiles = vi.fn().mockResolvedValue(undefined);
    const { el } = await mount(
      stubApi({
        listReaderProfileChoices: vi
          .fn()
          .mockResolvedValue([{ id: "till", name: "Till", eligible: true }]),
        assignReaderProfiles,
      }),
      { panels: [panel] },
    );
    const startPair = async () => {
      q(el, "[data-test=pair-new-reader]")!.click();
      await flush(el);
    };
    await openAdd(el);
    await startPair();
    const departed = pair;
    departed.onClose();
    await flush(el);
    await startPair();
    departed.onAdded({ id: "late", name: "Late terminal" });
    pair.onAdded({ id: "first", name: "First terminal" });
    pair.onAdded({ id: "second", name: "Second terminal" });
    expect(qProfile(el, "[data-test=equipment-profile-picker]")).toBeNull();
    pair.onClose();
    for (const [id, name] of [
      ["first", "First terminal"],
      ["second", "Second terminal"],
    ]) {
      await vi.waitFor(() => {
        const dialog = qProfile(el, "[data-test=equipment-profile-picker]") as WtDialog | null;
        expect(dialog?.heading).toBe(fill("equipment_profiles.reader_paired", { name }));
        expect(dialog?.shadowRoot?.querySelector("dialog")?.open).toBe(true);
      });
      await vi.waitFor(() =>
        expect(qProfile(el, "[data-test=equipment-profile-till]")).not.toBeNull(),
      );
      qProfile(el, "[data-test=save-equipment-profiles]")!.click();
      await vi.waitFor(() => expect(assignReaderProfiles).toHaveBeenCalledWith(id, ["till"]));
    }
    await vi.waitFor(() => expect(qProfile(el, "[data-test=equipment-profile-picker]")).toBeNull());
    expect(assignReaderProfiles).toHaveBeenCalledTimes(2);
  });

  it.each(["success", "failure"])("ignores a superseded status read's late %s", async (outcome) => {
    let resolveOld!: (value: ReaderStatusView) => void;
    let rejectOld!: () => void;
    const oldStatus = new Promise<ReaderStatusView>((resolve, reject) => {
      resolveOld = resolve;
      rejectOld = () => reject(new Error("old read"));
    });
    let reads = 0;
    const { el } = await mount(
      stubApi({
        listReaders: vi
          .fn()
          .mockResolvedValueOnce([...READERS, { ...READERS[0], id: "other" }])
          .mockResolvedValue(READERS),
        readerStatus: vi.fn((id: string) =>
          id === "r-1" && reads++ === 0
            ? oldStatus
            : Promise.resolve({
                printsOwnSlipAutomatically: false,
                online: true,
                batteryPercent: 90,
              }),
        ),
      }),
    );
    qCell(el, "[data-test=edit-other]")!.click();
    await flush(el);
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    await flush(el);
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    expect(qCell(el, "[data-test=reader-battery-r-1]")!.textContent).toBe("90%");
    if (outcome === "success")
      resolveOld({ printsOwnSlipAutomatically: false, online: false, batteryPercent: 10 });
    else rejectOld();
    await flush(el);
    expect(qCell(el, "[data-test=reader-battery-r-1]")!.textContent).toBe("90%");
    expect(qCell(el, "[data-test=reader-status-r-1]")!.textContent).toBe("Online");
  });

  it("keeps an unpaired reader listed with Remove", async () => {
    const { el } = await mount(
      stubApi({
        listReaders: vi
          .fn()
          .mockResolvedValue([{ ...READERS[0], active: false, canEnable: false }]),
      }),
    );
    await flush(el);
    expect(qCell(el, "[data-test=reader-status-r-1]")!.textContent).toBe("Unpaired");
    expect(qCell(el, "[data-test=delete-r-1]")).not.toBeNull();
  });

  it("shows its empty-reader message when there are none", async () => {
    const sentence = async (el: PaymentsScreen) => {
      const table = q(el, "wt-data-table") as HTMLElement & { updateComplete: Promise<unknown> };
      await table.updateComplete;
      return table.shadowRoot!.querySelector(".empty .message")!.textContent;
    };
    const none = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue([]) }));
    expect(await sentence(none.el)).toBe(t("payments.readers_empty"));
  });

  it.each([
    ["prepare", "sumup", true, true, "connected", true],
    ["demo", "sumup", true, true, "connected", false],
    ["live", "sumup", true, true, "connected", false],
    ["prepare", "stripe", true, true, "connected", false],
    ["prepare", "sumup", false, true, "connected", false],
    ["prepare", "sumup", true, false, "connected", false],
    ["prepare", "sumup", true, true, "not_connected", false],
  ] as const)(
    "warns about real reader tests in %s with %s active=%s paired=%s %s",
    async (onboardingIntent, provider, active, canEnable, state, eligible) => {
      const { el } = await mount(
        stubApi({
          readerCheck: vi.fn().mockResolvedValue({ state: "idle" }),
          listReaders: vi.fn().mockResolvedValue([{ ...READERS[0], provider, active, canEnable }]),
          listPaymentProviders: vi.fn().mockResolvedValue([{ providerId: provider, state }]),
        }),
        {
          onboardingIntent,
          simulatedCardPayments: true,
          panels: [fakePanel(provider, "test.acme.name")],
        },
      );
      const action = qCell(el, "[data-test=test-r-1]");
      expect(Boolean(action)).toBe(eligible);
      if (eligible) {
        expect(action!.textContent?.trim()).toBe("Test…");
        expect(action!.previousElementSibling?.getAttribute("data-test")).toBe("details-r-1");
        expect(action!.hasAttribute("disabled")).toBe(false);
        action!.click();
        await el.updateComplete;
        expect(q(el, "dashboard-reader-check-dialog")).not.toBeNull();
      }
      expect(q(el, "[data-test=simulator-banner]")?.textContent?.trim()).toBe(
        eligible
          ? "Order payments are simulated. Testing a card reader charges a real card."
          : t("payments.simulator_banner"),
      );
    },
  );

  it.each(["idle", "running", "finished"])(
    "offline reader test opens only a held result: %s",
    async (state) => {
      const readerCheck = vi.fn().mockResolvedValue({
        state,
        startedAt: "2026-12-26T14:00:00Z",
        charge: "confirmed",
        refund: "confirmed",
      });
      const { el } = await mount(
        stubApi({
          readerCheck,
          listReaders: async () => [
            { ...READERS[0], provider: "sumup", active: true, canEnable: true },
          ],
          listPaymentProviders: vi
            .fn()
            .mockResolvedValue([{ providerId: "sumup", state: "connected" }]),
          readerStatus: vi
            .fn()
            .mockResolvedValue({ printsOwnSlipAutomatically: false, online: false }),
        }),
        {
          onboardingIntent: "prepare",
          simulatedCardPayments: true,
          panels: [fakePanel("sumup", "test.acme.name")],
        },
      );
      const action = qCell(el, "[data-test=test-r-1]")!;
      expect(action.hasAttribute("disabled")).toBe(state === "idle");
      if (state !== "idle") {
        action.click();
        await flush(el);
        const root = q(el, "dashboard-reader-check-dialog")!.shadowRoot!;
        expect(root.textContent).toContain(state === "running" ? "Tap your card" : "works.");
        expect(root.querySelector("[data-test=again], [data-test=charge]")).toBeNull();
      }
      expect(q(el, "[data-test=simulator-banner]")?.textContent).toContain("charges a real card");
    },
  );

  it("shows the banner when card payments use the simulator", async () => {
    const { el } = await mount(stubApi(), { simulatedCardPayments: true });

    expect(q(el, "[data-test=simulator-banner]")).not.toBeNull();
    expect(q(el, "[data-test=provider-state-acme]")).toBeNull();
  });

  it.each([undefined, false, true])(
    "waits for the actual simulator fact and follows it: %s",
    async (simulatedCardPayments) => {
      const { el } = await mount(stubApi(), { simulatedCardPayments });
      expect(q(el, "[data-test=simulator-banner]") !== null).toBe(simulatedCardPayments === true);
    },
  );

  it("hides the banner when payments use real providers", async () => {
    const { el } = await mount(stubApi(), { simulatedCardPayments: false });

    expect(q(el, "[data-test=simulator-banner]")).toBeNull();
  });

  it("shows a localized alert, never a raw code, when the load fails", async () => {
    const api = stubApi({
      listPaymentProviders: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mount(api);

    expect(q(el, "[role=alert]")).not.toBeNull();
    expect(q(el, "[role=alert]")?.textContent).not.toContain("server.internal");
  });

  it("offers one retry when the provider read times out", async () => {
    // A fetch that never answers on its own, and rejects as a real fetch does when it is aborted.
    const fetchImpl = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
    const request = createRequest({ fetchImpl });
    const api = stubApi({
      listPaymentProviders: vi.fn(() =>
        request<PaymentProviderRow[]>("/management-api/payments/providers", "GET"),
      ),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const mounting = mount(api);
      await vi.advanceTimersByTimeAsync(30_000);
      const { el } = await mounting;
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;

      expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
        "Can't reach the box.",
      );
      expect(q(el, "[data-first-read-retry]")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers one retry when the provider read cannot reach the box", async () => {
    const request = createRequest({
      fetchImpl: vi.fn<FetchLike>().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const { el } = await mount(
      stubApi({
        listPaymentProviders: vi.fn(() =>
          request<PaymentProviderRow[]>("/management-api/payments/providers", "GET"),
        ),
      }),
    );

    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      "Can't reach the box.",
    );
    expect(q(el, "[data-first-read-retry]")).not.toBeNull();
  });
});

const VENDOR_READERS = [
  {
    providerRef: "v-1",
    name: "My Reader",
    model: "solo",
    serial: "123",
    status: "available" as const,
  },
  { providerRef: "v-2", name: "Terrace", status: "disabled" as const },
  { providerRef: "v-3", name: "Counter", status: "added" as const },
];
const LISTED_READERS = [
  {
    providerRef: "n-3",
    name: "Bar Solo",
    model: "solo",
    serial: "110012345678",
    status: "added" as const,
  },
  {
    providerRef: "n-1",
    name: "Solo 0042",
    model: "solo",
    serial: "110055550042",
    status: "available" as const,
  },
  {
    providerRef: "n-2",
    name: "Old Solo",
    model: "solo",
    serial: "110099990001",
    status: "disabled" as const,
  },
  { providerRef: "n-4", name: "Terrace Solo", model: "solo", status: "available" as const },
];
const rowText = (el: PaymentsScreen, ref: string): string =>
  q(el, `[data-test=discovery-row-${ref}]`)!.textContent!.replace(/\s+/g, " ").trim();
const variantOf = (el: PaymentsScreen, testId: string): string | null =>
  q(el, `[data-test=${testId}]`)!.getAttribute("variant");
function changeName(el: PaymentsScreen, selector: string, value: string): void {
  q(el, selector)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}
async function openAdd(el: PaymentsScreen) {
  q(el, "[data-test=add-reader]")!.click();
  await flush(el);
}
async function bottomOf(el: PaymentsScreen, dialog: string): Promise<string> {
  const actions = q(
    el,
    `[data-test=${dialog}] wt-form-actions`,
  ) as HTMLElementTagNameMap["wt-form-actions"];
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}
const errorOf = (el: PaymentsScreen, testId: string): string =>
  (q(el, `[data-test=${testId}]`) as HTMLElement & { error: string }).error;
const isDisabled = (el: PaymentsScreen, testId: string): boolean =>
  q(el, `[data-test=${testId}]`)!.hasAttribute("disabled");
const inputFocused = (el: PaymentsScreen, testId: string): boolean => {
  const field = q(el, `[data-test=${testId}]`)!;
  return field.shadowRoot!.activeElement === field.shadowRoot!.querySelector("input");
};
async function openRename(el: PaymentsScreen) {
  qCell(el, "[data-test=edit-r-1]")!.click();
  await flush(el);
}

describe("reader discovery and status", () => {
  it("explains adding a card reader in a help bubble that links to the guide", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    const tooltip = q(el, "[data-test=reader-discovery] wt-help-tooltip")!;
    expect(tooltip.getAttribute("slot")).toBe("help");
    expect(tooltip.getAttribute("mode")).toBe("help-mode");
    expect(tooltip.getAttribute("aria-label")).toBe(
      fill("help.badge_label", { part: t("payments.discovery_heading") }),
    );
    expect(tooltip.textContent!.trim()).toBe(t("payments.add_reader_help"));
    expect(tooltip.getAttribute("guide-href")).toBe(guideHref("card-readers.add-reader"));
    expect(tooltip.getAttribute("guide-label")).toBe(t("help.guide_link"));
  });

  it("offers new names, Add for retained readers and already added rows", async () => {
    const { el, api } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    expect(api.availableReaders).toHaveBeenCalledWith("acme");
    expect(q(el, "[data-test=reader-discovery]")!.textContent).toContain("123");
    expect(q(el, "[data-test=adopt-v-2]")!.textContent!.trim()).toBe("Add");
    expect(q(el, "[data-test=adopt-v-3]")).toBeNull();
    expect(q(el, "[data-test=reader-discovery]")!.textContent).toContain("Already in Waitron");
    const input = q(el, "[data-test=name-v-1]")!;
    expect(input.getAttribute("name")).toBe("reader-name");
    expect(input.shadowRoot!.querySelector("input")!.value).toBe("My Reader");
    expect(input.shadowRoot!.querySelector("input")!.required).toBe(true);
    changeName(el, "[data-test=name-v-1]", "Garden");
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    expect(api.adoptReader).toHaveBeenCalledWith({
      providerId: "acme",
      providerRef: "v-1",
      name: "Garden",
    });
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
  });

  it("labels the list with the provider's account and offers pairing without repeating the button", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(LISTED_READERS) }),
    );
    await openAdd(el);
    const dialog = q(el, "[data-test=reader-discovery]")!;
    expect(dialog.querySelector("p")!.textContent!.trim()).toBe("On your Acme Pay account");
    expect(dialog.textContent).not.toContain("Not listed? Press Pair a new reader.");
    expect(variantOf(el, "pair-new-reader")).toBe("secondary");
  });

  it("shows a new reader's product name, serial and that it is not in Waitron yet beside its Add", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(LISTED_READERS) }),
    );
    await openAdd(el);
    expect(rowText(el, "n-1")).toBe("SumUp Solo · serial 110055550042 · not in Waitron yet Add");
    expect(q(el, "[data-test=discovery-row-n-1] [data-test=name-n-1]")).not.toBeNull();
  });

  it("shows a reader removed or switched off earlier with its name, serial, what adding brings back and an Add", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(LISTED_READERS) }),
    );
    await openAdd(el);
    expect(rowText(el, "n-2")).toBe(
      "Old Solo · serial 110099990001 Removed or switched off. Adding it brings back its name and slip setting. Add",
    );
    expect(q(el, "[data-test=discovery-row-n-2] strong")!.textContent).toBe("Old Solo");
    expect(q(el, "[data-test=name-n-2]")).toBeNull();
  });

  it("shows a reader already in Waitron muted, with no Add", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(LISTED_READERS) }),
    );
    await openAdd(el);
    expect(rowText(el, "n-3")).toBe("Bar Solo · serial 110012345678 Already in Waitron");
    expect(q(el, "[data-test=discovery-row-n-3]")!.classList.contains("added")).toBe(true);
    expect(q(el, "[data-test=adopt-n-3]")).toBeNull();
  });

  it("leaves out the serial word when the provider reports no serial", async () => {
    const { el } = await mount(
      stubApi({
        availableReaders: vi
          .fn()
          .mockResolvedValue([
            ...LISTED_READERS,
            { providerRef: "n-5", name: "Bare", status: "available" },
            VENDOR_READERS[1],
          ]),
      }),
    );
    await openAdd(el);
    expect(rowText(el, "n-4")).toBe("SumUp Solo · not in Waitron yet Add");
    expect(rowText(el, "n-5")).toBe("not in Waitron yet Add");
    expect(rowText(el, "v-2")).not.toContain("serial");
  });

  it("makes only the first row that is not in Waitron yet teal", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(LISTED_READERS) }),
    );
    await openAdd(el);
    expect(variantOf(el, "adopt-n-1")).toBe("primary");
    expect(variantOf(el, "adopt-n-2")).toBe("secondary");
    expect(variantOf(el, "adopt-n-4")).toBe("secondary");
  });

  it("offers a restored reader with clear ticks", async () => {
    const { el, api } = await mount(
      stubApi({
        availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS),
        adoptReader: vi
          .fn()
          .mockResolvedValue({ id: "r-2", status: "paired", outcome: "restored" }),
        listReaderProfileChoices: vi
          .fn()
          .mockResolvedValue([{ id: "till", name: "Till", eligible: true }]),
        assignReaderProfiles: vi.fn(),
      }),
    );
    await openAdd(el);
    q(el, "[data-test=adopt-v-2]")!.click();
    await vi.waitFor(() =>
      expect(qProfile(el, "[data-test=equipment-profile-till]")).not.toBeNull(),
    );
    expect((qProfile(el, "[data-test=equipment-profile-till]") as HTMLInputElement).checked).toBe(
      false,
    );
    qProfile(el, "[data-test=save-equipment-profiles]")!.click();
    await vi.waitFor(() => expect(qProfile(el, "[data-test=equipment-profile-picker]")).toBeNull());
    expect(api.adoptReader).toHaveBeenCalledTimes(1);
    expect(api.assignReaderProfiles).not.toHaveBeenCalled();
  });

  it("Add another reader opens the list for the same provider after a pairing", async () => {
    const panel = {
      ...PANELS[0]!,
      renderAddReader: (ctx: Parameters<CardProviderPanel["renderAddReader"]>[0]) =>
        html`<button
          data-test="pair-success-and-close"
          @click=${() => {
            ctx.onAdded({ id: "r-2", name: "Garden terminal" });
            ctx.onClose();
          }}
        ></button>`,
    };
    const { el, api } = await mount(
      stubApi({
        listReaderProfileChoices: vi
          .fn()
          .mockResolvedValue([{ id: "till", name: "Till", eligible: true }]),
        assignReaderProfiles: vi.fn().mockResolvedValue(undefined),
      }),
      { panels: [panel] },
    );
    await openAdd(el);
    q(el, "[data-test=pair-new-reader]")!.click();
    await flush(el);
    q(el, "[data-test=pair-success-and-close]")!.click();
    await vi.waitFor(() =>
      expect(qProfile(el, "[data-test=equipment-profile-till]")).not.toBeNull(),
    );
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
    qProfile(el, "[data-test=add-another-reader]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=reader-discovery]")).not.toBeNull());
    expect(api.assignReaderProfiles).toHaveBeenCalledExactlyOnceWith("r-2", ["till"]);
    expect(api.availableReaders).toHaveBeenNthCalledWith(2, panel.providerId);
    expect(qProfile(el, "[data-test=equipment-profile-picker]")).toBeNull();
  });

  it("marks an empty reader name without a bottom message before adoption", async () => {
    const { el, api } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", "   ");
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    expect(api.adoptReader).not.toHaveBeenCalled();
    expect(
      q(el, "[data-test=name-v-1]")!
        .shadowRoot!.querySelector("input")!
        .getAttribute("aria-invalid"),
    ).toBe("true");
    expect(await bottomOf(el, "reader-discovery")).toBe("");
    expect(isDisabled(el, "adopt-v-1")).toBe(true);
    expect(q(el, "wt-form-error-summary")).toBeNull();
  });

  it("says nothing about a reader name before its first Add, and Add works", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", " ");
    await flush(el);
    expect(errorOf(el, "name-v-1")).toBe("");
    expect(await bottomOf(el, "reader-discovery")).toBe("");
    expect(isDisabled(el, "adopt-v-1")).toBe(false);
  });

  it("focuses an empty reader name on Add and re-checks it on every change", async () => {
    const { el, api } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", "");
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(inputFocused(el, "name-v-1")).toBe(true));
    expect(isDisabled(el, "adopt-v-1")).toBe(true);
    expect(isDisabled(el, "adopt-v-2")).toBe(false);

    changeName(el, "[data-test=name-v-1]", "Garden");
    await flush(el);
    expect(errorOf(el, "name-v-1")).toBe("");
    expect(await bottomOf(el, "reader-discovery")).toBe("");
    expect(isDisabled(el, "adopt-v-1")).toBe(false);

    changeName(el, "[data-test=name-v-1]", " ");
    await flush(el);
    expect(errorOf(el, "name-v-1")).toBe(EMPTY_REQUIRED);
    expect(isDisabled(el, "adopt-v-1")).toBe(true);
    expect(api.adoptReader).not.toHaveBeenCalled();
  });

  it("shows a refused adoption in the dialog's bottom message and leaves Add working", async () => {
    const { el, api } = await mount(
      stubApi({
        availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS),
        adoptReader: vi.fn().mockRejectedValue({ code: "reader.not_listed" }),
      }),
    );
    await openAdd(el);
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    expect(await bottomOf(el, "reader-discovery")).toBe(codeMessage("reader.not_listed"));
    expect(q(el, "[data-test=reader-discovery] [role=alert]")).toBeNull();
    expect(errorOf(el, "name-v-1")).toBe("");
    expect(isDisabled(el, "adopt-v-1")).toBe(false);
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    expect(api.adoptReader).toHaveBeenCalledTimes(2);
  });

  it("starts the discovery form again when it is reopened", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", "");
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    q(el, "[data-test=cancel-discovery]")!.click();
    await flush(el);
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", "");
    await flush(el);
    expect(errorOf(el, "name-v-1")).toBe("");
    expect(await bottomOf(el, "reader-discovery")).toBe("");
    expect(isDisabled(el, "adopt-v-1")).toBe(false);
  });

  it("shows first-read shapes while checking the provider's account", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn(() => new Promise<never>(() => {})) }),
    );
    await openAdd(el);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=reader-discovery] wt-placeholder")).not.toBeNull(),
    );
  });

  it("retries discovery for the same provider without adding a reader", async () => {
    const availableReaders = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(VENDOR_READERS);
    const { el, api } = await mount(stubApi({ availableReaders }));
    await openAdd(el);
    const panel = q(el, "[data-test=reader-discovery] [data-first-read-failed]");
    expect(panel?.querySelector("[role=alert]")?.textContent).toContain("Can't reach the box.");
    panel!.querySelector("wt-button")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=name-v-1]")).not.toBeNull());
    expect(availableReaders.mock.calls).toEqual([["acme"], ["acme"]]);
    expect(api.adoptReader).not.toHaveBeenCalled();
  });

  it("keeps pairing reachable when listing fails", async () => {
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockRejectedValue(new Error("outage")) }),
    );
    await openAdd(el);
    expect(
      q(el, "[data-test=reader-discovery] [data-first-read-failed] [role=alert]")?.textContent,
    ).toContain("Couldn't check which readers are on your Acme Pay account.");
    q(el, "[data-test=pair-new-reader]")!.click();
    await flush(el);
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
    expect(q(el, "[data-test=fake-add-reader-acme]")).not.toBeNull();
    q(el, "[data-test=fake-close-acme]")!.click();
    await flush(el);
    expect(q(el, "[data-test=reader-discovery]")).not.toBeNull();
  });

  it("explains an empty list and closes discovery on cancel", async () => {
    const { el } = await mount();
    await openAdd(el);
    expect(q(el, "[data-test=reader-discovery] .empty-read-message")?.textContent).toBe(
      "No readers on your Acme Pay account yet.",
    );
    q(el, "[data-test=cancel-discovery]")!.click();
    await flush(el);
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
  });

  it("closes adoption after a successful write even when refreshing fails", async () => {
    const { el, api } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    vi.mocked(api.listReaders).mockRejectedValue({ code: "server.internal" });
    q(el, "[data-test=adopt-v-2]")!.click();
    await flush(el);
    expect(api.adoptReader).toHaveBeenCalledTimes(1);
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
    expect(qCell(el, "[data-first-read-failed] [role=alert]")?.textContent).toContain(
      "Card readers could not be loaded.",
    );
  });

  it("retains adoption drafts on a failed save", async () => {
    const { el } = await mount(
      stubApi({
        availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS),
        adoptReader: vi.fn().mockRejectedValue({ code: "reader.not_listed" }),
      }),
    );
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", "Garden");
    q(el, "[data-test=adopt-v-1]")!.click();
    await flush(el);
    expect(q(el, "[data-test=reader-discovery]")).not.toBeNull();
    expect(q(el, "[data-test=name-v-1]")!.shadowRoot!.querySelector("input")!.value).toBe("Garden");
    expect(q(el, "[data-test=reader-discovery]")!.textContent).not.toContain("reader.not_listed");
  });

  it("renders unreachable as Unknown and shows zero battery", async () => {
    const { el } = await mount(
      stubApi({
        readerStatus: vi.fn().mockResolvedValue({
          printsOwnSlipAutomatically: false,
          online: false,
          unreachable: true,
          batteryPercent: 0,
        }),
      }),
    );
    expect(qCell(el, "[data-test=reader-status-r-1]")!.textContent).toBe("Unknown");
    expect(qCell(el, "[data-test=reader-battery-r-1]")!.textContent).toBe("0%");
  });

  it("shows a dash for unreported battery and asks only active readers for their status", async () => {
    const { el, api } = await mount(
      stubApi({
        listReaders: vi
          .fn()
          .mockResolvedValue([...READERS, { ...READERS[0], id: "disabled", active: false }]),
      }),
    );
    expect(qCell(el, "[data-test=reader-battery-r-1]")!.textContent).toBe("—");
    expect(api.readerStatus).toHaveBeenCalledExactlyOnceWith("r-1");
  });

  it("words Add for a retained reader in Spanish without a name field", async () => {
    setLocale("es-ES");
    const { el } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    expect(q(el, "[data-test=adopt-v-2]")!.textContent!.trim()).toBe("Añadir");
    expect(q(el, "[data-test=name-v-2]")).toBeNull();
    expect(q(el, "[data-test=reader-discovery]")!.textContent).toContain(
      "Eliminado o desactivado. Al añadirlo se recuperan su nombre y su ajuste de justificante.",
    );
  });

  it("shows reported details and restores focus to the row menu", async () => {
    const { el, api } = await mount(
      stubApi({
        readerStatus: vi.fn().mockResolvedValue({
          printsOwnSlipAutomatically: false,
          online: true,
          model: "solo",
          serial: "123",
          connection: "Wi-Fi",
          activity: "IDLE",
          firmwareVersion: "3.3",
          lastSeenAt: "2026-09-12T11:03:48.930Z",
        }),
      }),
    );
    const menu = qCell(el, "wt-row-actions")!;
    menu.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    qCell(el, "[data-test=details-r-1]")!.click();
    await flush(el);
    const dialog = detailsDialog(el)!.shadowRoot!;
    for (const value of [
      "SumUp Solo",
      "123",
      "Wi-Fi",
      "3.3",
      formatRecentMinute("2026-09-12T11:03:48.930Z"),
    ])
      expect(dialog.textContent).toContain(value);
    expect(dialog.textContent).not.toContain("IDLE");
    expect(api.readerStatus).toHaveBeenCalledTimes(1);
    detailsPart(el, "reader-details-close")!.click();
    await vi.waitFor(() => expect(detailsDialog(el)).toBeNull());
    await flush(el);
    expect(menu.shadowRoot!.activeElement).toBe(menu.shadowRoot!.querySelector("button"));
  });

  it("validates and saves a renamed reader, closing before refresh", async () => {
    const { el, api } = await mount();
    qCell(el, "[data-test=edit-r-1]")!.click();
    await flush(el);
    changeName(el, "[data-test=edit-reader-name]", "");
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    expect(api.saveReader).not.toHaveBeenCalled();
    expect(
      q(el, "[data-test=edit-reader-name]")!
        .shadowRoot!.querySelector("input")!
        .getAttribute("aria-invalid"),
    ).toBe("true");
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    vi.mocked(api.listReaders).mockRejectedValue({ code: "server.internal" });
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    expect(api.saveReader).toHaveBeenCalledWith("r-1", {
      name: "Garden",
      printsOwnSlipAutomatically: false,
    });
    expect(q(el, "[data-test=reader-editor]")).toBeNull();
  });

  it("says nothing about a renamed reader's name before the first Save, and Save works", async () => {
    const { el } = await mount();
    await openRename(el);
    changeName(el, "[data-test=edit-reader-name]", "");
    await flush(el);
    expect(errorOf(el, "edit-reader-name")).toBe("");
    expect(await bottomOf(el, "reader-editor")).toBe("");
    expect(isDisabled(el, "save-reader")).toBe(false);
  });

  it("on an empty rename focuses the name, disables Save and re-checks every change", async () => {
    const { el } = await mount();
    await openRename(el);
    changeName(el, "[data-test=edit-reader-name]", "");
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(inputFocused(el, "edit-reader-name")).toBe(true));
    expect(errorOf(el, "edit-reader-name")).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el, "reader-editor")).toBe("");
    expect(isDisabled(el, "save-reader")).toBe(true);

    changeName(el, "[data-test=edit-reader-name]", "Garden");
    await flush(el);
    expect(errorOf(el, "edit-reader-name")).toBe("");
    expect(await bottomOf(el, "reader-editor")).toBe("");
    expect(isDisabled(el, "save-reader")).toBe(false);

    changeName(el, "[data-test=edit-reader-name]", " ");
    await flush(el);
    expect(errorOf(el, "edit-reader-name")).toBe(EMPTY_REQUIRED);
    expect(isDisabled(el, "save-reader")).toBe(true);
  });

  it("shows a refused rename above Save and leaves Save working", async () => {
    const { el, api } = await mount(
      stubApi({ saveReader: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    );
    await openRename(el);
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    expect(await bottomOf(el, "reader-editor")).toBe(codeMessage("server.internal"));
    expect(q(el, "[data-test=reader-editor] [role=alert]")).toBeNull();
    expect(isDisabled(el, "save-reader")).toBe(false);
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    expect(api.saveReader).toHaveBeenCalledTimes(2);
  });

  it("starts the rename form again when it is reopened", async () => {
    const { el } = await mount();
    await openRename(el);
    changeName(el, "[data-test=edit-reader-name]", "");
    q(el, "[data-test=save-reader]")!.click();
    await flush(el);
    q(el, "[data-test=close-reader-editor]")!.click();
    await flush(el);
    await openRename(el);
    changeName(el, "[data-test=edit-reader-name]", "");
    await flush(el);
    expect(errorOf(el, "edit-reader-name")).toBe("");
    expect(await bottomOf(el, "reader-editor")).toBe("");
    expect(isDisabled(el, "save-reader")).toBe(false);
  });

  it("puts a provider name holding a replacement pattern into discovery as written", async () => {
    const { el } = await mount(stubApi(), { panels: [fakePanel("acme", "test.pattern.name")] });
    await openAdd(el);
    expect(q(el, "[data-test=reader-discovery] p")!.textContent!.trim()).toBe(
      t("payments.discovery_intro").split("{provider}").join("Pay $&"),
    );
    q(el, "[data-test=cancel-discovery]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=reader-discovery]")).toBeNull());
  });
});

describe("reader dialog request lifetime", () => {
  it("does not reopen discovery or replace newer drafts when an old list arrives late", async () => {
    let resolve!: (readers: typeof VENDOR_READERS) => void;
    const old = new Promise<typeof VENDOR_READERS>((done) => {
      resolve = done;
    });
    const { el } = await mount(
      stubApi({
        availableReaders: vi.fn().mockReturnValueOnce(old).mockResolvedValue(VENDOR_READERS),
      }),
    );
    await openAdd(el);
    q(el, "[data-test=cancel-discovery]")!.click();
    await flush(el);
    await openAdd(el);
    changeName(el, "[data-test=name-v-1]", "Garden");
    resolve([{ ...VENDOR_READERS[0]!, name: "Old name" }]);
    await flush(el);
    expect(q(el, "[data-test=name-v-1]")!.shadowRoot!.querySelector("input")!.value).toBe("Garden");
  });

  it("prevents duplicate adoption while the first save is pending", async () => {
    let resolve!: () => void;
    const waiting = new Promise<void>((done) => {
      resolve = done;
    });
    const { el, api } = await mount(
      stubApi({
        availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS),
        adoptReader: vi.fn().mockImplementation(async () => {
          await waiting;
          return { id: "r-2", status: "paired" };
        }),
      }),
    );
    await openAdd(el);
    const add = q(el, "[data-test=adopt-v-1]")!;
    add.click();
    add.click();
    await flush(el);
    expect(api.adoptReader).toHaveBeenCalledTimes(1);
    resolve();
    await flush(el);
    expect(q(el, "[data-test=reader-discovery]")).toBeNull();
  });

  it("isolates a status request failure to its row", async () => {
    const { el } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue([...READERS, { ...READERS[0], id: "r-2" }]),
        readerStatus: vi
          .fn()
          .mockRejectedValueOnce(new Error("offline API"))
          .mockResolvedValue({ printsOwnSlipAutomatically: false, online: false }),
      }),
    );
    expect(qCell(el, "[data-test=reader-status-r-1]")!.textContent).toBe("Unknown");
    expect(qCell(el, "[data-test=reader-status-r-2]")!.textContent).toBe("Offline");
    expect(q(el, "[role=alert]")).toBeNull();
  });
});

describe("payments-screen remaining edges", () => {
  function pressEnter(field: HTMLElement): void {
    field.shadowRoot!.querySelector("input")!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }

  const bodyRowNames = (el: PaymentsScreen): string[] =>
    Array.from(
      el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelectorAll("tbody tr"),
    ).map((row) => row.querySelector("td")!.textContent!.trim());

  it("offers provider setup when no payment provider is connected", async () => {
    const { el } = await mount(stubApi({ listPaymentProviders: vi.fn().mockResolvedValue([]) }));

    expect(q(el, "[data-test=connect-provider]")?.textContent?.trim()).toBe(
      "Connect a card provider",
    );
    expect(q(el, "[data-test=add-reader]")).toBeNull();
    expect(q(el, ".providers")).toBeNull();
  });

  it("shows a reader that is still pairing as Pairing", async () => {
    const { el } = await mount(
      stubApi({
        readerStatus: vi.fn().mockResolvedValue({
          printsOwnSlipAutomatically: false,
          online: false,
          pairingStatus: "processing",
        }),
      }),
    );

    expect(qCell(el, "[data-test=reader-status-r-1]")!.textContent).toBe("Pairing…");
  });

  it("sorts the readers by name, by provider display name and by configured device count", async () => {
    const panels = [fakePanel("zz", "test.acme.name"), fakePanel("aa", "test.zeta.name")];
    const readers: ReaderRow[] = [
      {
        id: "r-c",
        provider: "zz",
        name: "Counter",
        active: true,
        canEnable: true,
        printsOwnSlipAutomatically: false,
        profiles: [],
        usedBy: [
          { name: "Till 1", fromProfile: false },
          { name: "Till 2", fromProfile: false },
          { name: "Till 3", fromProfile: false },
          { name: "Till 4", fromProfile: false },
          { name: "Till 5", fromProfile: false },
          { name: "Till 6", fromProfile: false },
          { name: "Till 7", fromProfile: false },
          { name: "Till 8", fromProfile: false },
          { name: "Till 9", fromProfile: false },
          { name: "Till 10", fromProfile: false },
        ],
      },
      {
        id: "r-b",
        provider: "aa",
        name: "Bar",
        active: true,
        canEnable: true,
        printsOwnSlipAutomatically: false,
        profiles: [],
        usedBy: [
          { name: "Till 1", fromProfile: false },
          { name: "Till 2", fromProfile: false },
          { name: "Till 3", fromProfile: false },
          { name: "Till 4", fromProfile: false },
          { name: "Till 5", fromProfile: false },
          { name: "Till 6", fromProfile: false },
          { name: "Till 7", fromProfile: false },
          { name: "Till 8", fromProfile: false },
          { name: "Till 9", fromProfile: false },
        ],
      },
    ];
    const { el } = await mount(
      stubApi({
        listPaymentProviders: vi.fn().mockResolvedValue([
          { providerId: "zz", state: "connected" },
          { providerId: "aa", state: "connected" },
        ]),
        listReaders: vi.fn().mockResolvedValue(readers),
      }),
      { panels },
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const sortBy = async (key: string) => {
      table.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-sort=${key}]`)!.click();
      await (table as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    };

    await sortBy("name");
    expect(bodyRowNames(el)).toEqual(["Bar", "Counter"]);
    // "zz" displays as Acme Pay and "aa" as Zeta Pay, so the display name and the raw token disagree.
    await sortBy("provider");
    expect(bodyRowNames(el)).toEqual(["Counter", "Bar"]);
    await sortBy("usedBy");
    expect(bodyRowNames(el)).toEqual(["Bar", "Counter"]);
  });

  it("renames once when Save is pressed twice before the first answer", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { el, api } = await mount(stubApi({ saveReader: vi.fn().mockReturnValueOnce(pending) }));
    qCell(el, "[data-test=edit-r-1]")!.click();
    await el.updateComplete;
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    await el.updateComplete;
    const save = q(el, "[data-test=save-reader]")!;

    save.click();
    save.click();
    release();

    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.saveReader).toHaveBeenCalledTimes(1);
  });

  it("saves a rename when Enter is pressed in the name field", async () => {
    const { el, api } = await mount();
    qCell(el, "[data-test=edit-r-1]")!.click();
    await el.updateComplete;
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    await el.updateComplete;
    const field = q(el, "[data-test=edit-reader-name]")!;
    await (field as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;

    pressEnter(field);

    await vi.waitFor(() =>
      expect(api.saveReader).toHaveBeenCalledWith("r-1", {
        name: "Garden",
        printsOwnSlipAutomatically: false,
      }),
    );
  });

  it("adopts a listed reader when Enter is pressed in its name field", async () => {
    const { el, api } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    const field = q(el, "[data-test=name-v-1]")!;
    await (field as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;

    pressEnter(field);

    await vi.waitFor(() =>
      expect(api.adoptReader).toHaveBeenCalledWith({
        providerId: "acme",
        providerRef: "v-1",
        name: "My Reader",
      }),
    );
  });

  it("adds a retained reader under its existing provider reference", async () => {
    const { el, api } = await mount(
      stubApi({ availableReaders: vi.fn().mockResolvedValue(VENDOR_READERS) }),
    );
    await openAdd(el);
    expect(q(el, "[data-test=adopt-v-2]")!.textContent!.trim()).toBe("Add");

    q(el, "[data-test=adopt-v-2]")!.click();

    await vi.waitFor(() =>
      expect(api.adoptReader).toHaveBeenCalledWith({
        providerId: "acme",
        providerRef: "v-2",
        name: "Terrace",
      }),
    );
    await vi.waitFor(() => expect(q(el, "[data-test=reader-discovery]")).toBeNull());
  });

  it("closes discovery when its dialog is dismissed", async () => {
    const { el } = await mount();
    await openAdd(el);
    const dialog = q(el, "[data-test=reader-discovery]")!;

    dialog.shadowRoot!.querySelector("dialog")!.close();

    await vi.waitFor(() => expect(q(el, "[data-test=reader-discovery]")).toBeNull());
  });

  it("closes the reader editor when its dialog is dismissed", async () => {
    const { el, api } = await mount();
    qCell(el, "[data-test=edit-r-1]")!.click();
    await el.updateComplete;
    const dialog = q(el, "[data-test=reader-editor]")!;

    dialog.shadowRoot!.querySelector("dialog")!.close();

    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    expect(api.saveReader).not.toHaveBeenCalled();
  });

  it("says what failed when the reader's status could not be read", async () => {
    const { el } = await mount(
      stubApi({ readerStatus: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    );
    qCell(el, "[data-test=details-r-1]")!.click();
    await el.updateComplete;

    expect(detailsText(el, "reader-details-status")).toBe("Unknown");
    expect(detailsText(el, "reader-details-reason")).toBe(codeMessage("connection.failed"));
    expect(detailsDialog(el)!.shadowRoot!.querySelectorAll("dt")).toHaveLength(1);
  });

  it("says only that the request was unsuccessful when a failed status read has no code", async () => {
    const { el } = await mount(
      stubApi({ readerStatus: vi.fn().mockRejectedValue(new Error("offline API")) }),
    );
    qCell(el, "[data-test=details-r-1]")!.click();
    await el.updateComplete;

    expect(detailsText(el, "reader-details-reason")).toBe(
      "Request unsuccessful, please try again.",
    );
  });

  it.each([
    ["unreachable", { online: false, unreachable: true }, "Unknown"],
    ["offline", { online: false }, "Offline"],
  ])("says Waitron couldn't reach a reader its provider reports %s", async (_, answer, word) => {
    const { el } = await mount(
      stubApi({
        readerStatus: vi.fn().mockResolvedValue({ printsOwnSlipAutomatically: false, ...answer }),
      }),
    );
    qCell(el, "[data-test=details-r-1]")!.click();
    await el.updateComplete;

    expect(detailsText(el, "reader-details-status")).toBe(word);
    expect(detailsText(el, "reader-details-reason")).toBe(
      "Waitron couldn't reach this reader through Acme Pay.",
    );
  });

  it("shows a reader status timeout in its row and details", async () => {
    const { el } = await mount(
      stubApi({ readerStatus: vi.fn().mockRejectedValue({ code: "connection.timed_out" }) }),
    );
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
        "Waitron is taking too long to answer.",
      ),
    );
    qCell(el, "[data-test=details-r-1]")!.click();
    await el.updateComplete;
    expect(detailsText(el, "reader-details-status")).toBe("Waitron is taking too long to answer.");
    expect(detailsText(el, "reader-details-reason")).toBe("The box didn't answer.");
  });

  it("Check again re-reads that one reader's status and redraws the dialog from the answer", async () => {
    const readers: ReaderRow[] = [READERS[0]!, { ...READERS[0]!, id: "r-2", name: "Terrace" }];
    const readerStatus = vi
      .fn()
      .mockResolvedValue({ printsOwnSlipAutomatically: false, online: false, unreachable: true });
    const { el } = await mount(
      stubApi({ listReaders: vi.fn().mockResolvedValue(readers), readerStatus }),
    );
    await waitForReaderStatusCalls(readerStatus, 2);
    await flush(el);
    const listReads = vi.mocked(el.api.listReaders).mock.calls.length;
    qCell(el, "[data-test=details-r-1]")!.click();
    await flush(el);
    expect(detailsText(el, "reader-details-status")).toBe("Unknown");

    let answer!: (view: ReaderStatusView) => void;
    readerStatus.mockReturnValueOnce(
      new Promise<ReaderStatusView>((resolve) => {
        answer = resolve;
      }),
    );
    detailsPart(el, "reader-details-check")!.click();
    await flush(el);
    expect(readerStatus).toHaveBeenCalledTimes(3);
    expect(readerStatus).toHaveBeenLastCalledWith("r-1");
    expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_loading"));

    answer({ printsOwnSlipAutomatically: false, online: true, serial: "S-1" });
    await vi.waitFor(() =>
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_online")),
    );
    expect(detailsPart(el, "reader-details-reason")).toBeNull();
    expect(detailsDialog(el)!.shadowRoot!.textContent).toContain("S-1");
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
      t("payments.reader_status_online"),
    );
    expect(readerStatus).toHaveBeenCalledTimes(3);
    expect(el.api.listReaders).toHaveBeenCalledTimes(listReads);
  });

  it("Check again that times out says the box didn't answer", async () => {
    const readerStatus = vi
      .fn()
      .mockResolvedValue({ printsOwnSlipAutomatically: false, online: true } as ReaderStatusView);
    const { el } = await mount(stubApi({ readerStatus }));
    await waitForReaderStatusCalls(readerStatus, 1);
    qCell(el, "[data-test=details-r-1]")!.click();
    await flush(el);
    expect(detailsPart(el, "reader-details-reason")).toBeNull();

    readerStatus.mockRejectedValueOnce({ code: "connection.timed_out" });
    detailsPart(el, "reader-details-check")!.click();
    await vi.waitFor(() =>
      expect(detailsText(el, "reader-details-reason")).toBe("The box didn't answer."),
    );
    expect(detailsText(el, "reader-details-status")).toBe("Waitron is taking too long to answer.");
  });

  it("keeps a Check again answer that arrives after the dialog closed for the reader's row", async () => {
    const readerStatus = vi
      .fn()
      .mockResolvedValue({ printsOwnSlipAutomatically: false, online: true } as ReaderStatusView);
    const { el } = await mount(stubApi({ readerStatus }));
    await waitForReaderStatusCalls(readerStatus, 1);
    qCell(el, "[data-test=details-r-1]")!.click();
    await flush(el);
    let answer!: (view: ReaderStatusView) => void;
    readerStatus.mockReturnValueOnce(
      new Promise<ReaderStatusView>((resolve) => {
        answer = resolve;
      }),
    );
    detailsPart(el, "reader-details-check")!.click();
    await flush(el);
    detailsPart(el, "reader-details-close")!.click();
    await vi.waitFor(() => expect(detailsDialog(el)).toBeNull());

    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
      t("payments.reader_status_loading"),
    );
    answer({ printsOwnSlipAutomatically: false, online: false });
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
        t("payments.reader_status_offline"),
      ),
    );
  });

  describe("Check again beside other status reads", () => {
    // A reply left unanswered would keep its status-read place, which every later test shares.
    let unanswered: (() => void)[] = [];
    afterEach(() => {
      for (const answer of unanswered) answer();
      unanswered = [];
    });
    const held = () => {
      let answer!: (view: ReaderStatusView) => void;
      const reply = new Promise<ReaderStatusView>((resolve) => {
        answer = resolve;
      });
      unanswered.push(() => answer(OFFLINE));
      return { reply, answer };
    };
    const ONLINE = { printsOwnSlipAutomatically: false, online: true } as ReaderStatusView;
    const OFFLINE = { printsOwnSlipAutomatically: false, online: false } as ReaderStatusView;
    const checkDisabled = (el: PaymentsScreen) =>
      detailsPart(el, "reader-details-check")!.hasAttribute("disabled");

    it("waits for one of the two status-read places before asking the provider", async () => {
      const readers: ReaderRow[] = [READERS[0]!, { ...READERS[0]!, id: "r-2", name: "Terrace" }];
      const first = held();
      const second = held();
      const readerStatus = vi
        .fn()
        .mockReturnValueOnce(first.reply)
        .mockReturnValueOnce(second.reply)
        .mockResolvedValue(ONLINE);
      const { el } = await mount(
        stubApi({ listReaders: vi.fn().mockResolvedValue(readers), readerStatus }),
      );
      await waitForReaderStatusCalls(readerStatus, 2);
      qCell(el, "[data-test=details-r-1]")!.click();
      await flush(el);

      detailsPart(el, "reader-details-check")!.click();
      await flush(el);
      expect(readerStatus).toHaveBeenCalledTimes(2);
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_loading"));

      second.answer(OFFLINE);
      await waitForReaderStatusCalls(readerStatus, 3);
      expect(readerStatus).toHaveBeenLastCalledWith("r-1");
      await vi.waitFor(() =>
        expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_online")),
      );
      first.answer(OFFLINE);
      await flush(el);
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_online"));
    });

    it.each(["older first", "older last"] as const)(
      "never lets an older reply replace Check again's answer (%s)",
      async (order) => {
        const background = held();
        const manual = held();
        const readerStatus = vi
          .fn()
          .mockReturnValueOnce(background.reply)
          .mockReturnValueOnce(manual.reply);
        const { el } = await mount(stubApi({ readerStatus }));
        await waitForReaderStatusCalls(readerStatus, 1);
        qCell(el, "[data-test=details-r-1]")!.click();
        await flush(el);

        detailsPart(el, "reader-details-check")!.click();
        await waitForReaderStatusCalls(readerStatus, 2);
        await flush(el);
        expect(checkDisabled(el)).toBe(true);

        if (order === "older first") {
          background.answer(OFFLINE);
          await flush(el);
          expect(detailsText(el, "reader-details-status")).toBe(
            t("payments.reader_status_loading"),
          );
          expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
            t("payments.reader_status_loading"),
          );
          expect(checkDisabled(el)).toBe(true);
          manual.answer(ONLINE);
        } else {
          manual.answer(ONLINE);
          await flush(el);
          background.answer(OFFLINE);
        }
        await flush(el);
        await flush(el);
        expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_online"));
        expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe(
          t("payments.reader_status_online"),
        );
        expect(checkDisabled(el)).toBe(false);
      },
    );

    it("shows a check still running when the dialog is opened again", async () => {
      const manual = held();
      const readerStatus = vi.fn().mockResolvedValueOnce(OFFLINE).mockReturnValueOnce(manual.reply);
      const { el } = await mount(stubApi({ readerStatus }));
      await waitForReaderStatusCalls(readerStatus, 1);
      qCell(el, "[data-test=details-r-1]")!.click();
      await flush(el);
      detailsPart(el, "reader-details-check")!.click();
      await flush(el);
      detailsPart(el, "reader-details-close")!.click();
      await vi.waitFor(() => expect(detailsDialog(el)).toBeNull());

      qCell(el, "[data-test=details-r-1]")!.click();
      await flush(el);
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_loading"));
      expect(checkDisabled(el)).toBe(true);

      manual.answer(ONLINE);
      await vi.waitFor(() =>
        expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_online")),
      );
      expect(checkDisabled(el)).toBe(false);
      expect(readerStatus).toHaveBeenCalledTimes(2);
    });

    it("shows a switched-off reader's check as running until it answers", async () => {
      const manual = held();
      const readerStatus = vi.fn().mockReturnValueOnce(manual.reply);
      const { el } = await mount(
        stubApi({
          listReaders: vi.fn().mockResolvedValue([{ ...READERS[0]!, active: false }]),
          readerStatus,
        }),
      );
      qCell(el, "[data-test=details-r-1]")!.click();
      await flush(el);
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_unavailable"));

      detailsPart(el, "reader-details-check")!.click();
      await flush(el);
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_status_loading"));
      const dot = detailsPart(el, "reader-details-status")!.querySelector("dashboard-status-dot")!;
      expect(dot.shadowRoot!.querySelector("wt-spinner")).not.toBeNull();
      expect(checkDisabled(el)).toBe(true);

      manual.answer(ONLINE);
      await vi.waitFor(() => expect(checkDisabled(el)).toBe(false));
      expect(detailsText(el, "reader-details-status")).toBe(t("payments.reader_unavailable"));
      expect(readerStatus).toHaveBeenCalledTimes(1);
    });
  });

  it("ignores a superseded discovery list's late failure", async () => {
    let failOld!: () => void;
    const old = new Promise<never>((_, reject) => {
      failOld = () => reject(new Error("old outage"));
    });
    const { el } = await mount(
      stubApi({
        availableReaders: vi.fn().mockReturnValueOnce(old).mockResolvedValue(VENDOR_READERS),
      }),
    );
    await openAdd(el);
    q(el, "[data-test=cancel-discovery]")!.click();
    await flush(el);
    await openAdd(el);
    expect(q(el, "[data-test=name-v-1]")).not.toBeNull();

    failOld();
    await flush(el);

    expect(q(el, "[data-test=name-v-1]")).not.toBeNull();
    expect(q(el, "[data-test=reader-discovery]")!.textContent).not.toContain("Couldn't check");
  });
});

describe("the card readers' load failure", () => {
  const UNKNOWN_EN = readFailureText(
    "server.internal",
    "Card readers could not be loaded.",
    codeMessage("server.internal", "en"),
  );
  it.each([
    [
      "en-GB",
      "authorization.not_permitted",
      "Card readers could not be loaded. You don't have permission to do that.",
    ],
    [
      "es-ES",
      "authorization.not_permitted",
      "No se pudieron cargar los lectores de tarjetas. No tienes permiso para hacer eso.",
    ],
    ["en-GB", "connection.failed", "Can't reach the box."],
    ["en-GB", "connection.timed_out", "Can't reach the box."],
    ["en-GB", "server.internal", UNKNOWN_EN],
    ["en-GB", "reader.made_up_code", UNKNOWN_EN],
    [
      "gl-ES",
      "authorization.not_permitted",
      "Non se puideron cargar os lectores de tarxetas. Non tes permiso para facer iso.",
    ],
    ["gl-ES", "server.internal", "Non se puideron cargar os lectores de tarxetas."],
    ["gl-ES", "connection.timed_out", readStateCopy("gl-ES").unreachable],
    [
      "ca-ES",
      "authorization.not_permitted",
      `${regionalDashboardCatalogues["ca-ES"]["payments.readers_load_failed"]} ${codeMessage("authorization.not_permitted", "ca-ES")}`,
    ],
    [
      "ca-ES",
      "server.internal",
      readFailureText(
        "server.internal",
        regionalDashboardCatalogues["ca-ES"]["payments.readers_load_failed"],
        codeMessage("server.internal", "ca-ES"),
      ),
    ],
    ["ca-ES-valencia", "connection.timed_out", readStateCopy("ca-ES-valencia").unreachable],
  ])("says what failed in %s when the list is refused with %s", async (locale, code, words) => {
    const before = currentLocale();
    const previousLanguage = document.documentElement.lang;
    try {
      setLocale(locale);
      document.documentElement.lang = locale;
      const { el } = await mount(stubApi({ listReaders: vi.fn().mockRejectedValue({ code }) }));
      await vi.waitFor(() =>
        expect(qCell(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(words),
      );
    } finally {
      document.documentElement.lang = previousLanguage;
      setLocale(before);
    }
  });
});

describe("the providers and readers once the server answers again", () => {
  const down = { code: "connection.failed" };

  it("fills in a screen opened while its reads failed, and takes the failure's message away", async () => {
    const api = liveApi({
      listPaymentProviders: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(PROVIDERS),
      listReaders: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(READERS),
    });
    const { el } = await mount(api);
    expect(qCell(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      "Can't reach the box.",
    );
    expect(q(el, "[role=alert]")).toBeNull();
    expect(qCell(el, "tbody tr")).toBeNull();
    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online"),
    );
    expect(
      q(el, "[data-test=add-reader]")!.shadowRoot!.querySelector<HTMLButtonElement>("button")!
        .disabled,
    ).toBe(false);
    expect(qCell(el, "[data-first-read-failed]")).toBeNull();
  });

  it("refreshes active statuses on a bounded passive interval", async () => {
    const background = stubApi();
    const api = liveApi({ background } as Partial<DashboardApi>);
    api.liveData.setConnected(true);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const { el } = await mount(api);
    expect(api.readerStatus).toHaveBeenCalledOnce();
    // Reconnects and other subscriptions' refreshes must not multiply provider calls.
    try {
      api.liveData.refresh();
      await lockGrantsSettled();
      expect(background.readerStatus).not.toHaveBeenCalled();
      const openingCalls = vi.mocked(api.readerStatus).mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      await lockGrantsSettled();
      await el.updateComplete;
      expect(background.readerStatus).toHaveBeenCalledOnce();
      expect(background.readerStatus).toHaveBeenCalledWith("r-1");
      await flush(el);
      let release!: (value: ReaderStatusView) => void;
      vi.mocked(background.readerStatus).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      await vi.advanceTimersByTimeAsync(60_000);
      await lockGrantsSettled();
      expect(background.readerStatus).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(120_000);
      api.liveData.refresh();
      await lockGrantsSettled();
      expect(background.readerStatus).toHaveBeenCalledTimes(2);
      release({ online: false, printsOwnSlipAutomatically: false } as ReaderStatusView);
      await lockGrantsSettled();
      await el.updateComplete;
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Offline");
      api.liveData.refresh();
      await lockGrantsSettled();
      expect(background.readerStatus).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(60_000);
      await lockGrantsSettled();
      expect(background.readerStatus).toHaveBeenCalledTimes(3);
      expect(api.readerStatus).toHaveBeenCalledTimes(openingCalls);
      el.remove();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(background.readerStatus).toHaveBeenCalledTimes(3);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("does not ask the readers for their status again when the list refreshes in the background", async () => {
    const api = liveApi();
    const { el } = await mount(api);
    await waitForReaderStatusCalls(api.readerStatus, 1);
    expect(api.readerStatus).toHaveBeenCalledTimes(1);

    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(api.readerStatus).toHaveBeenCalledTimes(1);
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online");
  });

  it("asks a reader the background refresh newly lists for its status", async () => {
    const api = liveApi({
      listReaders: vi
        .fn()
        .mockResolvedValueOnce(READERS)
        .mockResolvedValue([...READERS, { ...READERS[0], id: "r-2", name: "Terrace" }]),
      readerStatus: vi.fn((id: string) =>
        Promise.resolve({
          printsOwnSlipAutomatically: false,
          online: id === "r-1",
        } as ReaderStatusView),
      ),
    });
    const { el } = await mount(api);

    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-2]")?.textContent).toBe("Offline"),
    );
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online");
  });

  it("asks for reader status through the background client when a background refresh changes the active readers", async () => {
    const background = stubApi({
      listReaders: vi.fn().mockResolvedValue([...READERS, { ...READERS[0], id: "r-2" }]),
    });
    const api = liveApi({ background } as Partial<DashboardApi>);
    const { el } = await mount(api);
    await waitForReaderStatusCalls(api.readerStatus, 1);
    expect(api.readerStatus).toHaveBeenCalledTimes(1);

    api.liveData.refresh();
    await vi.waitFor(() => expect(background.readerStatus).toHaveBeenCalledWith("r-2"));
    await flush(el);
    expect(api.readerStatus).toHaveBeenCalledTimes(1);
  });

  it("asks for reader status through the background client when the readers' failed opening read recovers in the background", async () => {
    const background = stubApi();
    const api = liveApi({
      background,
      listReaders: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(READERS),
    } as Partial<DashboardApi>);
    const { el } = await mount(api);
    expect(qCell(el, "[data-first-read-failed]")).not.toBeNull();

    api.liveData.refresh();
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online"),
    );
    expect(background.readerStatus).toHaveBeenCalledWith("r-1");
    expect(api.readerStatus).not.toHaveBeenCalled();
  });

  it("does not ask the readers for their status again when a background refresh lists them in another order", async () => {
    const second: ReaderRow = { ...READERS[0]!, id: "r-2", name: "Terrace" };
    const api = liveApi({
      listReaders: vi
        .fn()
        .mockResolvedValueOnce([...READERS, second])
        .mockResolvedValue([second, ...READERS]),
    });
    const { el } = await mount(api);
    await waitForReaderStatusCalls(api.readerStatus, 2);
    expect(api.readerStatus).toHaveBeenCalledTimes(2);

    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(api.readerStatus).toHaveBeenCalledTimes(2);
  });
});

describe("the readers' status reads", () => {
  const readers = (count: number): ReaderRow[] =>
    Array.from({ length: count }, (_, i) => ({ ...READERS[0]!, id: `r-${i + 1}` }));

  // The slots are shared, so screens go first: a queued read then gives up. Answering first would let
  // it start a request nobody answers, holding both slots into the next case.
  const unanswered: (() => void)[] = [];
  afterEach(() => {
    cleanupWidgets();
    for (const answer of unanswered.splice(0)) answer();
  });

  function heldStatuses(): {
    readerStatus: Mock<(id: string) => Promise<ReaderStatusView>>;
    answer: (id: string) => void;
  } {
    const waiting: { id: string; resolve: () => void }[] = [];
    const readerStatus = vi.fn(
      (id: string) =>
        new Promise<ReaderStatusView>((resolve) => {
          const entry = {
            id,
            resolve: () =>
              resolve({ printsOwnSlipAutomatically: false, online: true } as ReaderStatusView),
          };
          waiting.push(entry);
          unanswered.push(entry.resolve);
        }),
    );
    return {
      readerStatus,
      answer: (id) => {
        for (const entry of waiting.filter((e) => e.id === id)) {
          waiting.splice(waiting.indexOf(entry), 1);
          entry.resolve();
        }
      },
    };
  }

  async function mountInFrame(api: DashboardApi): Promise<HTMLIFrameElement> {
    const frame = document.createElement("iframe");
    frame.srcdoc = "<!doctype html><html><body></body></html>";
    document.body.append(frame);
    await new Promise<void>((resolve) =>
      frame.addEventListener("load", () => resolve(), { once: true }),
    );
    const win = frame.contentWindow!;
    await (win as Window & { eval: (code: string) => Promise<unknown> }).eval(
      `import(${JSON.stringify(new URL("./payments-screen.js", import.meta.url).href)})`,
    );
    const screen = win.document.createElement("dashboard-payments-screen") as PaymentsScreen;
    screen.api = api;
    screen.request = vi.fn() as unknown as PaymentsScreen["request"];
    screen.panels = PANELS;
    win.document.body.append(screen);
    return frame;
  }

  it("shares two status places between same-origin documents", async () => {
    const frames: HTMLIFrameElement[] = [];
    const answers: (() => void)[] = [];
    let inFlight = 0;
    let peak = 0;
    const api = stubApi({
      listReaders: vi.fn().mockResolvedValue(readers(3)),
      readerStatus: vi.fn(
        () =>
          new Promise<ReaderStatusView>((resolve) => {
            inFlight++;
            peak = Math.max(peak, inFlight);
            answers.push(() => {
              inFlight--;
              resolve({ printsOwnSlipAutomatically: false, online: true } as ReaderStatusView);
            });
          }),
      ),
    });

    try {
      for (let i = 0; i < 2; i++) {
        frames.push(await mountInFrame(api));
      }

      await vi.waitFor(() =>
        expect((api.readerStatus as Mock).mock.calls.length).toBeGreaterThanOrEqual(2),
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(peak).toBe(2);
      answers.shift()?.();
      await vi.waitFor(() => expect((api.readerStatus as Mock).mock.calls.length).toBe(3));
    } finally {
      for (const frame of frames) frame.remove();
      for (const answer of answers) answer();
    }
  });

  it("keeps the per-tab limit when Web Locks refuses a request", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "locks");
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: () => Promise.reject(new Error("lock refused")) },
    });
    const held = heldStatuses();
    try {
      const { el } = await mount(
        stubApi({
          listReaders: vi.fn().mockResolvedValue(readers(3)),
          readerStatus: held.readerStatus,
        }),
      );
      await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(held.readerStatus).toHaveBeenCalledTimes(2);
      held.answer("r-1");
      await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(3));
      held.answer("r-2");
      held.answer("r-3");
      await vi.waitFor(async () => {
        await el.updateComplete;
        for (const id of ["r-1", "r-2", "r-3"])
          expect(qCell(el, `[data-test=reader-status-${id}]`)?.textContent).toBe("Online");
      });
    } finally {
      if (original) Object.defineProperty(navigator, "locks", original);
      else Reflect.deleteProperty(navigator, "locks");
    }
  });

  it("keeps two per tab when one lock request falls back and others succeed", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "locks");
    const locks = navigator.locks;
    let requests = 0;
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: (...args: Parameters<LockManager["request"]>) => {
          if (requests++ < 2) return Promise.reject(new Error("lock refused"));
          return locks.request(...args);
        },
      },
    });
    const held = heldStatuses();
    try {
      await mount(
        stubApi({
          listReaders: vi.fn().mockResolvedValue(readers(3)),
          readerStatus: held.readerStatus,
        }),
      );
      await vi.waitFor(() => expect(held.readerStatus.mock.calls.length).toBeGreaterThanOrEqual(2));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(held.readerStatus).toHaveBeenCalledTimes(2);
      held.answer("r-1");
      await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(3));
    } finally {
      if (original) Object.defineProperty(navigator, "locks", original);
      else Reflect.deleteProperty(navigator, "locks");
    }
  });

  it("keeps the per-tab limit when Web Locks is unavailable", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "locks");
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    const held = heldStatuses();
    try {
      await mount(
        stubApi({
          listReaders: vi.fn().mockResolvedValue(readers(3)),
          readerStatus: held.readerStatus,
        }),
      );
      await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(2));
      held.answer("r-1");
      await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(3));
    } finally {
      if (original) Object.defineProperty(navigator, "locks", original);
      else Reflect.deleteProperty(navigator, "locks");
    }
  });

  it("releases a held status place when its document closes", async () => {
    const frames: HTMLIFrameElement[] = [];
    const answers: (() => void)[] = [];
    const api = (ids: string[]): DashboardApi =>
      stubApi({
        listReaders: vi.fn().mockResolvedValue(ids.map((id) => ({ ...READERS[0]!, id }))),
        readerStatus: vi.fn(
          () =>
            new Promise<ReaderStatusView>((resolve) => {
              answers.push(() =>
                resolve({ printsOwnSlipAutomatically: false, online: true } as ReaderStatusView),
              );
            }),
        ),
      });
    const firstApi = api(["first-1", "first-2"]);
    const secondApi = api(["second-1", "second-2"]);

    try {
      frames.push(await mountInFrame(firstApi));
      await vi.waitFor(() => expect(firstApi.readerStatus).toHaveBeenCalledTimes(2));
      frames.push(await mountInFrame(secondApi));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(secondApi.readerStatus).not.toHaveBeenCalled();

      frames[0]!.remove();
      await vi.waitFor(() => expect(secondApi.readerStatus).toHaveBeenCalledTimes(2));
    } finally {
      for (const frame of frames) frame.remove();
      for (const answer of answers) answer();
    }
  });

  it("asks at most two readers at a time, so a silent card provider cannot hold every connection to the box", async () => {
    const held = heldStatuses();
    const { el } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue(readers(6)),
        readerStatus: held.readerStatus,
      }),
    );
    await waitForReaderStatusCalls(held.readerStatus, 2);
    await flush(el);
    expect(held.readerStatus.mock.calls.map(([id]) => id)).toEqual(["r-1", "r-2"]);

    held.answer("r-1");
    await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(held.readerStatus).toHaveBeenCalledTimes(3);
    expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online");
  });

  it("asks every active reader in the end", async () => {
    const held = heldStatuses();
    const { el } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue(readers(6)),
        readerStatus: held.readerStatus,
      }),
    );
    for (let i = 1; i <= 6; i++) {
      await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledWith(`r-${i}`));
      held.answer(`r-${i}`);
    }
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-6]")?.textContent).toBe("Online"),
    );
    expect(held.readerStatus).toHaveBeenCalledTimes(6);
  });

  it("starts no third read when a refresh asks again while two are still waiting", async () => {
    const held = heldStatuses();
    const api = liveApi({
      listReaders: vi.fn().mockResolvedValueOnce(readers(4)).mockResolvedValue(readers(5)),
      readerStatus: held.readerStatus,
    });
    const { el } = await mount(api);
    await waitForReaderStatusCalls(held.readerStatus, 2);
    expect(held.readerStatus).toHaveBeenCalledTimes(2);

    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(held.readerStatus).toHaveBeenCalledTimes(2);

    held.answer("r-1");
    held.answer("r-2");
    await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(4));
    await flush(el);
    expect(held.readerStatus.mock.calls.map(([id]) => id)).toEqual(["r-1", "r-2", "r-1", "r-2"]);
  });

  it("starts no third read when the screen is closed and opened again while two are still waiting", async () => {
    const held = heldStatuses();
    const api = stubApi({
      listReaders: vi.fn().mockResolvedValue(readers(4)),
      readerStatus: held.readerStatus,
    });
    const first = await mount(api);
    await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(2));
    expect(held.readerStatus).toHaveBeenCalledTimes(2);

    first.host.remove();
    const { el } = await mount(api);
    await flush(el);
    expect(held.readerStatus).toHaveBeenCalledTimes(2);

    held.answer("r-1");
    held.answer("r-2");
    await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(4));
    await flush(el);
    expect(held.readerStatus.mock.calls.map(([id]) => id)).toEqual(["r-1", "r-2", "r-1", "r-2"]);
  });

  it("starts no read for a screen closed while an action on it was still being answered", async () => {
    const held = heldStatuses();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { el, host } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue(readers(1)),
        readerStatus: held.readerStatus,
        saveReader: vi.fn().mockReturnValueOnce(pending),
      }),
    );
    await waitForReaderStatusCalls(held.readerStatus, 1);
    expect(held.readerStatus).toHaveBeenCalledTimes(1);
    qCell(el, "[data-test=edit-r-1]")!.click();
    await el.updateComplete;
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    await el.updateComplete;
    q(el, "[data-test=save-reader]")!.click();

    host.remove();
    release();
    await flush(el);
    expect(held.readerStatus).toHaveBeenCalledTimes(1);
  });

  it("asks its readers again when a closed screen is put back on the page", async () => {
    const held = heldStatuses();
    const { el, host } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue(readers(1)),
        readerStatus: held.readerStatus,
      }),
    );
    held.answer("r-1");
    await flush(el);

    host.remove();
    document.body.appendChild(host);
    await vi.waitFor(() => expect(held.readerStatus).toHaveBeenCalledTimes(2));
  });
});

describe("who carries each card reader, its QR label and its NFC sticker", () => {
  const READER_ID = "7d2c9a10-5b3e-4f61-8a2d-1c0e9b8a7f65";
  const carried: ReaderRow = { ...READERS[0]!, id: READER_ID, name: "Terrace" };

  it("names the device carrying each reader and who is signed in on it", async () => {
    const { el } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue([READERS[0], carried]),
        listReaderHolders: vi.fn().mockResolvedValue([
          {
            readerId: READER_ID,
            holder: { deviceId: "d2", deviceName: "Mobile 2", personName: "Ana" },
            paymentInProgressDeviceIds: [],
          },
        ]),
      }),
    );
    const holderOf = async (id: string) => {
      qCell(el, `[data-test=details-${id}]`)!.click();
      await flush(el);
      const text = detailsText(el, "reader-holder");
      detailsPart(el, "reader-details-close")!.click();
      await vi.waitFor(() => expect(detailsDialog(el)).toBeNull());
      return text;
    };
    expect(await holderOf(READER_ID)).toBe(
      t("equipment.holder_with_person").replace("{device}", "Mobile 2").replace("{person}", "Ana"),
    );
    expect(await holderOf("r-1")).toBe(t("equipment.holder_none"));
  });

  const readerMenu = (el: PaymentsScreen, id: string) =>
    [
      ...qCell(el, `[data-test=edit-${id}]`)!
        .closest("wt-row-actions")!
        .querySelectorAll<HTMLElement>("a[href], wt-button"),
    ].map((button) => button.dataset["test"]!.replace(`-${id}`, ""));

  it("the menu offers the reader's QR label, and an NFC sticker where the browser can write one", async () => {
    vi.stubGlobal("NDEFReader", undefined);
    try {
      let { el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue([carried]) }));
      expect(readerMenu(el, READER_ID).slice(0, 3)).toEqual(["edit", "details", "qr-label"]);
      vi.stubGlobal("NDEFReader", class {});
      ({ el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue([carried]) })));
      expect(readerMenu(el, READER_ID).slice(0, 4)).toEqual([
        "edit",
        "details",
        "qr-label",
        "nfc-sticker",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the label modal shows the exact code text formatEquipmentCode gives for this reader, and its QR image decodes to that text", async () => {
    const { el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue([carried]) }));
    const item = qCell(el, `[data-test=qr-label-${READER_ID}]`)!;
    const opener = item.closest("wt-row-actions")!.shadowRoot!.querySelector("button")!;
    item.click();
    await flush(el);
    const widget = q(el, "dashboard-equipment-qr-label")!;
    const inLabel = (selector: string) => widget.shadowRoot!.querySelector<HTMLElement>(selector);
    await vi.waitFor(() => expect(inLabel("[data-test=equipment-label-qr]")).not.toBeNull());
    expect((widget as EquipmentQrLabel).opener).toBe(opener);
    inLabel("[data-test=show-equipment-code]")!.click();
    await (widget as EquipmentQrLabel).updateComplete;
    const code = formatEquipmentCode("reader", READER_ID);
    expect(inLabel("[data-test=equipment-label-code]")!.textContent!.trim()).toBe(code);
    expect(inLabel("[data-test=equipment-label-name]")!.textContent!.trim()).toBe("Terrace");
    const qr = inLabel("[data-test=equipment-label-qr]") as HTMLImageElement;
    expect(await decodeQrImage(qr.src)).toBe(code);
  });

  it("NFC sticker writes the reader's code as it opens, and closes back to the list", async () => {
    const writes: string[] = [];
    vi.stubGlobal(
      "NDEFReader",
      class {
        scan = () => Promise.resolve();
        write(message: { records: { data: string }[] }) {
          writes.push(message.records[0]!.data);
          return new Promise<void>(() => {});
        }
      },
    );
    try {
      const { el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue([carried]) }));
      qCell(el, `[data-test=nfc-sticker-${READER_ID}]`)!.click();
      await flush(el);
      expect(writes).toEqual([formatEquipmentCode("reader", READER_ID)]);
      const widget = q(el, "dashboard-equipment-nfc-sticker")!;
      widget.shadowRoot!.querySelector<HTMLElement>("[data-test=close-equipment-nfc]")!.click();
      await vi.waitFor(() => expect(q(el, "dashboard-equipment-nfc-sticker")).toBeNull());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("keeps readers unknown while pending, then shows a successful empty list", async () => {
  let answer!: (readers: ReaderRow[]) => void;
  const api = stubApi({
    listReaders: vi.fn(
      () =>
        new Promise<ReaderRow[]>((resolve) => {
          answer = resolve;
        }),
    ),
  });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    panels: PANELS,
  });
  const table = () => q(el, "[data-test=readers-section] wt-data-table")!.shadowRoot!;
  expect(table().textContent).not.toContain(t("payments.readers_empty"));
  answer([]);
  await vi.waitFor(() => expect(table().textContent).toContain(t("payments.readers_empty")));
  expect(table().querySelector(".table-loading")).toBeNull();
});

const receivedLocale = currentLocale();
afterEach(() => setLocale(receivedLocale));

const comparison = {
  day: "2026-07-01",
  timeZone: "Europe/Madrid",
  complete: false,
  backupMatches: [],
  backupUnmatched: [],
  pairedAudit: { complete: false, matched: 0, toCheck: 0, rows: [] },
  refundAudit: {
    complete: false,
    checkedAt: [],
    matches: [],
    agreements: [],
    exceptions: [],
    outside: [],
  },
};

it.each([true, false])(
  "retries the chosen SumUp day at the heading with a failed list: %s",
  async (listFailed) => {
    const offline = { code: "connection.failed" };
    let finish!: () => void;
    const getBackupAudit = vi
      .fn()
      .mockResolvedValueOnce(comparison)
      .mockRejectedValueOnce(offline)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = () => resolve({ ...comparison, day: "2026-07-02" });
        }),
      );
    const listHeldPayments = vi.fn().mockResolvedValue([]);
    if (listFailed) listHeldPayments.mockRejectedValueOnce(offline);
    const api = stubApi({ getBackupAudit, listHeldPayments });
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api,
      panels: [],
      surface: "checks",
    });
    await page.getByRole("button", { name: t("payments.backup.title"), exact: true }).click();
    const root = el.shadowRoot!;
    const audit = root.querySelector("dashboard-backup-audit")!.shadowRoot!;
    await expect.poll(() => audit.querySelector("wt-data-table")).toBeTruthy();
    audit
      .querySelector("wt-input")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-07-02" } }));
    await expect.poll(() => audit.querySelector("[data-test=audit-read-error]")).toBeTruthy();
    expect(audit.querySelector("[data-first-read-failed]")).toBeNull();
    const retry = root.querySelector<HTMLElement>("[data-first-read-retry]")!;
    expect(retry.closest("[data-test=bill-load-error]")).toBeTruthy();
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => getBackupAudit.mock.calls.length).toBe(3);
    expect(retry.hasAttribute("loading")).toBe(true);
    finish();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    await expect.poll(() => audit.querySelector("wt-data-table")).toBeTruthy();
    expect(getBackupAudit.mock.calls.map(([day]) => day)).toEqual([
      undefined,
      "2026-07-02",
      "2026-07-02",
    ]);
    expect(listHeldPayments).toHaveBeenCalledTimes(listFailed ? 2 : 1);
    expect(api.listStuckBillPayments).toHaveBeenCalledTimes(1);
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
  },
);

it("dims the last SumUp comparison while the page offers retry", async () => {
  const getBackupAudit = vi
    .fn()
    .mockResolvedValueOnce(comparison)
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue(comparison);
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api: stubApi({ getBackupAudit }),
    panels: [],
    surface: "checks",
  });
  await page.getByRole("button", { name: t("payments.backup.title"), exact: true }).click();
  const root = el.shadowRoot!;
  const audit = root.querySelector("dashboard-backup-audit")!.shadowRoot!;
  const opacity = () => getComputedStyle(audit.querySelector(".read-kept-content")!).opacity;
  await expect.poll(() => audit.querySelector("wt-data-table")).toBeTruthy();
  await page.getByRole("button", { name: t("payments.backup.retry"), exact: true }).click();
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(opacity()).toBe("0.5");
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(opacity).toBe("1");
});

it("drops the SumUp outage when the comparison is no longer available", async () => {
  const api = stubApi({ getBackupAudit: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    panels: [],
    surface: "checks",
  });
  await page.getByRole("button", { name: t("payments.backup.title"), exact: true }).click();
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeTruthy();
  const audit =
    root.querySelector<import("../widgets/backup-audit.js").BackupAudit>("dashboard-backup-audit")!;
  const redraw = vi.spyOn(audit, "render");
  el.requestUpdate();
  await el.updateComplete;
  await audit.updateComplete;
  expect(redraw).not.toHaveBeenCalled();
  const toggle = page.getByRole("button", { name: t("payments.backup.title"), exact: true });
  await toggle.click();
  await expect.poll(() => root.querySelector("dashboard-backup-audit")).toBeNull();
  expect(root.querySelector("[data-first-read-failed]")).toBeNull();
  await toggle.click();
  await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeTruthy();
  el.canManageHardware = false;
  await el.updateComplete;
  expect(root.querySelector("dashboard-backup-audit")).toBeNull();
  expect(root.querySelector("[data-first-read-failed]")).toBeNull();
});

it("keeps the backup comparison mounted through collapse and starts fresh on reopening", async () => {
  const api = stubApi({
    getBackupAudit: vi.fn().mockResolvedValue(comparison),
  });
  const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
    api,
    panels: [],
    surface: "checks",
  });
  const button = page.getByRole("button", { name: t("payments.backup.title"), exact: true });
  const audit = () => el.shadowRoot!.querySelector("dashboard-backup-audit");
  const disclosure = el.shadowRoot!.querySelector("wt-disclosure")!;
  const body = disclosure.shadowRoot!.getElementById(
    disclosure.shadowRoot!.querySelector("button")!.getAttribute("aria-controls")!,
  )!;
  const starts = vi.fn();
  body.addEventListener("transitionrun", (event) => {
    if (event.target === body && event.propertyName === "height") starts();
  });
  expect(audit()).toBeNull();
  await button.click();
  await expect.poll(audit).toBeTruthy();
  const first = audit();
  await expect.poll(() => starts.mock.calls.length).toBeGreaterThan(0);
  await disclosure.whenSettled();

  (await button.element()).dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(audit()).toBe(first);
  await expect.poll(audit, { timeout: 3000 }).toBeNull();

  await button.click();
  await expect.poll(audit).toBeTruthy();
  expect(audit()).not.toBe(first);
});

describe("searching and filtering the card readers", () => {
  const readers: ReaderRow[] = [
    READERS[0]!,
    {
      id: "r-2",
      provider: "zeta",
      name: "Patio reader",
      active: true,
      canEnable: true,
      printsOwnSlipAutomatically: false,
      profiles: [],
      usedBy: [{ name: "Patio till", fromProfile: false }],
    },
    {
      id: "r-3",
      provider: "acme",
      name: "Spare reader",
      active: false,
      canEnable: false,
      printsOwnSlipAutomatically: false,
      profiles: [],
      usedBy: [],
    },
    // Unknown status, so no search or filter above picks them; they make the table offer its tools.
    ...Array.from({ length: 6 }, (_, index) => ({
      id: `stand-${index + 1}`,
      provider: "acme",
      name: `Stand ${index + 1}`,
      active: true,
      canEnable: true,
      printsOwnSlipAutomatically: false,
      profiles: [],
      usedBy: [],
    })),
  ];
  async function mountReaders(): Promise<PaymentsScreen> {
    const { el } = await mount(
      stubApi({
        listPaymentProviders: vi.fn().mockResolvedValue(BOTH_CONNECTED),
        listReaders: vi.fn().mockResolvedValue(readers),
        readerStatus: vi.fn((id: string) =>
          Promise.resolve({
            printsOwnSlipAutomatically: false,
            online: id !== "r-2",
            unreachable: id.startsWith("stand-"),
          } as ReaderStatusView),
        ),
      }),
    );
    await flush(el);
    return el;
  }
  const table = (el: PaymentsScreen) => el.shadowRoot!.querySelector("wt-data-table")!;
  function rowKeys(el: PaymentsScreen): string[] {
    return [...table(el).shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
      row.getAttribute("data-row-key")!,
    );
  }
  async function searchReaders(el: PaymentsScreen, value: string): Promise<void> {
    const search = tableSearchInput(table(el).shadowRoot!);
    search.value = value;
    search.dispatchEvent(new Event("input"));
    await flush(el);
    await table(el).updateComplete;
  }
  const filterOf = (el: PaymentsScreen, key: string) =>
    table(el).shadowRoot!.querySelector<HTMLElement>(`wt-combobox[data-filter="${key}"]`)!;

  it("narrows the readers to those whose name or till matches the search", async () => {
    const el = await mountReaders();
    await searchReaders(el, "patio reader");
    expect(rowKeys(el)).toEqual(["r-2"]);
    await searchReaders(el, "terrace till");
    expect(rowKeys(el)).toEqual(["r-1"]);
  });

  it.each(["en", "es-ES"])(
    "narrows the readers to those whose shown status or provider matches the search (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const el = await mountReaders();
        await searchReaders(el, t("payments.reader_status_offline"));
        expect(rowKeys(el)).toEqual(["r-2"]);
        await searchReaders(el, t("payments.reader_status_online"));
        expect(rowKeys(el)).toEqual(["r-1"]);
        await searchReaders(el, t("payments.reader_unpaired"));
        expect(rowKeys(el)).toEqual(["r-3"]);
        await searchReaders(el, "zeta pay");
        expect(rowKeys(el)).toEqual(["r-2"]);
      } finally {
        setLocale(before);
      }
    },
  );

  it("narrows the readers to the provider chosen", async () => {
    const el = await mountReaders();
    const filter = filterOf(el, "provider") as HTMLElement & { options: { label: string }[] };
    expect(filter.options.map((o) => o.label)).toEqual([
      t("payments.filter_provider_all"),
      "Acme Pay",
      "Zeta Pay",
    ]);
    await chooseOptions(filter, ["zeta"]);
    await flush(el);
    expect(rowKeys(el)).toEqual(["r-2"]);
  });

  it("narrows the readers to the status chosen", async () => {
    const el = await mountReaders();
    await chooseOptions(filterOf(el, "status"), ["offline"]);
    await flush(el);
    expect(rowKeys(el)).toEqual(["r-2"]);
    await chooseOptions(filterOf(el, "status"), ["unpaired"]);
    await flush(el);
    expect(rowKeys(el)).toEqual(["r-3"]);
  });

  it("translates the readers' filter panel", async () => {
    const el = await mountReaders();
    const filter = filterOf(el, "status") as HTMLElement & {
      searchPlaceholder: string;
      noResultsLabel: string;
    };
    expect([filter.searchPlaceholder, filter.noResultsLabel]).toEqual([
      t("categories.combobox_search"),
      t("categories.combobox_no_results"),
    ]);
    expect(
      table(el).shadowRoot!.querySelector(".filters-trigger")!.getAttribute("aria-label"),
    ).toBe(tableDefaultWords(currentLocale()).filters);
  });
});

describe("the card readers' title row and table tools", () => {
  const numbered = (count: number) => NINE_READERS.slice(0, count);
  const table = (el: PaymentsScreen) => el.shadowRoot!.querySelector("wt-data-table")!;
  const tools = (el: PaymentsScreen) => {
    const root = table(el).shadowRoot!;
    return {
      search: root.querySelector("wt-input.table-search") !== null,
      filters: root.querySelector(".filters-trigger") !== null,
      columns: root.querySelector(".columns-trigger") !== null,
    };
  };
  afterEach(() => localStorage.removeItem("waitron.payments.readers.table:column-order"));

  it("puts the title and Add a card reader in one row", async () => {
    const { el } = await mount();
    const heading = q(el, "h1")!;
    expect(heading.parentElement).not.toBeNull();
    const button = q(el, "[data-test=add-reader]")!;
    expect(heading.parentElement).toBe(button.parentElement);
    expect(heading.parentElement!.classList.contains("heading")).toBe(true);
    expect(button.textContent!.trim()).toBe("Add a card reader");
    setLocale("es-ES");
    await el.requestUpdate();
    await el.updateComplete;
    expect(button.textContent!.trim()).toBe("Añadir un lector de tarjetas");
  });

  it("offers the search, filters and column chooser with 9 or 3 readers", async () => {
    const many = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue(numbered(9)) }));
    await table(many.el).updateComplete;
    expect(tools(many.el)).toEqual({ search: true, filters: true, columns: true });
    cleanupWidgets();
    const few = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue(numbered(3)) }));
    await table(few.el).updateComplete;
    expect(tools(few.el)).toEqual({ search: true, filters: true, columns: true });
  });

  it("restores the saved column order with 3 readers", async () => {
    localStorage.setItem(
      "waitron.payments.readers.table:column-order",
      JSON.stringify(["battery", "provider", "status", "usedBy"]),
    );
    const { el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue(numbered(3)) }));
    await table(el).updateComplete;
    expect(headers(el)[1]).toBe(t("payments.reader_col_battery"));
  });

  it("keeps the tools and saved column order when a live update leaves 3 of 9 readers", async () => {
    localStorage.setItem(
      "waitron.payments.readers.table:column-order",
      JSON.stringify(["battery", "provider", "status", "usedBy"]),
    );
    const listReaders = vi.fn().mockResolvedValue(numbered(9));
    const api = liveApi({ listReaders });
    const { el } = await mount(api);
    await table(el).updateComplete;
    expect(headers(el)[1]).toBe(t("payments.reader_col_battery"));
    expect(tools(el).search).toBe(true);
    listReaders.mockResolvedValue(numbered(3));
    api.liveData.refresh();
    await vi.waitFor(() => expect(table(el).rows).toHaveLength(3));
    expect(tools(el)).toEqual({ search: true, filters: true, columns: true });
    expect(headers(el)[1]).toBe(t("payments.reader_col_battery"));
  });

  it("keeps the active search, filter and focused row when a live update leaves 8 of 9 readers", async () => {
    const listReaders = vi.fn().mockResolvedValue(numbered(9));
    const api = liveApi({
      listReaders,
      readerStatus: vi.fn((id: string) =>
        Promise.resolve({ printsOwnSlipAutomatically: false, online: id !== "r-5" }),
      ),
    });
    const { el } = await mount(api);
    const before = table(el);
    await before.updateComplete;
    before.chooseFilter("status", ["online"]);
    const search = tableSearchInput(before.shadowRoot!);
    search.value = "Reader 2";
    search.dispatchEvent(new Event("input"));
    await before.updateComplete;
    const shown = () =>
      [...before.shadowRoot!.querySelectorAll("tbody tr[data-row-key]")].map((row) =>
        row.getAttribute("data-row-key"),
      );
    expect(shown()).toEqual(["r-2"]);
    const activator = () =>
      before.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="r-2"] .row-activate')!;
    activator().focus();
    expect(before.shadowRoot!.activeElement).toBe(activator());

    listReaders.mockResolvedValue(numbered(8));
    api.liveData.refresh();
    await vi.waitFor(() => expect(before.rows).toHaveLength(8));
    expect(table(el)).toBe(before);
    expect(tools(el)).toEqual({ search: true, filters: true, columns: true });
    expect(tableSearchInput(before.shadowRoot!).value).toBe("Reader 2");
    expect(before.shadowRoot!.querySelector(".filter-tag")?.textContent).toContain("Online");
    expect(shown()).toEqual(["r-2"]);
    expect(before.shadowRoot!.activeElement).toBe(activator());
    expect(document.activeElement).toBe(el);
  });
});

describe("the card readers' columns", () => {
  const reader = (id: string, extra: Partial<ReaderRow> = {}): ReaderRow => ({
    ...READERS[0]!,
    id,
    name: id,
    usedBy: [],
    ...extra,
  });
  const STATUSES: Record<string, ReaderStatusView> = {
    on: { printsOwnSlipAutomatically: false, online: true, batteryPercent: 82 },
    off: {
      printsOwnSlipAutomatically: false,
      online: false,
      batteryPercent: 14,
      lastSeenAt: "2026-12-01T09:00:00.000Z",
    },
    unk: { printsOwnSlipAutomatically: false, online: false, unreachable: true },
    pair: { printsOwnSlipAutomatically: false, online: false, pairingStatus: "processing" },
    at20: { printsOwnSlipAutomatically: false, online: true, batteryPercent: 20 },
    at21: { printsOwnSlipAutomatically: false, online: true, batteryPercent: 21 },
  };
  const mountColumns = (readers: ReaderRow[], providers = PROVIDERS) =>
    mount(
      stubApi({
        listPaymentProviders: vi.fn().mockResolvedValue(providers),
        listReaders: vi.fn().mockResolvedValue(readers),
        readerStatus: vi.fn((id: string) => Promise.resolve(STATUSES[id])),
      }),
    );
  const dotBefore = (cell: HTMLElement | null) => {
    const dot = cell?.previousElementSibling;
    return dot?.localName === "dashboard-status-dot" ? dot.getAttribute("tone") : null;
  };
  // Painted by the screen's ::part() rules, so this reads the colour the browser computed.
  const muted = (node: Element | null) =>
    node instanceof HTMLElement &&
    getComputedStyle(node).color ===
      computedColour(node.getRootNode() as ShadowRoot, "var(--wt-color-text-muted)") &&
    getComputedStyle(node).color !== getComputedStyle(node.parentElement!).color;

  it("puts a dot of its tone before each status word, on one line", async () => {
    const { el } = await mountColumns([
      reader("on"),
      reader("off"),
      reader("unk"),
      reader("gone", { active: false, canEnable: false }),
      reader("pair"),
    ]);
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-pair]")?.textContent).toBe("Pairing…"),
    );
    expect(
      ["on", "off", "unk", "gone", "pair"].map((id) => {
        const word = qCell(el, `[data-test=reader-status-${id}]`);
        return [word?.textContent, dotBefore(word)];
      }),
    ).toEqual([
      ["Online", "success"],
      ["Offline", "warning"],
      ["Unknown", "hollow"],
      ["Unpaired", "hollow"],
      ["Pairing…", "busy"],
    ]);
    const cell = qCell(el, "[data-test=reader-status-on]")!.parentElement!;
    expect(getComputedStyle(cell).whiteSpace).toBe("nowrap");
  });

  it("shows the warning dot only at or below 20% battery, and a muted dash with no reading", async () => {
    const { el } = await mountColumns([reader("on"), reader("off"), reader("unk")]);
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-battery-off]")?.textContent).toBe("14%"),
    );
    expect(dotBefore(qCell(el, "[data-test=reader-battery-off]"))).toBe("warning");
    expect(
      getComputedStyle(qCell(el, "[data-test=reader-battery-off]")!.parentElement!).whiteSpace,
    ).toBe("nowrap");
    expect(qCell(el, "[data-test=reader-battery-on]")!.textContent).toBe("82%");
    expect(dotBefore(qCell(el, "[data-test=reader-battery-on]"))).toBeNull();
    const none = qCell(el, "[data-test=reader-battery-unk]")!;
    expect(none.textContent).toBe("—");
    expect(muted(none)).toBe(true);
  });

  it("shows the warning dot at 20% battery, as the box's alert does, and none at 21%", async () => {
    const { el } = await mountColumns([reader("at20"), reader("at21")]);
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-battery-at21]")?.textContent).toBe("21%"),
    );
    expect(qCell(el, "[data-test=reader-battery-at20]")!.textContent).toBe("20%");
    expect(dotBefore(qCell(el, "[data-test=reader-battery-at20]"))).toBe("warning");
    expect(dotBefore(qCell(el, "[data-test=reader-battery-at21]"))).toBeNull();
  });

  it("lists every device using a reader, marking a profile's and noting it under the table", async () => {
    setLocale("es-ES");
    const { el } = await mountColumns([
      reader("on", {
        usedBy: [
          { name: "Waiter 2", fromProfile: false },
          { name: "Deli till", fromProfile: true },
          { name: "Bar till", fromProfile: false },
        ],
      }),
      reader("off"),
    ]);
    expect(headers(el)).toContain("Usado por");
    const used = qCell(el, "[data-test=reader-use-on]")!;
    expect(used.textContent!.replace(/\s+/g, " ").trim()).toBe("Waiter 2, Deli till, Bar till");
    expect(used.hasAttribute("title")).toBe(false);
    const marks = [...used.querySelectorAll("dashboard-inherited-mark")];
    expect(marks.map((mark) => mark.textContent)).toEqual(["Deli till"]);
    const none = qCell(el, "[data-test=reader-use-off]")!;
    expect(none.textContent).toBe("Ninguno");
    expect(muted(none)).toBe(true);
    const note = q(el, "[data-test=readers-section] [data-test=inherited-note]")!;
    expect(note.localName).toBe("dashboard-inherited-mark");
    expect(note.textContent).toBe("el dispositivo lo toma de su perfil.");
  });

  it("leaves the note out when no device takes a reader from its profile", async () => {
    const { el } = await mountColumns([
      reader("on", { usedBy: [{ name: "Waiter 1", fromProfile: false }] }),
    ]);
    expect(qCell(el, "[data-test=reader-use-on]")!.textContent!.trim()).toBe("Waiter 1");
    expect(qCell(el, "[data-test=reader-use-on] dashboard-inherited-mark")).toBeNull();
    expect(q(el, "[data-test=inherited-note]")).toBeNull();
  });

  it("shows the Provider column only while more than one provider is connected", async () => {
    const one = await mountColumns([reader("on")]);
    expect(headers(one.el)).not.toContain("Provider");
    cleanupWidgets();
    const two = await mountColumns([reader("on")], BOTH_CONNECTED);
    expect(headers(two.el)).toContain("Provider");
    expect(qCell(two.el, "tbody")!.textContent).toContain("Acme Pay");
  });

  it("shows Last seen by day-only time, or a muted dash when there is none", async () => {
    const { el } = await mountColumns([
      reader("off"),
      reader("on"),
      reader("gone", { active: false, canEnable: false }),
    ]);
    expect(headers(el)).toEqual(["Name", "Status", "Battery", "Used by", "Last seen", "Actions"]);
    await vi.waitFor(() => expect(qCell(el, "wt-relative-time")).not.toBeNull());
    const time = qCell(el, "[data-test=reader-seen-off] wt-relative-time")!;
    expect(time.getAttribute("datetime")).toBe("2026-12-01T09:00:00.000Z");
    expect(time.hasAttribute("day-only")).toBe(true);
    for (const id of ["on", "gone"]) {
      const dash = qCell(el, `[data-test=reader-seen-${id}]`)!;
      expect(dash.textContent).toBe("—");
      expect(muted(dash)).toBe(true);
    }
  });

  it("sorts Last seen by the time, not by its words", async () => {
    // Listed and named in the other order, so only the time puts them in this one.
    const seen: Record<string, string> = {
      "a-late": "2026-12-01T10:00:00.000Z",
      "b-early": "2026-11-30T10:00:00.000Z",
    };
    const { el } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue([reader("a-late"), reader("b-early")]),
        readerStatus: vi.fn((id: string) =>
          Promise.resolve({
            printsOwnSlipAutomatically: false,
            online: true,
            lastSeenAt: seen[id],
          }),
        ),
      }),
    );
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-seen-b-early] wt-relative-time")).not.toBeNull(),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    table.shadowRoot!.querySelector<HTMLButtonElement>("button[data-sort=lastSeen]")!.click();
    await table.updateComplete;
    const names = [...table.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
      row.querySelector("td")!.textContent!.trim(),
    );
    expect(names).toEqual(["b-early", "a-late"]);
  });
  it("treats a Last seen time it cannot read, or one ahead of now, as none", async () => {
    // Listed missing-first, so only treating them as missing puts them last in both directions.
    const seen: Record<string, string> = {
      ahead: "2999-01-01T00:00:00.000Z",
      garbled: "not a time",
      early: "2026-11-30T10:00:00.000Z",
      late: "2026-12-01T10:00:00.000Z",
    };
    const { el } = await mount(
      stubApi({
        listReaders: vi
          .fn()
          .mockResolvedValue(Object.keys(seen).map((id) => ({ ...READERS[0]!, id, name: id }))),
        readerStatus: vi.fn((id: string) =>
          Promise.resolve({
            printsOwnSlipAutomatically: false,
            online: true,
            lastSeenAt: seen[id],
          }),
        ),
      }),
    );
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-seen-late] wt-relative-time")).not.toBeNull(),
    );
    for (const id of ["ahead", "garbled"]) {
      const dash = qCell(el, `[data-test=reader-seen-${id}]`)!;
      expect(dash.textContent).toBe("—");
      expect(dash.querySelector("wt-relative-time")).toBeNull();
    }
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const names = () =>
      [...table.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
        row.querySelector("td")!.textContent!.trim(),
      );
    const sort = table.shadowRoot!.querySelector<HTMLButtonElement>("button[data-sort=lastSeen]")!;
    sort.click();
    await table.updateComplete;
    expect(names()).toEqual(["early", "late", "ahead", "garbled"]);
    sort.click();
    await table.updateComplete;
    expect(names()).toEqual(["late", "early", "ahead", "garbled"]);
  });
});

describe("the readers table's row click", () => {
  async function rowParts(el: PaymentsScreen) {
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const cell = table.shadowRoot!.querySelector<HTMLElement>(
      'tbody tr[data-row-key="r-1"] td:nth-child(2)',
    )!;
    const spot = await rowBlankSpot(cell, (box) => ({ x: box.width - 6, y: 2 }));
    return { table, ...spot };
  }

  it("opens the reader's Edit dialog from a click on a later cell's blank space", async () => {
    const { el } = await mount();
    const { button, click } = await rowParts(el);
    expect(button.getAttribute("aria-label")).toBe(`${t("action.edit")}: Front counter`);
    await click();
    await flush(el);
    const dialogs = el.shadowRoot!.querySelectorAll("[data-test=reader-editor]");
    expect(dialogs).toHaveLength(1);
    expect(q(el, "[data-test=edit-reader-name]")).not.toBeNull();
  });

  it("leaves the row menu's Details to open only the details", async () => {
    const { el } = await mount();
    await rowParts(el);
    qCell(el, "wt-row-actions")!.shadowRoot!.querySelector("button")!.click();
    await flush(el);
    qCell(el, "[data-test=details-r-1]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-test=reader-details]")).toHaveLength(1);
    expect(q(el, "[data-test=reader-editor]")).toBeNull();
  });

  it("does nothing while a save is still finishing", async () => {
    let release!: (rows: ReaderRow[]) => void;
    const refresh = new Promise<ReaderRow[]>((resolve) => {
      release = resolve;
    });
    const listReaders = vi.fn().mockResolvedValueOnce(READERS).mockReturnValueOnce(refresh);
    const { el } = await mount(stubApi({ listReaders }));
    qCell(el, "[data-test=edit-r-1]")!.click();
    await el.updateComplete;
    changeName(el, "[data-test=edit-reader-name]", "Garden");
    await el.updateComplete;
    q(el, "[data-test=save-reader]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    await vi.waitFor(() => expect(listReaders).toHaveBeenCalledTimes(2));
    const details = () => qCell(el, "[data-test=details-r-1]")!;
    expect(details().getAttribute("aria-disabled")).toBe("true");
    details().click();
    await flush(el);
    expect(detailsDialog(el)).toBeNull();
    const edit = () => qCell(el, "[data-test=edit-r-1]")!;
    expect(edit().getAttribute("aria-disabled")).toBe("true");
    edit().click();
    await flush(el);
    expect(q(el, "[data-test=reader-editor]")).toBeNull();
    const { click } = await rowParts(el);

    await click();
    await flush(el);

    expect(q(el, "[data-test=reader-editor]")).toBeNull();
    release(READERS);
    await flush(el);
    expect(details().hasAttribute("aria-disabled")).toBe(false);
    edit().click();
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).not.toBeNull());
  });

  it("hands focus back to the clicked row's button when the dialog closes, in a browser that does not focus a clicked button", async () => {
    const { el } = await mount();
    const { table, button, click } = await rowParts(el);
    // Stands in for a browser that does not focus a clicked button: the dialog then has nothing of its own to return to.
    table.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
    await click();
    await flush(el);
    expect(q(el, "[data-test=reader-editor]")).not.toBeNull();
    expect(table.shadowRoot!.activeElement).not.toBe(button);

    q(el, "[data-test=close-reader-editor]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=reader-editor]")).toBeNull());
    await flush(el);
    expect(table.shadowRoot!.activeElement).toBe(button);
  });
});

describe("the readers list while it loads and when it cannot load", () => {
  const readerTable = (el: PaymentsScreen) => q(el, "[data-test=readers-section] wt-data-table");
  const inTable = (el: PaymentsScreen, selector: string) =>
    readerTable(el)?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
  const loadBox = (el: PaymentsScreen) => inTable(el, ".table-loading");
  const failBox = (el: PaymentsScreen) => inTable(el, "[data-first-read-failed]");
  const readerRows = (el: PaymentsScreen) =>
    readerTable(el)?.shadowRoot?.querySelectorAll("tbody tr").length ?? 0;
  const pageAlert = (el: PaymentsScreen) =>
    el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]");
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim();

  it("shows grey shapes and Checking card readers… until the list arrives", async () => {
    let answer!: (rows: ReaderRow[]) => void;
    const listReaders = vi.fn(
      () =>
        new Promise<ReaderRow[]>((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mount(stubApi({ listReaders }));
    expect(text(loadBox(el)!.querySelector("[role=status]"))).toBe("Checking card readers…");
    await vi.waitFor(() => expect(loadBox(el)!.querySelector("wt-placeholder")).not.toBeNull());
    expect(readerRows(el)).toBe(0);

    answer(READERS);
    await vi.waitFor(() => expect(readerRows(el)).toBe(READERS.length));
    expect(loadBox(el)).toBeNull();
    expect(failBox(el)).toBeNull();
  });

  it.each([
    ["connection.failed", "Can't reach the box."],
    ["connection.timed_out", "Can't reach the box."],
    [
      "authorization.not_permitted",
      "Card readers could not be loaded. You don't have permission to do that.",
    ],
  ])("names a failed list in its own notice, with no page alert (%s)", async (code, words) => {
    const { el } = await mount(stubApi({ listReaders: vi.fn().mockRejectedValue({ code }) }));
    await vi.waitFor(() => expect(failBox(el)).not.toBeNull());
    expect(text(failBox(el)!.querySelector("[role=alert]"))).toBe(words);
    const retry = failBox(el)!.querySelector("[data-first-read-retry]")!;
    expect(retry.getAttribute("variant")).toBe("secondary");
    expect(text(retry)).toBe("Try again");
    expect(pageAlert(el)).toBeNull();
    expect(loadBox(el)).toBeNull();
    expect(readerRows(el)).toBe(0);
  });

  it("offers one connection retry that reloads both card machine lists", async () => {
    const listReaders = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const getOtherCardMachines = vi.fn().mockRejectedValue({ code: "connection.timed_out" });
    const listPaymentProviders = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const listReaderHolders = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const { el } = await mount(
      liveApi({
        listReaders,
        getOtherCardMachines,
        listPaymentProviders,
        listReaderHolders,
      }),
    );
    await vi.waitFor(() => expect(failBox(el)).not.toBeNull());
    await el.shadowRoot!.querySelector("dashboard-other-card-machines")!.updateComplete;
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    expect(retry.elements()).toHaveLength(1);
    expect(pageAlert(el)).toBeNull();
    expect(page.getByText("Can't reach the box.", { exact: true }).elements()).toHaveLength(1);

    listPaymentProviders.mockResolvedValue(PROVIDERS);
    listReaderHolders.mockResolvedValue([]);
    listReaders.mockResolvedValue(READERS);
    let reply!: (view: OtherCardMachinesView) => void;
    getOtherCardMachines.mockImplementation(
      () =>
        new Promise<OtherCardMachinesView>((resolve) => {
          reply = resolve;
        }),
    );
    await retry.click();
    await vi.waitFor(() => expect(readerRows(el)).toBe(READERS.length));
    expect(failBox(el)).not.toBeNull();
    expect(page.getByText("Can't reach the box.", { exact: true }).elements()).toHaveLength(1);
    reply({
      revision: 1,
      otherCardMachines: [{ id: "m1", name: "Bar terminal", paysInto: "other" }],
    });
    await expect.element(page.getByRole("group", { name: "Bar terminal" })).toBeVisible();
    await vi.waitFor(() => expect(readerRows(el)).toBe(READERS.length));
    expect(listReaders).toHaveBeenCalledTimes(2);
    expect(getOtherCardMachines).toHaveBeenCalledTimes(2);
    expect(retry.elements()).toHaveLength(0);
  });

  it("names Other card machines when that list alone fails", async () => {
    const { el } = await mount(
      liveApi({ getOtherCardMachines: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    );
    await expect
      .element(page.getByText("Other card machines could not be loaded.", { exact: true }))
      .toBeVisible();
    expect(readerRows(el)).toBe(READERS.length);
  });

  it("keeps the rows usable under the notice when a later read of the list fails", async () => {
    const api = liveApi();
    const { el } = await mount(api);
    await vi.waitFor(() => expect(readerRows(el)).toBe(READERS.length));
    vi.mocked(api.listReaders).mockRejectedValue({ code: "connection.failed" });
    api.liveData.refresh();
    await vi.waitFor(() => expect(failBox(el)).not.toBeNull());
    expect(readerRows(el)).toBe(READERS.length);
    const notice = failBox(el)!;
    const firstRow = inTable(el, "tbody tr")!;
    expect(
      notice.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(inTable(el, "[data-test=edit-r-1]")).not.toBeNull();
    expect(pageAlert(el)).toBeNull();
  });

  it("keeps the rows in place while Try again reads the list again", async () => {
    const api = liveApi();
    const { el } = await mount(api);
    await vi.waitFor(() => expect(readerRows(el)).toBe(READERS.length));
    let answer!: (rows: ReaderRow[]) => void;
    vi.mocked(api.listReaders)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockImplementationOnce(
        () =>
          new Promise<ReaderRow[]>((resolve) => {
            answer = resolve;
          }),
      );
    api.liveData.refresh();
    await vi.waitFor(() => expect(failBox(el)).toBeInstanceOf(HTMLElement));
    failBox(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(api.listReaders).toHaveBeenCalledTimes(3));
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
    expect(loadBox(el)).toBeNull();
    expect(readerRows(el)).toBe(READERS.length);
    answer(READERS);
    await vi.waitFor(() => expect(failBox(el)).toBeNull());
    expect(readerRows(el)).toBe(READERS.length);
  });

  it("offers one retry when one related read times out and another is refused", async () => {
    const api = stubApi({
      listPaymentProviders: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listReaderHolders: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mount(api);
    const retries = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-first-read-retry]");
    expect(retries).toHaveLength(1);
    expect(el.shadowRoot!.textContent).toContain("Card providers could not be loaded.");
    retries[0]!.click();
    await vi.waitFor(() => expect(api.listPaymentProviders).toHaveBeenCalledTimes(2));
    expect(api.listReaderHolders).toHaveBeenCalledTimes(2);
    expect(api.listReaders).toHaveBeenCalledTimes(1);
  });

  it("retries a failed provider read without reloading the working lists", async () => {
    const api = liveApi({
      listPaymentProviders: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(PROVIDERS),
    });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(pageAlert(el)).not.toBeNull());
    q(el, "[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(pageAlert(el)).toBeNull());
    expect(api.listPaymentProviders).toHaveBeenCalledTimes(2);
    expect(api.listReaderHolders).toHaveBeenCalledTimes(1);
    expect(api.listReaders).toHaveBeenCalledTimes(1);
  });

  it("keeps an independent refusal after the providers lose the same connection as the readers", async () => {
    let failProviders!: (reason: unknown) => void;
    const { el } = await mount(
      stubApi({
        listPaymentProviders: vi.fn(
          () =>
            new Promise<PaymentProviderRow[]>((_, reject) => {
              failProviders = reject;
            }),
        ),
        listReaders: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        listReaderHolders: vi.fn().mockRejectedValue({ code: "server.internal" }),
      }),
    );
    await vi.waitFor(() => expect(failBox(el)).not.toBeNull());
    expect(text(pageAlert(el))).toBe("The readers’ tills could not be loaded.");
    failProviders({ code: "connection.timed_out" });
    await flush(el);
    expect(text(pageAlert(el))).toBe("The readers’ tills could not be loaded.");
  });

  it("retries the other card machines after the reader list loads", async () => {
    const getOtherCardMachines = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const { el } = await mount(liveApi({ getOtherCardMachines }));
    expect(readerRows(el)).toBe(READERS.length);
    expect(failBox(el)).toBeNull();
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    expect(retry.elements()).toHaveLength(1);
    const notice = q(el, "[data-first-read-failed]")!;
    const readers = q(el, "[data-test=readers-section]")!;
    expect(
      readers.getBoundingClientRect().top - notice.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(12);

    getOtherCardMachines.mockResolvedValue({ revision: 1, otherCardMachines: [] });
    await retry.click();
    await expect.element(page.getByText("No other card machines yet.")).toBeVisible();
    expect(retry.elements()).toHaveLength(0);
  });

  it("opens the linked reader while the machines retry is still waiting", async () => {
    const originalUrl = location.href;
    history.replaceState(null, "", "/payments/reader/r-1");
    try {
      const listReaders = vi.fn().mockRejectedValue({ code: "connection.failed" });
      const getOtherCardMachines = vi.fn().mockRejectedValue({ code: "connection.failed" });
      const { el } = await mount(liveApi({ listReaders, getOtherCardMachines }));
      await vi.waitFor(() => expect(failBox(el)).not.toBeNull());
      expect(q(el, "[data-test=reader-editor]")).toBeNull();
      listReaders.mockResolvedValue(READERS);
      let reply!: (view: OtherCardMachinesView) => void;
      getOtherCardMachines.mockImplementation(
        () =>
          new Promise<OtherCardMachinesView>((resolve) => {
            reply = resolve;
          }),
      );
      failBox(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      await vi.waitFor(() => expect(readerRows(el)).toBe(READERS.length));
      try {
        expect(q(el, "[data-test=reader-editor]")).not.toBeNull();
      } finally {
        reply({ revision: 1, otherCardMachines: [] });
      }
    } finally {
      history.replaceState(null, "", originalUrl);
    }
  });

  it("Try again reads the list again and shows the table", async () => {
    const api = liveApi({
      listReaders: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(READERS),
    });
    const { el } = await mount(api);
    await vi.waitFor(() => expect(failBox(el)).not.toBeNull());

    failBox(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() =>
      expect(qCell(el, "[data-test=reader-status-r-1]")?.textContent).toBe("Online"),
    );
    expect(api.listReaders).toHaveBeenCalledTimes(2);
    expect(failBox(el)).toBeNull();
    expect(pageAlert(el)).toBeNull();
  });

  it("has no Refresh button", async () => {
    const { el } = await mount();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=readers-section] wt-data-table")).not.toBeNull(),
    );
    expect(q(el, "[data-test=refresh-readers]")).toBeNull();
  });

  it("lists the row menu as Edit, Details, QR label, then a red Remove", async () => {
    const { el } = await mount();
    await vi.waitFor(() => expect(qCell(el, "[data-test=edit-r-1]")).not.toBeNull());
    const menu = qCell(el, "[data-test=edit-r-1]")!.closest("wt-row-actions")!;
    const order = [...menu.children].map((child) =>
      child.localName === "hr" ? "divider" : (child.getAttribute("data-test") ?? child.localName),
    );
    expect(order).toEqual(["edit-r-1", "details-r-1", "qr-label-r-1", "divider", "delete-r-1"]);
    const red = [...menu.querySelectorAll("wt-button")]
      .filter((button) => button.getAttribute("variant") === "danger")
      .map((button) => button.getAttribute("data-test"));
    expect(red).toEqual(["delete-r-1"]);
  });
});

describe("the card readers on a phone", () => {
  let now: Date;
  let yesterdayNoon: Date;
  let readerStatuses: Record<string, ReaderStatusView>;
  // A real clock can cross midnight between building "yesterday" and drawing it.
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 5, 10, 12));
    now = new Date();
    yesterdayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
    readerStatuses = {
      bar: {
        printsOwnSlipAutomatically: false,
        online: true,
        batteryPercent: 82,
        lastSeenAt: yesterdayNoon.toISOString(),
      },
      counter: {
        printsOwnSlipAutomatically: false,
        online: false,
        unreachable: true,
        lastSeenAt: new Date(now.getTime() - 20_000).toISOString(),
      },
    };
  });
  const PHONE_READERS: ReaderRow[] = [
    {
      ...READERS[0]!,
      id: "bar",
      name: "Bar Solo",
      usedBy: [
        { name: "Waiter 2", fromProfile: false },
        { name: "Deli till", fromProfile: true },
      ],
    },
    { ...READERS[0]!, id: "counter", name: "Counter reader", usedBy: [] },
    { ...READERS[0]!, id: "old", name: "Old Solo", active: false, canEnable: false, usedBy: [] },
  ];

  async function mountAt(width: string) {
    const mounted = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue(PHONE_READERS),
        readerStatus: vi.fn((id: string) => Promise.resolve(readerStatuses[id])),
      }),
    );
    mounted.el.style.width = width;
    if (width === "390px") await vi.waitFor(() => expect(headers(mounted.el)).toHaveLength(2));
    return mounted;
  }

  const row = (el: PaymentsScreen, id: string) => qCell(el, `tbody tr[data-row-key="${id}"]`)!;
  const part = (el: PaymentsScreen, id: string, name: string) =>
    row(el, id).querySelector<HTMLElement>(`[part~="phone-row-${name}"]`)!;
  // The words a person reads, a relative time's included, though they sit in its shadow root.
  const read = (node: Node): string =>
    node instanceof Element && node.localName === "wt-relative-time"
      ? node.shadowRoot!.querySelector("time")!.textContent!.trim()
      : node.nodeType === Node.TEXT_NODE
        ? node.textContent!
        : [...node.childNodes].map(read).join("");
  const words = (node: Node) => read(node).replace(/\s+/g, " ").trim();

  it("sums up a reader with a battery and a profile's device, one used by nothing and one never seen", async () => {
    const { el } = await mountAt("390px");
    await vi.waitFor(() => expect(row(el, "bar").querySelector("wt-relative-time")).not.toBeNull());
    await vi.waitFor(() =>
      expect(row(el, "counter").querySelector("wt-relative-time")).not.toBeNull(),
    );
    expect(words(part(el, "bar", "title"))).toBe("Bar Solo");
    expect(words(part(el, "bar", "end"))).toBe("Online · 82%");
    expect(part(el, "bar", "end").querySelector("dashboard-status-dot")!.getAttribute("tone")).toBe(
      "success",
    );
    expect(read(part(el, "bar", "detail")).trim()).toBe(
      "Seen yesterday\u00a0· Waiter 2, Deli till",
    );
    const time = part(el, "bar", "detail").querySelector("wt-relative-time")!;
    expect(time.hasAttribute("day-only")).toBe(true);
    expect(time.getAttribute("datetime")).toBe(yesterdayNoon.toISOString());
    const marks = [...part(el, "bar", "detail").querySelectorAll("dashboard-inherited-mark")];
    expect(marks.map((mark) => mark.textContent)).toEqual(["Deli till"]);

    expect(words(part(el, "counter", "end"))).toBe("Unknown");
    expect(
      part(el, "counter", "end").querySelector("dashboard-status-dot")!.getAttribute("tone"),
    ).toBe("hollow");
    expect(words(part(el, "counter", "detail"))).toBe("Seen now · not used");

    expect(words(part(el, "old", "end"))).toBe("Unpaired");
    expect(words(part(el, "old", "detail"))).toBe("not used");
    expect(q(el, "[data-test=readers-section] [data-test=inherited-note]")).not.toBeNull();
  });

  it("writes the summary in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountAt("390px");
    await vi.waitFor(() => expect(row(el, "bar").querySelector("wt-relative-time")).not.toBeNull());
    expect(headers(el)).toEqual(["Lector de tarjetas", "Acciones"]);
    expect(words(part(el, "bar", "detail"))).toBe("Visto ayer · Waiter 2, Deli till");
    expect(words(part(el, "old", "detail"))).toBe("sin usar");
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const)(
    "uses the reader list language for the phone row’s last-seen time (%s)",
    async (locale) => {
      setLocale(locale);
      const { el } = await mountAt("390px");
      await vi.waitFor(() =>
        expect(row(el, "bar").querySelector("wt-relative-time")).not.toBeNull(),
      );
      const yesterday =
        locale === "gl-ES" || locale === "eu-ES"
          ? formatRelativeTime(-1, "day", locale, "auto")
          : new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-1, "day");
      const catalogue: Readonly<Record<string, string>> = {
        ...(locale === "ca-ES-valencia" ? regionalDashboardCatalogues["ca-ES"] : {}),
        ...regionalDashboardCatalogues[locale],
      };
      const seen = catalogue["payments.reader_seen"]!;
      expect(words(part(el, "bar", "detail"))).toBe(
        `${seen.replace("{time}", yesterday)} · Waiter 2, Deli till`,
      );
    },
  );

  it("fits the Spanish search hint on a phone", async () => {
    setLocale("es-ES");
    const { el } = await mountAt("390px");
    el.style.width = "304px";
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const input = tableSearchInput(table.shadowRoot!);
    expect(
      table
        .shadowRoot!.querySelector("wt-input.table-search")
        ?.getAttribute("label")
        ?.toLocaleLowerCase(),
    ).toContain(t("nav.payments").toLocaleLowerCase());
    const text = document.createElement("canvas").getContext("2d")!;
    const style = getComputedStyle(input);
    text.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const available =
      input.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
    expect(text.measureText(input.placeholder).width).toBeLessThanOrEqual(available);
  });

  it("opens a reader's editor from a tap on its row", async () => {
    const { el } = await mountAt("390px");
    await vi.waitFor(() => expect(part(el, "bar", "title")).not.toBeNull());
    const { click } = await rowBlankSpot(part(el, "bar", "detail").closest("td")!, (box) => ({
      x: box.width - 6,
      y: box.height - 4,
    }));
    await click();
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-test=reader-editor]")).toHaveLength(1);
    expect(q(el, "[data-test=edit-reader-name]")).not.toBeNull();
  });

  it("opens the row menu from its ⋮ without opening the editor", async () => {
    const { el } = await mountAt("390px");
    await vi.waitFor(() => expect(part(el, "bar", "title")).not.toBeNull());
    const menu = row(el, "bar").querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await flush(el);
    expect(menu.shadowRoot!.querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
    expect(q(el, "[data-test=reader-editor]")).toBeNull();
    qCell(el, "[data-test=details-bar]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-test=reader-details]")).toHaveLength(1);
    expect(q(el, "[data-test=reader-editor]")).toBeNull();
  });

  it.each([
    ["es-ES", "82\u00a0%"],
    ["fr-FR", "82%"],
  ])(
    "formats the battery in the language of the list on desktop and phone (%s)",
    async (locale, percentage) => {
      setLocale(locale);
      const { el } = await mountAt("900px");
      await vi.waitFor(() =>
        expect(qCell(el, "[data-test=reader-battery-bar]")?.textContent).toMatch(/\d+\s*%/u),
      );
      expect.soft(qCell(el, "[data-test=reader-battery-bar]")?.textContent).toBe(percentage);
      el.style.width = "390px";
      await vi.waitFor(() => expect(headers(el)).toHaveLength(2));
      expect(part(el, "bar", "end").textContent).toContain(percentage);
    },
  );

  it("writes the whole summary in English, with British dates, where the screen has no words for the language", async () => {
    setLocale("fr-FR");
    const fiveDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5, 12);
    const readers = [
      ...PHONE_READERS,
      { ...READERS[0]!, id: "week", name: "Week Solo", usedBy: [] },
    ];
    const statuses: Record<string, ReaderStatusView> = {
      ...readerStatuses,
      week: {
        printsOwnSlipAutomatically: false,
        online: false,
        lastSeenAt: fiveDaysAgo.toISOString(),
      },
    };
    const { el } = await mount(
      stubApi({
        listReaders: vi.fn().mockResolvedValue(readers),
        readerStatus: vi.fn((id: string) => Promise.resolve(statuses[id])),
      }),
    );
    el.style.width = "390px";
    await vi.waitFor(() => expect(headers(el)).toHaveLength(2));
    await vi.waitFor(() =>
      expect(row(el, "week").querySelector("wt-relative-time")).not.toBeNull(),
    );
    await vi.waitFor(() => expect(row(el, "bar").querySelector("wt-relative-time")).not.toBeNull());
    expect(words(part(el, "week", "detail"))).toBe("Seen 5 Jun · not used");
    expect(words(part(el, "week", "end"))).toBe("Offline");
    expect(words(part(el, "bar", "detail"))).toBe("Seen yesterday · Waiter 2, Deli till");
  });

  it.each(["en-GB", "es-ES"])(
    "keeps a long name and many devices within the screen at 390 px, every row's status and menu in view (%s)",
    async (locale) => {
      setLocale(locale);
      await page.viewport(390, 844);
      const readers: ReaderRow[] = [
        ...READERS,
        {
          ...READERS[0]!,
          id: "r-2",
          name: "TerminalAtTheTerraceBarBesideTheExteriorDoorByTheGardenGatesOfThePatio12",
          usedBy: [
            { name: "KitchenDisplayAndExpediterStationByThePass", fromProfile: false },
            { name: "Terrace till", fromProfile: true },
            { name: "Waiter 4", fromProfile: false },
            { name: "Bar till", fromProfile: false },
          ],
        },
      ];
      const { el } = await mount(stubApi({ listReaders: vi.fn().mockResolvedValue(readers) }));
      await vi.waitFor(() => expect(headers(el)).toHaveLength(2));
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await vi.waitFor(() =>
        expect(words(part(el, "r-2", "end"))).toBe(t("payments.reader_status_online")),
      );
      const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      const box = scroll.getBoundingClientRect();
      for (const id of ["r-1", "r-2"]) {
        const end = part(el, id, "end").getBoundingClientRect();
        expect(end.right, id).toBeLessThanOrEqual(box.right);
        expect(end.left, id).toBeGreaterThan(box.left);
      }
      for (const name of ["title", "detail"]) {
        const text = part(el, "r-2", name);
        expect(text.scrollWidth, name).toBeLessThanOrEqual(text.clientWidth);
      }
      expect(part(el, "r-2", "title").getBoundingClientRect().right).toBeLessThanOrEqual(
        part(el, "r-2", "end").getBoundingClientRect().left,
      );
      expectRowMenusOnScreen(table, readers.length, undefined, false);
    },
  );

  describe("with the table's tools", () => {
    const TOOLED: ReaderRow[] = NINE_READERS.map((reader, index) => ({
      ...reader,
      provider: index === 5 ? "zeta" : "acme",
      usedBy: index === 1 ? [{ name: "Patio till", fromProfile: false }] : [],
    }));
    const OFFLINE = new Set(["r-3", "r-7"]);
    const ONLINE = ["r-9", "r-8", "r-6", "r-5", "r-4", "r-2", "r-1"];

    async function mountTooled() {
      const { el } = await mount(
        stubApi({
          listPaymentProviders: vi.fn().mockResolvedValue(BOTH_CONNECTED),
          listReaders: vi.fn().mockResolvedValue(TOOLED),
          readerStatus: vi.fn((id: string) =>
            Promise.resolve({ printsOwnSlipAutomatically: false, online: !OFFLINE.has(id) }),
          ),
        }),
      );
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await vi.waitFor(() =>
        expect(qCell(el, "[data-test=reader-status-r-9]")?.textContent).toBe("Online"),
      );
      return { el, table };
    }
    const shown = (el: PaymentsScreen) =>
      [
        ...el
          .shadowRoot!.querySelector("wt-data-table")!
          .shadowRoot!.querySelectorAll("tbody tr[data-row-key]"),
      ].map((tr) => tr.getAttribute("data-row-key"));
    const narrow = async (el: PaymentsScreen) => {
      el.style.width = "390px";
      await vi.waitFor(() => expect(headers(el)).toEqual(["Card reader", "Actions"]));
    };
    const widen = async (el: PaymentsScreen) => {
      el.style.width = "";
      await vi.waitFor(() => expect(headers(el)).toContain("Name"));
    };

    it.each([
      ["a device", "Patio till", ["r-2"]],
      ["a status", "offline", ["r-3", "r-7"]],
      ["a provider", "Zeta", ["r-6"]],
    ])("finds a reader by %s at both widths", async (_, text, ids) => {
      const { el, table } = await mountTooled();
      const search = tableSearchInput(table.shadowRoot!);
      search.value = text;
      search.dispatchEvent(new Event("input"));
      await table.updateComplete;
      expect(shown(el)).toEqual(ids);
      await narrow(el);
      expect(shown(el)).toEqual(ids);
      await widen(el);
      expect(shown(el)).toEqual(ids);
    });

    it("keeps a status filter and a name sort set at either width as the screen crosses 48 rem", async () => {
      const { el, table } = await mountTooled();
      table.chooseFilter("status", ["offline"]);
      table.sortKey = "name";
      table.sortDirection = "descending";
      await table.updateComplete;
      expect(shown(el)).toEqual(["r-7", "r-3"]);
      await narrow(el);
      expect(shown(el)).toEqual(["r-7", "r-3"]);
      table.chooseFilter("status", ["online"]);
      await table.updateComplete;
      expect(shown(el)).toEqual(ONLINE);
      await widen(el);
      expect(shown(el)).toEqual(ONLINE);
    });
  });
});
