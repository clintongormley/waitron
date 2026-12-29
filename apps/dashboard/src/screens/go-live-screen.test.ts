import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, type WtButton } from "@waitron/ui";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import { DashboardApi } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import { goLivePage, noCertificate } from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

type Input = HTMLElementTagNameMap["wt-input"];
type FileInput = HTMLElementTagNameMap["wt-file-input"];
const shown = { legalName: "Casa Delgado S.L.", taxId: "B12345674" };
const started = { status: "running" };
const GENERAL = "Request unsuccessful, please try again.";

beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

async function mount(
  page: unknown = goLivePage,
  goLive: (body: unknown) => Promise<unknown> = async () => started,
) {
  const read = vi.fn(
    typeof page === "function" ? (page as () => Promise<unknown>) : async () => page,
  );
  const press = vi.fn(goLive);
  const { el } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    api: { getGoLivePage: read, goLive: press } as unknown as DashboardApi,
  });
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    el.shadowRoot!.querySelector<T>(selector)!;
  return { el, read, press, find };
}
type Mounted = Awaited<ReturnType<typeof mount>>;
async function opened(...args: Parameters<typeof mount>) {
  const mounted = await mount(...args);
  await vi.waitFor(() => expect(button(mounted)).not.toBeNull());
  return mounted;
}
const button = ({ find }: Mounted) => find<WtButton>("[data-test=go-live]");
const tick = ({ find }: Mounted) => find<HTMLInputElement>("input[name=understand]");
const redLine = ({ find }: Mounted) =>
  (find("wt-form-actions") as HTMLElementTagNameMap["wt-form-actions"]).error;
const part = ({ find }: Mounted) => find("vf-go-live-certificate").shadowRoot!;
const file = (m: Mounted) => part(m).querySelector<FileInput>("wt-file-input")!;
const password = (m: Mounted) => part(m).querySelector<Input>("wt-input")!;
const native = (field: HTMLElement) => field.shadowRoot!.querySelector("input")!;
const lines = ({ find }: Mounted) =>
  [...find("ul.changes").children].map((line) => line.textContent!.trim());
async function fill(m: Mounted) {
  await vi.waitFor(() => expect(native(password(m))).not.toBeNull());
  await userEvent.upload(native(file(m)), new File(["xxx"], "live.p12"));
  await userEvent.fill(native(password(m)), "secret");
  await userEvent.click(tick(m));
}

describe("the form", () => {
  it("says who the sales go under and what changes", async () => {
    const m = await opened();
    expect(m.find("h1").textContent).toBe("Go live");
    expect(m.find(".business").textContent!.replace(/\s+/g, " ").trim()).toBe(
      "Casa Delgado S.L. Tax ID B12345674",
    );
    expect(m.el.shadowRoot!.textContent).toContain(
      "Once you go live, every sale is real and is sent to the tax agency under this name:",
    );
    expect(m.find("a").getAttribute("href")).toBe("/venue-settings/view/business");
    expect(m.find("a").textContent).toBe("Change in Venue settings");
    expect(lines(m)).toEqual([
      "All sales, bookings, hours worked and purchases from the preparation installation are deleted, including future bookings.",
      "Your products, tables, tills and staff stay. PINs and passwords do not change.",
    ]);
  });

  it("speaks of card readers only where Preparation has Stripe", async () => {
    const m = await opened({ ...goLivePage, stripe: true });
    expect(lines(m)[2]).toBe("Your card readers stop working until you connect Stripe again.");
    expect(lines(m)).toHaveLength(3);
  });

  it("asks for no certificate where the tax agency takes none", async () => {
    const m = await opened({ ...goLivePage, certificate: null });
    expect(m.find("vf-go-live-certificate")).toBeNull();
    expect(m.find("a").textContent).toBe("Change in Venue settings");
    await userEvent.click(tick(m));
    await userEvent.click(button(m));
    expect(m.press.mock.calls).toEqual([[{ shown }]]);
  });
});

describe("the press", () => {
  it("sends once, also when pressed twice, and never the certificate the box holds", async () => {
    const m = await opened();
    await userEvent.click(tick(m));
    button(m).click();
    button(m).click();
    await vi.waitFor(() => expect(m.press).toHaveBeenCalled());
    await m.el.updateComplete;
    button(m).click();
    await m.el.updateComplete;
    expect(m.press.mock.calls).toEqual([[{ shown }]]);
  });

  it("sends the file and its password where the box holds no certificate", async () => {
    const m = await opened(noCertificate);
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalled());
    expect(m.press.mock.calls).toEqual([
      [{ shown, aeatCert: { pfxBase64: btoa("xxx"), passphrase: "secret" } }],
    ]);
  });

  it("marks everything empty, puts the cursor in the first and sends nothing when pressed too early", async () => {
    const m = await opened(noCertificate);
    expect(button(m).disabled).toBe(false);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(file(m).error).toBe(EMPTY_REQUIRED));
    expect(password(m).error).toBe(EMPTY_REQUIRED);
    expect(tick(m).getAttribute("aria-invalid")).toBe("true");
    expect(redLine(m)).toBe("");
    await vi.waitFor(() => expect(part(m).activeElement).toBe(file(m)));
    await vi.waitFor(() => expect(button(m).disabled).toBe(true));
    await fill(m);
    await vi.waitFor(() => expect(button(m).disabled).toBe(false));
    expect(m.press).not.toHaveBeenCalled();
  });

  it("needs only the tick when the box holds a certificate it can use", async () => {
    const m = await opened();
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.el.shadowRoot!.activeElement).toBe(tick(m)));
    expect(m.press).not.toHaveBeenCalled();
  });

  it("puts a wrong password under its field, selected, and says that going live did not start", async () => {
    const m = await opened(noCertificate, async () => {
      throw {
        code: "setup.certificate_refused",
        params: { field: "passphrase", reason: "passphrase_wrong" },
      };
    });
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() =>
      expect(redLine(m)).toBe("Going live did not start. Nothing has changed."),
    );
    expect(password(m).error).toBe("This password does not open the file.");
    await vi.waitFor(() => expect(part(m).activeElement).toBe(password(m)));
    const typed = native(password(m));
    await vi.waitFor(() => expect([typed.selectionStart, typed.selectionEnd]).toEqual([0, 6]));
    expect(button(m).disabled).toBe(false);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalledTimes(2));
  });

  it.each([
    { code: "go_live.refused", params: { reason: "another_box" } },
    { code: "setup.certificate_refused", params: { field: "body", reason: "unavailable" } },
  ])("gives the general sentence for a refusal about no field: $code", async (error) => {
    const m = await opened(noCertificate, async () => {
      throw error;
    });
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(redLine(m)).toBe(GENERAL));
    expect(file(m).files).toHaveLength(1);
  });
});

describe("the sign-in the press asks for", () => {
  const proof = { code: "management_session.proof_required" };

  it("sends nothing more and leaves the form as it was when it is cancelled", async () => {
    const sent = vi.fn();
    const prompt = vi.fn(async () => false);
    const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
    const request = gate.wrap((async (...args: Parameters<DashboardRequest>) => {
      sent(...args);
      throw proof;
    }) as DashboardRequest);
    const m = await opened(noCertificate, (body) => request("/api/box/go-live", "POST", body));
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(button(m).loading).toBe(false));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(redLine(m)).toBe("");
    expect(file(m).files).toHaveLength(1);
    expect(password(m).value).toBe("secret");
    expect(tick(m).checked).toBe(true);
  });

  it("empties the file and the password when another person signs in, and drops the first one's answer", async () => {
    let refuse!: (error: unknown) => void;
    const m = await opened(noCertificate, () => new Promise((_done, no) => (refuse = no)));
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalled());
    m.el.sessionKey = "another person";
    await m.el.updateComplete;
    refuse({ code: "go_live.refused" });
    await vi.waitFor(() => expect(m.read).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(button(m)).not.toBeNull());
    expect(file(m).files).toEqual([]);
    expect(password(m).value).toBe("");
    expect(tick(m).checked).toBe(false);
    expect(redLine(m)).toBe("");
    expect(button(m).loading).toBe(false);
  });
});

describe("in the form's place", () => {
  it.each([
    ["a refusal", { refusal: { code: "go_live.refused", params: { reason: "another_box" } } }],
    ["a run under way", { running: true }],
    ["a live box", { live: true }],
  ])("the general sentence for %s", async (_name, answer) => {
    const m = await mount(answer);
    await vi.waitFor(() => expect(m.el.shadowRoot!.textContent).toContain(GENERAL));
    expect(button(m)).toBeNull();
  });

  it("a failed read's sentence, and the form once it is read again", async () => {
    let fails = true;
    const m = await mount(async () => {
      if (fails) throw { code: "server.internal" };
      return goLivePage;
    });
    await vi.waitFor(() => expect(m.el.shadowRoot!.textContent).toContain(GENERAL));
    fails = false;
    await userEvent.click(m.find("[data-first-read-failed] wt-button"));
    await vi.waitFor(() => expect(button(m)).not.toBeNull());
  });
});

it("reads and presses the box's own routes", async () => {
  const fetchImpl = vi.fn(
    async () =>
      ({ ok: true, status: 200, text: async () => "{}", headers: new Headers() }) as Response,
  );
  const api = new DashboardApi("", fetchImpl as unknown as typeof fetch);
  await api.getGoLivePage();
  await api.goLive({ shown });
  const calls = fetchImpl.mock.calls as unknown as [string, RequestInit][];
  expect(calls.map(([path, init]) => [path, init.method, init.body])).toEqual([
    ["/api/box/go-live/page", "GET", undefined],
    ["/api/box/go-live", "POST", JSON.stringify({ shown })],
  ]);
});
