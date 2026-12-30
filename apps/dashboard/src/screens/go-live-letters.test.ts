import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, type WtButton, type WtInput, type WtSwitch } from "@waitron/ui";
import type { GoLiveCertificateRowState } from "@waitron/dashboard-kit";
import type { GoLivePage, GoLiveView } from "../api/servers-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectHintUnderLabel, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import * as support from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

const { goLiveApi, goLiveCertificate, goLiveChecking, goLiveIdle, goLivePage } = support;
const shown = { legalName: "Casa Delgado S.L.", taxId: "B12345674" };
const WHY = "Each venue's invoices must start differently. Cannot be changed once live.";
const B2 = { ...goLivePage, letters: "B2" };
const failed: GoLiveView = {
  ...{ status: "failed", shutdown: { phase: "idle" }, pressed: shown },
  error: { code: "go_live.refused", params: { reason: "fiscal_test", status: "unknown" } },
};

beforeEach(() => setLocale("en-GB"));
afterEach(cleanupWidgets);

/** What the box answers from now on: the page, a press, and where the run is. */
async function open(
  page: GoLivePage = goLivePage,
  matches:
    { name: string | null; letters: string }[] | Promise<{ name: string; letters: string }[]> = [],
) {
  const box = {
    page,
    press: vi.fn<(body: object) => Promise<GoLiveView>>(async () => goLiveChecking),
    run: goLiveIdle,
  };
  const api = goLiveApi({
    getGoLiveMatches: async () => [...(await matches)],
    getGoLivePage: async () => box.page,
    goLive: (body: object) => box.press(body),
    getGoLive: async () => box.run,
  });
  const props = { api, certificate: goLiveCertificate() };
  const { el } = await mountWidget<GoLiveScreen>("dashboard-go-live", props);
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
    row: () => find<{ view: GoLiveCertificateRowState }>("vf-go-live-certificate-row"),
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

it("the switch is off and shows nothing more, and a press says there are no letters", async () => {
  const m = await open();
  expect([...m.held(), m.shared().description]).toEqual([false, undefined, ""]);
  await m.send();
  await vi.waitFor(() => expect(m.box.press.mock.calls).toEqual([[{ shown, letters: "" }]]));
});

it("turned on, it says why and asks for the letters, which go with the press", async () => {
  const m = await open();
  await m.toggle();
  expect(m.root.activeElement).toBe(m.shared());
  expectHintUnderLabel(m.root, WHY);
  await m.type(" bar 2 ");
  await userEvent.tab();
  await vi.waitFor(() => expect(m.letters().value).toBe("BAR2"));
  await m.type("c 3");
  await m.send();
  await vi.waitFor(() => expect(m.box.press.mock.calls).toEqual([[{ shown, letters: "C3" }]]));
});

it("Preparation's prefix is filled in, and turned off the press says there are none", async () => {
  const m = await open(B2);
  expect(m.held()).toEqual([true, "B2"]);
  m.box.press.mockRejectedValue({ code: "cloud.unavailable", status: 409 });
  await m.send();
  await vi.waitFor(() => expect(m.foot()).toContain("Going live cannot start."));
  await m.toggle();
  await m.send();
  await vi.waitFor(() =>
    expect(m.box.press.mock.calls).toEqual([[{ shown, letters: "B2" }], [{ shown, letters: "" }]]),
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
])("a wrong field does not go live: %j", async (typed, tidied, words) => {
  const m = await open();
  await m.toggle();
  await m.type(typed);
  await userEvent.click(m.tick());
  expect(m.letters().error).toBe("");
  await userEvent.click(m.button());
  await vi.waitFor(() => expect(m.root.activeElement).toBe(m.letters()));
  const { value, error } = m.letters();
  expect([value, error, m.foot()]).toEqual([tidied, words, "1 field is not valid."]);
  expect([m.button().disabled, m.box.press.mock.calls]).toEqual([true, []]);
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
  const disabled = () => [m.shared().disabled, m.letters().disabled];
  await vi.waitFor(() => expect(disabled()).toEqual([true, true]));
  expect(m.held()).toEqual([true, "C3"]);
  refuse({ code: "cloud.unavailable", status: 409 });
  await vi.waitFor(() => expect(disabled()).toEqual([false, false]));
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

it("suggests the switch and checks taken letters locally once, then lets the box check again", async () => {
  const m = await open(goLivePage, [{ name: "Bar A", letters: "B2" }]);
  await vi.waitFor(() => expect(m.shared().checked).toBe(true));
  await m.type("b2");
  expect(m.letters().error).toBe("");
  await m.send();
  await vi.waitFor(() => expect(m.letters().error).toBe("Bar A already uses B2."));
  expect(m.root.activeElement).toBe(m.letters());
  expect(m.box.press).not.toHaveBeenCalled();
  expect(m.button().disabled).toBe(false);
  await m.send();
  await vi.waitFor(() => expect(m.box.press).toHaveBeenCalledWith({ shown, letters: "B2" }));
});

it("puts a new refusal from the box under the switch and clears it on editing", async () => {
  const m = await open();
  await m.send();
  await vi.waitFor(() => expect(m.find("dashboard-go-live-progress")).not.toBeNull());
  m.box.run = {
    ...failed,
    error: {
      code: "go_live.refused",
      params: { reason: "letters_taken", displayName: null, letters: "" },
    },
  };
  await vi.waitFor(() => expect(m.shared()?.invalid).toBe(true), { timeout: 4000 });
  const line = "Another venue in your Waitron Cloud account uses this same tax ID.";
  expect(m.shared().description).toBe(line);
  const paragraph = m.find(".error");
  expect(paragraph.textContent).toBe(line);
  const style = getComputedStyle(paragraph);
  expect([style.marginBlockStart, style.marginBlockEnd]).toEqual(["4px", "16px"]);
  expect(m.root.activeElement).toBe(m.shared());
  expect([m.tick().checked, m.foot(), m.button().disabled]).toEqual([
    true,
    "1 field is not valid.",
    false,
  ]);
  await m.toggle();
  await m.toggle();
  expect([m.shared().invalid, m.shared().description, m.foot()]).toEqual([false, "", ""]);
  await m.send();
  expect(m.box.press).toHaveBeenCalledOnce();
  expect(m.shared().description).toBe(line);
});

const duplicate: GoLiveView = {
  ...failed,
  error: {
    code: "go_live.refused",
    params: { reason: "letters_taken", displayName: "Bar A", letters: "B2" },
  },
};

it.each([
  ["B2", true],
  ["B2", false],
  ["C3", false],
] as const)(
  "keeps the tick only for the same refused letters (sent %s, lost answer: %s)",
  async (sent, lost) => {
    const m = await open(B2);
    if (sent !== "B2") await m.type(sent);
    m.box.run = duplicate;
    if (lost) m.box.press.mockRejectedValueOnce(new TypeError("offline"));
    await m.send();
    await vi.waitFor(() => expect(m.letters()?.error).toBe("Bar A already uses B2."), {
      timeout: 4000,
    });
    const same = sent === "B2";
    expect(m.foot()).toBe(same ? "1 field is not valid." : "2 fields are not valid.");
    expect(m.root.activeElement).toBe(m.letters());
    expect([m.tick().checked, m.button().disabled]).toEqual([same, !same]);
  },
);

it("remembers a duplicate through a fresh time confirmation", async () => {
  const m = await open(B2);
  m.box.run = duplicate;
  m.box.page = {
    refusal: { code: "go_live.refused", params: { reason: "time_not_synchronised" } },
  };
  Object.assign(m.el.api, {
    goLiveClockChallenge: async () => ({ boxAt: Date.now(), challengeId: "fresh" }),
    confirmGoLiveClock: async () => ({ result: "confirmed" }),
  });
  await m.send();
  const confirm = () => m.find<WtButton>("wt-form-actions > [variant=primary]");
  await vi.waitFor(() => expect(confirm()?.textContent?.trim()).toBe("Check the time"), {
    timeout: 4000,
  });
  await userEvent.click(confirm());
  await vi.waitFor(() => expect(confirm()?.textContent?.trim()).toBe("Confirm the time"));
  m.box.page = B2;
  await userEvent.click(confirm());
  await vi.waitFor(() => expect(m.letters()?.value).toBe("B2"));
  await m.send();
  expect(m.box.press).toHaveBeenCalledOnce();
  expect(m.letters().error).toBe("Bar A already uses B2.");
});

it("keeps the submitted switch when the lookup answers during sign-in", async () => {
  const lookup = deferred<{ name: string; letters: string }[]>();
  const press = deferred<GoLiveView>();
  const m = await open(goLivePage, lookup.promise);
  m.box.press.mockReturnValueOnce(press.promise);
  await m.send();
  await vi.waitFor(() => expect(m.box.press).toHaveBeenCalledWith({ shown, letters: "" }));
  lookup.resolve([{ name: "Bar A", letters: "B2" }]);
  await userEvent.tab();
  expect(m.held()).toEqual([false, undefined]);
  press.resolve(goLiveChecking);
});

it("a changed tax ID drops the refusal and checks the new account matches", async () => {
  const matches = [{ name: "Bar A", letters: "B2" }];
  const m = await open(B2, matches);
  await m.send();
  await vi.waitFor(() => expect(m.letters().error).toBe("Bar A already uses B2."));
  matches.splice(0, 1, { name: "Bar B", letters: "B2" });
  m.box.page = { ...B2, taxId: "89890001K" };
  await m.row().view.readAgain(false);
  expect(m.letters().error).toBe("");
  await m.send();
  await vi.waitFor(() => expect(m.letters().error).toBe("Bar B already uses B2."));
});
