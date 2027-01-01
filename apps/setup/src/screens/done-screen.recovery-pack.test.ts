import { EMPTY_REQUIRED } from "@waitron/ui";
import { markPackUsed, replacementPack } from "@waitron/dashboard-kit/src/replacement-pack.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { finishEs } from "../i18n/strings/finish.js";
import "./done-screen.js";
import type { SetupDoneScreen } from "./done-screen.js";
import type { SetupApi } from "../api/client.js";

const KEY = "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5";
const KEY_NAME = "2026-11-23 · QZJV";

/** Finds `sel` on the step, or inside its master key box. */
const q = (el: SetupDoneScreen, sel: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(sel) ??
  el.shadowRoot!.querySelector("wt-master-key-box")?.shadowRoot!.querySelector<HTMLElement>(sel) ??
  null;
const text = (el: SetupDoneScreen, sel: string) => q(el, sel)?.textContent?.trim();

function api(): SetupApi {
  return {
    getStatus: () => new Promise(() => {}),
    getRecoveryStatus: () => Promise.reject({ code: "server.internal", status: 404 }),
  } as unknown as SetupApi;
}

async function mountStep(extra: Partial<SetupDoneScreen> = {}): Promise<SetupDoneScreen> {
  const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
    api: api(),
    startDelayMs: 100000,
    masterKey: KEY,
    masterKeyName: KEY_NAME,
    recoveryPackPdf: btoa("%PDF-pack"),
    ...extra,
  });
  return el;
}

/** Spies the browser's download and new-tab opening, so a test reads what each button hands over. */
function captureHandovers() {
  const downloads: { href: string; name: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ href: this.href, name: this.download });
  });
  const opened = vi.spyOn(window, "open").mockImplementation(() => ({}) as Window);
  const copied: string[] = [];
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation(async (value: string) => {
    copied.push(value);
  });
  return { downloads, opened, copied };
}

afterEach(() => {
  vi.restoreAllMocks();
  setLocale("en-GB");
  cleanupWidgets();
});

describe("setup's Recovery pack step", () => {
  it.each(["prepare", "demo", "live"] as const)(
    "a %s setup that made a master key opens on the Recovery pack step, ahead of the links",
    async (onboardingIntent) => {
      const el = await mountStep({ onboardingIntent });
      expect(text(el, "h1")).toBe("Recovery pack");
      expect(text(el, "[data-test=pack-lead]")).toBe(
        "You need this recovery pack to open your backups. Keep it somewhere safe, away from the box.",
      );
      expect(q(el, 'wt-banner[tone="warning"] [data-test=pack-warning]')).toBeTruthy();
      const warningText = el.shadowRoot!.querySelector("[data-test=pack-warning]")!;
      await expect.poll(() => getComputedStyle(warningText).fontWeight).toBe("400");
      expect(getComputedStyle(warningText.closest("wt-banner")!).borderRadius).toBe("8px");
      expect(text(el, "[data-test=pack-warning]")).toBe("This recovery pack is shown only once.");
      expect(text(el, "[data-test=master-key-name]")).toBe("Master key · generated on 23 Nov 2026");
      expect(text(el, "[data-test=master-key]")).toBe(KEY);
      expect(text(el, "[data-test=download]")).toBe("Download");
      expect(text(el, "[data-test=print]")).toBe("Print");
      expect(text(el, "[data-test=copy]")).toBe("Copy");
      expect(q(el, "[data-test=pack-continue]")).toBeNull();
      expect(q(el, "[data-test=links]")).toBeNull();
      expect(q(el, "[data-test=pack-kept]")).toBeNull();
      expect(el.shadowRoot!.querySelector("input")).toBeNull();
      expect(el.shadowRoot!.textContent).not.toMatch(/new master key/i);
    },
  );

  it.each(["download", "print", "copy"])(
    "Continue is not shown until Download, Print or Copy has been used: %s",
    async (control) => {
      captureHandovers();
      const el = await mountStep({ onboardingIntent: "prepare" });
      vi.mocked(markPackUsed).mockClear();
      expect(q(el, "[data-test=pack-continue]")).toBeNull();
      await userEvent.click(q(el, `[data-test=${control}]`)!);
      await vi.waitFor(() => expect(q(el, "[data-test=pack-continue]")).not.toBeNull());
      expect(text(el, "[data-test=pack-continue]")).toBe("Continue");
      expect(markPackUsed).not.toHaveBeenCalled();
      expect(q(el, "[data-test=links]")).toBeNull();
      await userEvent.click(q(el, "[data-test=pack-continue]")!);
      await el.updateComplete;
      expect(q(el, "[data-test=master-key]")).toBeNull();
      expect(text(el, "h1")).toBe("Setup complete");
      expect(q(el, "[data-test=links]")).not.toBeNull();
    },
  );

  it.each(["download", "print", "copy"])("reports live pack use on %s", async (control) => {
    captureHandovers();
    vi.mocked(markPackUsed).mockClear();
    const el = await mountStep({ onboardingIntent: "live" });
    expect(markPackUsed).not.toHaveBeenCalled();
    await userEvent.click(q(el, `[data-test=${control}]`)!);
    await vi.waitFor(() => expect(q(el, "[data-test=pack-continue]")).not.toBeNull());
    expect(markPackUsed).toHaveBeenCalledWith(KEY);
  });

  it("reports a download missed during restart when the box answers ready after Continue", async () => {
    captureHandovers();
    vi.mocked(markPackUsed).mockClear().mockResolvedValueOnce(false);
    const restarted = api();
    let ready!: () => void;
    const health = new Promise<"ready">((resolve) => {
      ready = () => resolve("ready");
    });
    restarted.getStatus = async () => {
      throw { status: 404 };
    };
    restarted.getBoxHealth = () => health;
    const el = await mountStep({ onboardingIntent: "live", startDelayMs: 0, api: restarted });
    await userEvent.click(q(el, "[data-test=download]")!);
    await userEvent.click(q(el, "[data-test=pack-continue]")!);
    expect(markPackUsed).toHaveBeenCalledTimes(1);
    ready();
    await expect.poll(() => q(el, "[data-test=links]")).toBeTruthy();
    expect(markPackUsed).toHaveBeenCalledTimes(2);
    expect(markPackUsed).toHaveBeenLastCalledWith(KEY);
  });

  it("Copy alone reveals Continue while there is a pack", async () => {
    const { downloads, opened } = captureHandovers();
    const el = await mountStep();
    expect(q(el, "[data-test=download]")).not.toBeNull();
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(text(el, "[data-test=copied]")).toBe("Copied."));
    await vi.waitFor(() => expect(q(el, "[data-test=pack-continue]")).not.toBeNull());
    expect(downloads).toEqual([]);
    expect(opened).not.toHaveBeenCalled();
  });

  it("a Print the browser blocks does not count: it says so where a refused Copy does, and Continue stays hidden", async () => {
    captureHandovers();
    vi.spyOn(window, "open").mockReturnValue(null);
    const el = await mountStep();
    await userEvent.click(q(el, "[data-test=print]")!);
    await vi.waitFor(() =>
      expect(text(el, "[data-test=print-failed]")).toBe(
        "Your browser blocked printing this recovery pack. Press Download, then print the file.",
      ),
    );
    expect(q(el, "[data-test=print-failed]")!.closest(".form-message")!.getAttribute("role")).toBe(
      "alert",
    );
    expect(q(el, "[data-test=pack-continue]")).toBeNull();
  });

  it("says in Spanish when a Print is blocked", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    setLocale("es-ES");
    const el = await mountStep();
    await userEvent.click(q(el, "[data-test=print]")!);
    await vi.waitFor(() => expect(q(el, "[data-test=print-failed]")).not.toBeNull());
    expect(text(el, "[data-test=print-failed]")).toBe(finishEs["done.pack.print_failed"]);
    expect(finishEs["done.pack.print_failed"]).not.toBe(
      "Your browser blocked printing this recovery pack. Press Download, then print the file.",
    );
  });

  it("Copy puts the key on the clipboard exactly as printed", async () => {
    const { copied } = captureHandovers();
    const el = await mountStep();
    expect(q(el, "[data-test=copied]")).toBeNull();
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(text(el, "[data-test=copied]")).toBe("Copied."));
    expect(copied).toEqual(["88DP 74BA YPVB RRM5 XFV2 WPQY B5M5"]);
  });

  it("a Copy the browser refuses says so under the key box, never Copied., and leaves Continue hidden", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    const el = await mountStep();
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() =>
      expect(text(el, "[data-test=copy-failed]")).toBe(
        "This master key wasn't copied. Select the master key on this page, then copy it yourself.",
      ),
    );
    expect(
      q(el, "[data-test=copy-failed]")!.closest(".form-message")!.previousElementSibling?.className,
    ).toBe("master-key");
    expect(q(el, "[data-test=copied]")).toBeNull();
    expect(q(el, "[data-test=pack-continue]")).toBeNull();
  });

  it("a Copy that works after a refused one takes the refusal away", async () => {
    const writes = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValueOnce(undefined);
    const el = await mountStep();
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(q(el, "[data-test=copy-failed]")).not.toBeNull());
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(text(el, "[data-test=copied]")).toBe("Copied."));
    expect(writes).toHaveBeenCalledTimes(2);
    expect(q(el, "[data-test=copy-failed]")).toBeNull();
    expect(q(el, "[data-test=pack-continue]")).not.toBeNull();
  });

  it("says in Spanish when a Copy is refused", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    setLocale("es-ES");
    const el = await mountStep();
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(q(el, "[data-test=copy-failed]")).not.toBeNull());
    expect(text(el, "[data-test=copy-failed]")).toBe(
      "Esta clave maestra no se ha copiado. Selecciona la clave maestra en esta página y cópiala tú.",
    );
  });

  it("Download saves the pack PDF and Print opens it in a new tab", async () => {
    setLocale("es-ES");
    const { downloads, opened } = captureHandovers();
    const el = await mountStep({ onboardingIntent: "prepare" });
    await userEvent.click(q(el, "[data-test=download]")!);
    expect(text(el, "[data-test=downloaded]")).toBe(finishEs["done.pack.downloaded"]);
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.name).toBe(
      `waitron-recovery-pack-${finishEs["mode_pill.prepare"]}-2026-11-23-QZJV.pdf`,
    );
    const response = await fetch(downloads[0]!.href);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(await response.text()).toBe("%PDF-pack");
    await userEvent.click(q(el, "[data-test=print]")!);
    expect(opened).toHaveBeenCalledWith(downloads[0]!.href, "_blank");
  });

  it("offers only Copy when the box could not draw the pack, and then Copy alone reveals Continue", async () => {
    captureHandovers();
    const el = await mountStep({ recoveryPackPdf: undefined });
    expect(q(el, "[data-test=download]")).toBeNull();
    expect(q(el, "[data-test=print]")).toBeNull();
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(q(el, "[data-test=pack-continue]")).not.toBeNull());
  });

  it("is not shown when setup made no master key", async () => {
    const el = await mountStep({ masterKey: undefined, masterKeyName: undefined });
    expect(q(el, "[data-test=master-key]")).toBeNull();
    expect(text(el, "h1")).toBe("Setup complete");
    expect(q(el, "[data-test=links]")).not.toBeNull();
  });

  it("shows the step in Spanish", async () => {
    captureHandovers();
    setLocale("es-ES");
    const el = await mountStep();
    expect(text(el, "h1")).toBe(finishEs["done.pack.heading"]);
    expect(text(el, "[data-test=pack-lead]")).toBe(finishEs["done.pack.lead"]);
    expect(text(el, "[data-test=pack-warning]")).toBe(finishEs["done.pack.warning"]);
    expect(text(el, "[data-test=master-key-name]")).toBe("Clave maestra · generada el 23 nov 2026");
    expect(text(el, "[data-test=download]")).toBe("Descargar");
    expect(text(el, "[data-test=print]")).toBe("Imprimir");
    expect(text(el, "[data-test=copy]")).toBe("Copiar");
    await userEvent.click(q(el, "[data-test=copy]")!);
    await vi.waitFor(() => expect(text(el, "[data-test=copied]")).toBe("Copiada."));
    expect(text(el, "[data-test=pack-continue]")).toBe("Continuar");
  });
});

vi.mock("@waitron/dashboard-kit/src/replacement-pack.js", () => ({
  replacementPack: vi.fn(),
  markPackUsed: vi.fn().mockResolvedValue(true),
}));

it("asks again after a refusal and hands over the confirmed replacement on Setup", async () => {
  const email = "admin@example.test";
  let release!: () => void;
  const retry = new Promise<void>((resolve) => {
    release = resolve;
  });
  const signOut = vi
    .fn()
    .mockImplementationOnce(async () => {
      keyAtLogout = text(el, "[data-test=master-key]");
      throw new TypeError("offline");
    })
    .mockReturnValueOnce(retry);
  let keyAtLogout: string | undefined;
  const make = vi
    .mocked(replacementPack)
    .mockClear()
    .mockRejectedValueOnce({ code: "password.invalid" })
    .mockResolvedValueOnce({
      signOut,
      masterKey: { key: KEY, name: KEY_NAME },
      pdf: new Blob(["%PDF-pack"]),
    });
  const { el, field } = await replacementStep(email);
  field.value = "wrong";
  q(el, "[data-test=make-pack]")!.click();
  await el.updateComplete;
  expect.soft(q(el, "[data-test=make-pack]")).toHaveProperty("loading", true);
  await expect.poll(() => field.error).toBe("Incorrect password");
  expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe("");
  expect(field.value).toBe("");
  expect(q(el, "wt-master-key-box")).toBeNull();
  field.value = "correct";
  q(el, "[data-test=make-pack]")!.click();
  await expect.poll(() => text(el, "[data-test=master-key]")).toBe(KEY);
  expect(make).toHaveBeenLastCalledWith({ email, password: "correct" }, "en");
  expect(text(el, "[data-test=master-key-name]")).toContain("23 Nov 2026");
  expect(q(el, "[data-test=download]")).toBeTruthy();
  await expect.poll(() => keyAtLogout).toBe(KEY);
  expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(
    "Signing out failed, so this browser may still be signed in. Press Sign out to try again.",
  );
  q(el, "[data-test=sign-out]")!.click();
  await el.updateComplete;
  expect(q(el, "[data-test=sign-out]")).toHaveProperty("loading", true);
  release();
  await expect.poll(() => q(el, "[data-test=sign-out]")).toBeNull();
  expect(signOut).toHaveBeenCalledTimes(2);
  expect(make).toHaveBeenCalledTimes(2);
  expect(text(el, "[data-test=master-key]")).toBe(KEY);
  captureHandovers();
  vi.mocked(markPackUsed).mockClear();
  await userEvent.click(q(el, "[data-test=download]")!);
  await expect.poll(() => q(el, "[data-test=pack-continue]")).toBeTruthy();
  expect(markPackUsed).toHaveBeenCalledWith(KEY);
});

async function replacementStep(email = "admin@example.test") {
  const restarted = api();
  restarted.getStatus = async () => {
    throw { status: 404 };
  };
  restarted.getBoxHealth = async () => "ready";
  const el = await mountStep({
    masterKey: undefined,
    masterKeyName: undefined,
    recoveryPackPdf: undefined,
    replacementEmail: email,
    startDelayMs: 0,
    api: restarted,
  });
  await expect.poll(() => q(el, "wt-input")).toBeTruthy();
  const field = el.shadowRoot!.querySelector("wt-input")!;
  return { el, field };
}

it("marks the required password and clears the error when typing", async () => {
  const { el, field } = await replacementStep();
  q(el, "[data-test=make-pack]")!.click();
  await el.updateComplete;
  expect(field.error).toBe(EMPTY_REQUIRED);
  expect(field.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(q(el, "[data-test=make-pack]")).toHaveProperty("disabled", true);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(field);
  expect(field.required).toBe(true);
  expect(field.name).toBe("password");
  expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe("");
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, "again");
  await expect.poll(() => field.error).toBe("");
  expect(q(el, "[data-test=make-pack]")).toHaveProperty("disabled", false);
  await userEvent.clear(field.shadowRoot!.querySelector("input")!);
  await expect.poll(() => field.error).toBe(EMPTY_REQUIRED);
});

it.each([
  ["password.throttled", "Too many sign-in attempts. Wait one minute, then try again."],
  ["storage.disk_full", "The box's disk is full."],
  [
    "management_session.expired",
    "Your sign-in has expired, so the recovery pack wasn't generated. Enter your password again.",
  ],
  [
    "authorization.not_permitted",
    "This account doesn't have permission to generate a recovery pack.",
  ],
])("explains %s on the password step", async (code, message) => {
  const { el, field } = await replacementStep();
  vi.mocked(replacementPack).mockRejectedValueOnce({ code });
  field.value = "typed";
  q(el, "[data-test=make-pack]")!.click();
  await vi.waitFor(
    () => expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(message),
    { timeout: 500 },
  );
});

it("explains why the password needs a secure connection and links to it", async () => {
  const { el, field } = await replacementStep();
  vi.mocked(replacementPack).mockRejectedValueOnce({ code: "recovery.pack_connection_insecure" });
  field.value = "typed";
  q(el, "[data-test=make-pack]")!.click();
  await expect.poll(() => q(el, 'a[href="/setup/connection"]')).toBeTruthy();
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, "again");
  await el.updateComplete;
  expect(q(el, 'a[href="/setup/connection"]')).toBeTruthy();
  expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(
    "This page isn't using a secure connection, so the box can't show your master key here. Set up the secure connection, then try again.",
  );
});

it("previews the Basque recovery pack controls with the issued key and its name", async () => {
  setLocale("eu-ES");
  const el = await mountStep();
  expect(text(el, "h1")).toBe("Berreskuratze-paketea");
  expect(text(el, "[data-test=master-key-name]")).toBe("Gako nagusia · 2026 aza. 23(a)n sortua");
  expect(text(el, "[data-test=master-key]")).toBe(KEY);
  expect(text(el, "[data-test=download]")).toBe("Deskargatu");
  expect(text(el, "[data-test=print]")).toBe("Inprimatu");
  expect(text(el, "[data-test=copy]")).toBe("Kopiatu");
});

it("drops Incorrect password as soon as the password is typed again", async () => {
  vi.mocked(replacementPack).mockRejectedValueOnce({ code: "password.invalid" });
  const { el, field } = await replacementStep("admin@example.test");
  field.value = "wrong";
  q(el, "[data-test=make-pack]")!.click();
  await expect.poll(() => field.error).toBe("Incorrect password");
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, "c");
  await expect.poll(() => field.error).toBe("");
});
