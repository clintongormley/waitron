import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page as browserPage, userEvent } from "vitest/browser";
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
const cannot = (cause: string) => `Going live cannot start. ${cause} Nothing has changed.`;
const refused = (reason: string, params = {}) => ({
  code: "go_live.refused",
  params: { reason, ...params },
});

beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

async function mount(
  page: unknown = goLivePage,
  goLive: (body: unknown) => Promise<unknown> = async () => started,
  props: Partial<GoLiveScreen> = {},
) {
  const read = vi.fn(
    typeof page === "function" ? (page as () => Promise<unknown>) : async () => page,
  );
  const press = vi.fn(goLive);
  const { el } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    api: { getGoLivePage: read, goLive: press } as unknown as DashboardApi,
    ...props,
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
const choice = ({ find }: Mounted) => find<WtButton>("wt-form-actions > [variant=primary]");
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
    [{ code: "cloud.unavailable" }, cannot("The box could not reach Waitron Cloud.")],
    [
      { code: "setup.certificate_refused", params: { field: "body", reason: "unavailable" } },
      cannot("The box cannot use this certificate."),
    ],
    [refused("running"), GENERAL],
  ])("says above the buttons why a refusal about no field came: %o", async (error, text) => {
    const m = await opened(noCertificate, async () => {
      throw error;
    });
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(redLine(m)).toBe(text));
    expect(m.find(".refusal-action")).toBeNull();
    expect(file(m).files).toHaveLength(1);
    expect(tick(m).checked).toBe(true);
  });

  it("puts the way to the cause under the sentence", async () => {
    const m = await opened(noCertificate, async () => {
      throw refused("another_box");
    });
    await fill(m);
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.find(".form-message")).not.toBeNull());
    expect(m.find(".form-message").textContent!.trim()).toBe(
      cannot("This restaurant has another box."),
    );
    const way = m.find<WtButton>(".form-message + .refusal-action > wt-button");
    expect([way.textContent!.trim(), way.href]).toEqual(["Servers", "/servers"]);
    expect(redLine(m)).toBe("");
    expect(file(m).files).toHaveLength(1);
  });

  it("shows the new details when they changed, keeps the file and asks for the tick again", async () => {
    let page = noCertificate;
    let refuse = true;
    const m = await opened(
      async () => page,
      async () => {
        if (refuse) throw refused("details_changed", { field: "legal_name" });
        return started;
      },
    );
    await fill(m);
    page = { ...noCertificate, legalName: "Casa Nueva S.L." };
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.find(".business").textContent).toContain("Casa Nueva S.L."));
    expect(redLine(m)).toBe(
      "The restaurant's details changed in the meantime. Nothing has changed.",
    );
    expect(file(m).files).toHaveLength(1);
    expect(password(m).value).toBe("secret");
    expect(tick(m).checked).toBe(false);
    expect(tick(m).getAttribute("aria-invalid")).not.toBe("true");
    refuse = false;
    await userEvent.click(tick(m));
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalledTimes(2));
    expect(m.press.mock.calls[1]).toEqual([
      {
        shown: { ...shown, legalName: "Casa Nueva S.L." },
        aeatCert: { pfxBase64: btoa("xxx"), passphrase: "secret" },
      },
    ]);
  });

  it("puts what stops it by now in the form's place when the details are read again", async () => {
    const reads: unknown[] = [goLivePage, { refusal: refused("another_box") }];
    const m = await opened(
      async () => reads.shift(),
      async () => {
        throw refused("details_changed", { field: null });
      },
    );
    await userEvent.click(tick(m));
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(button(m)).toBeNull());
    expect(redLine(m)).toBe(cannot("This restaurant has another box."));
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

describe("stopped when the page opens", () => {
  const stopped = async (refusal: object, props?: Partial<GoLiveScreen>) => {
    const m = await mount({ refusal }, undefined, props);
    await vi.waitFor(() => expect(m.find("wt-form-actions")).not.toBeNull());
    return m;
  };

  it.each([
    [refused("money_open", { kind: "payment", count: 3 }), "/check-card-payments"],
    [refused("space_low", { freeable: 5e6 }), "/box-status"],
    [refused("space_low", { freeable: null }), "/box-status"],
    [refused("business_day_waiting"), "/venue-settings"],
    [refused("fiscal_test", { rejectionCodes: ["4104"] }), "/venue-settings/view/business"],
    [refused("reader_test"), "/payments"],
    [refused("another_box"), "/servers"],
    [refused("person_no_email"), "/staff/person/p%2F1"],
    [{ code: "server.unreleased_build", params: {} }, "/box-status"],
    [{ code: "cloud.registration_conflict", params: {} }, "/cloud"],
  ])("leads from %o to %s", async (refusal, href) => {
    const m = await stopped(refusal, { personId: "p/1" });
    expect(choice(m).href).toBe(href);
  });

  it("says only why, with Cancel and the choice, and sends nothing", async () => {
    const m = await stopped(refused("another_box"));
    expect(redLine(m)).toBe(cannot("This restaurant has another box."));
    expect([...m.find("wt-form-actions").children].map((b) => b.textContent!.trim())).toEqual([
      "Cancel",
      "Servers",
    ]);
    expect(m.find("h1").textContent).toBe("Go live");
    expect(m.find(".business")).toBeNull();
    expect(m.find("[data-first-read-failed]")).toBeNull();
    const cancelled = vi.fn();
    m.el.addEventListener("go-live-cancelled", cancelled);
    await userEvent.click(m.find("[slot=cancel]"));
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(m.press).not.toHaveBeenCalled();
  });

  it("reads the page again on Try again, and shows the form", async () => {
    const reads: unknown[] = [{ refusal: { code: "cloud.unavailable", params: {} } }, goLivePage];
    const m = await mount(async () => reads.shift());
    await vi.waitFor(() => expect(choice(m)?.textContent!.trim()).toBe("Try again"));
    await userEvent.click(choice(m));
    await vi.waitFor(() => expect(button(m)).not.toBeNull());
    expect(redLine(m)).toBe("");
  });

  it("offers no page for the time yet", async () => {
    const m = await stopped(refused("time_not_synchronised"));
    expect(redLine(m)).toBe(cannot("The box could not check its time."));
    expect(choice(m)).toBeNull();
  });

  it.each(["signed-in", "stopped"] as const)(
    "lets an administrator sign in in place, for a read refused for want of the right: %s",
    async (outcome) => {
      const signIn = vi.fn(async () => outcome);
      const reads = [
        async () => {
          throw { code: "authorization.not_permitted", params: { permission: "system.manage" } };
        },
        async () => goLivePage,
      ];
      const m = await mount(() => reads.shift()!(), undefined, {
        permissionContinuation: { signIn } as unknown as GoLiveScreen["permissionContinuation"],
      });
      await vi.waitFor(() => expect(choice(m)).not.toBeNull());
      expect(redLine(m)).toBe(cannot("Only an administrator can go live."));
      await userEvent.click(choice(m));
      expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "node.manage" }));
      if (outcome === "signed-in") await vi.waitFor(() => expect(button(m)).not.toBeNull());
      else {
        await signIn.mock.results[0]!.value;
        await m.el.updateComplete;
        expect(m.read).toHaveBeenCalledTimes(1);
        expect(redLine(m)).toBe(cannot("Only an administrator can go live."));
      }
    },
  );

  it("stacks the pair on a phone only where the words would not fit beside Cancel", async () => {
    await browserPage.viewport(390, 844);
    const stacked = (m: Mounted) => m.find("wt-form-actions").hasAttribute("stacked");
    expect(stacked(await stopped(refused("person_not_allowed", { person: null })))).toBe(true);
    expect(stacked(await stopped(refused("another_box")))).toBe(false);
    await browserPage.viewport(1280, 800);
    expect(stacked(await stopped(refused("person_not_allowed", { person: null })))).toBe(false);
  });

  it("offers no sign-in where the page cannot give one", async () => {
    const m = await stopped(refused("person_not_allowed", { person: null }));
    expect(choice(m)).toBeNull();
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
