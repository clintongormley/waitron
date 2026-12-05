import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReaderStatusView } from "../api/payments-api.js";
import { formatRecentMinute } from "../date-utils.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import type { ReaderStatusKey } from "./reader-status.js";
import { cleanupWidgets, computedColour, mountWidget } from "./test-helpers.js";
import "./reader-details-dialog.js";

type Dialog = HTMLElementTagNameMap["dashboard-reader-details-dialog"];

const FULL: ReaderStatusView = {
  printsOwnSlipAutomatically: false,
  online: false,
  unreachable: true,
  connection: "Wi-Fi",
  firmwareVersion: "3.3.24.0",
  lastSeenAt: "2026-12-04T23:14:00.000Z",
  model: "solo",
  serial: "110012345678",
};

async function mount(props: Partial<Dialog> = {}) {
  setLocale("en-GB");
  const { el } = await mountWidget<Dialog>("dashboard-reader-details-dialog", {
    open: true,
    name: "Counter reader",
    provider: "SumUp",
    statusKey: "unknown",
    status: FULL,
    holder: null,
    ...props,
  });
  await el.updateComplete;
  return el;
}

const inner = (el: Dialog) => el.shadowRoot!.querySelector("wt-dialog")!;
const q = (el: Dialog, test: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`);
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim();
const rows = (el: Dialog) =>
  [...el.shadowRoot!.querySelectorAll("dt")].map((dt) => [text(dt), text(dt.nextElementSibling)]);
function computedLength(root: ShadowRoot, value: string): number {
  const probe = document.createElement("span");
  probe.style.display = "block";
  probe.style.width = value;
  root.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}
const dotOf = (el: Dialog) =>
  q(el, "reader-details-status")!.querySelector("dashboard-status-dot")!;
const spinnerOf = (el: Dialog) => dotOf(el).shadowRoot!.querySelector("wt-spinner");

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe("the card reader Details dialog", () => {
  it("is titled with the reader's name alone", async () => {
    const el = await mount();
    expect(inner(el).heading).toBe("Counter reader");
  });

  const tones: [ReaderStatusKey, string, string][] = [
    ["online", t("payments.reader_status_online"), "success"],
    ["offline", t("payments.reader_status_offline"), "warning"],
    ["unknown", t("payments.reader_status_unknown"), "hollow"],
    ["unpaired", t("payments.reader_unpaired"), "hollow"],
    ["unavailable", t("payments.reader_unavailable"), "hollow"],
    ["timed_out", codeMessage("connection.timed_out"), "hollow"],
    ["loading", t("payments.reader_status_loading"), "busy"],
    ["processing", t("payments.reader_pairing_processing"), "busy"],
  ];
  it.each(tones)("shows %s as its word beside a %s dot", async (statusKey, word, tone) => {
    const el = await mount({ statusKey });
    expect(text(q(el, "reader-details-status"))).toBe(word);
    expect(dotOf(el).getAttribute("tone")).toBe(tone);
    expect(spinnerOf(el)?.localName).toBe(tone === "busy" ? "wt-spinner" : undefined);
  });

  it("paints each dot from its colour token, the hollow one as a muted ring", async () => {
    const el = await mount({ statusKey: "online" });
    const root = el.shadowRoot!;
    expect(getComputedStyle(dotOf(el)).backgroundColor).toBe(
      computedColour(root, "var(--wt-color-success)"),
    );
    el.statusKey = "offline";
    await el.updateComplete;
    expect(getComputedStyle(dotOf(el)).backgroundColor).toBe(
      computedColour(root, "var(--wt-color-warning)"),
    );
    el.statusKey = "unknown";
    await el.updateComplete;
    const ring = getComputedStyle(dotOf(el));
    expect(ring.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(ring.borderTopColor).toBe(computedColour(root, "var(--wt-color-text-muted)"));
    expect(dotOf(el).getAttribute("aria-hidden")).toBe("true");
  });

  it("draws the busy dot as the small spinner's full ring, the size of the word's text", async () => {
    const el = await mount({ statusKey: "loading" });
    const spinner = spinnerOf(el)!;
    const ring = spinner.shadowRoot!.querySelector<HTMLElement>(".ring")!;
    const size = computedLength(el.shadowRoot!, "var(--wt-font-size-sm)");
    expect(spinner.getBoundingClientRect().width).toBe(size);
    expect(ring.getBoundingClientRect().width).toBe(size);
    expect(ring.getBoundingClientRect().height).toBe(size);
  });

  it("keeps one width whichever status, sentence and facts it shows", async () => {
    const el = await mount();
    const width = () => q(el, "reader-details-body")!.getBoundingClientRect().width;
    const unknown = width();
    expect(unknown).toBeGreaterThan(0);
    el.statusKey = "loading";
    el.status = { printsOwnSlipAutomatically: false, online: true };
    await el.updateComplete;
    expect(width()).toBe(unknown);
  });

  it.each(["unknown", "offline"] as const)(
    "says Waitron couldn't reach a reader that is %s through its provider",
    async (statusKey) => {
      const el = await mount({ statusKey });
      expect(text(q(el, "reader-details-reason"))).toBe(
        "Waitron couldn't reach this reader through SumUp.",
      );
    },
  );

  it.each(["connection.failed", "reader.not_found"])(
    "says what failed when the status read failed with %s",
    async (failure) => {
      const el = await mount({ statusKey: "unknown", status: null, failure });
      expect(text(q(el, "reader-details-reason"))).toBe(codeMessage(failure));
    },
  );

  it("says only that the request was unsuccessful for a failed read with no known cause", async () => {
    const el = await mount({ statusKey: "unknown", status: null, failure: "server.internal" });
    expect(text(q(el, "reader-details-reason"))).toBe("Request unsuccessful, please try again.");
  });

  it("says the box didn't answer when the status read timed out", async () => {
    const el = await mount({ statusKey: "timed_out", status: null });
    expect(text(q(el, "reader-details-reason"))).toBe("The box didn't answer.");
  });

  it.each(["online", "unpaired", "unavailable", "loading", "processing"] as const)(
    "gives no reason for a reader that is %s",
    async (statusKey) => {
      const el = await mount({ statusKey });
      expect(q(el, "reader-details-reason")).toBeNull();
    },
  );

  it("lists the facts in order, naming SumUp's solo and showing the time it was last seen", async () => {
    const el = await mount();
    expect(rows(el)).toEqual([
      [t("payments.last_seen"), formatRecentMinute(FULL.lastSeenAt!)],
      [t("payments.reader_holder"), t("equipment.holder_none")],
      [t("payments.connection"), "Wi-Fi"],
      [t("payments.model"), "SumUp Solo"],
      [t("payments.serial"), "110012345678"],
      [t("payments.software"), "3.3.24.0"],
    ]);
    expect(t("payments.software")).toBe("Software");
  });

  it("names a btle connection Bluetooth and shows any other model as reported", async () => {
    const el = await mount({ status: { ...FULL, connection: "btle", model: "Air" } });
    expect(rows(el)).toContainEqual([t("payments.connection"), "Bluetooth"]);
    expect(rows(el)).toContainEqual([t("payments.model"), "Air"]);
  });

  it("leaves out a fact the provider did not send, but always says who carries it", async () => {
    const el = await mount({
      status: { printsOwnSlipAutomatically: false, online: true, serial: "S-9" },
      statusKey: "online",
    });
    expect(rows(el)).toEqual([
      [t("payments.reader_holder"), t("equipment.holder_none")],
      [t("payments.serial"), "S-9"],
    ]);
    const none = await mount({ status: null, statusKey: "timed_out" });
    expect(rows(none)).toEqual([[t("payments.reader_holder"), t("equipment.holder_none")]]);
  });

  it("draws Nobody muted, and a device and person who carry it in the usual colour", async () => {
    const el = await mount();
    const holder = () => q(el, "reader-holder")!;
    const muted = computedColour(el.shadowRoot!, "var(--wt-color-text-muted)");
    expect(getComputedStyle(holder()).color).toBe(muted);
    el.holder = { deviceId: "d2", deviceName: "Mobile 2", personName: "Ana" };
    await el.updateComplete;
    expect(text(holder())).toBe(
      t("equipment.holder_with_person").replace("{device}", "Mobile 2").replace("{person}", "Ana"),
    );
    expect(getComputedStyle(holder()).color).not.toBe(muted);
  });

  it("asks for Check again, and offers it only when no check is running", async () => {
    const el = await mount();
    const heard = vi.fn();
    el.addEventListener("reader-details-check", heard);
    const button = q(el, "reader-details-check")!;
    expect(text(button)).toBe(t("payments.check_again"));
    button.click();
    expect(heard).toHaveBeenCalledTimes(1);
    el.checking = true;
    await el.updateComplete;
    expect(button.hasAttribute("disabled")).toBe(true);
    el.checking = false;
    await el.updateComplete;
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it.each(["unavailable", "unpaired", "online", "unknown"] as const)(
    "shows a running check as Checking beside the spinner for a reader that is %s",
    async (statusKey) => {
      const el = await mount({ statusKey, failure: "connection.failed", checking: true });
      expect(text(q(el, "reader-details-status"))).toBe(t("payments.reader_status_loading"));
      expect(spinnerOf(el)?.localName).toBe("wt-spinner");
      expect(q(el, "reader-details-reason")).toBeNull();
    },
  );

  it("asks to close from Close", async () => {
    const el = await mount();
    const closed = new Promise((resolve) =>
      el.addEventListener("reader-details-close", resolve, { once: true }),
    );
    const close = q(el, "reader-details-close")!;
    expect(close.getAttribute("slot")).toBe("cancel");
    close.click();
    await closed;
  });
});
