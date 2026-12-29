import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page as browserPage, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, type WtButton } from "@waitron/ui";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveView } from "../api/servers-api.js";
import type { GoLiveProgress } from "./go-live-progress.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveChecking,
  goLiveIdle,
  goLivePage,
  noCertificate,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

type Input = HTMLElementTagNameMap["wt-input"];
type FileInput = HTMLElementTagNameMap["wt-file-input"];
const shown = { legalName: "Casa Delgado S.L.", taxId: "B12345674" };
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
  goLive: (body: unknown) => Promise<unknown> = async () => goLiveChecking,
  props: Partial<GoLiveScreen> = {},
  getGoLive = async () => goLiveIdle,
) {
  const read = vi.fn(
    typeof page === "function" ? (page as () => Promise<unknown>) : async () => page,
  );
  const press = vi.fn(goLive);
  const { el } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    api: goLiveApi({ getGoLivePage: read, goLive: press, getGoLive }),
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
const focused = ({ el }: Mounted) => el.shadowRoot!.activeElement;
const lines = ({ find }: Mounted) =>
  [...find("ul.changes").children].map((line) => line.textContent!.trim());
async function fill(m: Mounted) {
  await vi.waitFor(() => expect(native(password(m))).not.toBeNull());
  await userEvent.upload(native(file(m)), new File(["xxx"], "live.p12"));
  await userEvent.fill(native(password(m)), "secret");
  await userEvent.click(tick(m));
}
async function send(m: Mounted) {
  await fill(m);
  await userEvent.click(button(m));
}

describe("the form", () => {
  it("says who the sales go under and what changes", async () => {
    const m = await opened();
    expect(m.find("h1").textContent).toBe("Go live");
    await vi.waitFor(() => expect(focused(m)).toBe(m.find("h1")));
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

  it("asks for no certificate where the tax agency takes none, and speaks of Stripe's readers", async () => {
    const m = await opened({ ...goLivePage, certificate: null, stripe: true });
    expect(lines(m)).toHaveLength(3);
    expect(lines(m)[2]).toBe("Your card readers stop working until you connect Stripe again.");
    expect(m.find("vf-go-live-certificate")).toBeNull();
    expect(m.find("h1 ~ p").textContent).toBe(
      "Once you go live, every sale is real, under this name:",
    );
    expect(m.find("a").textContent).toBe("Change in Venue settings");
    await userEvent.click(tick(m));
    await userEvent.click(button(m));
    expect(m.press.mock.calls).toEqual([[{ shown }]]);
  });
});

describe("the press", () => {
  it("needs only the tick with a certificate in the box, and sends once, without it", async () => {
    const m = await opened();
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(focused(m)).toBe(tick(m)));
    expect(m.press).not.toHaveBeenCalled();
    await userEvent.click(tick(m));
    button(m).click();
    button(m).click();
    await vi.waitFor(() => expect(button(m)).toBeNull());
    expect(m.press.mock.calls).toEqual([[{ shown }]]);
  });

  it("sends no chosen file once the box holds a certificate it can use", async () => {
    const reads: unknown[] = [noCertificate, goLivePage];
    const m = await opened(
      async () => reads.shift(),
      async () => {
        if (m.press.mock.calls.length === 1) throw refused("details_changed");
        return goLiveChecking;
      },
    );
    await send(m);
    await vi.waitFor(() => expect(file(m)).toBeNull());
    await vi.waitFor(() => expect(button(m).loading).toBe(false));
    await userEvent.click(tick(m));
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalledTimes(2));
    expect(m.press.mock.calls[1]).toEqual([{ shown }]);
  });

  it("marks everything empty, puts the cursor in the first and sends nothing when pressed too early", async () => {
    const m = await opened(noCertificate);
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

  it("puts a wrong password under its field, selected, and says that going live did not start", async () => {
    const m = await opened(noCertificate, async () => {
      throw {
        code: "setup.certificate_refused",
        params: { field: "passphrase", reason: "passphrase_wrong" },
      };
    });
    await send(m);
    await vi.waitFor(() =>
      expect(redLine(m)).toBe("Going live did not start. Nothing has changed."),
    );
    expect(password(m).error).toBe("This password does not open the file.");
    await vi.waitFor(() => expect(part(m).activeElement).toBe(password(m)));
    const typed = native(password(m));
    await vi.waitFor(() => expect([typed.selectionStart, typed.selectionEnd]).toEqual([0, 6]));
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalledTimes(2));
  });

  it.each([
    [{ code: "cloud.unavailable" }, cannot("The box could not reach Waitron Cloud."), undefined],
    [
      { code: "setup.certificate_refused", params: { field: "body", reason: "unavailable" } },
      cannot("The box cannot use this certificate."),
      undefined,
    ],
    [refused("running"), GENERAL, undefined],
    [refused("another_box"), cannot("This restaurant has another box."), ["Servers", "/servers"]],
  ])("says above the buttons why a refusal about no field came: %o", async (error, text, way) => {
    const m = await opened(noCertificate, async () => {
      throw error;
    });
    await send(m);
    // With a way to the cause, the sentence stands over that way's button.
    const said = () => [redLine(m), m.find(".form-message")?.textContent!.trim()];
    await vi.waitFor(() => expect(said()).toEqual(way ? ["", text] : [text, undefined]));
    const led = m.find<WtButton>(".form-message + .refusal-action > wt-button");
    expect(led ? [led.textContent!.trim(), led.href] : undefined).toEqual(way);
    if (!way) expect(m.find(".refusal-action")).toBeNull();
    expect(file(m).files).toHaveLength(1);
    expect(tick(m).checked).toBe(true);
  });

  it("keeps the file and shows the new details once it can read them, and asks for the tick again", async () => {
    const reads: unknown[] = [
      noCertificate,
      undefined,
      { ...noCertificate, legalName: "Nueva SL" },
    ];
    const m = await opened(
      async () => reads.shift() ?? Promise.reject({ code: "server.internal" }),
      async () => {
        if (reads.length) throw refused("details_changed", { field: "legal_name" });
        return goLiveChecking;
      },
    );
    await fill(m);
    for (const name of ["Casa Delgado S.L.", "Nueva SL"]) {
      await userEvent.click(button(m));
      await vi.waitFor(() => expect(tick(m)?.checked).toBe(false));
      await vi.waitFor(() => expect(m.find(".business").textContent).toContain(name));
      await vi.waitFor(() => expect(button(m).loading).toBe(false));
      expect(redLine(m)).toBe(
        "Going live did not start. The restaurant's details changed in the meantime.",
      );
      expect(file(m).files).toHaveLength(1);
      expect(password(m).value).toBe("secret");
      expect(tick(m).getAttribute("aria-invalid")).not.toBe("true");
      await userEvent.click(tick(m));
    }
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(m.press).toHaveBeenCalledTimes(3));
    const aeatCert = { pfxBase64: btoa("xxx"), passphrase: "secret" };
    expect(m.press.mock.calls).toEqual([
      [{ shown, aeatCert }],
      [{ shown, aeatCert }],
      [{ shown: { ...shown, legalName: "Nueva SL" }, aeatCert }],
    ]);
  });

  it.each([
    [async () => ({ refusal: refused("another_box") }), "This restaurant has another box."],
    [
      async () => Promise.reject({ code: "authorization.not_permitted" }),
      "Only an administrator can go live.",
    ],
  ])(
    "puts what stops it by now in the form's place, and focuses the heading",
    async (then, why) => {
      const reads: (() => Promise<unknown>)[] = [async () => goLivePage, then];
      const m = await opened(
        () => reads.shift()!(),
        async () => {
          throw refused("details_changed", { field: null });
        },
      );
      await userEvent.click(tick(m));
      await userEvent.click(button(m));
      await vi.waitFor(() => expect(button(m)).toBeNull());
      expect(redLine(m)).toBe(cannot(why));
      await vi.waitFor(() => expect(focused(m)).toBe(m.find("h1")));
    },
  );
});

describe("while it runs", () => {
  const progress = ({ find }: Mounted) => find<GoLiveProgress>("dashboard-go-live-progress");
  const drawn = (m: Mounted) => progress(m)?.shadowRoot?.querySelector("[data-state=working]");
  const waiting = { ...goLiveChecking, step: "waiting" as const, remainingMs: 38_000 };

  it("takes the form's place after the press, and the heading says so and has the focus", async () => {
    const view = { now: goLiveIdle };
    const press = async () => (view.now = waiting);
    const m = await opened(undefined, press, {}, async () => view.now);
    await userEvent.click(tick(m));
    await userEvent.click(button(m));
    await vi.waitFor(() => expect(drawn(m)?.textContent).toContain("Getting new invoice numbers"));
    expect(button(m)).toBeNull();
    expect(m.find("h1").textContent).toBe("Going live");
    await vi.waitFor(() => expect(focused(m)).toBe(m.find("h1")));
  });

  it.each([waiting, { ...goLiveIdle, status: "saved" as const }])(
    "is what the page opens with, reading nothing else: %o",
    async (view) => {
      const m = await mount(undefined, undefined, {}, async () => view);
      await vi.waitFor(() => expect(drawn(m)).toBeTruthy());
      expect(m.find("h1").textContent).toBe("Going live");
      expect(m.read).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(focused(m)).toBe(m.find("h1")));
    },
  );

  it("is drawn when the run began between the page's two reads", async () => {
    const m = await mount({ running: true });
    await vi.waitFor(() => expect(drawn(m)).toBeTruthy());
    expect(m.el.shadowRoot!.textContent).not.toContain(GENERAL);
  });

  it("goes when it has ended, and another sign-in starts the page afresh", async () => {
    const view = { now: waiting as GoLiveView };
    const m = await mount(goLivePage, undefined, {}, async () => view.now);
    await vi.waitFor(() => expect(drawn(m)).toBeTruthy());
    const detail = { failed: refused("space_low"), stopped: true };
    progress(m).dispatchEvent(new CustomEvent("go-live-ended", { detail, bubbles: true }));
    await vi.waitFor(() => expect(progress(m)).toBeNull());
    expect(m.find("h1").textContent).toBe("Going live");
    expect(button(m)).toBeNull();
    view.now = goLiveIdle;
    m.el.sessionKey = "another person";
    await vi.waitFor(() => expect(button(m)).not.toBeNull());
    expect(m.find("h1").textContent).toBe("Go live");
  });
});

describe("the sign-in the press asks for", () => {
  it("sends nothing more and leaves the form as it was when it is cancelled", async () => {
    const sent = vi.fn();
    const prompt = vi.fn(async () => false);
    const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
    const request = gate.wrap((async (...args: Parameters<DashboardRequest>) => {
      sent(...args);
      throw { code: "management_session.proof_required" };
    }) as DashboardRequest);
    const m = await opened(noCertificate, (body) => request("/api/box/go-live", "POST", body));
    await send(m);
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
    await send(m);
    await vi.waitFor(() => expect(m.press).toHaveBeenCalled());
    const elsewhere = m.el.parentElement!.appendChild(document.createElement("input"));
    elsewhere.focus();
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
    expect(document.activeElement).toBe(elsewhere);
  });
});

describe("in the form's place", () => {
  it("the general sentence on live", async () => {
    const m = await mount({ live: true });
    await vi.waitFor(() => expect(m.el.shadowRoot!.textContent).toContain(GENERAL));
    expect(button(m)).toBeNull();
  });

  it.each([
    [
      { refusal: { code: "cloud.unavailable", params: {} } },
      cannot("The box could not reach Waitron Cloud."),
      "h1",
    ],
    [{ refusal: refused("cloud_connected") }, GENERAL, "h1"],
    [undefined, GENERAL, "[data-first-read-failed] wt-button"],
  ])("Try again, which reads until it gives the form: %o", async (first, text, place) => {
    const reads: unknown[] = [first, first, goLivePage];
    const m = await mount(async () => reads.shift() ?? Promise.reject({ code: "server.internal" }));
    const again = () => (first ? choice(m) : m.find<WtButton>(place));
    const said = () => (first ? redLine(m) : m.el.shadowRoot!.textContent);
    await vi.waitFor(() => expect(again()?.textContent!.trim()).toBe("Try again"));
    expect(said()).toContain(text);
    await userEvent.click(again());
    await vi.waitFor(() => expect(m.read).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(focused(m)).toBe(m.find(place)));
    await userEvent.click(again());
    await vi.waitFor(() => expect(button(m)).not.toBeNull());
    expect(redLine(m)).toBe("");
    await vi.waitFor(() => expect(focused(m)).toBe(m.find("h1")));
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
    // The time has no page yet, and this page was given no way to sign in.
    [refused("time_not_synchronised"), undefined],
    [refused("person_not_allowed", { person: null }), undefined],
  ])("leads from %o to %s", async (refusal, href) => {
    const m = await stopped(refusal, { personId: "p/1" });
    expect(choice(m)?.href).toBe(href);
    if (!href) expect(choice(m)).toBeNull();
  });

  it("says only why, with Cancel and the choice, and sends nothing", async () => {
    const m = await stopped(refused("another_box"));
    expect(redLine(m)).toBe(cannot("This restaurant has another box."));
    expect([...m.find("wt-form-actions").children].map((b) => b.textContent!.trim())).toEqual([
      "Cancel",
      "Servers",
    ]);
    expect(m.find(".business")).toBeNull();
    expect(m.find("[data-first-read-failed]")).toBeNull();
    const cancelled = vi.fn();
    m.el.addEventListener("go-live-cancelled", cancelled);
    await userEvent.click(m.find("[slot=cancel]"));
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(m.press).not.toHaveBeenCalled();
  });

  it.each(["signed-in", "stopped"] as const)(
    "lets an administrator sign in in place, for a read refused for want of the right: %s",
    async (outcome) => {
      const signIn = vi.fn(async () => outcome);
      const reads = [
        async () => {
          throw { code: "authorization.not_permitted", params: { permission: "node.manage" } };
        },
        async () => goLivePage,
      ];
      const m = await mount(() => reads.shift()!(), undefined, {
        permissionContinuation: { signIn } as unknown as GoLiveScreen["permissionContinuation"],
      });
      await vi.waitFor(() => expect(choice(m)).not.toBeNull());
      expect(redLine(m)).toBe(cannot("Only an administrator can go live."));
      await userEvent.click(choice(m));
      const asked = { permission: "node.manage", title: "permission_sign_in.go_live" };
      expect(signIn).toHaveBeenCalledWith(expect.objectContaining(asked));
      if (outcome === "signed-in") {
        await vi.waitFor(() => expect(button(m)).not.toBeNull());
        await vi.waitFor(() => expect(focused(m)).toBe(m.find("h1")));
      } else {
        await signIn.mock.results[0]!.value;
        await m.el.updateComplete;
        expect(m.read).toHaveBeenCalledTimes(1);
        expect(redLine(m)).toBe(cannot("Only an administrator can go live."));
      }
    },
  );

  it("stacks the form's own pair too, on a phone too narrow for it", async () => {
    await browserPage.viewport(280, 844);
    setLocale("eu-ES");
    const m = await opened();
    await vi.waitFor(() => expect(m.find("wt-form-actions").hasAttribute("stacked")).toBe(true));
  });

  it("stacks the pair only where it does not fit on one line, whichever way it stood", async () => {
    await browserPage.viewport(390, 844);
    const m = await stopped(refused("money_open", { kind: "payment", count: 3 }));
    for (const [width, locale, stacked] of [
      [390, "en-GB", false],
      [390, "ca-ES", true],
      [390, "es-ES", false],
      [390, "ca-ES", true],
      [1280, "ca-ES", false],
      [390, "ca-ES", true],
    ] as const) {
      setLocale(locale);
      await browserPage.viewport(width, 844);
      await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      const now = m.find("wt-form-actions").hasAttribute("stacked");
      expect(now, `${width} ${locale}`).toBe(stacked);
    }
  });
});
