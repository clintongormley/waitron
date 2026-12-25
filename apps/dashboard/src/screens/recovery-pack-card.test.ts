import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { encodeMasterKeyCode } from "@waitron/shared";
import type { WtDialog, WtMasterKeyInput } from "@waitron/ui";
import { DashboardApi } from "../api/client.js";
import type { OwnProfile } from "../api/account-api.js";
import type { MadeRecoveryPack, RecoveryPackStatus } from "../api/backup-api.js";
import { LiveData } from "@waitron/dashboard-kit";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { en, es } from "../i18n/strings.js";
import { packReadyExpectedText } from "../i18n/backup-expected-words.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import type { RecoveryPackDialog } from "../widgets/recovery-pack-dialog.js";
import type { RecoveryPackCard } from "./recovery-pack-card.js";
import "./recovery-pack-card.js";

afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());
afterEach(() => setLocale("en-GB"));

/** 12 Oct in Madrid. */
const MADE_AT = "2026-10-12T10:00:00.000Z";

const BACKUP_KEY: NonNullable<RecoveryPackStatus["backupKey"]> = {
  number: 3,
  fingerprint: "4f9a21c0",
  changedAt: "2026-11-25T10:00:00.000Z",
  fromCurrentMasterKey: true,
};

function status(overrides: Partial<RecoveryPackStatus> = {}): RecoveryPackStatus {
  return {
    latest: null,
    cloudMissing: false,
    copiesChanged: false,
    keep: null,
    backupsUseOlderKey: false,
    masterKey: { name: "2026-09-02 · QZJV", pack: null },
    timeZone: "Europe/Madrid",
    backupKey: BACKUP_KEY,
    ...overrides,
  };
}

it("stacks the three full-width card actions in order at 390 pixels", async () => {
  const [width, height] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(390, 800);
  await expect.poll(() => innerWidth).toBe(390);
  const el = await mount(stubApi(STATES["up to date"]));
  const buttons = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".actions wt-button")];
  expect(buttons.map((button) => button.dataset.test)).toEqual([
    "change-backup-key",
    "make-master-key",
    "make-recovery-pack",
  ]);
  const actions = buttons[0]!.parentElement!.getBoundingClientRect();
  const [change, make, print] = buttons.map((button) => button.getBoundingClientRect());
  for (const action of [change!, make!, print!]) expect(action.width).toBe(actions.width);
  expect(change!.bottom).toBeLessThan(make!.top);
  expect(make!.bottom).toBeLessThan(print!.top);
  const inner = buttons[1]!.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(inner).borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
});

it("keeps desktop status labels and values side by side at the dashboard card's width", async () => {
  const [width, height] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(1280, 700);
  await expect.poll(() => innerWidth).toBe(1280);
  const el = await mount(stubApi(STATES["up to date"]));
  el.style.maxWidth = getComputedStyle(el).getPropertyValue("--wt-form-max-width");
  expect(el.getBoundingClientRect().width).toBe(576);
  const label = el.shadowRoot!.querySelector("dt")!.getBoundingClientRect();
  const value = el.shadowRoot!.querySelector("dd")!.getBoundingClientRect();
  expect(label.top).toBe(value.top);
  expect(label.right).toBeLessThan(value.left);
  const actions = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".pack-actions wt-button")].map(
    (button) => button.getBoundingClientRect(),
  );
  expect(actions).toHaveLength(3);
  expect(actions.map((action) => action.top)).toEqual(Array(3).fill(actions[0]!.top));
  expect(actions.at(-1)!.right).toBe(el.getBoundingClientRect().right);
});

it.each([
  ["en-GB", ["Last pack", "Master key", "Backup key"], "Box key"],
  ["es-ES", ["Último paquete", "Clave maestra", "Clave de las copias"], "Clave del servidor"],
] as const)(
  "the card's rows are Last pack, Master key and Backup key in %s",
  async (locale, rows, boxKey) => {
    setLocale(locale);
    const el = await mount(stubApi(STATES["up to date"]));
    const root = el.shadowRoot!;
    const labels = [...root.querySelectorAll("dl > div[data-test^=row-] > dt")].map(
      (dt) => dt.textContent,
    );
    expect(labels).toEqual(rows);
    expect(root.querySelector("[data-test=row-server-key]")).toBeNull();
    expect(root.textContent).not.toContain(boxKey);
  },
);

it.each([
  ["en-GB", "Master key", "2026-11-23 · QZJV, in pack 1", "None yet"],
  ["es-ES", "Clave maestra", "2026-11-23 · QZJV, en el paquete 1", "Ninguna todavía"],
] as const)(
  "the card shows the current master key's name, and the pack that showed it, in %s",
  async (locale, label, value, none) => {
    setLocale(locale);
    const shown = await mount(
      stubApi(status({ latest: latest(), masterKey: { name: "2026-11-23 · QZJV", pack: 1 } })),
    );
    expect(shown.shadowRoot!.querySelector("[data-test=row-master-key] dt")?.textContent).toBe(
      label,
    );
    expect(row(shown, "master-key")).toBe(value);
    const without = await mount(stubApi(status({ latest: latest(), masterKey: null })));
    expect(row(without, "master-key")).toBe(none);
    const before = await mount(
      stubApi(status({ masterKey: { name: "2026-11-23 · QZJV", pack: null } })),
    );
    expect(row(before, "master-key")).toBe("2026-11-23 · QZJV");
  },
);

it.each([
  [
    "en-GB",
    "Recovery pack",
    "Keep the recovery pack somewhere safe, away from the box.",
    "Make a new master key",
  ],
  [
    "es-ES",
    "Paquete de recuperación",
    "Guarda el paquete de recuperación en un lugar seguro, lejos del servidor.",
    "Crear una clave maestra nueva",
  ],
] as const)(
  "draws the card's heading, intro and Make a new master key in %s",
  async (locale, heading, intro, make) => {
    setLocale(locale);
    const el = await mount(stubApi(STATES["up to date"]));
    const root = el.shadowRoot!;
    expect(words(root.querySelector("h2"))).toBe(heading);
    expect(words(root.querySelector("h2 + p"))).toBe(intro);
    expect(words(root.querySelector("wt-button[data-test=make-master-key]"))).toBe(make);
  },
);

function latest(
  overrides: Partial<NonNullable<RecoveryPackStatus["latest"]>> = {},
): NonNullable<RecoveryPackStatus["latest"]> {
  return {
    number: 3,
    madeAt: MADE_AT,
    madeByName: "Marta Puig",
    ...overrides,
  };
}

const STATES = {
  none: status(),
  "up to date": status({
    latest: latest(),
  }),
  "out of date": status({
    latest: latest(),
    cloudMissing: true,
  }),
  "pack 4": status({
    latest: latest({ number: 4 }),
  }),
} satisfies Record<string, RecoveryPackStatus>;

function profile(): OwnProfile {
  return {
    displayName: "Marta",
    firstNames: "Marta",
    lastNames: "Puig",
    telephone: null,
    email: "marta@example.test",
    pendingEmail: null,
    locale: null,
    hasPin: true,
    hasPassword: true,
    hasTotp: false,
    hasGoogle: false,
    passkeySignals: {
      rpId: "localhost",
      userId: "cHJvZmlsZQ",
      credentialIds: [],
      name: "profile@example.test",
      displayName: "Profile",
    },
    passkeys: [],
  };
}

function pdf(): Blob {
  return new Blob(["%PDF-1.7 pack"], { type: "application/pdf" });
}

function stubApi(at: RecoveryPackStatus = status()) {
  return {
    getRecoveryPackStatus: vi.fn<() => Promise<RecoveryPackStatus>>().mockResolvedValue(at),
    checkBackup: vi.fn<(key: string, signal: AbortSignal) => Promise<{ archiveAt: string }>>(),
    getProfile: vi.fn().mockResolvedValue(profile()),
    freshSignInPasskeyOptions: vi.fn(),
    reportSetupPackUse: vi.fn().mockResolvedValue(true),
    makeRecoveryPack: vi.fn<(body: unknown) => Promise<MadeRecoveryPack>>().mockResolvedValue({
      pdf: pdf(),
      number: 4,
      madeAt: MADE_AT,
      fileName: "waitron-recovery-pack-Live-2026-11-23-QZJV-4.pdf",
    }),
    markRecoveryPackReceived: vi
      .fn<(n: number, masterKey: string, signal?: AbortSignal) => Promise<void>>()
      .mockResolvedValue(undefined),
    liveData: new LiveData(),
  };
}

type Api = ReturnType<typeof stubApi>;

async function mount(api: Api, canManage = true) {
  const { el } = await mountWidget<RecoveryPackCard>("dashboard-recovery-pack-card", {
    api: api as unknown as DashboardApi,
    canManage,
  });
  await settle(el);
  return el;
}

async function settle(el: RecoveryPackCard): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

function words(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function failedWords(el: RecoveryPackCard): string {
  return words(
    el.shadowRoot!.querySelector(
      "[data-test=pack-load-failed] [data-first-read-failed] [role=alert]",
    ),
  );
}

/** The master key name inside `node`, and whether it can wrap: staff match it against the printed pack. */
function keyNameIn(node: Element | null | undefined): { text: string; whiteSpace: string } | null {
  const name = node?.querySelector<HTMLElement>("[part=key-name]");
  return name ? { text: words(name), whiteSpace: getComputedStyle(name).whiteSpace } : null;
}

/** The status line's sentences, a paragraph each, as one string. */
const line = (el: RecoveryPackCard) =>
  [...el.shadowRoot!.querySelectorAll("[data-test=pack-status] p")].map(words).join(" ");
const row = (el: RecoveryPackCard, name: string) =>
  words(el.shadowRoot!.querySelector(`[data-test=row-${name}] dd`));
const dialogOf = (el: RecoveryPackCard) =>
  el.shadowRoot!.querySelector<RecoveryPackDialog>("dashboard-recovery-pack-dialog")!;

/** Types a whole master key into the shared prompt. */
async function typeKey(
  dialog: RecoveryPackDialog,
  key = encodeMasterKeyCode(new Uint8Array(16).fill(7)),
): Promise<void> {
  const field = dialog.shadowRoot!.querySelector<WtMasterKeyInput>("wt-master-key-input")!;
  const input = field.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "wt-input",
  )!;
  await input.updateComplete;
  input.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: key },
      bubbles: true,
      composed: true,
    }),
  );
  await field.updateComplete;
  await dialog.updateComplete;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const DAYS = {
  "en-GB": {
    made: "12 Oct",
    first: "2 Sep",
    changed: "20 Oct",
    until: "19 Nov",
    backupKey: "Number 3, changed on 25 Nov 2026 · fingerprint 4f9a21c0",
  },
  "es-ES": {
    made: "12 oct",
    first: "2 sep",
    changed: "20 oct",
    until: "19 nov",
    backupKey: "Número 3, cambiada el 25 nov 2026 · huella 4f9a21c0",
  },
} as const;

describe.each(["en-GB", "es-ES"] as const)("the status line in %s", (locale) => {
  const day = DAYS[locale];

  it("says no pack has been made", async () => {
    setLocale(locale);
    const el = await mount(stubApi(STATES.none));
    expect(line(el)).toBe(t("recovery_pack.none"));
    expect(row(el, "last")).toBe(t("recovery_pack.last_none"));
  });

  it("says the last pack is up to date, naming who made it and when", async () => {
    setLocale(locale);
    const el = await mount(stubApi(STATES["up to date"]));
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "3", date: day.made, name: "Marta Puig" }),
    );
    expect(row(el, "last")).toBe(
      fill("recovery_pack.last_value", { number: "3", date: day.made, name: "Marta Puig" }),
    );
    expect(row(el, "backup-key")).toBe(day.backupKey);
  });

  it("says the last pack is up to date without a name when its maker is gone", async () => {
    setLocale(locale);
    const el = await mount(stubApi(status({ latest: latest({ madeByName: null }) })));
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date_unnamed", { number: "3", date: day.made }),
    );
  });

  it("says the last pack is out of date and offers a reprint", async () => {
    setLocale(locale);
    const el = await mount(stubApi(STATES["out of date"]));
    expect(line(el)).toBe(
      [
        fill("recovery_pack.out_of_date_cloud", { number: "3", date: day.made }),
        t("recovery_pack.make_new"),
      ].join(" "),
    );
    expect(row(el, "backup-key")).toBe(day.backupKey);
  });

  it("says the box's backups still use the older key in the bucket copy's words", async () => {
    setLocale(locale);
    const el = await mount(stubApi(status({ ...STATES["up to date"], backupsUseOlderKey: true })));
    expect(line(el)).toContain(
      locale === "en-GB"
        ? "The box's backups still use the backup key from before the last change, because the box could not load the new settings."
        : "Las copias del servidor siguen usando la clave de las copias anterior al último cambio, porque el servidor no pudo cargar los ajustes nuevos.",
    );
  });

  it("names the pack that shows the current master key in the Master key row, with no keep line", async () => {
    setLocale(locale);
    const el = await mount(
      stubApi(
        status({
          latest: latest({ number: 4 }),
          masterKey: { name: "2026-09-02 · QZJV", pack: 3 },
        }),
      ),
    );
    expect(row(el, "master-key")).toBe(
      fill("recovery_pack.master_key_in", { name: "2026-09-02 · QZJV", number: "3" }),
    );
    expect(keyNameIn(el.shadowRoot!.querySelector("[data-test=row-master-key] dd"))).toEqual({
      text: "2026-09-02 · QZJV",
      whiteSpace: "nowrap",
    });
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "4", date: day.made, name: "Marta Puig" }),
    );
    expect(el.shadowRoot!.querySelector("[data-test=pack-keep]")).toBeNull();
  });

  it("draws the keep line naming the earlier key, with no date", async () => {
    setLocale(locale);
    const el = await mount(
      stubApi(
        status({
          latest: latest({ number: 4 }),
          masterKey: { name: "2026-11-23 · QZJV", pack: 4 },
          keep: { keyName: "2026-10-02 · RW7M", replacedAt: "2026-10-12T09:00:00.000Z" },
        }),
      ),
    );
    const keep = el.shadowRoot!.querySelector("[data-test=pack-keep]");
    expect(words(keep)).toBe(
      locale === "en-GB"
        ? "Keep the pack with master key 2026-10-02 · RW7M, and every earlier pack, for as long as you keep any backup that might need one of those keys."
        : "Guarda el paquete con la clave maestra 2026-10-02 · RW7M, y todos los anteriores, mientras guardes alguna copia de seguridad que pueda necesitar una de esas claves.",
    );
    expect(keep?.classList).toContain("warn");
    expect(keyNameIn(keep)).toEqual({ text: "2026-10-02 · RW7M", whiteSpace: "nowrap" });
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "4", date: day.made, name: "Marta Puig" }),
    );
  });

  it("says the box's backups still use the older key after a failed reload", async () => {
    setLocale(locale);
    const el = await mount(stubApi(status({ ...STATES["up to date"], backupsUseOlderKey: true })));
    expect(line(el)).toContain(
      locale === "en-GB"
        ? "because the box could not load the new settings."
        : "porque el servidor no pudo cargar los ajustes nuevos.",
    );
  });
});

describe("dates", () => {
  it.each([
    ["Pacific/Kiritimati", "2026-10-12T11:30:00.000Z", "13 Oct"],
    ["Pacific/Pago_Pago", "2026-10-13T09:30:00.000Z", "12 Oct"],
  ])("are the venue's (%s), not the browser's", async (timeZone, madeAt, day) => {
    const el = await mount(stubApi(status({ timeZone, latest: latest({ madeAt }) })));
    expect(row(el, "last")).toBe(
      fill("recovery_pack.last_value", { number: "3", date: day, name: "Marta Puig" }),
    );
  });
  it.each([
    // 00:00 on 26 November at the venue; 25 November in any zone from UTC-11 to UTC+13.
    ["Pacific/Kiritimati", "2026-11-25T10:00:00.000Z", "26 Nov 2026"],
    // 23:30 on 24 November at the venue; 25 November in any zone from UTC to UTC+14.
    ["Pacific/Pago_Pago", "2026-11-25T10:30:00.000Z", "24 Nov 2026"],
  ])(
    "of the Backup key row are the venue's (%s), not the browser's",
    async (timeZone, changedAt, day) => {
      setLocale("en-GB");
      const backupKey = {
        number: 3,
        fingerprint: "4f9a21c0",
        changedAt,
        fromCurrentMasterKey: true,
      };
      const el = await mount(stubApi(status({ timeZone, backupKey })));
      expect(row(el, "backup-key")).toBe(`Number 3, changed on ${day} · fingerprint 4f9a21c0`);
    },
  );
});

describe("reading the status", () => {
  it("is passive: a read no person asked for", async () => {
    const reads: { path: string; live: string | null }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      reads.push({ path: String(input), live: new Headers(init?.headers).get("x-waitron-live") });
      return new Response(JSON.stringify(status()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const api = new DashboardApi("", fetchImpl as typeof fetch);
    const { el } = await mountWidget<RecoveryPackCard>("dashboard-recovery-pack-card", {
      api,
      canManage: true,
    });
    await settle(el);
    expect(reads).toEqual([{ path: "/api/backup/recovery-pack", live: "1" }]);
  });

  it("draws nothing and reads nothing without system.manage", async () => {
    const api = stubApi();
    const el = await mount(api, false);
    expect(el.shadowRoot!.querySelector("section")).toBeNull();
    expect(api.getRecoveryPackStatus).not.toHaveBeenCalled();
  });

  it("says when the status cannot be read, and Try again reads it once more", async () => {
    const api = stubApi(STATES["up to date"]);
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "connection.failed" });
    const el = await mount(api);
    expect(failedWords(el)).toBe(readStateCopy(currentLocale()).unreachable);
    expect(el.shadowRoot!.querySelector("[data-test=pack-status]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=pack-retry]")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await settle(el);
    expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=pack-load-failed]")).toBeNull();
    expect(line(el)).toContain(
      fill("recovery_pack.up_to_date", { number: "3", date: "12 Oct", name: "Marta Puig" }),
    );
  });

  it("names the recovery pack when its read is refused, with room before the actions", async () => {
    const api = stubApi(STATES["up to date"]);
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "server.internal" });
    const el = await mount(api);
    expect(failedWords(el)).toBe(t("recovery_pack.load_failed"));
    expect(en["recovery_pack.load_failed"]).toBe("The recovery pack could not be loaded.");
    const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
    const action = el.shadowRoot!.querySelector(".pack-actions wt-button")!.getBoundingClientRect();
    expect(action.top - panel.bottom).toBeGreaterThanOrEqual(16);
  });

  it("draws no failed-load panel while another panel on the Backups screen stands for its read", async () => {
    const api = stubApi(STATES["up to date"]);
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "server.internal" });
    const { el } = await mountWidget<RecoveryPackCard>("dashboard-recovery-pack-card", {
      api: api as unknown as DashboardApi,
      canManage: true,
      hideReadFailure: true,
    });
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=pack-load-failed]")).toBeNull();
    await el.retryRead();
    await settle(el);
    expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2);
    expect(line(el)).toContain(
      fill("recovery_pack.up_to_date", { number: "3", date: "12 Oct", name: "Marta Puig" }),
    );
  });

  it("tells the Backups screen, once each, when its read fails because the box cannot be reached and when it loads again", async () => {
    const api = stubApi(STATES["up to date"]);
    const first = deferred<RecoveryPackStatus>();
    api.getRecoveryPackStatus
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce({ code: "connection.failed" });
    const el = await mount(api);
    const reports: unknown[] = [];
    el.parentElement!.addEventListener("backup-read-failure", (event) =>
      reports.push((event as CustomEvent).detail),
    );
    first.reject({ code: "connection.failed" });
    await settle(el);
    expect(reports).toEqual([{ unreachable: true }]);
    await el.retryRead();
    await settle(el);
    expect(reports).toEqual([{ unreachable: true }]);
    await el.retryRead();
    await settle(el);
    expect(reports).toEqual([{ unreachable: true }, { unreachable: false }]);
  });

  it("tells the Backups screen its read no longer fails once the card is taken away", async () => {
    const api = stubApi(STATES["up to date"]);
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "connection.failed" });
    const el = await mount(api);
    const reports: unknown[] = [];
    el.addEventListener("backup-read-failure", (event) =>
      reports.push((event as CustomEvent).detail),
    );
    el.hideReadFailure = true;
    await settle(el);
    el.remove();
    await el.updateComplete;
    expect(reports).toEqual([{ unreachable: false }]);
  });

  it("hides the last answer's rows after a read fails, and Make then hands the dialog no status", async () => {
    const api = stubApi(STATES["up to date"]);
    const el = await mount(api);
    expect(row(el, "last")).not.toBe("");
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "connection.failed" });
    el.reload();
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=pack-load-failed]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("dl")).toBeNull();
    const make = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "wt-button[data-test=make-recovery-pack]",
    )!;
    expect(make.disabled).toBe(false);
    const show = vi.spyOn(dialogOf(el), "show");
    make.click();
    expect(show).toHaveBeenCalledWith(null, "pack");
  });

  it("re-reads when asked again while a read is out, ending on the later answer", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    const slow = deferred<RecoveryPackStatus>();
    api.getRecoveryPackStatus.mockReturnValueOnce(slow.promise);
    api.getRecoveryPackStatus.mockResolvedValueOnce(STATES["out of date"]);
    el.reload();
    await vi.waitFor(() => expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2));
    el.reload();
    await settle(el);
    slow.resolve(STATES.none);
    await settle(el);
    expect(line(el)).toContain(
      fill("recovery_pack.out_of_date_cloud", { number: "3", date: "12 Oct" }),
    );
  });

  it("a new master_keys row refreshes the card without a reload", async () => {
    const api = stubApi(
      status({
        latest: latest(),
        masterKey: { name: "2026-10-02 · RW7M", pack: 3 },
      }),
    );
    const el = await mount(api);
    expect(row(el, "master-key")).toBe(
      fill("recovery_pack.master_key_in", { name: "2026-10-02 · RW7M", number: "3" }),
    );
    api.getRecoveryPackStatus.mockResolvedValue(
      status({
        latest: latest(),
        masterKey: { name: "2026-11-23 · QZJV", pack: null },
      }),
    );
    api.liveData.invalidate([{ type: "master_keys" }]);
    await settle(el);
    expect(row(el, "master-key")).toBe("2026-11-23 · QZJV");
  });

  it("a new pack refreshes the card without a reload", async () => {
    const api = stubApi(STATES["up to date"]);
    const el = await mount(api);
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "3", date: "12 Oct", name: "Marta Puig" }),
    );
    api.getRecoveryPackStatus.mockResolvedValue(STATES["pack 4"]);
    api.liveData.invalidate([{ type: "settings.recovery_pack" }]);
    await settle(el);
    expect(line(el)).toContain(
      fill("recovery_pack.up_to_date", { number: "4", date: "12 Oct", name: "Marta Puig" }),
    );
  });

  it.each([
    [
      "answers",
      (older: ReturnType<typeof deferred<RecoveryPackStatus>>) => older.resolve(STATES.none),
    ],
    [
      "fails",
      (older: ReturnType<typeof deferred<RecoveryPackStatus>>) =>
        older.reject({ code: "connection.failed" }),
    ],
  ])(
    "keeps the status the dialog read when a live read started before it %s later",
    async (_, finish) => {
      const api = stubApi(STATES.none);
      const el = await mount(api);
      const older = deferred<RecoveryPackStatus>();
      api.getRecoveryPackStatus.mockReturnValueOnce(older.promise);
      api.liveData.invalidate([{ type: "settings.recovery_pack" }]);
      await vi.waitFor(() => expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2));
      dialogOf(el).dispatchEvent(
        new CustomEvent("recovery-pack-status", {
          detail: STATES["pack 4"],
          bubbles: true,
          composed: true,
        }),
      );
      await settle(el);
      finish(older);
      await settle(el);
      expect(el.shadowRoot!.querySelector("[data-test=pack-load-failed]")).toBeNull();
      expect(line(el)).toBe(
        fill("recovery_pack.up_to_date", { number: "4", date: "12 Oct", name: "Marta Puig" }),
      );
      // A read started after the dialog's status is shown.
      api.getRecoveryPackStatus.mockResolvedValue(STATES["up to date"]);
      api.liveData.invalidate([{ type: "settings.recovery_pack" }]);
      await settle(el);
      expect(line(el)).toContain(
        fill("recovery_pack.up_to_date", { number: "3", date: "12 Oct", name: "Marta Puig" }),
      );
    },
  );

  it("takes the status the dialog read, and reads nothing itself", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    dialogOf(el).dispatchEvent(
      new CustomEvent("recovery-pack-status", {
        detail: STATES["pack 4"],
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);
    expect(api.getRecoveryPackStatus).toHaveBeenCalledOnce();
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "4", date: "12 Oct", name: "Marta Puig" }),
    );
  });
});

describe("making a pack", () => {
  async function openDialog(el: RecoveryPackCard) {
    el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=make-recovery-pack]")!.click();
    const dialog = dialogOf(el);
    const wt = dialog.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
    await expect.poll(() => wt.open).toBe(true);
    await dialog.updateComplete;
    await typeKey(dialog);
    const make = () =>
      dialog.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=make-pack]")!.click();
    const cancel = () =>
      dialog.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=cancel-pack]")!.click();
    return { dialog, wt, make, cancel };
  }

  it("hands the dialog the status it holds", async () => {
    const api = stubApi(STATES["up to date"]);
    const el = await mount(api);
    const show = vi.spyOn(dialogOf(el), "show");
    el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=make-recovery-pack]")!.click();
    expect(show).toHaveBeenCalledWith(STATES["up to date"], "pack");
  });

  it("opens the dialog as Make a new master key from its own button, with the status it holds", async () => {
    const el = await mount(stubApi(STATES["up to date"]));
    const show = vi.spyOn(dialogOf(el), "show");
    el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=make-master-key]")!.click();
    expect(show).toHaveBeenCalledWith(STATES["up to date"], "master-key");
  });

  it("offers Make a new master key beside Print the recovery pack", async () => {
    const el = await mount(stubApi(status()));
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-recovery-pack]")).not.toBeNull();
  });

  it("offers no Make a new master key while the status is still being read", async () => {
    const api = stubApi(STATES["up to date"]);
    const slow = deferred<RecoveryPackStatus>();
    api.getRecoveryPackStatus.mockReturnValue(slow.promise);
    const el = await mount(api);
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-recovery-pack]")).not.toBeNull();
    slow.resolve(STATES["up to date"]);
    await settle(el);
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).not.toBeNull();
  });

  it("offers no Make a new master key when the status cannot be read, since nothing is known", async () => {
    const api = stubApi(STATES["up to date"]);
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "connection.failed" });
    const el = await mount(api);
    expect(el.shadowRoot!.querySelector("[data-test=pack-load-failed]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-recovery-pack]")).not.toBeNull();
  });

  it("stops offering Make a new master key when a later read fails", async () => {
    const api = stubApi(STATES["up to date"]);
    const el = await mount(api);
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).not.toBeNull();
    api.getRecoveryPackStatus.mockRejectedValueOnce({ code: "connection.failed" });
    el.reload();
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=pack-load-failed]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).toBeNull();
  });

  it("offers the made pack to download and print, then re-reads the status", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    api.getRecoveryPackStatus.mockResolvedValue(STATES["pack 4"]);
    const { make } = await openDialog(el);
    make();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=download-pack]"))
      .not.toBeNull();
    const download = el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=download-pack]")!;
    const print = el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=print-pack]")!;
    expect(download.href).toMatch(/^blob:/);
    expect(download.getAttribute("download")).toBe(
      "waitron-recovery-pack-Live-2026-11-23-QZJV-4.pdf",
    );
    expect(download.textContent!.trim()).toBe(t("recovery_pack.download"));
    expect(print.href).toBe(download.href);
    expect(api.reportSetupPackUse).not.toHaveBeenCalled();
    for (const link of [download, print]) {
      link.addEventListener("click", (event) => event.preventDefault(), { once: true });
      link.click();
      expect(api.reportSetupPackUse).toHaveBeenCalledWith(
        encodeMasterKeyCode(new Uint8Array(16).fill(7)),
      );
      api.reportSetupPackUse.mockClear();
    }
    expect(print.target).toBe("_blank");
    expect(print.textContent!.trim()).toBe(t("recovery_pack.print"));
    await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBeGreaterThan(1);
    await settle(el);
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "4", date: "12 Oct", name: "Marta Puig" }),
    );
  });

  it("revokes the last pack's link on the next make, and on leaving", async () => {
    const created: string[] = [];
    const create = URL.createObjectURL.bind(URL);
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      const url = create(blob as Blob);
      created.push(url);
      return url;
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const el = await mount(stubApi());
    const made = (number: number) =>
      dialogOf(el).dispatchEvent(
        new CustomEvent("recovery-pack-made", {
          detail: { pdf: pdf(), number, madeAt: MADE_AT },
          bubbles: true,
          composed: true,
        }),
      );
    made(4);
    await settle(el);
    expect(created).toHaveLength(1);
    expect(revoke).not.toHaveBeenCalled();
    made(5);
    await settle(el);
    expect(revoke).toHaveBeenCalledWith(created[0]);
    expect(el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=download-pack]")!.href).toBe(
      created[1],
    );
    el.remove();
    expect(revoke).toHaveBeenCalledWith(created[1]);
  });

  it.each([
    [
      "system.manage is taken away",
      (el: RecoveryPackCard): void => {
        el.canManage = false;
      },
    ],
    [
      "the screen hands it another api",
      (el: RecoveryPackCard): void => {
        el.api = stubApi() as unknown as DashboardApi;
      },
    ],
  ] as const)("drops the made pack's links and revokes them when %s", async (_what, change) => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const el = await mount(stubApi());
    dialogOf(el).dispatchEvent(
      new CustomEvent("recovery-pack-made", {
        detail: { pdf: pdf(), number: 4, madeAt: MADE_AT },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);
    const href = el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=download-pack]")!.href;
    change(el);
    await settle(el);
    expect(revoke).toHaveBeenCalledWith(href);
    el.canManage = true;
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=download-pack]")).toBeNull();
  });

  it("re-reads the status when the dialog closes after Cancel, though the make's answer is dropped", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    const answer = deferred<MadeRecoveryPack>();
    api.makeRecoveryPack.mockReturnValue(answer.promise);
    const { wt, make, cancel } = await openDialog(el);
    make();
    await expect.poll(() => api.makeRecoveryPack.mock.calls.length).toBe(1);
    const reads = api.getRecoveryPackStatus.mock.calls.length;
    api.getRecoveryPackStatus.mockResolvedValue(STATES["pack 4"]);
    const closed = dialogClosed(wt);
    cancel();
    await closed;
    await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBeGreaterThan(reads);
    answer.resolve({ pdf: pdf(), number: 4, madeAt: MADE_AT });
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=download-pack]")).toBeNull();
    expect(line(el)).toBe(
      fill("recovery_pack.up_to_date", { number: "4", date: "12 Oct", name: "Marta Puig" }),
    );
  });

  it("reads nothing when the dialog closes on Cancel before any make was sent", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    const { wt, cancel } = await openDialog(el);
    const reads = api.getRecoveryPackStatus.mock.calls.length;
    const closed = dialogClosed(wt);
    cancel();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await settle(el);
    expect(api.getRecoveryPackStatus.mock.calls.length).toBe(reads);
  });

  it("re-reads on closing a dialog that sent a make, even one the box refused", async () => {
    const api = stubApi(STATES.none);
    api.makeRecoveryPack.mockRejectedValue({ code: "password.throttled", status: 429 });
    const el = await mount(api);
    const { dialog, wt, make, cancel } = await openDialog(el);
    make();
    await expect
      .poll(
        () =>
          dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
            "wt-form-actions",
          )!.error,
      )
      .not.toBe("");
    const reads = api.getRecoveryPackStatus.mock.calls.length;
    const closed = dialogClosed(wt);
    cancel();
    await closed;
    await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(reads + 1);
  });

  it("reads the status once after a make that succeeds", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    const { wt, make } = await openDialog(el);
    const reads = api.getRecoveryPackStatus.mock.calls.length;
    make();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=download-pack]"))
      .not.toBeNull();
    await expect.poll(() => wt.open).toBe(false);
    await settle(el);
    expect(api.getRecoveryPackStatus.mock.calls.length).toBe(reads + 1);
  });

  it.each([
    ["Pacific/Kiritimati", "2024-02-28T23:30:00.000Z", "29 Feb"],
    ["Pacific/Pago_Pago", "2024-03-01T09:30:00.000Z", "29 Feb"],
  ])(
    "dates the ready line from the box's own time for the pack, in the venue's zone (%s)",
    async (timeZone, madeAt, day) => {
      const api = stubApi(status({ timeZone }));
      api.makeRecoveryPack.mockResolvedValue({ pdf: pdf(), number: 4, madeAt });
      const el = await mount(api);
      api.getRecoveryPackStatus.mockResolvedValue(
        status({
          timeZone,
          latest: latest({ number: 4, madeAt }),
        }),
      );
      const { make } = await openDialog(el);
      make();
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=download-pack]"))
        .not.toBeNull();
      await expect
        .poll(() => words(el.shadowRoot!.querySelector("[data-test=pack-ready]")))
        .toBe(
          `Recovery pack 4, made on ${day}, is ready. Print it twice and keep each one locked away in a different place, off the box.`,
        );
    },
  );

  it("dates the ready line from the box's time for the pack, not the browser's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    // Kiritimati is UTC+14: the box made the pack at 23:00 on 28 Feb there, while the
    // browser's clock already reads 01:00 on 29 Feb.
    vi.setSystemTime(new Date("2024-02-28T11:00:00.000Z"));
    const timeZone = "Pacific/Kiritimati";
    const api = stubApi(status({ timeZone }));
    api.makeRecoveryPack.mockResolvedValue({
      pdf: pdf(),
      number: 4,
      madeAt: "2024-02-28T09:00:00.000Z",
    });
    const el = await mount(api);
    const { make } = await openDialog(el);
    make();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=download-pack]"))
      .not.toBeNull();
    await settle(el);
    expect(words(el.shadowRoot!.querySelector("[data-test=pack-ready]"))).toBe(
      "Recovery pack 4, made on 28 Feb, is ready. Print it twice and keep each one locked away in a different place, off the box.",
    );
  });

  it.each(Object.entries(packReadyExpectedText))(
    "asks for two printed packs once one is made (%s)",
    async (locale, text) => {
      setLocale(locale);
      const api = stubApi(status());
      api.makeRecoveryPack.mockResolvedValue({ pdf: pdf(), number: 4, madeAt: MADE_AT });
      const el = await mount(api);
      const { make } = await openDialog(el);
      make();
      await expect
        .poll(() => words(el.shadowRoot!.querySelector("[data-test=pack-ready]")))
        .toBe(text);
    },
  );

  it("drops the make's answer when the screen hands it another api while it is out", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    const answer = deferred<MadeRecoveryPack>();
    api.makeRecoveryPack.mockReturnValue(answer.promise);
    const { wt, make } = await openDialog(el);
    make();
    await expect.poll(() => api.makeRecoveryPack.mock.calls.length).toBe(1);
    const next = stubApi(STATES.none);
    el.api = next as unknown as DashboardApi;
    await settle(el);
    answer.resolve({ pdf: pdf(), number: 4, madeAt: MADE_AT });
    await settle(el);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=download-pack]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=pack-ready]")).toBeNull();
    expect(wt.open).toBe(false);
    expect(api.markRecoveryPackReceived).not.toHaveBeenCalled();
    expect(next.markRecoveryPackReceived).not.toHaveBeenCalled();
  });

  it.each(["before", "after"] as const)(
    "keeps the new api's status when the old api's status read after a lost answer arrives %s the new api's own read",
    async (order) => {
      setLocale("en-GB");
      const api = stubApi(STATES.none);
      const el = await mount(api);
      api.makeRecoveryPack.mockRejectedValue({ code: "connection.failed" });
      const oldRead = deferred<RecoveryPackStatus>();
      api.getRecoveryPackStatus.mockReturnValueOnce(oldRead.promise);
      const reads = api.getRecoveryPackStatus.mock.calls.length;
      const { make } = await openDialog(el);
      make();
      await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(reads + 1);
      const next = stubApi(STATES["up to date"]);
      const newRead = deferred<RecoveryPackStatus>();
      next.getRecoveryPackStatus.mockReturnValueOnce(newRead.promise);
      el.api = next as unknown as DashboardApi;
      await settle(el);
      await expect.poll(() => next.getRecoveryPackStatus.mock.calls.length).toBe(1);
      if (order === "before") oldRead.resolve(STATES["pack 4"]);
      else newRead.resolve(STATES["up to date"]);
      await settle(el);
      if (order === "before") newRead.resolve(STATES["up to date"]);
      else oldRead.resolve(STATES["pack 4"]);
      await settle(el);
      expect(line(el)).toBe(
        fill("recovery_pack.up_to_date", { number: "3", date: "12 Oct", name: "Marta Puig" }),
      );
    },
  );

  it.each(["before", "after"] as const)(
    "keeps its own read when a closed dialog's status read after a lost answer arrives %s it",
    async (order) => {
      const api = stubApi(STATES.none);
      const el = await mount(api);
      api.makeRecoveryPack.mockRejectedValue({ code: "connection.failed" });
      const oldRead = deferred<RecoveryPackStatus>();
      const newRead = deferred<RecoveryPackStatus>();
      api.getRecoveryPackStatus
        .mockReturnValueOnce(oldRead.promise)
        .mockReturnValueOnce(newRead.promise);
      const reads = api.getRecoveryPackStatus.mock.calls.length;
      const { make } = await openDialog(el);
      make();
      await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(reads + 1);
      dialogOf(el).dismiss();
      await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(reads + 2);
      if (order === "before") oldRead.resolve(STATES["pack 4"]);
      else newRead.resolve(STATES["up to date"]);
      await settle(el);
      if (order === "before") newRead.resolve(STATES["up to date"]);
      else oldRead.resolve(STATES["pack 4"]);
      await settle(el);
      expect(line(el)).toBe(
        fill("recovery_pack.up_to_date", { number: "3", date: "12 Oct", name: "Marta Puig" }),
      );
    },
  );

  it("keeps the newer pack's links when an older pack arrives after it, and sends no receipt", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    for (const number of [2, 1]) {
      dialogOf(el).dispatchEvent(
        new CustomEvent("recovery-pack-made", {
          detail: { pdf: pdf(), number, madeAt: MADE_AT },
          bubbles: true,
          composed: true,
        }),
      );
    }
    await settle(el);
    expect(
      el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=download-pack]")?.download,
    ).toBe("waitron-recovery-pack-2.pdf");
    expect(api.markRecoveryPackReceived).not.toHaveBeenCalled();
  });

  it("tells the screen when Make is pressed", async () => {
    const el = await mount(stubApi(STATES.none));
    const pressed = vi.fn();
    el.addEventListener("recovery-pack-make", pressed);
    el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=make-recovery-pack]")!.click();
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("keeps the made pack's links when the status cannot be read afterwards, saying so as a read failure", async () => {
    const api = stubApi(STATES.none);
    const el = await mount(api);
    api.getRecoveryPackStatus.mockRejectedValue({ code: "connection.failed" });
    dialogOf(el).dispatchEvent(
      new CustomEvent("recovery-pack-made", {
        detail: { pdf: pdf(), number: 4, madeAt: MADE_AT },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);
    expect(el.shadowRoot!.querySelector("[data-test=download-pack]")).not.toBeNull();
    expect(failedWords(el)).toBe(readStateCopy(currentLocale()).unreachable);
  });
});

it.each([
  [
    "en-GB",
    "Number 3, changed on 25 Nov 2026 · fingerprint 4f9a21c0",
    "Number 1 · fingerprint 0c1d2e3f",
    "None yet",
  ],
  [
    "es-ES",
    "Número 3, cambiada el 25 nov 2026 · huella 4f9a21c0",
    "Número 1 · huella 0c1d2e3f",
    "Ninguna todavía",
  ],
] as const)(
  "the card's Backup key row shows the number, the date changed and the fingerprint (%s)",
  async (locale, changed, never, none) => {
    setLocale(locale);
    expect(row(await mount(stubApi(status())), "backup-key")).toBe(changed);
    expect(row(await mount(stubApi(status({ latest: latest() }))), "backup-key")).toBe(changed);
    const first = {
      number: 1,
      fingerprint: "0c1d2e3f",
      changedAt: null,
      fromCurrentMasterKey: true,
    };
    expect(row(await mount(stubApi(status({ backupKey: first }))), "backup-key")).toBe(never);
    expect(row(await mount(stubApi(status({ backupKey: null }))), "backup-key")).toBe(none);
  },
);

it.each([
  ["en-GB", "Backups still use a backup key from the old master key."],
  ["es-ES", "Las copias siguen usando la clave de las copias hecha con la clave maestra anterior."],
] as const)(
  "says when backups still use a backup key from the old master key (%s)",
  async (locale, sentence) => {
    setLocale(locale);
    const old = { ...BACKUP_KEY, fromCurrentMasterKey: false };
    const master = { name: "2026-11-23 · QZJV", pack: 1 };
    const stale = await mount(
      stubApi(status({ latest: latest(), masterKey: master, backupKey: old })),
    );
    expect(line(stale)).toContain(sentence);
    expect(stale.shadowRoot!.querySelector("[data-test=pack-status]")?.classList).toContain("warn");
    const current = await mount(stubApi(status({ latest: latest(), masterKey: master })));
    expect(line(current)).not.toContain(sentence);
    const noMaster = await mount(
      stubApi(status({ latest: latest(), masterKey: null, backupKey: old })),
    );
    expect(line(noMaster)).not.toContain(sentence);
  },
);

it.each([
  ["en-GB", "Change the backup key"],
  ["es-ES", "Cambiar la clave de las copias"],
] as const)(
  "offers Change the backup key before the card's other buttons, once the status has loaded (%s)",
  async (locale, words_) => {
    setLocale(locale);
    const el = await mount(stubApi(STATES["up to date"]));
    const order = [...el.shadowRoot!.querySelectorAll(".actions > wt-button")].map((b) =>
      b.getAttribute("data-test"),
    );
    expect(order).toEqual(["change-backup-key", "make-master-key", "make-recovery-pack"]);
    expect(words(el.shadowRoot!.querySelector("wt-button[data-test=change-backup-key]"))).toBe(
      words_,
    );
    const api = stubApi();
    api.getRecoveryPackStatus.mockReturnValue(new Promise(() => undefined));
    const waiting = await mount(api);
    expect(waiting.shadowRoot!.querySelector("wt-button[data-test=change-backup-key]")).toBeNull();
  },
);

it("Change the backup key opens the dialog on the next key, and a change reads the card again", async () => {
  const api = stubApi(status());
  const el = await mount(api);
  const disarm = vi.fn();
  el.addEventListener("recovery-pack-make", disarm);
  el.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=change-backup-key]")!.click();
  await settle(el);
  const dialog = el.shadowRoot!.querySelector("dashboard-backup-key-dialog")!;
  expect(dialog.isOpen).toBe(true);
  expect(words(dialog.shadowRoot!.querySelector("[data-test=intro]"))).toBe(
    fill("backup_key_dialog.text", { number: "4" }),
  );
  expect(disarm).toHaveBeenCalledTimes(1);
  const reads = api.getRecoveryPackStatus.mock.calls.length;
  dialog.dispatchEvent(new CustomEvent("backup-key-changed", { bubbles: true, composed: true }));
  await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(reads + 1);
});

it.each([
  [
    "en-GB",
    "Recovery pack 3, made on 12 Oct, is out of date: it has no Waitron Cloud QR code. Print the recovery pack.",
  ],
  [
    "es-ES",
    "El paquete de recuperación 3, hecho el 12 oct, no está al día: no tiene el código QR de Waitron Cloud. Imprime el paquete de recuperación.",
  ],
] as const)(
  "a pack without the Cloud QR code is out of date once Cloud is open, in the plan's words (%s)",
  async (locale, words) => {
    setLocale(locale);
    const el = await mount(stubApi(status({ latest: latest(), cloudMissing: true })));
    expect(line(el)).toBe(words);
  },
);

it.each([
  [
    "en-GB",
    "Recovery pack 3, made on 12 Oct, is out of date: it has no Waitron Cloud QR code. Make a new master key.",
  ],
  [
    "es-ES",
    "El paquete de recuperación 3, hecho el 12 oct, no está al día: no tiene el código QR de Waitron Cloud. Crea una clave maestra nueva.",
  ],
] as const)(
  "with no master key the status line sends the person to Make a new master key, the card's only button (%s)",
  async (locale, sentence) => {
    setLocale(locale);
    const outOfDate = await mount(
      stubApi(status({ latest: latest(), cloudMissing: true, masterKey: null })),
    );
    expect(line(outOfDate)).toBe(sentence);
  },
);

const pack3InSpanish = (sentence: string) =>
  sentence.replace("{number}", "3").replace("{date}", DAYS["es-ES"].made);
const COPIES_MOVED = {
  "en-GB": {
    copies:
      "Recovery pack 3, made on 12 Oct, is out of date: it does not say where your copies are now.",
    both: "Recovery pack 3, made on 12 Oct, is out of date: it has no Waitron Cloud QR code and does not say where your copies are now.",
  },
  "es-ES": {
    copies: pack3InSpanish(es["recovery_pack.out_of_date_copies"]),
    both: pack3InSpanish(es["recovery_pack.out_of_date_cloud_copies"]),
  },
} as const;

describe.each(["en-GB", "es-ES"] as const)(
  "a pack that does not say where the copies are now (%s)",
  (locale) => {
    const strong = (el: RecoveryPackCard) =>
      [...el.shadowRoot!.querySelectorAll("[data-test=pack-status] strong")].map(words);

    it.each([
      ["copies", false],
      ["both", true],
    ] as const)("is out of date, for that reason (%s)", async (reason, cloudMissing) => {
      setLocale(locale);
      const at = status({ latest: latest(), cloudMissing, copiesChanged: true });
      const el = await mount(stubApi(at));
      expect(strong(el)).toEqual([COPIES_MOVED[locale][reason]]);
      expect(line(el)).toBe(`${COPIES_MOVED[locale][reason]} ${t("recovery_pack.make_new")}`);
      expect(el.shadowRoot!.querySelector("[data-test=pack-status]")!.classList).toContain("warn");
    });

    it("leads to Make a new master key when there is no key to print with", async () => {
      setLocale(locale);
      const at = status({ latest: latest(), copiesChanged: true, masterKey: null });
      const el = await mount(stubApi(at));
      expect(line(el)).toBe(
        `${COPIES_MOVED[locale].copies} ${t("recovery_pack.make_new_master_key")}`,
      );
    });
  },
);

describe.each([
  [
    "en-GB",
    "Recovery pack 3, made on 12 Oct: the box cannot read where your copies are now.",
    "Recovery pack 3, made on 12 Oct, is out of date: it has no Waitron Cloud QR code. Print the recovery pack.",
  ],
  [
    "es-ES",
    pack3InSpanish(es["recovery_pack.copies_unreadable"]),
    `${pack3InSpanish(es["recovery_pack.out_of_date_cloud"])} ${es["recovery_pack.make_new"]}`,
  ],
] as const)("a box that cannot read where the copies are (%s)", (locale, unreadable, cloud) => {
  it.each([
    ["says so, and not that the pack is up to date", false, unreadable],
    ["says only that the Cloud QR code is missing when it is", true, cloud],
  ])("%s", async (_name, cloudMissing, expected) => {
    setLocale(locale);
    const el = await mount(
      stubApi(status({ latest: latest(), cloudMissing, copiesChanged: null })),
    );
    expect(line(el)).toBe(expected);
    expect(el.shadowRoot!.querySelector("[data-test=pack-status]")!.classList).toContain("warn");
  });
});

it("the line about the copies comes when the backup settings change and goes after a print", async () => {
  const api = stubApi(STATES["up to date"]);
  const el = await mount(api);
  const upToDate = (number: string) =>
    fill("recovery_pack.up_to_date", { number, date: "12 Oct", name: "Marta Puig" });
  expect(line(el)).toBe(upToDate("3"));
  api.getRecoveryPackStatus.mockResolvedValue(status({ latest: latest(), copiesChanged: true }));
  api.liveData.invalidate([{ type: "settings.backup" }]);
  await settle(el);
  expect(line(el)).toBe(`${COPIES_MOVED["en-GB"].copies} Print the recovery pack.`);
  api.getRecoveryPackStatus.mockResolvedValue(STATES["pack 4"]);
  dialogOf(el).dispatchEvent(
    new CustomEvent("recovery-pack-made", {
      detail: { pdf: pdf(), number: 4, madeAt: MADE_AT },
    }),
  );
  await settle(el);
  expect(line(el)).toBe(upToDate("4"));
  expect(el.shadowRoot!.querySelector("[data-test=pack-status]")!.classList).not.toContain("warn");
});

it.each([
  ["en-GB", "Print the recovery pack"],
  ["es-ES", "Imprimir el paquete de recuperación"],
] as const)("the card's button reads Print the recovery pack (%s)", async (locale, words) => {
  setLocale(locale);
  const el = await mount(stubApi(STATES["up to date"]));
  expect(
    el.shadowRoot!.querySelector("wt-button[data-test=make-recovery-pack]")?.textContent?.trim(),
  ).toBe(words);
});

it("with no master key the card offers only Make a new master key", async () => {
  const el = await mount(stubApi(status({ latest: latest(), masterKey: null })));
  const buttons = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement & { variant: string }>(".actions wt-button"),
  ];
  expect(buttons.map((b) => b.dataset.test)).toEqual(["make-master-key"]);
  expect(buttons[0]!.variant).toBe("primary");
});

it("the linked Print opens Make a new master key when the venue has no master key", async () => {
  const value = status({ latest: latest(), masterKey: null });
  const { el } = await mountWidget<RecoveryPackCard>("dashboard-recovery-pack-card", {
    api: stubApi(value) as unknown as DashboardApi,
    canManage: true,
    openRequested: true,
  });
  const dialog = dialogOf(el);
  await expect.poll(() => dialog.isOpen).toBe(true);
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelector("wt-dialog")!.heading).toBe(
    t("master_key_dialog.heading"),
  );
});

it.each([
  ["en", en],
  ["es", es],
] as const)("no card string mentions an emergency code (%s)", (_locale, table) => {
  const card = Object.entries(table).filter(([key]) => key.startsWith("recovery_pack."));
  expect(card.length).toBeGreaterThan(0);
  expect(
    card.filter(([, text]) => /emergenc|could not be checked|no se pudo comprobar/i.test(text)),
  ).toEqual([]);
});

it("waits for the status before opening the linked maker", async () => {
  const value = status({ latest: latest() });
  const api = stubApi(value);
  let release!: (value: RecoveryPackStatus) => void;
  api.getRecoveryPackStatus.mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const { el } = await mountWidget<RecoveryPackCard>("dashboard-recovery-pack-card", {
    api: api as unknown as DashboardApi,
    canManage: true,
    openRequested: true,
  });
  const dialog = dialogOf(el);
  try {
    expect(dialog.isOpen).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).toBeNull();
  } finally {
    release(value);
  }
  await expect.poll(() => dialog.isOpen).toBe(true);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-button[data-test=make-master-key]")).not.toBeNull();
  expect(dialog.shadowRoot!.querySelector("wt-dialog")!.heading).toBe(
    t("recovery_pack_dialog.heading"),
  );
  dialog.dismiss();
  api.getRecoveryPackStatus.mockResolvedValue({ ...value });
  el.reload();
  await settle(el);
  expect(dialog.isOpen).toBe(false);
});

it("opens the linked maker after the initial status read fails", async () => {
  const api = stubApi(STATES.none);
  api.getRecoveryPackStatus.mockRejectedValue({ code: "connection.failed" });
  const { el } = await mountWidget<RecoveryPackCard>("dashboard-recovery-pack-card", {
    api: api as unknown as DashboardApi,
    canManage: true,
    openRequested: true,
  });
  await expect
    .poll(
      () =>
        dialogOf(el).shadowRoot?.querySelector("wt-dialog")?.shadowRoot?.querySelector("dialog")
          ?.open,
    )
    .toBe(true);
});

it.each([
  ...Object.entries(STATES),
  [
    "a keep line",
    status({
      latest: latest({ number: 4 }),
      keep: { keyName: "2026-10-02 · RW7M", replacedAt: "2026-10-12T09:00:00.000Z" },
    }),
  ],
] as [string, RecoveryPackStatus][])("draws no emergency code row (%s)", async (_state, at) => {
  const el = await mount(stubApi(at));
  expect(el.shadowRoot!.querySelector("[data-test=pack-status], dl")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=row-emergency-code]")).toBeNull();
});

it.each([
  ["en-GB", "backup key", "encryption"],
  ["es-ES", "clave de las copias", "cifrado"],
] as const)(
  "calls it the backup key in the card's own sentences, as its row does (%s)",
  async (locale, name, old) => {
    setLocale(locale);
    for (const sentence of [t("recovery_pack.older_key")]) {
      expect(sentence.toLowerCase()).toContain(name);
      expect(sentence).not.toContain(old);
    }
  },
);

it("names the older key and shows the date only after a successful archive check", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T14:00:00Z") });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const started = status({ canCheckBackup: true });
  const api = stubApi(started);
  api.checkBackup
    .mockRejectedValueOnce({
      code: "backup.check_older_key",
      params: { masterKeyReference: "2026-10-02 · RW7M" },
    })
    .mockResolvedValueOnce({ archiveAt: "2026-12-01T02:00:00.000Z" });
  const el = await mount(api);
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-test=row-last-check]")).toBeNull();
  root.querySelector<HTMLElement>("[data-test=check-backup]")!.click();
  const dialog = root.querySelector("dashboard-recovery-pack-dialog")!;
  await dialog.updateComplete;
  const content = dialog.shadowRoot!;
  await typeKey(dialog);
  content.querySelector<HTMLElement>("[data-test=make-pack]")!.click();
  await expect
    .poll(() => content.querySelector("wt-form-actions")?.error)
    .toContain("2026-10-02 · RW7M");
  expect(root.querySelector("[data-test=row-last-check]")).toBeNull();
  api.getRecoveryPackStatus.mockResolvedValue({
    ...started,
    lastBackupCheck: { at: "2026-12-01T14:00:00.000Z", keyName: "2026-10-02 · RW7M" },
  });
  const key = encodeMasterKeyCode(new Uint8Array(16));
  await typeKey(dialog, key);
  content.querySelector<HTMLElement>("[data-test=make-pack]")!.click();
  await expect
    .poll(() => content.querySelector("[role=status]")?.textContent?.trim())
    .toBe("The backup made on 1 Dec 2026 03:00 opens with the master key.");
  expect(api.checkBackup).toHaveBeenLastCalledWith(key, expect.any(AbortSignal));
  await expect
    .poll(() => words(root.querySelector("[data-test=row-last-check] dd")))
    .toBe("1 Dec 2026 · 2026-10-02 · RW7M");
});

describe("one section on its own page", () => {
  async function show(section: "pack" | "keys", overrides: Partial<RecoveryPackStatus> = {}) {
    const el = await mount(
      stubApi(
        status({
          latest: { number: 1, madeAt: MADE_AT, madeByName: "Mary Price" },
          canCheckBackup: true,
          lastBackupCheck: { at: MADE_AT, keyName: "2026-09-02 · QZJV" },
          ...overrides,
        }),
      ),
    );
    el.section = section;
    await settle(el);
    const root = el.shadowRoot!;
    return {
      root,
      rows: [...root.querySelectorAll<HTMLElement>("[data-test^=row-]")].map(
        (row) => row.dataset.test,
      ),
      buttons: [...root.querySelectorAll<HTMLElement>(".pack-actions wt-button")].map(
        (button) => button.dataset.test,
      ),
      line: words(root.querySelector("[data-test=pack-status]")),
    };
  }

  it("the pack has its rows and Print alone, with no second heading", async () => {
    const { root, rows, buttons } = await show("pack");
    expect(rows).toEqual(["row-last"]);
    expect(buttons).toEqual(["make-recovery-pack"]);
    expect(root.querySelector("h2")).toBeNull();
  });

  it("the pack offers only a new master key when there is none", async () => {
    const { buttons } = await show("pack", { masterKey: null });
    expect(buttons).toEqual(["make-master-key"]);
  });

  it("the keys have the backup check and both keys, with no second heading", async () => {
    const { root, rows, buttons, line } = await show("keys");
    expect(rows).toEqual(["row-master-key", "row-backup-key", "row-last-check"]);
    expect(buttons).toEqual(["check-backup", "change-backup-key", "make-master-key"]);
    expect(root.querySelector("h2")).toBeNull();
    expect(line).toBe("");
  });

  it("the keys say which backups still use the older key, and the pack leaves that out", async () => {
    const older = {
      backupsUseOlderKey: true,
      backupKey: { ...BACKUP_KEY, fromCurrentMasterKey: false },
    };
    const sentences = [t("recovery_pack.older_key"), t("recovery_pack.backup_key_old_master_key")];
    expect((await show("keys", older)).line).toBe(sentences.join(""));
    const { line } = await show("pack", older);
    for (const sentence of sentences) expect(line).not.toContain(sentence);
  });
});
