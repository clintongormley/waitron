import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, type WtButton, type WtInput, type WtSwitch } from "@waitron/ui";
import type { GoLiveCertificateRow, GoLiveCertificateRowState } from "@waitron/dashboard-kit";
import type { GoLivePage, GoLiveView } from "../api/servers-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import * as support from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

const { goLiveApi, goLiveCertificate, goLiveChecking, goLiveIdle, goLivePage } = support;
const shown = { legalName: "Casa Delgado S.L.", taxId: "B12345674" };
const REASON = "Each venue's invoices must start differently. Cannot be changed once live.";
const B2 = { ...goLivePage, letters: "B2" };
const failed: GoLiveView = {
  ...{ status: "failed", shutdown: { phase: "idle" }, pressed: shown },
  error: { code: "go_live.refused", params: { reason: "fiscal_test", status: "unknown" } },
};

beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

/** What the box answers from now on: the page, a press, and where the run is. */
async function open(page: GoLivePage = goLivePage) {
  const box = {
    page,
    press: vi.fn<(body: object) => Promise<GoLiveView>>(async () => goLiveChecking),
    run: goLiveIdle,
  };
  const api = goLiveApi({
    getGoLivePage: async () => box.page,
    goLive: (body: object) => box.press(body),
    getGoLive: async () => box.run,
  });
  const { el } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    ...{ api, certificate: goLiveCertificate() },
  });
  const root = el.shadowRoot!;
  const find = <T>(selector: string) => root.querySelector<T & HTMLElement>(selector)!;
  await vi.waitFor(() => expect(find("vf-go-live-certificate-row")).not.toBeNull());
  const m = {
    ...{ el, root, box, find },
    shared: () => find<WtSwitch>("[name=sharedTaxId]"),
    letters: () => find<WtInput>("[name=invoiceNumberPrefix]"),
    tick: () => find<HTMLInputElement>("input[name=understand]"),
    button: () => find<WtButton>("[data-test=go-live]"),
    foot: () => find<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions").error,
    row: () =>
      find<GoLiveCertificateRow & { view: GoLiveCertificateRowState }>(
        "vf-go-live-certificate-row",
      ),
    held: () => [m.shared().checked, m.letters()?.value],
    async toggle() {
      await userEvent.click(m.shared().shadowRoot!.querySelector("input")!);
      await el.updateComplete;
    },
    async type(text: string) {
      await userEvent.fill(m.letters().shadowRoot!.querySelector("input")!, text);
      await el.updateComplete;
    },
    async send() {
      if (!m.tick().checked) await userEvent.click(m.tick());
      await userEvent.click(m.button());
    },
  };
  return m;
}

it("the switch is off and shows nothing more, and a press sends no letters", async () => {
  const m = await open();
  expect(m.shared().label).toBe("Another venue uses this same tax ID");
  expect([...m.held(), m.shared().description]).toEqual([false, undefined, ""]);
  expect(m.root.textContent).not.toContain(REASON);
  await m.send();
  await vi.waitFor(() => expect(m.box.press.mock.calls).toEqual([[{ shown }]]));
});

it("turned on, it says why and asks for the letters, which go with the press", async () => {
  const m = await open();
  await m.toggle();
  expect(m.shared().description).toBe(REASON);
  expect(m.find(".letters-why").textContent).toBe(REASON);
  expect(m.letters().label).toBe("Invoice numbers start with");
  expect([m.letters().required, m.letters().error]).toEqual([true, ""]);
  await m.type(" bar 2 ");
  await userEvent.tab();
  await vi.waitFor(() => expect(m.letters().value).toBe("BAR2"));
  await m.type("c 3");
  await m.send();
  await vi.waitFor(() => expect(m.box.press.mock.calls).toEqual([[{ shown, letters: "C3" }]]));
});

it("Preparation's prefix is filled in, and turned off none is sent", async () => {
  const m = await open(B2);
  expect(m.held()).toEqual([true, "B2"]);
  m.box.press.mockRejectedValue({ code: "cloud.unavailable", status: 409 });
  await m.send();
  await vi.waitFor(() => expect(m.foot()).toContain("Going live cannot start."));
  expect(m.held()).toEqual([true, "B2"]);
  await m.toggle();
  await m.send();
  await vi.waitFor(() =>
    expect(m.box.press.mock.calls).toEqual([[{ shown, letters: "B2" }], [{ shown }]]),
  );
  await vi.waitFor(() => expect(m.button().loading).toBe(false));
  await m.toggle();
  expect(m.held()).toEqual([true, "B2"]);
});

it("without a usable certificate the switch is not shown", async () => {
  const m = await open({ ...support.noCertificate, letters: "B2" });
  expect([m.shared(), m.letters(), m.button()]).toEqual([null, null, null]);
});

it.each([
  ["", "", EMPTY_REQUIRED],
  ["bar-2", "BAR-2", "“-” is not a letter from A to Z or a digit."],
  ["barcentro", "BARCENTRO", "This is longer than 6 characters."],
])("a wrong field does not go live: %j", async (typed, tidied, words) => {
  const m = await open();
  await m.toggle();
  await m.type(typed);
  await userEvent.click(m.tick());
  expect(m.letters().error).toBe("");
  await userEvent.click(m.button());
  await vi.waitFor(() => expect(m.root.activeElement).toBe(m.letters()));
  expect([m.letters().value, m.letters().error, m.foot()]).toEqual([
    ...[tidied, words, "1 field is not valid."],
  ]);
  expect(m.button().disabled).toBe(true);
  expect(m.box.press).not.toHaveBeenCalled();
  await m.type("bar2");
  expect([m.letters().error, m.foot(), m.button().disabled]).toEqual(["", "", false]);
  await m.type("");
  await m.toggle();
  expect([m.foot(), m.button().disabled]).toEqual(["", false]);
});

it("a wrong field and an empty tick say 2 fields are not valid", async () => {
  const m = await open();
  await m.toggle();
  await userEvent.click(m.button());
  await vi.waitFor(() => expect(m.foot()).toBe("2 fields are not valid."));
  await m.type("B2");
  expect([m.foot(), m.button().disabled]).toEqual(["", true]); // The tick alone has no line.
});

it("Change and Replace certificate keep the switch and field", async () => {
  const m = await open(B2);
  await m.type("C3");
  m.box.page = { ...B2, taxId: "89890001K" };
  for (const installed of [false, true]) {
    await m.row().view.readAgain(installed);
    expect(m.find(".value").textContent).toContain("89890001K");
    expect(m.held()).toEqual([true, "C3"]);
  }
  await m.toggle();
  await m.row().view.readAgain(true);
  expect(m.held()).toEqual([false, undefined]);
});

it("a press shows the letters it sends, and they cannot be changed while it is on its way", async () => {
  const m = await open(B2);
  let refuse!: (error: object) => void;
  m.box.press.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
  await userEvent.click(m.tick());
  await m.type("c 3");
  m.button().click(); // Unlike a person's, it leaves the focus in the field.
  await vi.waitFor(() => expect(m.box.press).toHaveBeenCalledWith({ shown, letters: "C3" }));
  await m.el.updateComplete;
  expect(m.held()).toEqual([true, "C3"]);
  expect([m.shared().disabled, m.letters().disabled]).toEqual([true, true]);
  refuse({ code: "cloud.unavailable", status: 409 });
  await vi.waitFor(() => expect(m.shared().disabled).toBe(false));
  expect(m.letters().disabled).toBe(false);
});

it.each<[string, GoLivePage, GoLiveView, unknown[]]>([
  ["what was pressed", { ...B2, letters: "C3" }, failed, [true, "C3"]],
  ["what another page pressed since", { ...B2, letters: "D4" }, failed, [true, "D4"]],
  ["that no letters were pressed", goLivePage, failed, [false, undefined]],
  ["what this page pressed, once a restarted box has forgotten it", B2, goLiveIdle, [true, "C3"]],
])("after a failed Go live the switch and field show %s", async (_name, page, run, held) => {
  const m = await open(B2);
  await m.type("C3");
  await m.send();
  await vi.waitFor(() => expect(m.find("dashboard-go-live-progress")).not.toBeNull());
  Object.assign(m.box, { page, run });
  const detail = { failed: failed.error, stopped: false, pressed: shown };
  m.find("dashboard-go-live-progress").dispatchEvent(new CustomEvent("go-live-ended", { detail }));
  await vi.waitFor(() => expect(m.find("[data-test=back]")).not.toBeNull());
  await userEvent.click(m.find("wt-form-actions > [variant=primary]"));
  await vi.waitFor(() => expect(m.shared()).not.toBeNull());
  expect(m.held()).toEqual(held);
  // A second reading of the page leaves what is typed next.
  if (m.letters()) {
    await m.type("E5");
    await m.row().view.readAgain(false);
    expect(m.held()).toEqual([true, "E5"]);
  }
});
