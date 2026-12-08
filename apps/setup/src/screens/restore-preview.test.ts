import { LitElement } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetupApi, type DriveFileChoice } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";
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

const saved = {
  sourceId: "selected-copy",
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "production",
  nodeId: "saved-node",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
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
  const mounted = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
  Object.assign(mounted.el, { api: new SetupApi("", fetchImpl) });
  await mounted.el.updateComplete;
  return mounted;
}
function review(screen: SetupRestoreScreen) {
  child(screen)!.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
}
it("shows the selected backup's key name and date without exposing the typed master key", async () => {
  const { el } = await mount(async () => new Response(JSON.stringify(saved)));
  await fill(el);
  expect(child(el)).not.toBeNull();
  review(el);
  await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Amber Hill"));
  const text = child(el)!.shadowRoot!.textContent!;
  expect(text).toContain("2026-10-01");
  expect(text).toContain("Saved venue");
  expect(text).toContain("89890001K");
  expect(text).toContain("Saved venue");
  expect(text).not.toContain(t("restore.preview_older_key"));
  expect(text).not.toContain(t("restore.preview_keep_keys"));
  expect(text).not.toContain(KEY);
  expect(child(el)!.outerHTML).not.toContain(KEY);
});
it.each([
  [
    "en-GB",
    "An older backup brings back its older master key.",
    "Keep older master keys until no older backup remains.",
    "encryption key",
  ],
  [
    "es-ES",
    "Una copia antigua recupera la clave maestra de entonces.",
    "Conserva las claves maestras antiguas mientras queden copias que las necesiten.",
    "cifrado",
  ],
] as const)(
  "tells the %s review of a filing backup about older master keys, and names no second key",
  async (locale, older, keep, backupKeyWord) => {
    setLocale(locale);
    const { el } = await mount(
      async () =>
        new Response(
          JSON.stringify({
            ...saved,
            fiscalSelection: {
              module: "fiscal-verifactu",
              country: "ES",
              fiscalTerritory: "common",
              timeZone: "Europe/Madrid",
            },
          }),
        ),
    );
    await fill(el);
    review(el);
    await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Amber Hill"));
    const text = child(el)!.shadowRoot!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(older);
    expect(text).toContain(keep);
    expect(text).not.toContain(backupKeyWord);
  },
);
it("waits for a file and master key before it can review", async () => {
  const transport = vi.fn(async () => new Response(JSON.stringify(saved)));
  const { el } = await mount(transport);
  expect(child(el)).not.toBeNull();
  await child(el)!.updateComplete;
  const button = child(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    "[data-test=preview]",
  )!;
  expect(button.disabled).toBe(true);
  review(el);
  expect(transport).not.toHaveBeenCalled();
  await fill(el);
  expect(button.disabled).toBe(false);
});
it.each(["en-GB", "es-ES"] as const)(
  "shows the sheet's short grouped node ID in the %s backup preview",
  async (locale) => {
    setLocale(locale);
    const savedNode = "3262bf78-1d78-4b10-bae6-61fda564d5e8";
    const { el } = await mount(
      async () => new Response(JSON.stringify({ ...saved, nodeId: savedNode })),
    );
    await fill(el);
    review(el);
    await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("3262 BF78"));
    const text = child(el)!.shadowRoot!.textContent!;
    expect(text).toContain(locale === "en-GB" ? "Node" : "Nodo");
    expect(text).toContain("Amber Hill");
    expect(text).not.toContain(savedNode);
    const allocation = child(el)!.shadowRoot!.querySelector<LitElement & { preview: typeof saved }>(
      "setup-recovery-allocation",
    )!;
    expect(allocation.preview.nodeId).toBe(savedNode);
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
      changed === "key"
        ? el.shadowRoot!.querySelector<SetupDriveBackups>("[data-test=file]")!.file!
        : driveChoice(OLDER_DRIVE_BACKUP),
      changed === "key" ? "different-key" : "archive-secret",
    );
    await child(el)!.updateComplete;
    const response = new Response(JSON.stringify(saved));
    const read = vi.spyOn(response, "json");
    resolve(response);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    await read.mock.results[0]!.value;
    await child(el)!.updateComplete;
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
it("refuses a filing backup that holds no master key beside the review action, offering no key entry, in both languages", async () => {
  const { el } = await mount(
    async () =>
      new Response(
        JSON.stringify({
          ...saved,
          nodeRecoveryKeyName: null,
          fiscalSelection: {
            module: "fiscal-verifactu",
            country: "ES",
            fiscalTerritory: "common",
            timeZone: "Europe/Madrid",
          },
        }),
      ),
  );
  await fill(el);
  review(el);
  const refusal = () =>
    child(el)!
      .shadowRoot!.querySelector("wt-form-actions")!
      .shadowRoot!.querySelector("[data-error]")?.textContent;
  await vi.waitFor(() =>
    expect(refusal()).toBe("This backup holds no master key, so it cannot be restored."),
  );
  expect(child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
  expect(child(el)!.shadowRoot!.querySelector("setup-recovery-allocation")).toBeNull();
  setLocale("es-ES");
  await child(el)!.updateComplete;
  expect(refusal()).toBe("Esta copia no contiene clave maestra, así que no se puede restaurar.");
});
it("names the Selected backup's master key in English and Spanish", async () => {
  const { el } = await mount(
    async () =>
      new Response(JSON.stringify({ ...saved, nodeRecoveryKeyName: "2026-10-15 · K7QF" })),
  );
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Saved venue"));
  const row = () => {
    const copy = child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")!;
    const term = [...copy.querySelectorAll("dt")].find(
      (dt) => dt.nextElementSibling?.textContent === "2026-10-15 · K7QF",
    );
    return term?.textContent;
  };
  expect(row()).toBe("Master key");
  setLocale("es-ES");
  await child(el)!.updateComplete;
  expect(row()).toBe("Clave maestra");
});
it("shows a backup that files nothing and holds no master key without a key row", async () => {
  const { el } = await mount(
    async () => new Response(JSON.stringify({ ...saved, nodeRecoveryKeyName: null })),
  );
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Saved venue"));
  const copy = child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")!;
  expect([...copy.querySelectorAll("dt")].map((term) => term.textContent)).not.toContain(
    t("restore.preview_node_key"),
  );
  expect(copy.textContent).not.toContain("master key");
});
it.each([
  ["production", "en-GB", "Environment", "Production"],
  ["preproduction", "en-GB", "Environment", "Preproduction"],
  ["production", "es-ES", "Entorno", "Producción"],
  ["preproduction", "es-ES", "Entorno", "Preproducción"],
  ["production", "ca-ES", "Entorn", "Producció"],
  ["preproduction", "ca-ES", "Entorn", "Preproducció"],
] as const)(
  "shows a %s backup that files nothing with its environment once under Selected backup, in %s",
  async (environment, locale, label, value) => {
    setLocale(locale);
    const { el } = await mount(async () => new Response(JSON.stringify({ ...saved, environment })));
    await fill(el);
    review(el);
    await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Saved venue"));
    const copy = child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")!;
    const terms = [...copy.querySelectorAll("dt")];
    const rows = terms.filter((term) => term.textContent!.trim() === label);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.nextElementSibling!.textContent!.trim()).toBe(value);
    const allocation = copy.querySelector<LitElement>("setup-recovery-allocation")!;
    await allocation.updateComplete;
    expect(allocation.shadowRoot!.querySelector("vf-recovery-hour")).toBeNull();
  },
);
it("shows a filing backup's environment under Selected backup as well as under Check this venue", async () => {
  const { el } = await mount(
    async () =>
      new Response(
        JSON.stringify({
          ...saved,
          fiscalSelection: {
            module: "fiscal-verifactu",
            country: "ES",
            fiscalTerritory: "common",
            timeZone: "Europe/Madrid",
          },
        }),
      ),
  );
  await fill(el);
  review(el);
  await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Amber Hill"));
  const copy = child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")!;
  const rows = [...copy.querySelectorAll(":scope > dl > dt")].filter(
    (term) => term.textContent!.trim() === "Environment",
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]!.nextElementSibling!.textContent!.trim()).toBe("Production");
  const allocation = copy.querySelector<LitElement>("setup-recovery-allocation")!;
  await allocation.updateComplete;
  const entry = allocation.shadowRoot!.querySelector<LitElement>("vf-recovery-hour")!;
  await entry.updateComplete;
  const venue = entry.shadowRoot!.querySelector("[data-test=venue-review]")!;
  expect(
    [...venue.querySelectorAll("dt")].filter((term) => term.textContent!.trim() === "Environment"),
  ).toHaveLength(1);
});
it("shows a refusal beside the review action and allows another attempt", async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "promotion.break_glass_invalid" } }), {
        status: 400,
      }),
    )
    .mockResolvedValue(new Response(JSON.stringify(saved)));
  const { el } = await mount(transport);
  await fill(el);
  review(el);
  await vi.waitFor(() =>
    expect(
      child(el)!.shadowRoot!.querySelector("wt-form-actions")!.shadowRoot!.textContent,
    ).toContain("No valid master key was provided."),
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("[data-test=master-key]")!.error,
  ).toBe("No valid master key was provided.");
  review(el);
  await vi.waitFor(() => expect(child(el)!.shadowRoot!.textContent).toContain("Amber Hill"));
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
      ? ["file", "master-key", "The backup file was not accepted."]
      : ["master-key", "file", "No valid master key was provided."];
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
    await vi.waitFor(() => {
      const actions = child(el)!.shadowRoot!.querySelector("wt-form-actions")!;
      expect(actions.shadowRoot!.querySelector("[data-error]")?.textContent).toContain(
        t("shell.restore.archive_resource_limit"),
      );
    });
    expect(child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
  },
);
it("explains an interrupted review and keeps the selected file for retry", async () => {
  const { el } = await mount(async () => new Response("Request Timeout", { status: 408 }));
  await fill(el);
  review(el);
  await expect
    .poll(() => child(el)!.shadowRoot!.querySelector("wt-form-actions")!.shadowRoot!.textContent)
    .toContain(t("shell.restore.connection_interrupted"));
  expect(child(el)!.shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
});
