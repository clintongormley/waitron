import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WtButton } from "@waitron/ui";
import type {
  DashboardRequest,
  GoLiveCertificateRow,
  TaxDetailsSave,
  TaxWindow,
} from "@waitron/dashboard-kit";
import { createFreshSignInGate, wasSignInCancelled } from "../api/fresh-sign-in.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveCertificate,
  goLiveChecking,
  goLiveIdle,
  goLivePage,
  noCertificate,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

const GENERAL = "Request unsuccessful, please try again.";
const FAILED = { code: "server.internal" };
const saved = { legalName: goLivePage.legalName, taxId: goLivePage.taxId };
const refused = (reason: string) => ({ code: "go_live.refused", params: { reason } });
const { certificate } = goLivePage;
const holding = (over: object) => ({
  ...goLivePage,
  certificate: { ...certificate, installed: { ...certificate.installed, ...over } },
});
const accepted = holding({ checkedAt: "2026-12-29T09:00:00.000Z" });
const expired = holding({
  stage: "expired",
  validUntil: "2027-01-03T09:00:00.000Z",
  daysLeft: -8,
});

beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

type Read = () => Promise<unknown>;
const fail: Read = async () => Promise.reject(FAILED);
type Save = TaxWindow["save"];

/** The page on its first answer; `then` is what each later reading gets. */
async function opened(
  first: object = goLivePage,
  then: Read[] = [],
  {
    save = async () => {},
    runs = [],
    request = () => new Promise<never>(() => {}),
    openWindow = async () => {},
    goLive = async () => goLiveChecking,
  }: {
    save?: Save;
    runs?: object[];
    request?: (path: string) => Promise<unknown>;
    openWindow?: () => Promise<void>;
    goLive?: Read;
  } = {},
) {
  const answers = [async () => first, ...then];
  const read = vi.fn(() => answers.shift()!());
  const persist = vi.fn(save);
  const { el } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    api: goLiveApi({
      getGoLivePage: read,
      goLive,
      getGoLive: async () => (read.mock.calls.length && runs.shift()) || goLiveIdle,
    }),
    certificate: goLiveCertificate({
      request: request as DashboardRequest,
      taxWindow: async () => {
        await openWindow();
        return {
          saved: { ...saved },
          mode: "preparation",
          labels: { name: "Legal name", live: "", note: "", continue: "Continue" },
          wasSignInCancelled,
          save: persist,
        };
      },
    }),
  });
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    el.shadowRoot!.querySelector<T>(selector)!;
  const m = { el, read, persist, find };
  await vi.waitFor(() => expect(row(m)).not.toBeNull());
  return m;
}
type Mounted = Awaited<ReturnType<typeof opened>>;
const row = ({ find }: Pick<Mounted, "find">) =>
  find<GoLiveCertificateRow>("vf-go-live-certificate-row");
const inRow = <T extends HTMLElement = WtButton>(m: Mounted, selector: string) =>
  row(m)?.shadowRoot!.querySelector<T>(selector) ?? null;
const change = ({ find }: Mounted) => find<WtButton>("[data-test=change-tax-details]");
const main = ({ find }: Mounted) => find<WtButton>("[data-test=certificate-needed]");
const replace = (m: Mounted) => inRow(m, "[data-test=certificate-replace]");
const button = ({ find }: Mounted) => find<WtButton>("[data-test=go-live]");
const tick = ({ find }: Mounted) => find<HTMLInputElement>("input[name=understand]");
const heading = ({ find }: Mounted) => find("h1");
const taxWindow = (m: Mounted) =>
  inRow<HTMLElementTagNameMap["dashboard-aeat-certificate-dialog"]>(
    m,
    "dashboard-aeat-certificate-dialog",
  );
const inWindow = <T extends HTMLElement = WtButton>(m: Mounted, selector: string) =>
  taxWindow(m)!.shadowRoot!.querySelector<T>(selector)!;
const strip = (m: Mounted) =>
  inRow<HTMLElement>(m, "[role=status]")?.textContent!.trim() || undefined;
const said = ({ find }: Mounted) =>
  find<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")?.error;
/** The element with the focus, looked for inside the certificate's row too. */
const focused = ({ el }: Mounted) => {
  const at = el.shadowRoot!.activeElement;
  return at?.localName === "vf-go-live-certificate-row" ? at.shadowRoot!.activeElement : at;
};

async function open(m: Mounted, opener: (m: Mounted) => WtButton | null) {
  const pressed = opener(m)!;
  pressed.focus();
  pressed.click();
  await vi.waitFor(() => expect(taxWindow(m)).not.toBeNull());
  await taxWindow(m)!.updateComplete;
}
const type = (m: Mounted, name: string, value: string) =>
  inWindow(m, `[name=${name}]`).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
async function pressSave(m: Mounted) {
  await taxWindow(m)!.updateComplete;
  inWindow(m, "[data-test=certificate-save]").click();
}
async function rename(m: Mounted, name = "Nueva S.L.") {
  await open(m, change);
  type(m, "legalName", name);
  await pressSave(m);
}
/** What a Save that put in a certificate leaves: its event, and the closed window. */
function installs(m: Mounted, event = "venue-identity-changed", replaced = true) {
  const window = taxWindow(m)!;
  const send = (name: string, detail?: object) =>
    window.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  send(event, { replaced });
  send("wt-close");
}

it("shows a saved name in the card, with no red line and an empty tick, and reads once", async () => {
  const m = await opened(goLivePage, [async () => ({ ...goLivePage, legalName: "Nueva S.L." })]);
  tick(m).click();
  await rename(m);
  await vi.waitFor(() => expect(m.find(".business").textContent).toBe("Nueva S.L."));
  await vi.waitFor(() => expect(button(m).loading).toBe(false));
  expect(taxWindow(m)).toBeNull();
  expect(m.persist.mock.calls.map(([body]) => body)).toEqual([
    { legalName: "Nueva S.L.", taxId: "B12345674", expected: saved },
  ] satisfies TaxDetailsSave[]);
  expect(said(m)).toBe("");
  expect(m.find(".form-message")).toBeNull();
  expect(tick(m).checked).toBe(false);
  expect(strip(m)).toBeUndefined();
  expect(m.read.mock.calls).toEqual([[false], [false, true]]);
  await vi.waitFor(() => expect(focused(m)).toBe(change(m)));
});

it.each([
  ["venue-identity-changed", true],
  ["venue-identity-changed", false],
  ["aeat-certificate-changed", false],
])(
  "puts the failed read in the form's place after the window (%s, %s), and Try again opens afresh",
  async (event, replaced) => {
    const m = await opened(goLivePage, [fail, async () => accepted]);
    await open(m, change);
    installs(m, event, replaced);
    const again = () => m.find<WtButton>("[data-first-read-failed] wt-button");
    await vi.waitFor(() => expect(again()).not.toBeNull());
    expect(m.el.shadowRoot!.textContent).toContain(GENERAL);
    expect([m.find(".settings-card"), row(m), button(m)]).toEqual([null, null, null]);
    await vi.waitFor(() => expect(focused(m)).toBe(heading(m)));
    again().click();
    await vi.waitFor(() => expect(button(m)).not.toBeNull());
    expect(strip(m)).toBeUndefined();
    expect(m.read.mock.calls).toEqual([[false], [false, true], [false]]);
  },
);

it.each<[string, object, (m: Mounted) => WtButton | null, object, (m: Mounted) => unknown]>([
  ["Change", goLivePage, change, accepted, change],
  ["Change, though the certificate stopped working", goLivePage, change, expired, change],
  ["Replace certificate in the row", goLivePage, replace, accepted, replace],
  ["Install certificate, now gone: Replace certificate", noCertificate, main, accepted, replace],
  ["the main button that is still needed", expired, main, expired, main],
  [
    "Replace certificate, now gone with nothing in its place",
    goLivePage,
    replace,
    expired,
    heading,
  ],
  [
    "Replace certificate, with a refusal in the form's place",
    goLivePage,
    replace,
    { refusal: refused("another_box") },
    heading,
  ],
])("gives the focus back after the window: %s", async (_name, first, opener, then, place) => {
  const m = await opened(first, [async () => then]);
  await open(m, opener);
  installs(m);
  await vi.waitFor(() => expect(m.read).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(place(m)).not.toBeNull());
  await vi.waitFor(() => expect(focused(m)).toBe(place(m)));
});

it("keeps the window and what was typed after Back during a Save, and reads only at the close", async () => {
  const pending = { signal: undefined as AbortSignal | undefined };
  const m = await opened(goLivePage, [async () => ({ refusal: refused("another_box") })], {
    save: (_body, signal) => {
      pending.signal = signal;
      return new Promise((_done, no) => signal.addEventListener("abort", () => no(signal.reason)));
    },
    request: async (path) => {
      expect(path).toContain("/read");
      return {
        outcome: "read",
        holder: { kind: "company", ...saved },
        validUntil: "2028-03-14T09:00:00.000Z",
        installed: true,
        nameDiffers: false,
      };
    },
  });
  await open(m, replace);
  const file = new File([new Uint8Array([48, 130])], "casa.p12");
  inWindow(m, "wt-file-input").dispatchEvent(
    new CustomEvent("wt-change", { detail: { files: [file] }, bubbles: true, composed: true }),
  );
  type(m, "certificate-passphrase", "secret");
  await pressSave(m);
  await vi.waitFor(() => expect(inWindow(m, "[name=legalName]")).not.toBeNull());
  type(m, "legalName", "Nueva S.L.");
  await pressSave(m);
  await vi.waitFor(() => expect(pending.signal).toBeDefined());
  inWindow(m, "[slot=cancel]").click();
  await vi.waitFor(() => expect(inWindow(m, "wt-file-input")).not.toBeNull());
  expect(pending.signal!.aborted).toBe(true);
  const kept = inWindow<HTMLElementTagNameMap["wt-file-input"]>(m, "wt-file-input");
  expect(kept.files).toEqual([file]);
  const password = inWindow<HTMLElementTagNameMap["wt-input"]>(m, "[name=certificate-passphrase]");
  expect(password.value).toBe("secret");
  expect(m.read).toHaveBeenCalledTimes(1);
  expect(button(m)).not.toBeNull();
  taxWindow(m)!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(said(m)).toContain("This restaurant has another box."));
  expect(row(m)).toBeNull();
  expect(m.read).toHaveBeenCalledTimes(2);
});

it("keeps the page and the window while the person confirms who they are, and the Save goes on", async () => {
  let confirm!: (yes: boolean) => void;
  const prompt = vi.fn(() => new Promise<boolean>((done) => (confirm = done)));
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  const sent = vi.fn();
  const request = gate.wrap((async (_path: string, _method: string, body: unknown) => {
    sent(body);
    if (sent.mock.calls.length === 1) throw { code: "management_session.proof_required" };
  }) as DashboardRequest);
  const m = await opened(goLivePage, [async () => ({ ...goLivePage, legalName: "Nueva S.L." })], {
    save: (body, signal) => request("/tax-details", "PUT", body, { signal }),
  });
  const kept = row(m);
  await rename(m);
  const window = taxWindow(m);
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
  expect([row(m), taxWindow(m)]).toEqual([kept, window]);
  expect(inWindow(m, "[name=legalName]")).toHaveProperty("value", "Nueva S.L.");
  expect(m.read).toHaveBeenCalledTimes(1);
  confirm(true);
  await vi.waitFor(() => expect(m.find(".business").textContent).toBe("Nueva S.L."));
  expect(sent).toHaveBeenCalledTimes(2);
  expect(sent.mock.calls[1]).toEqual(sent.mock.calls[0]);
  expect(taxWindow(m)).toBeNull();
});

it.each<[string, Read, object[], string, string | undefined]>([
  ["a run already going", async () => goLivePage, [goLiveChecking], "Going live", undefined],
  ["a run that began meanwhile", async () => ({ running: true }), [], "Going live", undefined],
  [
    "a cause that stops it",
    async () => ({ refusal: refused("another_box") }),
    [],
    "Go live",
    "This restaurant has another box.",
  ],
  [
    "a right that is gone",
    async () => Promise.reject({ code: "authorization.not_permitted" }),
    [],
    "Go live",
    "Only an administrator can go live.",
  ],
])("shows what the reading after the window finds: %s", async (_name, then, runs, title, why) => {
  const m = await opened(goLivePage, [then], { runs });
  await open(m, change);
  installs(m);
  await vi.waitFor(() => expect(button(m)).toBeNull());
  await vi.waitFor(() => expect(heading(m).textContent).toBe(title));
  if (why) expect(said(m)).toContain(why);
  else expect(m.find("dashboard-go-live-progress")).not.toBeNull();
  await vi.waitFor(() => expect(focused(m)).toBe(heading(m)));
});

it("sends nothing for Go live until the reading after the window has answered", async () => {
  let answer!: (page: object) => void;
  const goLive = vi.fn(async () => goLiveChecking);
  const m = await opened(goLivePage, [() => new Promise((done) => (answer = done))], { goLive });
  tick(m).click();
  await open(m, change);
  installs(m);
  await vi.waitFor(() => expect(answer).toBeDefined());
  await m.el.updateComplete;
  expect([button(m).loading, tick(m).disabled, tick(m).checked]).toEqual([true, true, false]);
  tick(m).click();
  button(m).click();
  answer(accepted);
  await vi.waitFor(() => expect(button(m).loading).toBe(false));
  expect(strip(m)).toBe("Installed. AEAT accepted this certificate.");
  expect(goLive).not.toHaveBeenCalled();
  tick(m).click();
  button(m).click();
  await vi.waitFor(() => expect(goLive).toHaveBeenCalledTimes(1));
});

it.each([
  ["Change", change],
  ["Replace certificate", replace],
])("takes away why the window did not open once %s opens it", async (_name, opener) => {
  const tries = [fail, async () => {}] as (() => Promise<void>)[];
  const m = await opened(goLivePage, [], { openWindow: () => tries.shift()!() });
  opener(m)!.click();
  await vi.waitFor(() => expect(said(m)).toBe(GENERAL));
  await open(m, opener);
  expect(said(m)).toBe("");
});

it("frees Go live once the tax agency accepts the certificate it refused, and reads once", async () => {
  const refusedOnce = holding({ notAcceptedAt: "2026-12-28T09:00:00.000Z" });
  const m = await opened(refusedOnce, [async () => goLivePage], {
    request: async () => ({ reason: "valid" }),
  });
  expect([main(m).textContent!.trim(), button(m)]).toEqual(["Replace certificate", null]);
  inRow(m, "[data-test=certificate-validate]")!.click();
  const check = () =>
    inRow<HTMLElementTagNameMap["dashboard-aeat-certificate-validate"]>(
      m,
      "dashboard-aeat-certificate-validate",
    );
  const inCheck = (name: string) =>
    check()?.shadowRoot!.querySelector<WtButton>(`[data-test=${name}]`);
  await vi.waitFor(() => expect(inCheck("validate")).toBeTruthy());
  inCheck("validate")!.click();
  await vi.waitFor(() => expect(check()!.shadowRoot!.querySelector(".word")).not.toBeNull());
  expect(m.read).toHaveBeenCalledTimes(1);
  inCheck("validate-close")!.click();
  await vi.waitFor(() => expect(button(m)).not.toBeNull());
  expect(main(m)).toBeNull();
  await vi.waitFor(() => expect(focused(m)).toBe(replace(m)));
  // The box counts the wait for an invoice code from an opening, which this reading is not.
  expect(m.read.mock.calls).toEqual([[false], [false, true]]);
});

it("keeps the press's own refusal while the window is open", async () => {
  const goLive = async () => Promise.reject({ ...refused("another_box"), status: 409 });
  const m = await opened(goLivePage, [], { goLive });
  tick(m).click();
  button(m).click();
  await vi.waitFor(() => expect(m.find(".form-message")).not.toBeNull());
  await open(m, change);
  expect(m.find(".form-message").textContent).toContain("This restaurant has another box.");
});
