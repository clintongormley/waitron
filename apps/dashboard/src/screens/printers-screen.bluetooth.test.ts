import { type WtButton } from "@waitron/ui";
import { page } from "vitest/browser";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { mountWidget, readPanels } from "../widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { jobStatusName } from "../i18n/domain.js";
import type { DashboardApi } from "../api/client.js";
import type {
  BluetoothFailureReason,
  DiscoveredPrinter,
  PrintAgentRow,
  PrintJobRow,
  Printer,
} from "../api/printing-api.js";
import { PrintersScreen, SCAN_LISTEN_MS, SCAN_POLL_MS } from "./printers-screen.js";
import { LiveData } from "@waitron/dashboard-kit";
import {
  showWideTables,
  agents,
  printers,
  discovered,
  jobs,
  stubApi,
  flush,
  q,
  panelWords,
  retryIn,
  unreachable,
  printerRowLink,
  clickAndAwaitClose,
  text,
  jobsRefusal,
  timesShown,
  selectTab,
  openPrinterDetails,
  openPrinter,
  openDiscovery,
  addDiscovered,
  typeField,
  bottomOf,
  footerOf,
  isDisabled,
  inputFocused,
  toggleSwitch,
} from "../testing/printers-screen.js";

beforeAll(() => page.viewport(1280, 900));

describe("printers-screen Bluetooth pairing", () => {
  const ADDRESS = "00:11:22:33:44:55";
  const OTHER = "66:77:88:99:AA:BB";
  const PIN = "8472";
  const barPrinter: DiscoveredPrinter = {
    agentId: "a1",
    agentName: "Kitchen agent",
    transport: "bluetooth",
    localKey: ADDRESS,
    name: "Bar printer",
    printerLike: true,
    seenNow: true,
    alreadyRegistered: false,
    printerId: null,
    lastSeenAt: "2023-11-14T22:13:20.000Z",
  };
  const headphones: DiscoveredPrinter = {
    ...barPrinter,
    localKey: OTHER,
    name: "Headphones",
    printerLike: undefined,
  };
  const btPrinter = (id: string, localKey: string, active: boolean): Printer => ({
    ...printers[2]!,
    id,
    name: `BT ${id}`,
    transport: "bluetooth",
    localKey,
    active,
  });
  /** How long the server says it keeps a pending command, in the 202 and on discovered rows. */
  const EXPIRES_MS = 120_000;
  const pendingCommand = (kind: "pair" | "forget", address = ADDRESS) => ({
    id: `${kind}-1`,
    kind,
    address,
    state: "pending" as const,
    expiresInMs: EXPIRES_MS,
  });
  const finishedCommand = (
    kind: "pair" | "forget",
    state: "succeeded" | "failed",
    extra: { id?: string; error?: string; reason?: BluetoothFailureReason } = {},
  ) => ({ id: `${kind}-1`, kind, address: ADDRESS, state, ...extra });
  const sel = (test: string) => `[data-test="${test}"]`;

  /** Ends a notice as its own timer would; `wt-notice.test.ts` holds the timing. */
  async function fadeNotice(el: PrintersScreen, test: string): Promise<void> {
    q(el, sel(test))!.dispatchEvent(
      new CustomEvent("wt-notice-gone", { bubbles: true, composed: true, detail: {} }),
    );
    await flush(el);
  }

  /** The data-test of every button in the table cell holding `test`, so a control added beside a
   * notice shows up whatever it is called. */
  const cellButtons = (el: PrintersScreen, test: string) =>
    [...q(el, sel(test))!.closest("td")!.querySelectorAll<HTMLElement>("wt-button")].map(
      (button) => button.dataset.test,
    );

  async function mountPairing(
    devices: DiscoveredPrinter[],
    overrides: Partial<DashboardApi> = {},
  ): Promise<{ el: PrintersScreen; api: DashboardApi }> {
    const api = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue(devices),
      pairBluetooth: vi.fn().mockResolvedValue({ command: pendingCommand("pair") }),
      ...overrides,
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api });
    await flush(el);
    return { el, api };
  }

  async function openPair(el: PrintersScreen, address = ADDRESS): Promise<void> {
    q(el, sel(`pair-a1:${address}`))!.click();
    await flush(el);
  }

  const pinField = (el: PrintersScreen) =>
    q(el, sel("bluetooth-pin")) as HTMLElement & {
      value: string;
      error: string;
      required: boolean;
    };

  it("breaks a Bluetooth address only between its groups, at any width the details are given", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(390, 844);
    try {
      const { el } = await mountPairing([barPrinter, { ...barPrinter, localKey: OTHER }]);
      await openDiscovery(el);
      const address = q(el, sel(`discovered-row-a1:${ADDRESS}`))!.querySelector<HTMLElement>(
        "[part~=bluetooth-address]",
      )!;
      const lineEnds = (): string[] => {
        const chars: { ch: string; top: number }[] = [];
        const walker = document.createTreeWalker(address, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const value = node.textContent ?? "";
          for (let i = 0; i < value.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            chars.push({ ch: value[i]!, top: Math.round(range.getBoundingClientRect().top) });
          }
        }
        expect(chars.map(({ ch }) => ch).join("")).toBe(ADDRESS);
        return chars
          .filter((c, i) => i < chars.length - 1 && chars[i + 1]!.top > c.top)
          .map(({ ch }) => ch);
      };
      // Where a line ends depends on the font, so every width a phone could leave is tried.
      let wrapped = 0;
      for (let px = 30; px <= 150; px++) {
        address.style.width = `${px}px`;
        const ends = lineEnds();
        if (ends.length > 0) wrapped++;
        expect(ends, `at ${px}px`).toEqual(ends.map(() => ":"));
      }
      expect(wrapped).toBeGreaterThan(0);
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each([
    ["en-GB", false, "Pair and add"],
    ["en-GB", true, "Pair"],
    ["es-ES", false, "Emparejar y añadir"],
    ["es-ES", true, "Emparejar"],
  ] as const)(
    "names the printer to a screen reader on its pairing button (%s, already added: %s)",
    async (locale, isAdded, words) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountPairing(
          [{ ...barPrinter, ...(isAdded ? { alreadyRegistered: true, printerId: "p9" } : {}) }],
          { listPrinters: vi.fn().mockResolvedValue([btPrinter("p9", ADDRESS, true)]) },
        );
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(words);
        expect(q(el, sel(`pair-a1:${ADDRESS}`))!.getAttribute("aria-label")).toBe(
          `${words} Bar printer`,
        );
      } finally {
        setLocale(before);
      }
    },
  );

  it("names each discovered row by its agent too, so the same device seen by two agents acts on the row pressed", async () => {
    const onBar: DiscoveredPrinter = {
      ...barPrinter,
      agentId: "a2",
      agentName: "Bar agent",
    };
    const { el, api } = await mountPairing([barPrinter, onBar]);
    await openDiscovery(el);
    expect(text(el, sel(`discovered-row-a1:${ADDRESS}`))).toContain("Kitchen agent");
    expect(text(el, sel(`discovered-row-a2:${ADDRESS}`))).toContain("Bar agent");
    q(el, sel(`pair-a2:${ADDRESS}`))!.click();
    await flush(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a2", ADDRESS, PIN);
  });

  it("offers Pair and add, not Add, for an unpaired printer-like device, and Add for a paired one", async () => {
    const paired: DiscoveredPrinter = { ...barPrinter, localKey: OTHER, paired: true };
    const { el } = await mountPairing([barPrinter, paired]);
    await openDiscovery(el);
    expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair"));
    expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
    expect(q(el, sel(`pair-a1:${OTHER}`))).toBeNull();
    // Pressing Pair and add asks for the PIN first; no naming form until the pairing succeeds.
    expect(text(el, sel("bluetooth-note"))).toBe(t("printers.bluetooth_pair_note"));
    await openPair(el);
    expect(q(el, sel("name-printer-modal"))).toBeNull();
  });

  it("shows the one-line pairing note only while a Bluetooth printer is listed", async () => {
    const hidden = await mountPairing([headphones]);
    await openDiscovery(hidden.el);
    expect(q(hidden.el, sel("bluetooth-note"))).toBeNull();
    q(hidden.el, sel("show-all-bluetooth"))!.click();
    await flush(hidden.el);
    expect(text(hidden.el, sel("bluetooth-note"))).toBe(t("printers.bluetooth_pair_note"));
    hidden.el.remove();
    const { el } = await mountPairing([barPrinter]);
    await openDiscovery(el);
    expect(text(el, sel("bluetooth-note"))).toBe(t("printers.bluetooth_pair_note"));
  });

  it("says nothing about Bluetooth when no Bluetooth device was found", async () => {
    const { el } = await mountPairing(discovered);
    await openDiscovery(el);
    expect(q(el, sel("bluetooth-note"))).toBeNull();
    expect(q(el, sel("show-all-bluetooth"))).toBeNull();
  });

  describe("says why an agent cannot look for Bluetooth printers", () => {
    const reasonKey = {
      no_controller: "printers.bluetooth_unavailable.no_controller",
      bluez_not_answering: "printers.bluetooth_unavailable.not_enabled",
      failed: "printers.bluetooth_unavailable.failed",
      dbus_unreachable: "printers.bluetooth_unavailable.dbus_unreachable",
    } as const satisfies Record<string, StringKey>;
    const mountWithAgents = (rows: PrintAgentRow[]) =>
      mountPairing(discovered, { listAgents: vi.fn().mockResolvedValue(rows) });
    const unavailableLines = (el: PrintersScreen) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test^=bluetooth-unavailable-]")].map(
        (line) => [line.dataset.test, line.textContent!.trim()],
      );

    for (const [reason, key] of Object.entries(reasonKey)) {
      it(`names the agent and why for ${reason}, under the searching line`, async () => {
        const { el } = await mountWithAgents([
          { ...agents[0]!, bluetooth: reason as keyof typeof reasonKey },
        ]);
        await openDiscovery(el);
        expect(unavailableLines(el)).toEqual([
          [
            "bluetooth-unavailable-a1",
            fill("printers.bluetooth_unavailable", { agent: "Kitchen agent", reason: t(key) }),
          ],
        ]);
        const modal = q(el, "[data-test=new-printer-modal]")!;
        const dialog = modal.shadowRoot!.querySelector("dialog")!;
        expect(dialog.querySelector("[part=description]")).toBeNull();
        expect(modal.querySelector("p.hint")?.getAttribute("data-test")).toBe(
          "bluetooth-unavailable-a1",
        );
      });
    }

    it("gives a reason this dashboard does not know the not-enabled wording", async () => {
      const { el } = await mountWithAgents([
        { ...agents[0]!, bluetooth: "adapter_on_fire" as PrintAgentRow["bluetooth"] },
      ]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([
        [
          "bluetooth-unavailable-a1",
          fill("printers.bluetooth_unavailable", {
            agent: "Kitchen agent",
            reason: t("printers.bluetooth_unavailable.not_enabled"),
          }),
        ],
      ]);
    });

    it("says nothing for an agent that can use Bluetooth, one with no recent report, or an inactive one", async () => {
      const { el } = await mountWithAgents([
        { ...agents[0]!, id: "a1", bluetooth: "available" },
        { ...agents[0]!, id: "a3", bluetooth: null },
        { ...agents[1]!, id: "a2", active: false, bluetooth: "no_controller" },
      ]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([]);
    });

    it("says nothing for an active agent whose row has no Bluetooth field at all", async () => {
      const withoutField: Partial<PrintAgentRow> = { ...agents[0]! };
      delete withoutField.bluetooth;
      const { el } = await mountWithAgents([withoutField as PrintAgentRow]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([]);
    });

    it("gives each active agent its own line", async () => {
      const { el } = await mountWithAgents([
        { ...agents[0]!, bluetooth: "dbus_unreachable" },
        { ...agents[1]!, active: true, bluetooth: "no_controller" },
      ]);
      await openDiscovery(el);
      expect(unavailableLines(el)).toEqual([
        [
          "bluetooth-unavailable-a1",
          fill("printers.bluetooth_unavailable", {
            agent: "Kitchen agent",
            reason: t("printers.bluetooth_unavailable.dbus_unreachable"),
          }),
        ],
        [
          "bluetooth-unavailable-a2",
          fill("printers.bluetooth_unavailable", {
            agent: "Bar agent",
            reason: t("printers.bluetooth_unavailable.no_controller"),
          }),
        ],
      ]);
    });

    it("uses the owner's words in both languages", () => {
      expect(en["printers.bluetooth_unavailable"]).toBe("{agent}: {reason}");
      expect(es["printers.bluetooth_unavailable"]).toBe("{agent}: {reason}");
      expect(en["printers.bluetooth_unavailable.no_controller"]).toBe(
        "No Bluetooth adapter found.",
      );
      expect(es["printers.bluetooth_unavailable.no_controller"]).toBe(
        "No se ha encontrado ningún adaptador Bluetooth.",
      );
      expect(en["printers.bluetooth_unavailable.not_enabled"]).toBe("Bluetooth not enabled.");
      expect(es["printers.bluetooth_unavailable.not_enabled"]).toBe("Bluetooth no activado.");
    });
  });

  it("asks for the PIN, checks it beside the field, then pairs through the named agent", async () => {
    const { el, api } = await mountPairing([barPrinter]);
    await openDiscovery(el);
    await openPair(el);
    const modal = sel("pair-printer-modal");
    expect(q(el, modal)).not.toBeNull();
    expect(pinField(el).getAttribute("name")).toBe("pin");
    expect(pinField(el).required).toBe(true);
    expect(text(el, `${modal} .hint`)).toContain("Bar printer");
    expect((pinField(el) as unknown as { hint: string }).hint).toBe(
      t("printers.bluetooth_pin_hint"),
    );
    // Silent until the first submission.
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");

    typeField(el, sel("bluetooth-pin"), "12 34");
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(api.pairBluetooth).not.toHaveBeenCalled();
    expect(pinField(el).error).toBe(t("printers.bluetooth_pin_invalid"));
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(true);
    expect(inputFocused(el, sel("bluetooth-pin"))).toBe(true);

    for (const bad of ["12 34", "12345678901234567", "ñ123"]) {
      typeField(el, sel("bluetooth-pin"), bad);
      await flush(el);
      expect(pinField(el).error).toBe(t("printers.bluetooth_pin_invalid"));
    }
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);

    pinField(el)
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await vi.waitFor(() => expect(q(el, modal)).toBeNull());
    expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", ADDRESS, PIN);
    expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pairing"));
    // Pending: a second Pair waits for the outcome.
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(true);
    expect(api.createPrinter).not.toHaveBeenCalled();
    expect(api.updatePrinter).not.toHaveBeenCalled();
  });

  it("shows a refusal naming the PIN under the field and one naming no field above the action, never disabling Pair", async () => {
    const pair = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "pin" } })
      .mockRejectedValueOnce({
        code: "printer.bluetooth_not_discovered",
        params: { address: ADDRESS },
      });
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(pinField(el).error).toBe(t("printers.bluetooth_pin_invalid"));
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    expect(inputFocused(el, sel("bluetooth-pin"))).toBe(true);

    typeField(el, sel("bluetooth-pin"), "0000");
    await flush(el);
    expect(pinField(el).error).toBe("");
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe(
      codeMessage("printer.bluetooth_not_discovered"),
    );
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
  });

  it("shows the running action and expiry when another Bluetooth operation refuses Pair", async () => {
    const { el } = await mountPairing([barPrinter], {
      pairBluetooth: vi.fn().mockRejectedValue({
        code: "printer.bluetooth_command_busy",
        params: { kind: "forget", seconds: 87 },
      }),
    });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    const message = await bottomOf(el, footerOf("pair-printer-modal"));
    expect(message).toBe(
      "La desvinculación sigue en curso. La solicitud vence en unos 87 segundos.",
    );
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
  });

  it("never keeps the PIN once the dialog closes", async () => {
    let answer!: (value: unknown) => void;
    const pair = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    await openPair(el);
    expect(pinField(el).value).toBe("");
    expect(pinField(el).error).toBe("");

    // Cancelled while its request is out: the command was sent, so its status still shows.
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(pair).toHaveBeenCalledOnce();
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    answer({ command: pendingCommand("pair") });
    await flush(el);
    expect(q(el, sel("pair-printer-modal"))).toBeNull();
    expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pairing"));
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(true); // Pair waits while pending
  });

  it("ignores a refusal that arrives after its dialog closed", async () => {
    let refuse!: (error: unknown) => void;
    const pair = vi.fn().mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    await openPair(el);
    refuse({ code: "management.request_invalid", params: { field: "pin" } });
    await flush(el);
    expect(pinField(el).error).toBe("");
    expect(await bottomOf(el, footerOf("pair-printer-modal"))).toBe("");
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    expect(isDisabled(el, sel("confirm-pair"))).toBe(false);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
  });

  it("tracks no pairing whose Add printer dialog closed before the request answered", async () => {
    let answer!: (value: unknown) => void;
    const pair = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountPairing([barPrinter], { pairBluetooth: pair });
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    answer({ command: pendingCommand("pair") });
    await flush(el);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
  });

  it("shows no error for a status read that fails after Add printer closed", async () => {
    let fail!: (error: unknown) => void;
    const passive = vi
      .fn()
      .mockResolvedValueOnce([barPrinter])
      .mockImplementation(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
    const { el } = await mountPairing([barPrinter], {
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      // Let the scan's listen end, so only the status poll is reading.
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      const reads = passive.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      expect(passive).toHaveBeenCalledTimes(reads + 1);
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await flush(el);
      await flush(el);
      fail({ code: "connection.failed" });
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 3);
      expect(passive).toHaveBeenCalledTimes(reads + 1);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("shows pairing success and offers Add on the now-paired device's row", async () => {
    const background = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...barPrinter,
          paired: true,
          bluetoothCommand: finishedCommand("pair", "succeeded"),
        },
      ]),
    });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("shows the general sentence for a failed pairing that sent no code, with no Dismiss, until the next pairing", async () => {
    const background = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...barPrinter,
          bluetoothCommand: finishedCommand("pair", "failed", { error: "Authentication Failed" }),
        },
      ]),
    });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        codeMessage("server.internal"),
      );
      expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
      expect(cellButtons(el, `discovered-command-a1:${ADDRESS}`)).toEqual([`pair-a1:${ADDRESS}`]);
      const notice = q(el, sel(`discovered-command-a1:${ADDRESS}`)) as HTMLElement & {
        duration: number;
      };
      expect(notice.tagName).toBe("WT-NOTICE");
      expect(notice.duration).toBe(0);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        codeMessage("server.internal"),
      );
      await submitPair(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it.each([
    ["en-GB", "wrong_pin", "Pairing failed: the PIN is not correct"],
    ["es-ES", "wrong_pin", "No se pudo emparejar: el PIN no es correcto"],
    ["en-GB", "pairing_refused", "The printer refused to pair. It may still remember another box."],
    [
      "es-ES",
      "pairing_refused",
      "La impresora rechazó el emparejamiento. Puede que aún recuerde otro servidor.",
    ],
    ...(["from_a_newer_agent" as BluetoothFailureReason, undefined] as const).flatMap((reason) => [
      ["en-GB", reason, "Request unsuccessful, please try again."] as const,
      ["es-ES", reason, "No se pudo completar la solicitud. Inténtalo de nuevo."] as const,
    ]),
  ] as const)(
    "words a failed pairing's reason code %s (%s), never the agent's own text",
    async (locale, reason, expected) => {
      const before = currentLocale();
      setLocale(locale);
      const background = stubApi({
        listDiscoveredPrinters: vi.fn().mockResolvedValue([
          {
            ...barPrinter,
            bluetoothCommand: finishedCommand("pair", "failed", {
              error: "Authentication Failed",
              ...(reason === undefined ? {} : { reason }),
            }),
          },
        ]),
      });
      const { el } = await mountPairing([barPrinter], { background });
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      try {
        await openDiscovery(el);
        await submitPair(el);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(expected);
        expect(timesShown(el, "Authentication Failed")).toBe(0);
      } finally {
        el.remove();
        vi.useRealTimers();
        setLocale(before);
      }
    },
  );

  it("wraps a long failure reason beside Pair, keeping it in view on a phone-width list", async () => {
    // The longest reason the screen words.
    const before = currentLocale();
    setLocale("es-ES");
    const reason = t("printers.bluetooth_reason.bluetooth_unavailable");
    const background = stubApi({
      listDiscoveredPrinters: vi.fn().mockResolvedValue([
        {
          ...barPrinter,
          bluetoothCommand: finishedCommand("pair", "failed", {
            error: "No default controller available",
            reason: "bluetooth_unavailable",
          }),
        },
      ]),
    });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await openPair(el);
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      const status = q(el, sel(`discovered-command-a1:${ADDRESS}`))!;
      expect(status.textContent).toContain(reason);
      const scroll = q(el, sel("discovered-table"))!.shadowRoot!.querySelector(".scroll")!;
      const view = scroll.getBoundingClientRect();
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      expect(cellButtons(el, `discovered-command-a1:${ADDRESS}`)).toEqual([`pair-a1:${ADDRESS}`]);
      expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(view.right);
    } finally {
      el.remove();
      vi.useRealTimers();
      setLocale(before);
    }
  });

  it("drops a pairing's status when Add printer closes", async () => {
    const { el } = await mountPairing([barPrinter]);
    await openDiscovery(el);
    await openPair(el);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).not.toBeNull();
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    await openDiscovery(el);
    expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
    expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
  });

  async function submitPair(el: PrintersScreen, address = ADDRESS): Promise<void> {
    await openPair(el, address);
    typeField(el, sel("bluetooth-pin"), PIN);
    await flush(el);
    q(el, sel("confirm-pair"))!.click();
    await flush(el);
  }

  it("keeps a pairing's status in view after its device drops out of the scan, a failure included", async () => {
    const stillFound = { ...barPrinter, localKey: OTHER };
    const background = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue([stillFound]) });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      const row = sel(`discovered-row-a1:${ADDRESS}`);
      expect(text(el, row)).toContain("Bar printer");
      expect(text(el, row)).toContain(ADDRESS);
      expect(text(el, sel(`discovered-row-a1:${OTHER}`))).toContain(OTHER);
      expect(text(el, row)).toContain(t("printers.bluetooth_not_seen"));
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
      // Pairing needs the device in range, so a device the scan lost offers no Pair.
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_no_answer"),
      );
      expect(cellButtons(el, `discovered-command-a1:${ADDRESS}`)).toEqual([]);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      expect(text(el, row)).toContain(t("printers.bluetooth_not_seen"));
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("returns a lost device's row to Pair when the scan finds it again", async () => {
    const passive = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { ...barPrinter, bluetoothCommand: finishedCommand("pair", "failed", { error: "Busy" }) },
      ]);
    const { el } = await mountPairing([barPrinter], {
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      // Let the scan's listen end, so only the status poll is reading.
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      passive.mockClear();
      passive.mockResolvedValueOnce([]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-row-a1:${ADDRESS}`))).toContain(
        t("printers.bluetooth_not_seen"),
      );
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-row-a1:${ADDRESS}`))).not.toContain(
        t("printers.bluetooth_not_seen"),
      );
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        codeMessage("server.internal"),
      );
      expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
    } finally {
      el.remove();
      vi.useRealTimers();
    }
  });

  it("keeps a lost device's pairing status in view on a phone-width list", async () => {
    await page.viewport(390, 844);
    const background = stubApi({ listDiscoveredPrinters: vi.fn().mockResolvedValue([]) });
    const { el } = await mountPairing([barPrinter], { background });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
      await flush(el);
      const status = q(el, sel(`discovered-command-a1:${ADDRESS}`))!;
      expect(status.textContent).toBe(t("printers.bluetooth_no_answer"));
      const scroll = q(el, sel("discovered-table"))!.shadowRoot!.querySelector(".scroll")!;
      const view = scroll.getBoundingClientRect();
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      expect(status.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(view.right);
    } finally {
      el.remove();
      vi.useRealTimers();
      await page.viewport(1280, 900);
    }
  });

  it("keeps showing a device with a pairing status after Hide other devices", async () => {
    const { el } = await mountPairing([barPrinter, headphones], {
      pairBluetooth: vi.fn().mockResolvedValue({ command: pendingCommand("pair", OTHER) }),
    });
    await openDiscovery(el);
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    await submitPair(el, OTHER);
    await vi.waitFor(() => expect(q(el, sel("pair-printer-modal"))).toBeNull());
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_show_all"));
    expect(text(el, sel(`discovered-command-a1:${OTHER}`))).toBe(t("printers.bluetooth_pairing"));
    // Its ordinary row, not a lost device's: Pair stays, waiting on the outcome.
    expect(isDisabled(el, sel(`pair-a1:${OTHER}`))).toBe(true);
    expect(text(el, sel(`discovered-row-a1:${OTHER}`))).not.toContain(
      t("printers.bluetooth_not_seen"),
    );
  });

  it("hides a device that does not look like a printer until Show all devices, and hides it again on reopening", async () => {
    const { el } = await mountPairing([barPrinter, headphones]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_show_all"));
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
    expect(text(el, sel(`pair-a1:${OTHER}`))).toBe(t("printers.bluetooth_pair"));
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_hide_others"));
    await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
    await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    expect(text(el, sel("show-all-bluetooth"))).toBe(t("printers.bluetooth_show_all"));
  });

  it("lists a Bluetooth device its agent reports paired without Show all devices", async () => {
    const device: DiscoveredPrinter = {
      ...headphones,
      name: "BlueTooth Printer",
      paired: true,
    };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
  });

  it("lists a paired device its agent says is a printer, with no scan's mark", async () => {
    const device: DiscoveredPrinter = {
      ...headphones,
      name: "BlueTooth Printer",
      paired: true,
      printerLike: true,
    };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
  });

  it("hides a paired device its agent says is not a printer until Show all devices", async () => {
    const device: DiscoveredPrinter = { ...headphones, paired: true, printerLike: false };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
  });

  it("hides the same Bluetooth device, not paired, until Show all devices", async () => {
    const device: DiscoveredPrinter = { ...headphones, name: "BlueTooth Printer" };
    const { el } = await mountPairing([device]);
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
  });

  it("keeps a wrongly-described registered printer reachable in its printer row and through Show all", async () => {
    const stored = btPrinter("p4", OTHER, false);
    const device: DiscoveredPrinter = {
      ...headphones,
      paired: true,
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p4",
    };
    const { el, api } = await mountPairing([device], {
      listPrinters: vi.fn().mockResolvedValue([...printers, stored]),
    });
    await selectTab(el, "printers");
    expect(q(el, sel("printer-row-p4"))).not.toBeNull();
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).not.toBeNull();
    expect(text(el, sel(`register-a1:${OTHER}`))).toBe(t("action.add"));
    await addDiscovered(el, q(el, sel(`register-a1:${OTHER}`))!);
    await flush(el);
    expect(api.createPrinter).toHaveBeenCalledWith({
      name: stored.name,
      transport: stored.transport,
      localKey: stored.localKey,
    });
  });

  it("a registered, switched-off printer, not paired and not marked as a printer, is reachable through Show all with Pair", async () => {
    const stored = btPrinter("p4", OTHER, false);
    const device: DiscoveredPrinter = {
      ...headphones,
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p4",
    };
    const { el } = await mountPairing([device], {
      listPrinters: vi.fn().mockResolvedValue([...printers, stored]),
    });
    await selectTab(el, "printers");
    expect(q(el, sel("printer-row-p4"))).not.toBeNull();
    await openDiscovery(el);
    expect(q(el, sel(`discovered-row-a1:${OTHER}`))).toBeNull();
    q(el, sel("show-all-bluetooth"))!.click();
    await flush(el);
    expect(text(el, sel(`pair-a1:${OTHER}`))).toBe(t("printers.bluetooth_pair"));
    expect(q(el, sel(`register-a1:${OTHER}`))).toBeNull();
  });

  it("offers Delete for paired and unpaired Bluetooth printers regardless of whether they are switched on", async () => {
    const rows = [
      btPrinter("p4", ADDRESS, false),
      btPrinter("p5", "11:11:11:11:11:11", false),
      btPrinter("p6", "22:22:22:22:22:22", true),
      btPrinter("p7", "33:33:33:33:33:33", false),
    ];
    const reported = (printerId: string, localKey: string, paired?: true): DiscoveredPrinter => ({
      ...barPrinter,
      localKey,
      paired,
      seenNow: false,
      alreadyRegistered: true,
      printerId,
    });
    const { el } = await mountPairing(
      [
        reported("p4", ADDRESS, true),
        reported("p6", "22:22:22:22:22:22", true),
        reported("p7", "33:33:33:33:33:33"),
        { ...discovered[1]!, printerId: "p3" },
      ],
      { listPrinters: vi.fn().mockResolvedValue([...printers, ...rows]) },
    );
    await selectTab(el, "printers");
    for (const { id } of rows) {
      expect(q(el, sel(`delete-printer-${id}`)), id).not.toBeNull();
      expect(q(el, sel(`forget-pairing-${id}`)), id).toBeNull();
    }
  });

  it("offers Pair and add for a switched-off added printer no agent reports paired, and its pairing restores the registration", async () => {
    const stored = btPrinter("p9", ADDRESS, false);
    const device: DiscoveredPrinter = { ...barPrinter, alreadyRegistered: true, printerId: "p9" };
    const passive = vi
      .fn<() => Promise<DiscoveredPrinter[]>>()
      .mockResolvedValue([{ ...device, bluetoothCommand: finishedCommand("pair", "succeeded") }]);
    const { el, api } = await mountPairing([device], {
      listPrinters: vi.fn().mockResolvedValue([...printers, stored]),
      background: stubApi({ listDiscoveredPrinters: passive }),
    });
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      await openDiscovery(el);
      expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair"));
      await submitPair(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(api.createPrinter).toHaveBeenCalledOnce();
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("an added printer that is switched on", () => {
    const added = btPrinter("p8", ADDRESS, true);
    const reported: DiscoveredPrinter = {
      ...barPrinter,
      paired: true,
      seenNow: false,
      alreadyRegistered: true,
      printerId: "p8",
    };
    describe("once it loses its pairing", () => {
      const unpaired: DiscoveredPrinter = {
        ...barPrinter,
        seenNow: false,
        alreadyRegistered: true,
        printerId: "p8",
      };

      afterEach(() => {
        vi.useRealTimers();
      });

      it("offers Pair for it in Add a printer, which pairs it again without adding or changing it", async () => {
        const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue([unpaired]);
        const listPrinters = vi.fn().mockResolvedValue([...printers, added]);
        const { el, api } = await mountPairing([unpaired], {
          listPrinters,
          background: stubApi({ listPrinters, listDiscoveredPrinters: passive }),
        });
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair_only"));
        expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
        await openPair(el);
        expect(text(el, sel("confirm-pair"))).toBe(t("printers.bluetooth_pair_only"));
        typeField(el, sel("bluetooth-pin"), PIN);
        await flush(el);
        q(el, sel("confirm-pair"))!.click();
        await flush(el);
        expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", ADDRESS, PIN);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_pairing"),
        );
        expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))?.tagName).toBe("WT-SPINNER");
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(true);

        // The outcome can arrive before the agent's own paired report does.
        passive.mockResolvedValue([
          { ...unpaired, bluetoothCommand: finishedCommand("pair", "succeeded") },
        ]);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_paired"),
        );
        expect(q(el, sel("name-printer-modal"))).toBeNull();
        expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
        passive.mockResolvedValue([reported]);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_paired"),
        );
        expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
        expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
        await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
        await vi.waitFor(() => expect(q(el, sel("new-printer-modal"))).toBeNull());
        expect(api.createPrinter).not.toHaveBeenCalled();
        expect(api.updatePrinter).not.toHaveBeenCalled();
      });

      it("names the button Emparejar in Spanish and Pair in English, and says only Emparejando… and Pairing… while it pairs", async () => {
        const before = currentLocale();
        const mountForgotten = () =>
          mountPairing([unpaired], {
            listPrinters: vi.fn().mockResolvedValue([...printers, added]),
          });
        try {
          setLocale("es-ES");
          const { el } = await mountForgotten();
          await openDiscovery(el);
          expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe("Emparejar");
          await submitPair(el);
          expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe("Emparejando…");
          el.remove();
          setLocale("en");
          const english = await mountForgotten();
          await openDiscovery(english.el);
          expect(text(english.el, sel(`pair-a1:${ADDRESS}`))).toBe("Pair");
          await submitPair(english.el);
          expect(text(english.el, sel(`discovered-command-a1:${ADDRESS}`))).toBe("Pairing…");
        } finally {
          setLocale(before);
        }
      });

      it("keeps saying Pairing… and opens no form while its pairing is pending, once its agent reports it paired before the outcome", async () => {
        const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue([unpaired]);
        const { el } = await mountPairing([unpaired], {
          listPrinters: vi.fn().mockResolvedValue([...printers, added]),
          background: stubApi({ listDiscoveredPrinters: passive }),
        });
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        await openDiscovery(el);
        await submitPair(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_pairing"),
        );
        // The paired flag and the command's outcome are separate fields, so the paired report can
        // arrive while the command still reads pending.
        passive.mockResolvedValue([reported]);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_pairing"),
        );
        expect(q(el, sel("name-printer-modal"))).toBeNull();
      });

      it("keeps Pair, to try again, when a pairing that succeeded has faded and its agent never reports it paired", async () => {
        const passive = vi
          .fn<() => Promise<DiscoveredPrinter[]>>()
          .mockResolvedValue([
            { ...unpaired, bluetoothCommand: finishedCommand("pair", "succeeded") },
          ]);
        const { el, api } = await mountPairing([unpaired], {
          listPrinters: vi.fn().mockResolvedValue([...printers, added]),
          background: stubApi({ listDiscoveredPrinters: passive }),
        });
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        await openDiscovery(el);
        await submitPair(el);
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
          t("printers.bluetooth_paired"),
        );
        await fadeNotice(el, `discovered-command-a1:${ADDRESS}`);
        expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
        await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
        await flush(el);
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
        await submitPair(el);
        expect(api.pairBluetooth).toHaveBeenCalledTimes(2);
        expect(q(el, sel("name-printer-modal"))).toBeNull();
      });

      it("offers Pair for it without Show all devices, though its agent does not call it a printer", async () => {
        const { el } = await mountPairing([{ ...unpaired, printerLike: undefined }], {
          listPrinters: vi.fn().mockResolvedValue([...printers, added]),
        });
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair_only"));
        expect(q(el, sel("show-all-bluetooth"))).toBeNull();
      });
    });

    it("offers no Pair for it in Add a printer while another agent reports it paired", async () => {
      const { el } = await mountPairing(
        [
          reported,
          {
            ...barPrinter,
            agentId: "a2",
            agentName: "Bar agent",
            seenNow: false,
            alreadyRegistered: true,
            printerId: "p8",
          },
        ],
        { listPrinters: vi.fn().mockResolvedValue([...printers, added]) },
      );
      await openDiscovery(el);
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    });

    it("offers no Pair, nor Add, for it in Add a printer while its agent reports it paired", async () => {
      const { el } = await mountPairing([reported], {
        listPrinters: vi.fn().mockResolvedValue([...printers, added]),
      });
      await openDiscovery(el);
      expect(q(el, sel(`discovered-row-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    });
  });

  describe("Pair and add", () => {
    const second: DiscoveredPrinter = { ...barPrinter, localKey: OTHER, name: "Kitchen printer" };
    const succeeded = (paired?: true): DiscoveredPrinter => ({
      ...barPrinter,
      ...(paired && { paired }),
      bluetoothCommand: finishedCommand("pair", "succeeded"),
    });
    const nameField = (el: PrintersScreen, address = ADDRESS) =>
      q(el, sel(`discovered-name-${address}`)) as (HTMLElement & { value: string }) | null;

    /** Mounts with the scan's listen already over, so only the status poll reads `passive`. */
    async function mountQuiet(listed: DiscoveredPrinter[], overrides: Partial<DashboardApi> = {}) {
      const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue(listed);
      const mounted = await mountPairing(listed, {
        background: stubApi({ listDiscoveredPrinters: passive }),
        ...overrides,
      });
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      await openDiscovery(mounted.el);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      passive.mockClear();
      return { ...mounted, passive };
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it("names the row's button Emparejar y añadir in Spanish and Pair and add in English", async () => {
      const before = currentLocale();
      try {
        setLocale("es-ES");
        const { el } = await mountPairing([barPrinter]);
        await openDiscovery(el);
        expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe("Emparejar y añadir");
        el.remove();
        setLocale("en");
        const english = await mountPairing([barPrinter]);
        await openDiscovery(english.el);
        expect(text(english.el, sel(`pair-a1:${ADDRESS}`))).toBe("Pair and add");
      } finally {
        setLocale(before);
      }
    });

    it("says only Pairing…, beside a spinner, until the outcome", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValueOnce([{ ...barPrinter, bluetoothCommand: pendingCommand("pair") }]);
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      const status = text(el, sel(`discovered-command-a1:${ADDRESS}`));
      expect(status).toBe(t("printers.bluetooth_pairing"));
      expect(status).toBe("Emparejando…");
      expect(t("printers.bluetooth_pairing", "en")).toBe("Pairing…");
      expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))?.tagName).toBe("WT-SPINNER");
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
      expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))).not.toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(q(el, sel(`progress-discovered-command-a1:${ADDRESS}`))).toBeNull();
    });

    it("pairs and then opens the form to add the device, which adds it with no second click on its row", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      expect(q(el, sel("name-printer-modal"))).toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(q(el, sel("name-printer-modal"))).not.toBeNull();
      expect(nameField(el)?.value).toBe("Bar printer");
      q(el, sel("confirm-add-printer"))!.click();
      await vi.waitFor(() => expect(q(el, sel("new-printer-modal"))).toBeNull());
      expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith({
        name: "Bar printer",
        transport: "bluetooth",
        localKey: ADDRESS,
      });
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it.each([
      [
        "failed",
        {
          ...barPrinter,
          bluetoothCommand: finishedCommand("pair", "failed", { error: "Authentication Failed" }),
        },
        () => codeMessage("server.internal"),
      ],
      ["went unanswered", barPrinter, () => t("printers.bluetooth_no_answer")],
    ] as const)(
      "opens no form to add a device whose pairing %s, and keeps the reason in its row",
      async (_, report, message) => {
        const { el, passive } = await mountQuiet([barPrinter]);
        passive.mockResolvedValue([report]);
        await submitPair(el);
        await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(message());
        expect(q(el, sel("name-printer-modal"))).toBeNull();
        expect(isDisabled(el, sel(`pair-a1:${ADDRESS}`))).toBe(false);
      },
    );

    it("opens no form to add a device whose Add printer dialog closed before its pairing finished", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(q(el, sel("name-printer-modal"))).toBeNull();
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it("opens no form in a reopened Add printer dialog when an earlier opening's pairing answers late", async () => {
      let answer!: (value: { command: ReturnType<typeof pendingCommand> }) => void;
      const { el, passive } = await mountQuiet([barPrinter], {
        pairBluetooth: vi.fn(
          () =>
            new Promise<{ command: ReturnType<typeof pendingCommand> }>((resolve) => {
              answer = resolve;
            }),
        ),
      });
      passive.mockResolvedValue([succeeded(true)]);
      await submitPair(el);
      await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      answer({ command: pendingCommand("pair") });
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(q(el, sel("new-printer-modal"))).not.toBeNull();
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it("leaves an open form to add another printer alone when a pairing finishes, offering Add in the paired row", async () => {
      const paired: DiscoveredPrinter = { ...second, paired: true };
      const { el, passive } = await mountQuiet([barPrinter, paired]);
      passive.mockResolvedValue([succeeded(), paired]);
      await submitPair(el);
      q(el, sel(`register-a1:${OTHER}`))!.click();
      await flush(el);
      expect(nameField(el, OTHER)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(nameField(el, OTHER)).not.toBeNull();
      expect(nameField(el)).toBeNull();
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
    });

    it("leaves an open Pair and add dialog alone when another pairing finishes, offering Add in the paired row", async () => {
      const { el, passive } = await mountQuiet([barPrinter, second]);
      passive.mockResolvedValue([succeeded(), second]);
      await submitPair(el);
      await openPair(el, OTHER);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(q(el, sel("pair-printer-modal"))).not.toBeNull();
      expect(q(el, sel("name-printer-modal"))).toBeNull();
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
    });

    it("offers Add, not Pair and add, once a pairing succeeds, before the agent reports the device paired", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
    });

    it("leaves the device paired when Back returns to the found list", async () => {
      const { el, passive, api } = await mountQuiet([barPrinter]);
      passive
        .mockResolvedValueOnce([succeeded()])
        .mockResolvedValue([{ ...barPrinter, paired: true }]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("cancel-printer-name"))).toBe(t("action.back"));
      await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
      expect(api.createPrinter).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(q(el, sel("name-printer-modal"))).toBeNull());
      const table = q(el, sel("discovered-table"))!;
      await vi.waitFor(() =>
        expect(table.shadowRoot!.activeElement).toBe(q(el, sel(`register-a1:${ADDRESS}`))),
      );
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      expect(q(el, sel(`forget-device-a1:${ADDRESS}`))).toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`forget-device-a1:${ADDRESS}`))).toBeNull();
    });

    it("puts Pairing… to the right of Pair on a wide screen", async () => {
      await page.viewport(1280, 900);
      const { el, api } = await mountQuiet([{ ...barPrinter, paired: true }, second]);
      el.style.setProperty("--wt-font-family", "Verdana, sans-serif");
      vi.mocked(api.pairBluetooth).mockResolvedValue({ command: pendingCommand("pair", OTHER) });
      await submitPair(el, OTHER);
      const pair = q(el, sel(`pair-a1:${OTHER}`))!.getBoundingClientRect();
      const status = q(el, sel(`discovered-command-a1:${OTHER}`))!.getBoundingClientRect();
      expect(status.left).toBeGreaterThan(pair.right);
      expect(status.top).toBeGreaterThanOrEqual(pair.top);
      expect(status.bottom).toBeLessThanOrEqual(pair.bottom);
    });

    it("wraps Pairing… onto its own line at phone width in Spanish", async () => {
      const before = currentLocale();
      setLocale("es-ES");
      await page.viewport(390, 844);
      try {
        const { el, api } = await mountQuiet([{ ...barPrinter, paired: true }, second]);
        const add = q(el, sel(`register-a1:${ADDRESS}`))!.getBoundingClientRect();
        vi.mocked(api.pairBluetooth).mockResolvedValue({ command: pendingCommand("pair", OTHER) });
        await submitPair(el, OTHER);
        const pair = q(el, sel(`pair-a1:${OTHER}`))!.getBoundingClientRect();
        const status = q(el, sel(`discovered-command-a1:${OTHER}`))!.getBoundingClientRect();
        expect(status.top).toBeGreaterThanOrEqual(pair.bottom);
        // "Emparejar y añadir" keeps its label on one line.
        expect(pair.height).toBe(add.height);
        const scroll = q(el, sel("discovered-table"))!.shadowRoot!.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      } finally {
        setLocale(before);
        await page.viewport(1280, 900);
      }
    });

    it("keeps reading after a pairing succeeds until the agent reports the device paired, then stops", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive
        .mockResolvedValueOnce([succeeded()])
        .mockResolvedValueOnce([succeeded()])
        .mockResolvedValue([{ ...barPrinter, paired: true }]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 3);
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(3);
    });

    it("stops reading for the paired report when the pairing's own deadline passes", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 3);
      expect(passive).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(EXPIRES_MS);
      await flush(el);
      const calls = passive.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(calls);
    });

    it("keeps Add and the reads for the paired report after a pairing's Paired status has faded", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
      await vi.waitFor(() => expect(q(el, sel("name-printer-modal"))).toBeNull());
      await fadeNotice(el, `discovered-command-a1:${ADDRESS}`);
      expect(q(el, sel(`discovered-command-a1:${ADDRESS}`))).toBeNull();
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      expect(q(el, sel(`pair-a1:${ADDRESS}`))).toBeNull();
      passive
        .mockResolvedValueOnce([barPrinter])
        .mockResolvedValue([{ ...barPrinter, paired: true }]);
      const calls = passive.mock.calls.length;
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(calls + 2);
      expect(text(el, sel(`register-a1:${ADDRESS}`))).toBe(t("action.add"));
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(calls + 2);
    });

    it("opens the form for the next device whose pairing succeeded when the first can no longer be added", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter, second]);
      vi.mocked(api.pairBluetooth).mockImplementation(async (_agent, address) => ({
        command: { ...pendingCommand("pair", address), id: address },
      }));
      await submitPair(el);
      await submitPair(el, OTHER);
      passive.mockResolvedValue([
        {
          ...succeeded(true),
          seenNow: false,
          alreadyRegistered: true,
          printerId: "p9",
          bluetoothCommand: { ...finishedCommand("pair", "succeeded"), id: ADDRESS },
        },
        {
          ...second,
          paired: true,
          bluetoothCommand: {
            ...finishedCommand("pair", "succeeded"),
            id: OTHER,
            address: OTHER,
          },
        },
      ]);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(nameField(el, OTHER)).not.toBeNull();
      expect(nameField(el)).toBeNull();
    });

    it("opens no form when the device was registered elsewhere by the time its pairing succeeds", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([{ ...succeeded(true), alreadyRegistered: true, printerId: "p9" }]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_paired"),
      );
      expect(q(el, sel("name-printer-modal"))).toBeNull();
    });

    it("starts no read for the paired report once the pairing's own deadline has passed", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter]);
      vi.mocked(api.pairBluetooth).mockResolvedValue({
        command: { ...pendingCommand("pair"), expiresInMs: 5_000 },
      });
      const started = Date.now();
      const reads: number[] = [];
      passive.mockImplementation(async () => {
        reads.push(Date.now() - started);
        return [succeeded()];
      });
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(reads).toEqual([SCAN_POLL_MS, SCAN_POLL_MS * 2]);
    });

    it("keeps reading for another pending command after a succeeded pairing's deadline passes", async () => {
      const { el, api, passive } = await mountQuiet([barPrinter, second]);
      vi.mocked(api.pairBluetooth).mockImplementation(async (_agent, address) => ({
        command: {
          ...pendingCommand("pair", address),
          id: address,
          ...(address === ADDRESS && { expiresInMs: 5_000 }),
        },
      }));
      passive.mockResolvedValue([
        {
          ...succeeded(),
          bluetoothCommand: { ...finishedCommand("pair", "succeeded"), id: ADDRESS },
        },
        second,
      ]);
      await submitPair(el);
      await submitPair(el, OTHER);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(5);
      expect(text(el, sel(`discovered-command-a1:${OTHER}`))).toBe(t("printers.bluetooth_pairing"));
    });

    it("takes a failed status read's panel away when the page's own read of the found printers answers", async () => {
      const liveData = new LiveData();
      const { el, passive } = await mountQuiet([barPrinter], { liveData });
      await submitPair(el);
      passive.mockRejectedValue({ code: "connection.failed" });
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(readPanels(el.shadowRoot!).map(panelWords)).toEqual([unreachable()]);

      passive.mockResolvedValue([barPrinter]);
      const reads = passive.mock.calls.length;
      liveData.invalidate([{ type: "printer_discovery" }]);
      await vi.waitFor(() => expect(passive).toHaveBeenCalledTimes(reads + 1));
      await flush(el);
      expect(readPanels(el.shadowRoot!)).toEqual([]);
      expect(text(el, sel(`discovered-command-a1:${ADDRESS}`))).toBe(
        t("printers.bluetooth_pairing"),
      );
    });

    it("stops reading for a succeeded pairing's paired report when Add a printer closes, and offers Pair and add on reopening", async () => {
      const { el, passive } = await mountQuiet([barPrinter]);
      passive.mockResolvedValue([succeeded()]);
      await submitPair(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(passive).toHaveBeenCalledTimes(1);
      await clickAndAwaitClose(el, "name-printer-modal", "cancel-printer-name");
      await clickAndAwaitClose(el, "new-printer-modal", "cancel-new-printer");
      await vi.waitFor(() => expect(q(el, "[data-test=new-printer-modal]")).toBeNull());
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 5);
      expect(passive).toHaveBeenCalledTimes(1);
      passive.mockResolvedValue([barPrinter]);
      q(el, "[data-test=open-add-printer]")!.click();
      await flush(el);
      expect(text(el, sel(`pair-a1:${ADDRESS}`))).toBe(t("printers.bluetooth_pair"));
      expect(q(el, sel(`register-a1:${ADDRESS}`))).toBeNull();
    });
  });

  describe("Pair again", () => {
    const off = btPrinter("p9", ADDRESS, false);
    const found: DiscoveredPrinter = { ...barPrinter, alreadyRegistered: true, printerId: "p9" };
    const looking = () => fill("printers.pair_again_looking", { printer: off.name });
    const missing = () => fill("printers.pair_again_missing", { printer: off.name });
    const restore = { name: off.name, transport: "bluetooth", localKey: ADDRESS };

    /** Mounts with `off` listed; the scan's own reads answer `scan`, the status poll's `passive`. */
    async function mountOff(
      scan: DiscoveredPrinter[],
      overrides: Partial<DashboardApi> & { liveData?: LiveData } = {},
    ) {
      const passive = vi.fn<() => Promise<DiscoveredPrinter[]>>().mockResolvedValue(scan);
      const mounted = await mountPairing(scan, {
        listPrinters: vi.fn().mockResolvedValue([...printers, off]),
        background: stubApi({ listDiscoveredPrinters: passive }),
        ...overrides,
      });
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      await selectTab(mounted.el, "printers");
      return { ...mounted, passive };
    }

    async function pairAgain(el: PrintersScreen, from = "") {
      q(el, `${from} ${sel("pair-again-p9")}`)!.click();
      await flush(el);
    }

    async function typePin(el: PrintersScreen): Promise<void> {
      typeField(el, sel("bluetooth-pin"), PIN);
      await flush(el);
      q(el, sel("confirm-pair"))!.click();
      await flush(el);
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it("offers Pair again on a disabled Bluetooth printer no agent reports paired, and not on a paired or an active one", async () => {
      const { el } = await mountPairing([{ ...found, paired: true, printerId: "p8" }], {
        listPrinters: vi
          .fn()
          .mockResolvedValue([
            ...printers,
            off,
            btPrinter("p8", ADDRESS, false),
            btPrinter("p5", OTHER, true),
          ]),
      });
      await selectTab(el, "printers");
      expect(text(el, sel("pair-again-p9"))).toBe(t("printers.pair_again_dialog"));
      expect(q(el, sel("pair-again-p8"))).toBeNull();
      expect(q(el, sel("pair-again-p5"))).toBeNull();
      await openPrinterDetails(el, "p9");
      expect(text(el, `${sel("printer-section-connection")} ${sel("pair-again-p9")}`)).toBe(
        t("printers.pair_again"),
      );
      await openPrinterDetails(el, "p5");
      expect(q(el, `${sel("printer-section-connection")} ${sel("pair-again-p5")}`)).toBeNull();
    });

    it.each(["the row menu", "the details"] as const)(
      "pairs a disabled Bluetooth printer again on the same record and switches it on, from %s",
      async (place) => {
        const { el, api, passive } = await mountOff([found]);
        if (place === "the details") await openPrinterDetails(el, "p9");
        await pairAgain(el, place === "the details" ? sel("printer-section-connection") : "");
        expect(q(el, sel("pair-again-modal"))).not.toBeNull();
        expect(text(el, sel("confirm-pair"))).toBe(t("printers.bluetooth_pair_only"));
        passive.mockResolvedValue([
          { ...found, paired: true, bluetoothCommand: finishedCommand("pair", "succeeded") },
        ]);
        await typePin(el);
        expect(api.pairBluetooth).toHaveBeenCalledExactlyOnceWith("a1", ADDRESS, PIN);
        expect(api.createPrinter).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        await vi.waitFor(() => expect(q(el, sel("pair-again-modal"))).toBeNull());
        expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith(restore);
        expect(api.updatePrinter).not.toHaveBeenCalled();
        expect(text(el, sel("pair-again-done"))).toBe(
          fill("printers.pair_again_done", { printer: off.name }),
        );
        expect(q(el, sel("pair-printer-modal"))).toBeNull();
        expect(q(el, sel("name-printer-modal"))).toBeNull();
        expect(q(el, sel("edit-printer-modal"))).toBeNull();
      },
    );

    it("says the printer was not found when the scan ends, and looks again on request", async () => {
      const { el, api, passive } = await mountOff([]);
      await pairAgain(el);
      expect(text(el, sel("pair-again-status"))).toBe(looking());
      expect(q(el, `${sel("pair-again-status")} wt-spinner`)).not.toBeNull();
      expect(q(el, sel("pair-again-look"))).toBeNull();
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("pair-again-status"))).toBe(missing());
      expect(text(el, sel("pair-again-look"))).toBe(t("printers.pair_again_look"));
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([found]);
      passive.mockResolvedValue([found]);
      q(el, sel("pair-again-look"))!.click();
      await flush(el);
      expect(api.startPrinterDiscovery).toHaveBeenCalledTimes(2);
      expect(q(el, sel("pair-printer-modal"))).not.toBeNull();
    });

    describe("when a later read of the search fails", () => {
      const panel = (el: PrintersScreen) =>
        q(
          el,
          `${sel("pair-again-modal")} ${sel("printer-refresh-error")} [data-first-read-failed]`,
        );
      async function failLaterRead(
        overrides?: Parameters<typeof mountOff>[1],
        whileLooking?: (el: PrintersScreen, api: DashboardApi) => Promise<void>,
      ) {
        const mounted = await mountOff([], overrides);
        const { el, api, passive } = mounted;
        await pairAgain(el);
        expect(text(el, sel("pair-again-status"))).toBe(looking());
        await whileLooking?.(el, api);
        passive.mockRejectedValue({ code: "connection.failed" });
        await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
        await flush(el);
        expect(panelWords(panel(el))).toBe(unreachable());
        return mounted;
      }

      it("does not say the printer was not found until a read answers", async () => {
        const { el, api, passive } = await failLaterRead();
        expect(text(el, sel("pair-again-modal"))).not.toContain(missing());
        expect(q(el, sel("pair-again-status"))).toBeNull();
        expect(text(el, sel("pair-again-look"))).toBe(t("printers.pair_again_look"));

        passive.mockResolvedValue([]);
        vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([]);
        retryIn(panel(el))!.click();
        await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
        await flush(el);
        expect(text(el, sel("pair-again-status"))).toBe(missing());
      });

      it("says the printer was not found in a window opened afterwards, once its own search ends", async () => {
        const { el, passive } = await failLaterRead();
        await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
        await flush(el);
        passive.mockResolvedValue([]);
        await pairAgain(el);
        expect(text(el, sel("pair-again-status"))).toBe(looking());
        await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
        await flush(el);
        expect(text(el, sel("pair-again-status"))).toBe(missing());
      });

      it("keeps the panel, and the sentence out, when another list that failed the same way answers", async () => {
        const liveData = new LiveData();
        const readProfiles = async (el: PrintersScreen, api: DashboardApi) => {
          const { listPrinterProfiles } = api.background!;
          const reads = vi.mocked(listPrinterProfiles).mock.calls.length;
          liveData.invalidate([{ type: "device_profiles" }]);
          await vi.waitFor(() => expect(listPrinterProfiles).toHaveBeenCalledTimes(reads + 1));
          await flush(el);
        };
        const { el, api } = await failLaterRead({ liveData }, async (el, api) => {
          vi.mocked(api.background!.listPrinterProfiles).mockRejectedValueOnce({
            code: "connection.failed",
          });
          await readProfiles(el, api);
          expect(panelWords(panel(el))).toBe(unreachable());
        });
        await readProfiles(el, api);
        expect(panelWords(panel(el))).toBe(unreachable());
        expect(text(el, sel("pair-again-modal"))).not.toContain(missing());
      });

      it("takes the panel away and says the printer was not found when the page's own read answers without it", async () => {
        const liveData = new LiveData();
        const { el, passive } = await failLaterRead({ liveData });
        passive.mockResolvedValue([]);
        const reads = passive.mock.calls.length;
        liveData.invalidate([{ type: "printer_discovery" }]);
        await vi.waitFor(() => expect(passive).toHaveBeenCalledTimes(reads + 1));
        await flush(el);
        expect(text(el, sel("pair-again-status"))).toBe(missing());
        expect(readPanels(el.shadowRoot!)).toEqual([]);

        await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
        await flush(el);
        expect(q(el, sel("pair-again-modal"))).toBeNull();
        expect(readPanels(el.shadowRoot!)).toEqual([]);
      });

      it("says what Try again's own read failed with, not what the search failed with", async () => {
        const { el, api } = await failLaterRead();
        vi.mocked(api.listDiscoveredPrinters).mockRejectedValue({ code: "server.internal" });
        vi.mocked(api.background!.listDiscoveredPrinters).mockRejectedValue({
          code: "server.internal",
        });
        retryIn(panel(el))!.click();
        await vi.waitFor(() => expect(panelWords(panel(el))).toBe(t("printers.refresh_failed")));
        await flush(el);
        expect(retryIn(panel(el))!.loading).toBe(false);
        expect(text(el, sel("pair-again-modal"))).not.toContain(missing());
      });
    });

    it("stops saying the printer was not found while the page's own read of the found printers is failing", async () => {
      const liveData = new LiveData();
      const { el, passive } = await mountOff([], { liveData });
      await pairAgain(el);
      await vi.advanceTimersByTimeAsync(SCAN_LISTEN_MS + SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("pair-again-status"))).toBe(missing());

      passive.mockRejectedValue({ code: "connection.failed" });
      liveData.invalidate([{ type: "printer_discovery" }]);
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toHaveLength(1));
      await flush(el);
      expect(panelWords(q(el, `${sel("pair-again-modal")} [data-first-read-failed]`))).toBe(
        unreachable(),
      );
      expect(q(el, sel("pair-again-status"))).toBeNull();

      passive.mockResolvedValue([]);
      liveData.invalidate([{ type: "printer_discovery" }]);
      await vi.waitFor(() => expect(readPanels(el.shadowRoot!)).toEqual([]));
      await flush(el);
      expect(text(el, sel("pair-again-status"))).toBe(missing());
    });

    it("leaves a gap between the looking spinner and its words", async () => {
      const { el } = await mountOff([]);
      await pairAgain(el);
      const status = q(el, sel("pair-again-status"))!;
      const spinner = status.querySelector("wt-spinner")!.getBoundingClientRect();
      const words = [...status.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
      )!;
      const range = document.createRange();
      range.selectNodeContents(words);
      const first = [...range.getClientRects()].find((rect) => rect.width > 0)!;
      const glyph = document.createRange();
      const offset = words.textContent!.search(/\S/);
      glyph.setStart(words, offset);
      glyph.setEnd(words, offset + 1);
      expect(glyph.getBoundingClientRect().left - spinner.right).toBeGreaterThan(first.height / 8);
    });

    it("stops looking when the Pair again window closes", async () => {
      const { el, api, passive } = await mountOff([found]);
      await pairAgain(el);
      passive.mockResolvedValue([{ ...found, bluetoothCommand: pendingCommand("pair") }]);
      await typePin(el);
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
      await flush(el);
      const reads = () =>
        vi.mocked(api.listDiscoveredPrinters).mock.calls.length + passive.mock.calls.length;
      const before = reads();
      // Past the scan's window and the pending command's own deadline, so every read either
      // would have made has had its turn.
      await vi.advanceTimersByTimeAsync(EXPIRES_MS + SCAN_POLL_MS);
      await flush(el);
      expect(reads()).toBe(before);
      expect(api.createPrinter).not.toHaveBeenCalled();
      expect(api.updatePrinter).not.toHaveBeenCalled();
    });

    it("shows a failed pair's reason and lets the person try again", async () => {
      const { el, api, passive } = await mountOff([found]);
      await pairAgain(el);
      passive.mockResolvedValue([
        {
          ...found,
          bluetoothCommand: finishedCommand("pair", "failed", { error: "Authentication Failed" }),
        },
      ]);
      await typePin(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(text(el, sel("pair-again-command"))).toBe(codeMessage("server.internal"));
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      q(el, sel("pair-again-look"))!.click();
      await flush(el);
      expect(pinField(el).value).toBe("");
      await typePin(el);
      expect(api.pairBluetooth).toHaveBeenCalledTimes(2);
      expect(api.createPrinter).not.toHaveBeenCalled();
      expect(api.updatePrinter).not.toHaveBeenCalled();
    });

    it("leaves a reopened Pair again window and its PIN alone when an earlier opening's pairing answers late", async () => {
      const { el, api, passive } = await mountOff([found]);
      let answer!: (value: { command: ReturnType<typeof pendingCommand> }) => void;
      vi.mocked(api.pairBluetooth).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      await pairAgain(el);
      await typePin(el);
      await clickAndAwaitClose(el, "pair-printer-modal", "cancel-pair");
      await clickAndAwaitClose(el, "pair-again-modal", "cancel-pair-again");
      await pairAgain(el);
      typeField(el, sel("bluetooth-pin"), "1234");
      await flush(el);
      passive.mockResolvedValue([
        { ...found, bluetoothCommand: finishedCommand("pair", "succeeded") },
      ]);
      answer({ command: pendingCommand("pair") });
      await flush(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 2);
      await flush(el);
      expect(api.createPrinter).not.toHaveBeenCalled();
      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(q(el, sel("pair-again-modal"))).not.toBeNull();
      expect(pinField(el).value).toBe("1234");
      expect(q(el, sel("pair-again-done"))).toBeNull();
    });

    it("switches on a printer the scan finds already paired, so Look again after a failed switch-on asks for no PIN", async () => {
      const { el, api, passive } = await mountOff([found]);
      vi.mocked(api.createPrinter).mockRejectedValueOnce({ code: "storage.disk_full" });
      await pairAgain(el);
      passive.mockResolvedValue([
        { ...found, paired: true, bluetoothCommand: finishedCommand("pair", "succeeded") },
      ]);
      await typePin(el);
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
      await flush(el);
      expect(q(el, sel("pair-again-modal"))).not.toBeNull();
      expect(await bottomOf(el, `${sel("pair-again-modal")} wt-form-actions`)).toBe(
        codeMessage("storage.disk_full"),
      );
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([{ ...found, paired: true }]);
      q(el, sel("pair-again-look"))!.click();
      await flush(el);
      expect(q(el, sel("pair-printer-modal"))).toBeNull();
      await vi.waitFor(() => expect(q(el, sel("pair-again-modal"))).toBeNull());
      expect(api.createPrinter).toHaveBeenCalledTimes(2);
      expect(api.createPrinter).toHaveBeenLastCalledWith(restore);
      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(api.pairBluetooth).toHaveBeenCalledOnce();
      expect(text(el, sel("pair-again-done"))).toBe(
        fill("printers.pair_again_done", { printer: off.name }),
      );
      expect(jobsRefusal(el)?.message).toBeUndefined();
    });

    it("says it is switching on a printer the scan finds already paired, and sends no second switch-on while it does", async () => {
      const { el, api } = await mountOff([found]);
      let answer!: (created: { id: string; outcome: "enabled" }) => void;
      vi.mocked(api.createPrinter).mockImplementationOnce(
        () =>
          new Promise<{ id: string; outcome: "enabled" }>((resolve) => {
            answer = resolve;
          }),
      );
      vi.mocked(api.listDiscoveredPrinters).mockResolvedValue([{ ...found, paired: true }]);
      await pairAgain(el);
      expect(api.createPrinter).toHaveBeenCalledExactlyOnceWith(restore);
      expect(text(el, sel("pair-again-status"))).toBe(
        fill("printers.pair_again_switching_on", { printer: off.name }),
      );
      expect(q(el, `${sel("pair-again-status")} wt-spinner`)).not.toBeNull();
      const look = q(el, sel("pair-again-look")) as WtButton;
      expect(look.loading).toBe(true);
      look.shadowRoot!.querySelector("button")!.click();
      look.click();
      await flush(el);
      expect(api.createPrinter).toHaveBeenCalledOnce();
      expect(api.startPrinterDiscovery).toHaveBeenCalledOnce();
      answer({ id: "p9", outcome: "enabled" });
      await vi.waitFor(() => expect(q(el, sel("pair-again-modal"))).toBeNull());
      expect(api.createPrinter).toHaveBeenCalledOnce();
      expect(api.updatePrinter).not.toHaveBeenCalled();
      expect(text(el, sel("pair-again-done"))).toBe(
        fill("printers.pair_again_done", { printer: off.name }),
      );
    });
  });
});

describe("Bluetooth calibration transport outcomes", () => {
  const TRANSPORT_FAILURE = "print_job.delivery_failed";
  const bluetoothPrinter: Printer = {
    ...printers[0]!,
    id: "p5",
    name: "Bar Bluetooth",
    transport: "bluetooth",
    host: null,
    port: null,
    localKey: "5A:4A:45:D4:FB:BB",
  };
  const job = (over: Partial<PrintJobRow>): PrintJobRow => ({
    id: "j11",
    printerId: "p5",
    printerName: "Bar Bluetooth",
    status: "queued",
    canResend: false,
    attempts: 0,
    lastError: null,
    createdAt: "2026-09-29T17:00:00.000Z",
    deliveredAt: null,
    reprintRule: "own",
    reprintPrinterIds: [],
    stuck: false,
    ...over,
  });
  const ended = job({
    status: "failed",
    canResend: true,
    attempts: 5,
    lastError: TRANSPORT_FAILURE,
  });

  async function mountWith(
    overrides: Partial<DashboardApi> = {},
    theme: "light" | "dark" = "light",
  ) {
    const api = stubApi({
      listPrinters: vi.fn().mockResolvedValue([...printers, bluetoothPrinter]),
      ...overrides,
    });
    const { el } = await mountWidget<PrintersScreen>("dashboard-printers-screen", { api }, theme);
    await flush(el);
    return { el, api };
  }

  const calibrationAlert = (el: PrintersScreen) =>
    formMessageOf(
      q(el, footerOf("edit-printer-modal")) as HTMLElementTagNameMap["wt-form-actions"],
    );

  it("shows the transport reason for a failed calibration print", async () => {
    const { el } = await mountWith({
      testPrint: vi.fn().mockResolvedValue({ jobId: "j11" }),
      listRecentJobs: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([ended]),
    });
    await openPrinter(el, "p5");
    expect(await calibrationAlert(el)).toBeNull();

    q(el, "[data-test=print-ruler-p5]")!.click();
    await flush(el);

    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      t("printers.calibration_job_failed").replace("{reason}", codeMessage(TRANSPORT_FAILURE)),
    );
    expect((await calibrationAlert(el))!.getAttribute("role")).toBe("alert");
  });

  it("uses safe wording for an unrecognised calibration failure", async () => {
    const offline = job({ id: "j9", printerId: "p1", status: "failed", lastError: "offline" });
    const { el } = await mountWith({
      listRecentJobs: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([offline]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);

    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", { reason: codeMessage("print_job.delivery_failed") }),
    );
  });

  it("says nothing about a calibration print while it waits or once it printed, nor about one another dialog sent", async () => {
    const rows = vi
      .fn()
      .mockResolvedValueOnce([ended])
      .mockResolvedValueOnce([job({ id: "j10", status: "queued" }), ended])
      .mockResolvedValueOnce([job({ id: "j10", status: "done" }), ended])
      .mockResolvedValue([job({ id: "j10", status: "failed", lastError: "paper out" }), ended]);
    const { el } = await mountWith({ listRecentJobs: rows });
    await openPrinter(el, "p5");
    // A failed job this dialog did not send is not its print.
    expect(await calibrationAlert(el)).toBeNull();
    q(el, "[data-test=print-sample-receipt-p5]")!.click();
    await flush(el);
    expect(await calibrationAlert(el)).toBeNull();
    q(el, "[data-test=print-sample-receipt-p5]")!.click();
    await flush(el);
    expect(await calibrationAlert(el)).toBeNull();
    q(el, "[data-test=print-sample-receipt-p5]")!.click();
    await flush(el);
    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", { reason: codeMessage("print_job.delivery_failed") }),
    );
  });

  it("keeps the latest calibration print when an earlier one's reply arrives after it", async () => {
    let releaseFirst!: () => void;
    const { el } = await mountWith({
      testPrint: vi.fn().mockReturnValueOnce(
        new Promise((resolve) => {
          releaseFirst = () => resolve({ jobId: "j9" });
        }),
      ),
      sampleReceipt: vi.fn().mockResolvedValue({ jobId: "j10" }),
      listRecentJobs: vi
        .fn()
        .mockResolvedValue([
          job({ id: "j9", printerId: "p1", status: "failed", lastError: "FIRST" }),
          job({ id: "j10", printerId: "p1", status: "done" }),
        ]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);

    releaseFirst();
    await flush(el);

    expect(await calibrationAlert(el)).toBeNull();
  });

  it("shows an earlier calibration print's reply when a later print was refused", async () => {
    const firstReason = "print_job.connection_refused";
    const secondReason = "print_job.stopped_answering";
    let releaseSecond!: () => void;
    const { el } = await mountWith({
      testPrint: vi
        .fn()
        .mockResolvedValueOnce({ jobId: "j8" })
        .mockReturnValueOnce(
          new Promise((resolve) => {
            releaseSecond = () => resolve({ jobId: "j9" });
          }),
        ),
      sampleReceipt: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
      listRecentJobs: vi
        .fn()
        .mockResolvedValue([
          job({ id: "j8", printerId: "p1", status: "failed", lastError: firstReason }),
          job({ id: "j9", printerId: "p1", status: "failed", lastError: secondReason }),
        ]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", {
        reason: codeMessage(firstReason),
      }),
    );
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);
    q(el, "[data-test=calibration-next]")!.click();
    await flush(el);
    q(el, "[data-test=print-sample-receipt-p1]")!.click();
    await flush(el);

    releaseSecond();
    await flush(el);

    const failed = fill("printers.calibration_job_failed", { reason: codeMessage(secondReason) });
    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      `${codeMessage("printer.not_found")} ${failed}`,
    );
  });

  it("does not show raw diagnostics with replacement patterns in calibration", async () => {
    const reason = "write failed: $& cost $$5 $' $`";
    const { el } = await mountWith({
      listRecentJobs: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValue([
          job({ id: "j9", printerId: "p1", status: "failed", lastError: reason }),
        ]),
    });
    await openPrinter(el, "p1");
    q(el, "[data-test=print-ruler-p1]")!.click();
    await flush(el);

    expect((await calibrationAlert(el))?.textContent?.trim()).toBe(
      fill("printers.calibration_job_failed", { reason: codeMessage("print_job.delivery_failed") }),
    );
  });

  it("forgets the calibration print when the dialog closes", async () => {
    const { el } = await mountWith({
      listRecentJobs: vi.fn().mockResolvedValue([job({ ...ended, id: "drawer-test" })]),
    });
    await openPrinter(el, "p5");
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);
    await openPrinter(el, "p5");
    for (let step = 1; step < 3; step++) {
      q(el, "[data-test=calibration-next]")!.click();
      await flush(el);
    }
    toggleSwitch(el, '[name="printer-cash-drawer"]', true);
    await flush(el);
    q(el, "[data-test=test-printer-drawer]")!.click();
    await flush(el);
    expect(await calibrationAlert(el)).not.toBeNull();

    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);
    await openPrinter(el, "p5");
    expect(await calibrationAlert(el)).toBeNull();
  });

  it("does not say on Bluetooth printer details or during calibration that printing is unavailable", async () => {
    const { el } = await mountWith();
    await selectTab(el, "printers");
    printerRowLink(el, "p5").click();
    await flush(el);
    expect(q(el, "[data-test=printer-section-calibration]")).not.toBeNull();
    expect(q(el, "[data-test=bluetooth-printing-unavailable]")).toBeNull();
    await flush(el);
    q(el, "[data-test=calibrate-printer-details]")!.click();
    await flush(el);
    expect(q(el, "[data-test=calibration-next]")).not.toBeNull();
    expect(q(el, "[data-test=bluetooth-printing-unavailable]")).toBeNull();
    await clickAndAwaitClose(el, "edit-printer-modal", "cancel-edit-printer");
    await flush(el);

    await openPrinter(el, "p1");
    expect(q(el, "[data-test=bluetooth-printing-unavailable]")).toBeNull();
  });

  it("does not say on a Bluetooth printer's row in the printers list that printing to it is unavailable", async () => {
    const before = currentLocale();
    setLocale("en");
    try {
      const { el } = await mountWith();
      await selectTab(el, "printers");
      expect(q(el, "[data-test=printer-row-p5]")).not.toBeNull();
      expect(q(el, "[data-test=printer-bluetooth-unavailable-p5]")).toBeNull();
      expect(q(el, "[data-test=printer-bluetooth-unavailable-p1]")).toBeNull();
    } finally {
      setLocale(before);
    }
  });

  for (const theme of ["light", "dark"] as const)
    for (const locale of ["en", "es-ES"] as const) {
      it.each([390, 1280])(
        `explains drawer expiry and invisible printer waits in ${locale} ${theme} at %ipx`,
        async (width) => {
          const before = currentLocale();
          setLocale(locale);
          await page.viewport(width, 900);
          try {
            const { el } = await mountWith(
              {
                listRecentJobs: vi.fn().mockResolvedValue([
                  job({
                    id: "closed",
                    status: "failed",
                    attempts: 5,
                    lastError: "print_job.day_closed",
                    canResend: true,
                    reprintPrinterIds: ["p1"],
                  }),
                  job({
                    id: "retry",
                    printout: { kind: "kitchen_ticket" },
                    attempts: 6,
                    stuck: true,
                    lastError: "print_job.connection_refused",
                    waitReason: "print_job.connection_refused",
                  }),
                  job({ id: "expired", status: "failed", lastError: "print_job.drawer_expired" }),
                  job({
                    id: "unknown",
                    status: "failed",
                    lastError: "print_job.drawer_outcome_unknown",
                  }),
                  job({
                    id: "waiting",
                    status: "failed",
                    attempts: 1,
                    lastError: "paper out",
                    waitReason: "printer.not_visible",
                  }),
                ]),
              },
              theme,
            );
            await selectTab(el, "queue");
            const table = q(el, "[data-test=jobs-table]")!;
            await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
            expect(text(el, "[data-test=job-error-closed]")).toBe(
              locale === "en"
                ? "The business day ended. This job won’t be retried."
                : codeMessage("print_job.day_closed"),
            );
            expect(q(el, "[data-test=move-printout-closed]")).toBeNull();
            if (width === 1280) expect(text(el, "[data-test=job-attempts-closed]")).toBe("—");
            expect(text(el, "[data-test=job-status-retry]")).toBe(jobStatusName("queued"));
            expect(text(el, "[data-test=job-send-attempts-retry]")).toBe(
              `${fill("printers.job_connection_refused_details", { printer: "Bar Bluetooth" })} ${fill("printers.job_tries", { count: "6" })}`,
            );
            expect(q(el, "[data-test=job-wait-retry]")).toBeNull();
            expect(text(el, "[data-test=job-error-expired]")).toBe(
              locale === "en"
                ? "The drawer command expired before it was sent."
                : codeMessage("print_job.drawer_expired"),
            );
            expect(text(el, "[data-test=job-error-unknown]")).toBe(
              locale === "en"
                ? "No result was reported. The drawer may have opened. This command will not be retried."
                : codeMessage("print_job.drawer_outcome_unknown"),
            );
            expect(text(el, "[data-test=job-wait-waiting]")).toBe(
              locale === "en"
                ? "No print agent currently sees this printer."
                : codeMessage("printer.not_visible"),
            );
            expect(text(el, "[data-test=job-error-expired]")).not.toBe("print_job.drawer_expired");
            expect(text(el, "[data-test=job-error-unknown]")).not.toBe(
              "print_job.drawer_outcome_unknown",
            );
            expect(text(el, "[data-test=job-wait-waiting]")).not.toBe("printer.not_visible");
            if (width === 390) {
              expect(text(el, "[data-test=job-status-waiting]")).toBe(jobStatusName("failed"));
              expect(text(el, "[data-test=job-send-attempts-waiting]")).toContain(
                fill("printers.job_failed_details", { printer: "Bar Bluetooth" }),
              );
              expect(q(el, "[data-test=job-attempts-expired]")).toBeNull();
              expect(q(el, "[data-test=job-attempts-unknown]")).toBeNull();
            } else {
              expect(text(el, "[data-test=job-error-waiting]")).toBe(
                codeMessage("print_job.delivery_failed"),
              );
              expect(text(el, "[data-test=job-attempts-expired]")).toBe("0");
              expect(text(el, "[data-test=job-attempts-unknown]")).toBe("0");
            }
            expect(q(el, "[data-test=resend-job-expired]")).toBeNull();
            expect(q(el, "[data-test=resend-job-unknown]")).toBeNull();
          } finally {
            setLocale(before);
            await page.viewport(1280, 900);
          }
        },
      );
    }

  it("shows a transport failure and its actual attempt count", async () => {
    await showWideTables();
    const { el } = await mountWith({
      listRecentJobs: vi.fn().mockResolvedValue([ended, { ...jobs[0], attempts: 1 }]),
    });

    expect(text(el, "[data-test=job-error-j11]")).toBe(codeMessage(TRANSPORT_FAILURE));
    expect(text(el, "[data-test=job-attempts-j11]")).toBe("5");
    expect(text(el, "[data-test=job-send-attempts-j11]")).toBe(
      "La impresión falló en Bar Bluetooth. Se ha intentado 5 veces.",
    );
    expect(text(el, "[data-test=job-attempts-j1]")).toBe("1");
    expect(text(el, "[data-test=job-send-attempts-j1]")).toBe(
      `La impresión falló en Kitchen. ${t("printers.job_one_try")}`,
    );
  });
  for (const theme of ["light", "dark"] as const) {
    for (const locale of ["en", "es-ES"] as const) {
      it.each([390, 1280])(
        `shows a transport failure in ${locale} ${theme} at %ipx`,
        async (width) => {
          const before = currentLocale();
          await page.viewport(width, 900);
          setLocale(locale);
          try {
            const { el } = await mountWith(
              {
                listRecentJobs: vi.fn().mockResolvedValue([ended]),
              },
              theme,
            );
            await selectTab(el, "queue");
            const table = q(el, "[data-test=jobs-table]")!;
            await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
            if (width === 390) {
              expect(text(el, "[data-test=job-status-j11]")).toBe(jobStatusName("failed"));
              expect(q(el, "[data-test=job-attempts-j11]")).toBeNull();
              expect(text(el, "[data-test=job-send-attempts-j11]")).toContain(
                fill("printers.job_tries", { count: "5" }),
              );
            } else {
              expect(text(el, "[data-test=job-error-j11]")).toBe(codeMessage(TRANSPORT_FAILURE));
              expect(text(el, "[data-test=job-attempts-j11]")).toBe("5");
            }
            await page.screenshot({
              path: `__screenshots__/a984-jobs-${theme}-${locale}-${width}.png`,
            });
          } finally {
            setLocale(before);
            await page.viewport(1280, 900);
          }
        },
      );
    }
  }
});
