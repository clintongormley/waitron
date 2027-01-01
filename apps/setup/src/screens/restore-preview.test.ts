import { LitElement } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetupApi, type DriveFileChoice } from "../api/client.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import type { SetupDriveBackups } from "../widgets/drive-backups.js";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  chooseDriveFile,
  cleanupWidgets,
  driveChoice,
  mountWidget,
  stubRestoreDrives,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import { encodeMasterKeyCode } from "@waitron/shared";
import { SetupRestoreScreen } from "./restore-screen.js";
import type { SetupRestoreCheck } from "./restore-check.js";

const saved = {
  sourceId: "selected-copy",
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "production",
  nodeId: "saved-node",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
};
/** `saved` as a backup that files invoices, so Review opens the check page and not cannot-restore. */
const filing = {
  ...saved,
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "common",
    timeZone: "Europe/Madrid",
  },
};
beforeEach(() => {
  stubRestoreDrives();
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
const KEY = encodeMasterKeyCode(new Uint8Array(16).fill(5));
const child = (screen: SetupRestoreScreen) =>
  screen.shadowRoot!.querySelector<LitElement>("setup-recovery-copy");
async function fill(
  screen: SetupRestoreScreen,
  file: DriveFileChoice = driveChoice(DRIVE_BACKUP),
  key = KEY,
) {
  chooseDriveFile(screen, file);
  await typeMasterKey(screen, key);
  await screen.updateComplete;
  await child(screen)?.updateComplete;
}
async function mount(fetchImpl: typeof fetch) {
  const mounted = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { mainFor: null });
  Object.assign(mounted.el, { api: new SetupApi("", fetchImpl) });
  await mounted.el.updateComplete;
  return mounted;
}
function review(screen: SetupRestoreScreen) {
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
}
/** The check page that Review opens in place of the page before; null until it answers. */
const check = (screen: SetupRestoreScreen) =>
  child(screen)?.shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check") ?? null;
/** What the check page shows; "" while it is not drawn. */
const shown = (screen: SetupRestoreScreen) => check(screen)?.shadowRoot!.textContent ?? "";
/** The line above Back and Review backup, which holds Review's refusals; "" when none. */
async function reviewLine(screen: SetupRestoreScreen): Promise<string> {
  const actions = screen.shadowRoot!.querySelector<LitElement>("wt-form-actions");
  await actions?.updateComplete;
  return actions?.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}
it("shows the selected backup's key name and date without exposing the typed master key", async () => {
  const { el } = await mount(async () => new Response(JSON.stringify(filing)));
  await fill(el);
  expect(child(el)).not.toBeNull();
  review(el);
  await vi.waitFor(() => expect(shown(el)).toContain("Amber Hill"));
  const text = shown(el);
  expect(text).toContain(localTime(saved.createdAt, "absolute"));
  expect(text).toContain("Saved venue");
  expect(text).toContain("89890001K");
  expect(text).toContain("Saved venue");
  expect(text).not.toContain(KEY);
  expect(child(el)!.outerHTML).not.toContain(KEY);
  expect(check(el)!.outerHTML).not.toContain(KEY);
});
it("waits for a file and master key before it reviews", async () => {
  const transport = vi.fn(async () => new Response(JSON.stringify(saved)));
  const { el } = await mount(transport);
  expect(child(el)).not.toBeNull();
  review(el);
  await el.updateComplete;
  expect(transport).not.toHaveBeenCalled();
  expect(await reviewLine(el)).toBe("2 fields are not valid.");
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce());
});
it.each(["en-GB", "es-ES"] as const)(
  "shows the sheet's short grouped node ID in the %s backup preview",
  async (locale) => {
    setLocale(locale);
    const savedNode = "3262bf78-1d78-4b10-bae6-61fda564d5e8";
    const { el } = await mount(
      async () => new Response(JSON.stringify({ ...filing, nodeId: savedNode })),
    );
    await fill(el);
    review(el);
    await vi.waitFor(() => expect(shown(el)).toContain("3262 BF78"));
    const text = shown(el);
    expect(text).toContain(locale === "en-GB" ? "Box" : "Servidor");
    expect(text).toContain("Amber Hill");
    expect(text).not.toContain(savedNode);
    expect(check(el)!.preview!.nodeId).toBe(savedNode);
  },
);
it.each(["file", "key"])(
  "drops the old copy's preview when its %s changes during the read",
  async (changed) => {
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    const transport = vi.fn(() => pending);
    const { el } = await mount(transport);
    await fill(el);
    review(el);
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    await fill(
      el,
      changed === "key" ? driveChoice(DRIVE_BACKUP) : driveChoice(OLDER_DRIVE_BACKUP),
      changed === "key" ? "different-key" : "archive-secret",
    );
    await child(el)!.updateComplete;
    const response = new Response(JSON.stringify(saved));
    const read = vi.spyOn(response, "json");
    resolve(response);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    await read.mock.results[0]!.value;
    await child(el)!.updateComplete;
    expect(check(el)).toBeNull();
    expect(child(el)!.shadowRoot!.textContent).not.toContain("Amber Hill");
  },
);
it("discards a late response after leaving the screen", async () => {
  let resolve!: (response: Response) => void;
  const transport = vi.fn(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  const { el, host } = await mount(transport);
  await fill(el);
  const preview = child(el)!;
  review(el);
  await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
  host.remove();
  const response = new Response(JSON.stringify(saved));
  const read = vi.spyOn(response, "json");
  resolve(response);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  await read.mock.results[0]!.value;
  await preview.updateComplete;
  expect(preview.shadowRoot!.textContent).not.toContain("Amber Hill");
});
it("a filing backup that holds no master key opens the cannot-restore page with that reason, in both languages, and Choose another backup leaves the page", async () => {
  stubRestoreDrives(DRIVE_BACKUP);
  const { el, host } = await mount(
    async () => new Response(JSON.stringify({ ...filing, nodeRecoveryKeyName: null })),
  );
  const another = vi.fn();
  host.addEventListener("choose-another-backup", another);
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(check(el)).not.toBeNull());
  await check(el)!.updateComplete;
  const inPage = (selector: string) =>
    check(el)!.shadowRoot!.querySelector<HTMLElement>(selector)?.textContent?.trim();
  expect(inPage("h1")).toBe("This box cannot restore this backup");
  expect(inPage("[data-test=cannot-reason]")).toBe(
    "This backup doesn't include a master key, so it can't be restored. Choose another backup.",
  );
  expect(inPage("[data-test=another]")).toBe("Choose another backup");
  expect(inPage("[data-test=restore]")).toBeUndefined();
  expect(el.shadowRoot!.querySelector("[data-test=master-key]")).toBeNull();
  setLocale("es-ES");
  await check(el)!.updateComplete;
  expect(inPage("[data-test=cannot-reason]")).toBe(
    "Esta copia de seguridad no incluye ninguna clave maestra, así que no se puede restaurar. Elige otra copia.",
  );
  check(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=another]")!.click();
  expect(another).toHaveBeenCalledOnce();
});
it("names the backup's master key in English and Spanish", async () => {
  const { el } = await mount(
    async () =>
      new Response(JSON.stringify({ ...filing, nodeRecoveryKeyName: "2026-10-15 · K7QF" })),
  );
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(shown(el)).toContain("Saved venue"));
  const row = () => {
    const term = [...check(el)!.shadowRoot!.querySelectorAll("dt")].find(
      (dt) =>
        dt.nextElementSibling?.textContent === `2026-10-15 · K7QF${t("restore.facts.key_note")}`,
    );
    return term?.textContent;
  };
  expect(row()).toBe("Master key");
  setLocale("es-ES");
  await check(el)!.updateComplete;
  expect(row()).toBe("Clave maestra");
});
it("shows a backup that files nothing and holds no master key without a key row", async () => {
  const { el } = await mount(
    async () => new Response(JSON.stringify({ ...saved, nodeRecoveryKeyName: null })),
  );
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(shown(el)).toContain("Saved venue"));
  const page = check(el)!.shadowRoot!;
  expect([...page.querySelectorAll("dt")].map((term) => term.textContent)).not.toContain(
    t("restore.preview_node_key"),
  );
  expect(page.textContent).not.toContain("master key");
});
it.each([
  ["production", "en-GB", "Mode", "Live"],
  ["preproduction", "en-GB", "Mode", "Preparation or demo"],
  ["production", "es-ES", "Modo", "En vivo"],
  ["preproduction", "es-ES", "Modo", "Preparación o demostración"],
  ["production", "ca-ES", "Mode", "En servei"],
  ["production", "gl-ES", "Modo", "En servizo"],
  ["preproduction", "ca-ES", "Mode", "Preparació o demostració"],
] as const)(
  "shows a %s backup that files nothing with its mode once, in %s, and offers no restore",
  async (environment, locale, label, value) => {
    setLocale(locale);
    const { el } = await mount(async () => new Response(JSON.stringify({ ...saved, environment })));
    await fill(el);
    review(el);
    await vi.waitFor(() => expect(shown(el)).toContain("Saved venue"));
    const page = check(el)!.shadowRoot!;
    const rows = [...page.querySelectorAll("dt")].filter(
      (term) => term.textContent!.trim() === label,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.nextElementSibling!.textContent!.trim()).toBe(value);
    expect(page.querySelector("vf-recovery-hour")).toBeNull();
    expect(page.querySelector("[data-test=restore]")).toBeNull();
  },
);
it("shows a master key refusal under its field alone and allows another attempt", async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "promotion.break_glass_invalid" } }), {
        status: 400,
      }),
    )
    .mockResolvedValue(new Response(JSON.stringify(filing)));
  const { el } = await mount(transport);
  await fill(el);
  review(el);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[data-test=master-key]")!
        .error,
    ).toBe("This box didn't accept this master key. Check it, then try again."),
  );
  expect(await reviewLine(el)).toBe("1 field is not valid.");
  review(el);
  await vi.waitFor(() => expect(shown(el)).toContain("Amber Hill"));
});

it.each([
  ["recovery.passphrase_invalid", 422],
  ["setup.request_invalid", 400],
] as const)("shows a %s Review refusal under the field it is about", async (code, status) => {
  const params = code === "setup.request_invalid" ? { field: "masterKey" } : undefined;
  const { el } = await mount(async () =>
    Response.json({ error: { code, ...(params ? { params } : {}) } }, { status }),
  );
  await fill(el);
  review(el);
  const field = (name: string) =>
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>(`[data-test=${name}]`)!;
  const [refused, other, line] =
    code === "recovery.passphrase_invalid"
      ? [
          "file",
          "master-key",
          "This box couldn't open this backup file. Check the master key, or choose another file.",
        ]
      : ["master-key", "file", "This box didn't accept this master key. Check it, then try again."];
  await vi.waitFor(() => expect(field(refused).error).toBe(line));
  expect(field(other).error).toBe("");
});

it.each(["en-GB", "es-ES"])(
  "explains capacity when reviewing a backup file (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount(async () =>
      Response.json({ error: { code: "restore.archive_resource_limit" } }, { status: 507 }),
    );
    await fill(el);
    review(el);
    await expect.poll(() => reviewLine(el)).toBe(t("shell.restore.archive_resource_limit"));
    expect(check(el)).toBeNull();
  },
);
it("explains an interrupted review and keeps the selected file for retry", async () => {
  const { el } = await mount(async () => new Response("Request Timeout", { status: 408 }));
  await fill(el);
  review(el);
  await expect.poll(() => reviewLine(el)).toBe(t("shell.restore.connection_interrupted"));
  expect(check(el)).toBeNull();
  expect(el.shadowRoot!.querySelector<SetupDriveBackups>("[data-test=file]")!.file).toEqual(
    driveChoice(DRIVE_BACKUP),
  );
});
