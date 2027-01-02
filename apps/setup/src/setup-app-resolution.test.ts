import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import { SetupApp } from "./setup-app.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import type { FirstSetupInspection } from "./api/first-setup-types.js";
import { setLocale } from "./i18n/t.js";
import { initialOwnerStrings } from "./i18n/initial-owner-strings.js";
import { shellEn, shellEs } from "./i18n/strings/shell.js";
import { initial, wizardApi } from "../test/first-setup-browser.js";
import { REVIEWED_BUCKET, cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

const inspection: FirstSetupInspection = {
  version: 2,
  inspectionId: "a".repeat(64),
  pair: "valid",
  database: "no-venue-rows",
  revision: 1,
  ownerGeneration: 1,
  emptyDatabase: true,
  artifacts: [],
};
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
});
async function mount(
  options: {
    inspection?: Partial<typeof inspection>;
    completed?: boolean;
    /** False puts the box on its ordinary setup server, which serves no repair page. */
    resolution?: boolean;
    intercept?: NonNullable<Parameters<typeof wizardApi>[0]>["intercept"];
  } = {},
) {
  const fixture = wizardApi({
    claimed: true,
    resolution: options.resolution ?? true,
    intercept(path, body, headers) {
      const intercepted = options.intercept?.(path, body, headers);
      if (intercepted !== undefined) return intercepted;
      if (path.endsWith("/resolution"))
        return Response.json({ ...inspection, ...options.inspection });
    },
  });
  const { el } = await mountWidget<SetupApp>("setup-app", { api: fixture.api });
  if (options.completed) {
    await expect.poll(() => q(el, "screen-done")).not.toBeNull();
    return { app: el, ...fixture };
  }
  await expect
    .poll(() =>
      el.shadowRoot!.querySelector("[data-test=screen-first-owner], [data-test=screen-cert]"),
    )
    .not.toBeNull();
  await reachOwnerScreen(el);
  return { app: el, ...fixture };
}
/** A tab holding a claimed setup carries on where it was; changing its frozen details brings it here. */
async function reachOwnerScreen(app: SetupApp) {
  if (app.shadowRoot!.querySelector("[data-test=screen-cert]"))
    app.shadowRoot!.querySelector("main")!.dispatchEvent(
      new CustomEvent("setup-goto", {
        detail: { screen: "venue" },
        bubbles: true,
        composed: true,
      }),
    );
  await expect
    .poll(() => app.shadowRoot!.querySelector("[data-test=screen-first-owner]"))
    .not.toBeNull();
  await app.updateComplete;
}
const q = <T extends Element>(app: SetupApp, name: string) =>
  app.shadowRoot!.querySelector<T>(`[data-test=${name}]`)!;
it.each([
  ["a new tab", false],
  ["a tab holding the setup's key", true],
] as const)(
  "the repair page draws no password field and sends no password: %s",
  async (_name, held) => {
    if (held) saveHeldKey();
    const { app, requests } = await mount({ resolution: false });
    await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
    const expectNoField = () => {
      for (const name of ["resume", "resume-password"]) expect(q(app, name), name).toBeNull();
      expect(
        app.shadowRoot!.querySelector("wt-input[type=password], input[type=password]"),
      ).toBeNull();
    };
    expectNoField();
    expect(app.shadowRoot!.textContent).not.toContain("original setup tab");
    await click(app, "reconnect-first");
    // A held claimed setup carries on from Reconnect, as a reload does.
    if (held) await expect.poll(() => q(app, "screen-cert")).not.toBeNull();
    else await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
    expectNoField();
    expect(requests.map((r) => JSON.stringify(r.body ?? null)).join()).not.toMatch(/password/i);
    expect(requests.some((r) => /\/(claim|resume|recover|provision)$/.test(r.path))).toBe(false);
  },
);

it("Start again's confirmation words are the design's, in English and Spanish", () => {
  const { en, es } = initialOwnerStrings;
  expect(en.heldLost).toBe(
    "Start again deletes what was entered in the setup that stopped part way.",
  );
  expect(es.heldLost).toBe(
    "Empezar de nuevo borra lo que se introdujo en la configuración que se detuvo a medias.",
  );
  expect(en.noInvoiceSent).toBe("No invoice was sent to AEAT.");
  expect(es.noInvoiceSent).toBe("No se envió ninguna factura a la AEAT.");
  expect(en.recoverDeletes).toBe(
    "Recover from backup first deletes what was entered in the setup that stopped part way.",
  );
  expect(es.recoverDeletes).toBe(
    "Recuperar desde una copia primero borra lo que se introdujo en la configuración que se detuvo a medias.",
  );
  expect(en.recoverThen).toBe("Then you choose the backup.");
  expect(es.recoverThen).toBe("Después eliges la copia.");
  expect(`${en.recoverDeletes} ${en.noInvoiceSent} ${en.recoverThen}`).toBe(
    "Recover from backup first deletes what was entered in the setup that stopped part way. No invoice was sent to AEAT. Then you choose the backup.",
  );
  expect(`${es.recoverDeletes} ${es.noInvoiceSent} ${es.recoverThen}`).toBe(
    "Recuperar desde una copia primero borra lo que se introdujo en la configuración que se detuvo a medias. No se envió ninguna factura a la AEAT. Después eliges la copia.",
  );
  expect(en.retireRecover).toBe("Delete the old attempt and recover from a backup.");
  expect(es.retireRecover).toBe("Borrar el intento anterior y recuperar desde una copia.");
  for (const strings of [en, es])
    for (const key of [
      "heldNoInvoices",
      "heldNoInvoicesOne",
      "heldRows",
      "heldRowsOne",
      "heldKept",
      "heldKeptOne",
      "heldInvoices",
      "heldInvoiceOne",
      "heldFault",
      "startUnavailable",
      "startUnavailableOccupied",
      "damagedRecordPassword",
      "recoveryRunning",
      "recoveryLastActive",
      "recoveryLastSaved",
      "recoveryRunningNext",
      "recoveryStopped",
      "recoveryStoppedRefused",
      "recoveryStoppedRecover",
      "recoveryStoppedCloud",
      "recoveryUnreadable",
      "checkAgain",
      "recoveryDetailsUnread",
      "resume",
      "password",
      "required",
      "resumeHelp",
      "uncheckable",
      "tradingSaved",
      "tradingSavedPassword",
      "fix",
    ])
      expect(Object.hasOwn(strings, key)).toBe(false);
  for (const shell of [shellEn, shellEs])
    for (const key of [
      "shell.first_setup.recovery_in_progress",
      "shell.first_setup.recovery_discarded",
      "shell.first_setup.disk_full_restart_frees_nothing",
    ])
      expect(Object.hasOwn(shell, key)).toBe(false);
  expect(en.keptFault).toBe(
    "This setup's database holds records that must never be deleted, so this setup can't be deleted. An unfinished setup shouldn't have any: this is a fault in Waitron.",
  );
  expect(es.keptFault).toBe(
    "La base de datos de esta configuración contiene registros que nunca se deben borrar, así que esta configuración no se puede borrar. Una configuración sin terminar no debería tener ninguno: es un fallo de Waitron.",
  );
  expect(en.setupFinished).toBe(
    "This setup has already finished, so it can't be deleted. Press Reconnect to continue.",
  );
  expect(es.setupFinished).toBe(
    "Esta configuración ya ha terminado, así que no se puede borrar. Pulsa «Reconectar» para continuar.",
  );
  expect(en.wipeUnavailable).toBe(
    "This box couldn't confirm that deleting this setup is safe, so nothing was deleted. Press Reconnect to check again.",
  );
  expect(es.wipeUnavailable).toBe(
    "Este servidor no ha podido confirmar que borrar esta configuración sea seguro, así que no se ha borrado nada. Pulsa «Reconectar» para volver a comprobarlo.",
  );
  expect(en.heldChanged).toBe(
    "This request wasn't carried out. This setup may have changed after this page last read it. Press Reconnect to see how far this setup has got.",
  );
  expect(es.heldChanged).toBe(
    "Esta petición no se ha llevado a cabo. Puede que esta configuración haya cambiado después de que esta página la leyera por última vez. Pulsa «Reconectar» para ver en qué punto está.",
  );
  expect(en.setupDatabaseUnreadable).toBe("The previous setup process was unsuccessful.");
  expect(es.setupDatabaseUnreadable).toBe("El proceso de configuración anterior no tuvo éxito.");
  expect(initialOwnerStrings.en.retireConfirmed).toBe("Delete the old attempt and start again.");
  expect(initialOwnerStrings.en.restarting).toBe(
    "The old attempt is deleted. Reconnect to continue.",
  );
});

it.each([
  { name: "a readable record", inspected: {}, offered: true },
  {
    name: "a readable JSON record with an invalid setup envelope",
    inspected: { pair: "invalid", revision: null, ownerGeneration: null },
    offered: false,
  },
] as const)(
  "after a conflicting status read, the page reads the inspection and offers Start again and Recover from backup exactly when wipeOffered allows: $name",
  async ({ inspected, offered }) => {
    const { app, requests } = await mount({
      inspection: inspected,
      intercept(path) {
        if (path.endsWith("/first-setup/status"))
          return Response.json({ claimed: true, conflict: true });
      },
    });
    const reads = () => requests.filter((r) => r.path.endsWith("/first-setup/resolution")).length;
    const expectOffer = () => {
      for (const name of ["start-again", "recover-backup"])
        expect(q<WtButton>(app, name).disabled, name).toBe(!offered);
    };
    await expect.poll(() => app.shadowRoot!.textContent).toContain("First setup was interrupted");
    expect(reads()).toBeGreaterThan(0);
    expectOffer();
    const before = reads();
    await click(app, "reconnect-first");
    await expect.poll(reads).toBeGreaterThan(before);
    await expect.poll(() => q<WtButton>(app, "reconnect-first").disabled).toBe(false);
    expectOffer();
  },
);

it("offers no Start again while the setup cannot be read, and Retry reads it again", async () => {
  let reads = 0;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/resolution") && reads++ === 0)
        return Response.json({ error: { code: "setup.not_ready", params: {} } }, { status: 409 });
    },
  });
  expect(q(app, "start-again")).toBeNull();
  app.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => q(app, "start-again")).not.toBeNull();
  expect(reads).toBe(2);
});

/** Presses Reconnect and waits for its reads to finish. */
async function reconnect(app: SetupApp) {
  await userEvent.click(q<WtButton>(app, "reconnect-first").shadowRoot!.querySelector("button")!);
  await expect.poll(() => q<WtButton>(app, "reconnect-first").disabled).toBe(false);
  await app.updateComplete;
}

function saveHeldKey(claimPending = false) {
  sessionStorage.setItem(
    FIRST_SETUP_SESSION_KEY,
    JSON.stringify({
      version: 1,
      tabLockId: "N".repeat(43),
      claimPending,
      owner: {
        attemptId: initial.attemptId,
        revision: 1,
        ownerGeneration: 1,
        capability: "A".repeat(43),
      },
    }),
  );
}

it.each(["activation-started", "committed", "publication"] as const)(
  "an attempt that started activation offers Start again and Recover from backup, and no Finish setup: %s",
  async (status) => {
    saveHeldKey();
    const { app } = await mount({
      inspection: { pair: "valid" },
      intercept(path, _body, headers) {
        if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
          return Response.json({
            claimed: true,
            state: { ...initial, status, consumptionIntent: true },
          });
      },
    });
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
    expect(q(app, "finish-setup")).toBeNull();
    await reconnect(app);
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
  },
);

it("a status read refused setup.attempt_invalid still offers Start again, on load and after Reconnect, and sends nobody to support", async () => {
  saveHeldKey();
  const refused = () =>
    Response.json({ error: { code: "setup.attempt_invalid", params: {} } }, { status: 409 });
  const { app, requests } = await mount({
    inspection: { pair: "valid" },
    intercept(path, _body, headers) {
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return refused();
    },
  });
  const keyedReads = () =>
    requests.filter(
      (r) => r.path.endsWith("/first-setup/status") && r.headers.has("X-Waitron-Setup-Owner"),
    ).length;
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
  expect(formErrors(app)).not.toContain(shellEn["shell.first_setup.attempt_invalid"]);
  const before = keyedReads();
  await userEvent.click(q<WtButton>(app, "reconnect-first").shadowRoot!.querySelector("button")!);
  await expect.poll(keyedReads).toBeGreaterThan(before);
  await expect.poll(() => q<WtButton>(app, "reconnect-first").disabled).toBe(false);
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(formErrors(app)).not.toContain(shellEn["shell.first_setup.attempt_invalid"]);
});

it.each(["claimed", "committed"] as const)(
  "a tab already holding a %s state whose Reconnect is refused setup.attempt_invalid offers Start again and sends nobody to support",
  async (status) => {
    saveHeldKey();
    let bad = false;
    const { app } = await mount({
      inspection: { pair: "valid" },
      intercept(path, _body, headers) {
        if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
          return bad
            ? Response.json(
                { error: { code: "setup.attempt_invalid", params: {} } },
                { status: 409 },
              )
            : Response.json({
                claimed: true,
                state: { ...initial, status, consumptionIntent: status === "committed" },
              });
      },
    });
    bad = true;
    await reconnect(app);
    expect(formErrors(app)).not.toContain(shellEn["shell.first_setup.attempt_invalid"]);
    expect(q(app, "start-again")).not.toBeNull();
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toContain("A".repeat(43));
  },
);

it.each([
  ["storage.disk_full", 507, shellEn["shell.first_setup.disk_full_restart_unknown"]],
  ["setup.not_ready", 409, "Request unsuccessful, please try again."],
] as const)(
  "a tab holding a past-activation state whose inspection read is refused %s says why",
  async (code, status, words) => {
    saveHeldKey();
    const { app } = await mount({
      intercept(path, _body, headers) {
        if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
          return Response.json({
            claimed: true,
            state: { ...initial, status: "committed", consumptionIntent: true },
          });
        if (path.endsWith("/resolution"))
          return Response.json({ error: { code, params: {} } }, { status });
      },
    });
    await expect.poll(() => readErrors(app)).toEqual([words]);
  },
);

it("beside an offered Start again the page does not tell the person to resolve an incident first", async () => {
  saveHeldKey();
  const { app } = await mount({
    inspection: { pair: "valid" },
    intercept(path, _body, headers) {
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return Response.json({
          claimed: true,
          state: { ...initial, status: "committed", consumptionIntent: true },
        });
    },
  });
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(app.shadowRoot!.textContent).not.toContain(shellEn["shell.first_setup.attempt_uncertain"]);
});

it.each([
  "abandoned",
  "uncertain",
  "complete",
  "activation-started",
  "committed",
  "publication",
] as const)(
  "keeps %s work held by this tab away from certificate and activation",
  async (status) => {
    saveHeldKey();
    const { app, requests } = await mount({
      completed: status === "complete",
      intercept(path, _body, headers) {
        if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
          return Response.json({
            claimed: true,
            state: { ...initial, status, consumptionIntent: status !== "abandoned" },
          });
      },
    });
    if (status === "complete") {
      const done = q(app, "screen-done");
      expect(done).toHaveProperty("replacementEmail", initial.venue.admin.email);
      await expect.poll(() => done.shadowRoot!.textContent).toContain("Provisioning this box");
    } else
      await expect
        .poll(() => app.shadowRoot!.textContent)
        .toContain(
          status === "abandoned"
            ? "attempt is abandoned"
            : status === "uncertain"
              ? shellEn["shell.first_setup.owner_required"]
              : initialOwnerStrings.en.interrupted,
        );
    expect(q(app, "screen-cert")).toBeNull();
    expect(requests.some((r) => /\/(claim|provision)$/.test(r.path))).toBe(false);
  },
);

it("reports a failed Reconnect read", async () => {
  let reads = 0;
  const { app } = await mount({
    resolution: false,
    intercept(path) {
      if (path.endsWith("/resolution") && reads++ > 0)
        return Response.json({ error: { code: "setup.not_ready", params: {} } }, { status: 409 });
    },
  });
  await userEvent.click(q<WtButton>(app, "reconnect-first").shadowRoot!.querySelector("button")!);
  await expect.poll(() => readErrors(app)[0]).toBeTruthy();
});

it("ignores an inspection response after Reconnect's page is removed", async () => {
  let reads = 0;
  let answer!: (value: Response) => void;
  const { app, api, requests } = await mount({
    resolution: false,
    intercept(path) {
      if (path.endsWith("/resolution") && reads++ > 0)
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
    },
  });
  const read = vi.spyOn(api, "inspectFirstSetupResolution");
  await userEvent.click(q<WtButton>(app, "reconnect-first").shadowRoot!.querySelector("button")!);
  await expect.poll(() => requests.filter((r) => r.path.endsWith("/resolution"))).toHaveLength(2);
  const parent = app.parentNode!;
  app.remove();
  answer(Response.json(inspection));
  await read.mock.results[0]!.value;
  parent.append(app);
  await app.updateComplete;
  expect(q(app, "start-again")).toBeNull();
});

it("keeps a failed ownership inspection on the repair page when connection Continue discovers it", async () => {
  let checks = 0;
  const { api } = wizardApi({
    intercept(path) {
      if (path.endsWith("/first-setup/status")) return Response.json({ claimed: ++checks > 1 });
      if (path.endsWith("/discovery")) return Response.json({ caDownloadAvailable: true });
      if (path.endsWith("/resolution"))
        return Response.json({ error: { code: "setup.not_ready", params: {} } }, { status: 409 });
    },
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
  await expect.poll(() => checks).toBe(1);
  q(app, "screen-connection").dispatchEvent(
    new CustomEvent("connection-continue", { bubbles: true, composed: true }),
  );
  await expect.poll(() => q(app, "screen-first-owner")).not.toBeNull();
  expect(q(app, "start-again")).toBeNull();
  expect(q<WtButton>(app, "reconnect-first").disabled).toBe(false);
});

it.each(["en-GB", "es-ES"])(
  "opens public secure connection help separately in %s and sends no recovery, Start again or provisioning request",
  async (locale) => {
    const { app, requests } = await mount({ resolution: false });
    setLocale(locale);
    await app.updateComplete;
    const link = q<HTMLAnchorElement>(app, "secure-connection");
    expect(link).not.toBeNull();
    expect(link.textContent).toBe(
      initialOwnerStrings[locale.startsWith("es") ? "es" : "en"].secureConnection,
    );
    expect(link.getAttribute("href")).toBe("/setup/connection");
    expect(link.target).toBe("_blank");
    expect(link.rel.split(" ")).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    expect(requests.some((r) => /\/(recover|start-again|provision)$/.test(r.path))).toBe(false);
  },
);

const shellText = (locale: string) => (locale.startsWith("es") ? shellEs : shellEn);

it("unfinished deletion offers a reload in English and Spanish", () => {
  expect(shellEn["shell.first_setup.start_again_incomplete"]).toBe(
    "This box hasn't finished deleting the old setup. Reload this page to see how to continue.",
  );
  expect(shellEs["shell.first_setup.start_again_incomplete"]).toBe(
    "Este servidor no ha terminado de borrar la configuración anterior. Recarga esta página para ver cómo continuar.",
  );
});
it.each(["en-GB", "es-ES"])(
  "explains an unfinished Start again on the bucket restore screen in %s",
  async (locale) => {
    const { api } = wizardApi({
      intercept(path) {
        if (path === "/setup-api/restore-bucket")
          return Response.json(
            { error: { code: "setup.start_again_incomplete", params: {} } },
            { status: 409 },
          );
      },
    });
    const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
    setLocale(locale);
    await app.updateComplete;
    app.shadowRoot!.querySelector("main")!.dispatchEvent(
      new CustomEvent("bucket-restore-requested", {
        detail: {
          request: {
            ...REVIEWED_BUCKET,
            oldBoxGone: false,
            venueConfirmed: null,
          },
        },
        bubbles: true,
        composed: true,
      }),
    );
    const screen = () =>
      app.shadowRoot!.querySelector<HTMLElement & { errorMessage?: string }>(
        "[data-test=screen-restore-bucket]",
      );
    await expect.poll(() => screen()?.errorMessage).toBeTypeOf("string");
    expect(screen()!.errorMessage).toBe(
      shellText(locale)["shell.first_setup.start_again_incomplete"],
    );
  },
);

const recoveryRequests = <R extends { path: string }>(requests: R[]) =>
  requests.filter((r) => r.path.endsWith("/resolution/recover"));
const readErrors = (app: SetupApp) =>
  [...app.shadowRoot!.querySelectorAll("[data-first-read-failed] [role=alert]")].map(
    (el) => el.textContent,
  );
const formErrors = (app: SetupApp) =>
  [...app.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>("wt-form-actions")].map(
    (f) => f.error,
  );
const click = (app: SetupApp, name: string) =>
  userEvent.click(q<WtButton>(app, name).shadowRoot!.querySelector("button")!);
const refusal = (code: string, status: number) =>
  Response.json({ error: { code, params: {} } }, { status });
const diskFull = (params: Record<string, unknown> = { restartDeletesLogs: true }) =>
  Response.json({ error: { code: "storage.disk_full", params } }, { status: 507 });
it.each(["en-GB", "es-ES"] as const)(
  "stopped setup shows only the full disk sentence with or without a log cleanup estimate in %s",
  async (locale) => {
    for (const known of [true, false]) {
      const { api } = wizardApi({
        claimed: true,
        intercept(path) {
          if (path.endsWith("/resolution")) return diskFull(known ? undefined : {});
        },
      });
      const { el: app } = await mountWidget<SetupApp>("setup-app", {
        api,
        browserLanguages: [locale],
      });
      await expect.poll(() => q(app, "screen-first-owner")).not.toBeNull();
      await expect
        .poll(() => readErrors(app))
        .toEqual([shellText(locale)["shell.configuration.disk_full"]]);
      cleanupWidgets();
    }
  },
);

it("a connection check refused storage.disk_full keeps the connection-failure words and stays on its screen", async () => {
  const { api } = wizardApi({
    intercept(path) {
      if (path === "/setup-api/status") return diskFull();
    },
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
  const screen = () => q<HTMLElement & { errorMessage?: string }>(app, "screen-connection");
  await expect
    .poll(() => screen()?.errorMessage)
    .toBe("This page couldn't check how far this setup has got. Try again.");
  expect(q(app, "screen-first-owner")).toBeNull();
});

it("a readable JSON record with an invalid setup envelope offers neither, and says why", async () => {
  const t = initialOwnerStrings.en;
  const { app, requests } = await mount({
    resolution: false,
    inspection: { pair: "invalid", revision: null, ownerGeneration: null },
  });
  for (const name of ["start-again", "recover-backup"])
    expect(q<WtButton>(app, name)?.disabled ?? true, name).toBe(true);
  expect(q(app, "start-again-refused").textContent).toBe(t.wipeUnavailable);
  q(app, "start-again")?.dispatchEvent(new MouseEvent("click"));
  q(app, "recover-backup")?.dispatchEvent(new MouseEvent("click"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(requests.some((r) => r.path.endsWith("/recover"))).toBe(false);
});

function drawnText(node: Node): string {
  let text = "";
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) text += child.textContent;
    else if (child instanceof Element && child.tagName !== "STYLE")
      text += drawnText(child) + (child.shadowRoot ? drawnText(child.shadowRoot) : "");
  }
  return text;
}
/** Counts inside child components' shadow roots too: a form's error is drawn inside wt-form-actions. */
const timesDrawn = (app: SetupApp, words: string) =>
  drawnText(app.shadowRoot!).split(words).length - 1;
const failed = () =>
  Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 });

it("a tab past activation whose Reconnect fails draws its message once, with a pending claim forced into its saved key", async () => {
  saveHeldKey(true);
  const words = "Request unsuccessful, please try again.";
  let bad = false;
  const { app } = await mount({
    inspection: { pair: "valid" },
    intercept(path, _body, headers) {
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return bad
          ? failed()
          : Response.json({
              claimed: true,
              state: { ...initial, status: "committed", consumptionIntent: true },
            });
    },
  });
  bad = true;
  await reconnect(app);
  await expect.poll(() => timesDrawn(app, words)).toBeGreaterThan(0);
  expect(timesDrawn(app, words)).toBe(1);
});

it("a held tab's refused Reconnect draws its message once", async () => {
  saveHeldKey();
  const words = "Request unsuccessful, please try again.";
  let bad = false;
  const { app } = await mount({
    intercept(path, _body, headers) {
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return bad ? failed() : Response.json({ claimed: true, state: { ...initial } });
    },
  });
  await expect.poll(() => q(app, "abandon-attempt")).not.toBeNull();
  bad = true;
  await reconnect(app);
  await expect.poll(() => timesDrawn(app, words)).toBeGreaterThan(0);
  expect(timesDrawn(app, words)).toBe(1);
});

function expectNoButtonsOverlap(app: SetupApp) {
  const rows = [...app.shadowRoot!.querySelectorAll("wt-choice-row")];
  expect(rows.map((row) => row.getAttribute("data-test"))).toEqual([
    "recover-backup",
    "start-again",
  ]);
  const [backup, again] = rows.map((row) =>
    row.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
  );
  expect(backup!.height).toBeGreaterThan(0);
  expect(again!.height).toBeGreaterThan(0);
  expect(backup!.bottom).toBe(again!.top);
}
function expectEnabledRow(app: SetupApp, name: string) {
  const row = q(app, name);
  expect(row.closest("[inert]")).toBeNull();
  expect(row.shadowRoot!.querySelector("button")!.disabled).toBe(false);
}
const repairStates = {
  offer: {},
  "database missing": { inspection: { database: "missing", emptyDatabase: false } },
} as const satisfies Record<
  string,
  { inspection?: Partial<FirstSetupInspection>; open?: string; press?: string }
>;
for (const locale of ["en-GB", "es-ES"] as const)
  for (const [name, state] of Object.entries(repairStates) as [
    string,
    { inspection?: Partial<FirstSetupInspection>; open?: string; press?: string },
  ][])
    it(`at 375 px no two of the repair page's buttons overlap: ${locale}, ${name}`, async () => {
      const previous = [innerWidth, innerHeight];
      try {
        await page.viewport(375, 1200);
        const { app } = await mount({ inspection: state.inspection ?? {} });
        setLocale(locale);
        await app.updateComplete;
        expect(innerWidth).toBe(375);
        expectNoButtonsOverlap(app);
      } finally {
        await page.viewport(previous[0]!, previous[1]!);
      }
    });

it("the repair page's words for a setup this page cannot carry on and an uncertain attempt, in English and Spanish", () => {
  expect(shellEn["shell.first_setup.owner_required"]).toBe(
    "This page no longer controls this setup, so it can't continue it. This setup may have been continued or stopped from another page or device.",
  );
  expect(shellEs["shell.first_setup.owner_required"]).toBe(
    "Esta página ya no controla esta configuración, así que no puede continuarla. Puede que se haya continuado o detenido desde otra página o dispositivo.",
  );
  expect(shellEn["shell.first_setup.attempt_uncertain"]).toBe(
    "This box has an unfinished first setup. Reload this page to see how to continue.",
  );
  expect(shellEs["shell.first_setup.attempt_uncertain"]).toBe(
    "Este servidor tiene una primera configuración sin terminar. Recarga esta página para ver cómo continuar.",
  );
});

const ATTEMPT_INVALID_EN =
  "This box couldn't read or save its record of this setup, so this step has stopped. Reload this page. If this message comes back, open this page in a new tab.";

const shownErrors = (app: SetupApp) => formErrors(app).filter(Boolean);
it("a tab whose own copy of the setup is damaged shows the same words after a reload, and a new tab reaches Start again", async () => {
  const damaged = "{";
  sessionStorage.setItem(FIRST_SETUP_SESSION_KEY, damaged);
  // A reload keeps the tab's own storage, so the second load reads the same damaged copy.
  for (const load of ["first load", "reload"]) {
    const { app, requests } = await mount();
    await expect.poll(() => readErrors(app), { message: load }).toEqual([ATTEMPT_INVALID_EN]);
    expect(q(app, "start-again")).toBeNull();
    expect(q(app, "recover-backup")).toBeNull();
    expect(q<WtButton>(app, "reconnect-first").disabled).toBe(false);
    // Reconnect meets the same damaged copy.
    await click(app, "reconnect-first");
    await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
    expect(readErrors(app)).toEqual([ATTEMPT_INVALID_EN]);
    expect(q(app, "start-again")).toBeNull();
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toBe(damaged);
    expect(requests.some((r) => r.path.includes("/resolution"))).toBe(false);
    cleanupWidgets();
  }
  // A new tab starts with no copy of its own: the box's setup is the same.
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  const { app } = await mount();
  expectEnabledRow(app, "start-again");
  expectEnabledRow(app, "recover-backup");
  expect(shownErrors(app)).toEqual([]);
});

const stopRequests = <R extends { path: string }>(requests: R[]) =>
  requests.filter((r) => r.path.endsWith("/resolution/stop"));
function saveLostClaim() {
  sessionStorage.setItem(
    FIRST_SETUP_SESSION_KEY,
    JSON.stringify({ version: 1, tabLockId: "N".repeat(43), claimPending: true }),
  );
}

for (const [name, before] of [
  ["a new tab", () => {}],
  ["a tab whose claim answer was lost", saveLostClaim],
] as const)
  it(`${name} on the ordinary server offers Start again and Recover from backup, and Start again asks to stop the setup first`, async () => {
    before();
    const t = initialOwnerStrings.en;
    const { app, requests } = await mount({
      resolution: false,
      intercept(path) {
        if (path.endsWith("/resolution/stop")) return Response.json({ restarting: true });
      },
    });
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
    await click(app, "start-again");
    await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
    expect(q(app, "stop-asks").textContent).toContain(t.stopAsk);
    expect(q(app, "successor-heading")).toBeNull();
    expect(recoveryRequests(requests)).toEqual([]);
    expect(stopRequests(requests)).toEqual([]);
    await click(app, "confirm-stop");
    await expect.poll(() => stopRequests(requests)).toHaveLength(1);
    expect(stopRequests(requests)[0]!.body).toEqual({
      inspectionId: "a".repeat(64),
      revision: 1,
      ownerGeneration: 1,
    });
    await expect.poll(() => app.shadowRoot!.textContent).toContain(t.stopped);
    expect(q<WtButton>(app, "reconnect-first").disabled).toBe(false);
    expect(q(app, "confirm-stop")).toBeNull();
    expect(recoveryRequests(requests)).toEqual([]);
  });

it("Recover from backup on the ordinary server asks to stop the setup first", async () => {
  const { app, requests } = await mount({ resolution: false });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  expect(q(app, "successor-heading")).toBeNull();
  expect(recoveryRequests(requests)).toEqual([]);
});

it("Cancel on the stop confirmation closes it and sends nothing", async () => {
  const { app, requests } = await mount({ resolution: false });
  await app.updateComplete;
  const drawn = drawnText(app.shadowRoot!);
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  await app.updateComplete;
  const sent = requests.length;
  await click(app, "cancel-stop");
  await expect.poll(() => q(app, "confirm-stop")).toBeNull();
  await app.updateComplete;
  expect(drawnText(app.shadowRoot!)).toBe(drawn);
  expect(requests.slice(sent)).toEqual([]);
  expect(stopRequests(requests)).toEqual([]);
});

it("the stop confirmation opens with focus on Cancel", async () => {
  const { app } = await mount({ resolution: false });
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  await expect
    .poll(() => app.shadowRoot!.activeElement?.getAttribute("data-test"))
    .toBe("cancel-stop");
});

it("a stop refused because the setup changed sends the setup as read again on the next try, and succeeds", async () => {
  let revision = 1;
  const { app, requests } = await mount({
    resolution: false,
    intercept(path, body) {
      if (path.endsWith("/first-setup/resolution"))
        return Response.json({ ...inspection, revision });
      if (path.endsWith("/resolution/stop"))
        return (body as { revision: number }).revision === revision
          ? Response.json({ restarting: true })
          : Response.json(
              { error: { code: "setup.attempt_conflict", params: {} } },
              { status: 409 },
            );
    },
  });
  revision = 2;
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  revision = 3;
  await click(app, "confirm-stop");
  await expect
    .poll(() => formErrors(app).filter(Boolean))
    .toEqual([initialOwnerStrings.en.heldChanged]);
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  await click(app, "confirm-stop");
  await expect.poll(() => app.shadowRoot!.textContent).toContain(initialOwnerStrings.en.stopped);
  expect(stopRequests(requests).map((r) => (r.body as { revision: number }).revision)).toEqual([
    2, 3,
  ]);
});

it.each([
  ["setup.owner_required", initialOwnerStrings.en.wipeUnavailable],
  ["setup.connection_insecure", initialOwnerStrings.en.wipeInsecure],
])(
  "a stop the box answers %s says nothing changed and leaves secure connection help available",
  async (code, preStopRefusal) => {
    let refuseRead = false;
    const t = initialOwnerStrings.en;
    const { app, requests } = await mount({
      resolution: false,
      intercept(path) {
        if (refuseRead && path.endsWith("/first-setup/resolution")) return refusal(code, 403);
        if (path.endsWith("/resolution/stop"))
          return Response.json({ error: { code, params: {} } }, { status: 403 });
      },
    });
    await click(app, "start-again");
    await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
    await click(app, "confirm-stop");
    await expect.poll(() => formErrors(app).filter(Boolean)).toEqual([t.stopNotAccepted]);
    expect(q(app, "secure-connection").getAttribute("href")).toBe("/setup/connection");
    expect(q<WtButton>(app, "reconnect-first").disabled).toBe(false);
    expect(app.shadowRoot!.textContent).not.toContain(t.wipeUnavailable);
    expect(app.shadowRoot!.textContent).not.toContain(t.wipeInsecure);
    expect(app.shadowRoot!.textContent).not.toContain(t.stopped);

    refuseRead = true;
    await click(app, "start-again");
    await expect.poll(() => q(app, "start-again-refused")?.textContent).toBe(preStopRefusal);
    expect(q(app, "confirm-stop")).toBeNull();
    expect(stopRequests(requests)).toHaveLength(1);
  },
);

const stopReplyFailures = [
  [
    "no reply",
    () => {
      throw new TypeError("Failed to fetch");
    },
    true,
  ],
  ["an unreadable reply", () => new Response("Not Found", { status: 404 }), true],
  ["a success reply it cannot read", () => new Response("<html>"), true],
  ["an unknown failure", () => refusal("setup.provision_failed", 500), false],
] as const;

it.each(stopReplyFailures)(
  "a stop request with %s still offers Reconnect",
  async (_label, reply, unanswered) => {
    const { app, requests } = await mount({
      resolution: false,
      intercept(path) {
        if (path.endsWith("/resolution/stop")) return reply();
      },
    });
    await click(app, "start-again");
    await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
    await click(app, "confirm-stop");
    await expect
      .poll(() => formErrors(app).filter(Boolean))
      .toEqual([
        unanswered
          ? "The box's reply couldn't be read, so this setup may or may not have stopped. Press Reconnect to check."
          : "Request unsuccessful, please try again.",
      ]);
    expect(stopRequests(requests)).toHaveLength(1);
    expect(q(app, "confirm-stop")).toBeNull();
    expect(q<WtButton>(app, "reconnect-first").disabled).toBe(false);
    expect(app.shadowRoot!.textContent).not.toContain(initialOwnerStrings.en.stopped);
    expect(app.shadowRoot!.textContent).not.toContain("activation");
  },
);

it.each(stopReplyFailures)(
  "the read before stopping gets %s and sends no stop",
  async (_label, reply, unanswered) => {
    let reads = 0;
    const { app, requests } = await mount({
      resolution: false,
      intercept(path) {
        if (path.endsWith("/first-setup/resolution") && ++reads > 1) return reply();
      },
    });
    await expect.poll(() => q<WtButton>(app, "start-again")?.disabled).toBe(false);
    await click(app, "start-again");
    await expect
      .poll(() => formErrors(app).filter(Boolean))
      .toEqual([
        unanswered
          ? "The box's reply couldn't be read, so this page didn't stop this setup. Press Reconnect to try again."
          : "Request unsuccessful, please try again.",
      ]);
    expect(reads).toBe(2);
    expect(q(app, "confirm-stop")).toBeNull();
    expect(stopRequests(requests)).toEqual([]);
    expect(app.shadowRoot!.textContent).not.toContain(initialOwnerStrings.en.stopUnanswered);
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
    expect(q<WtButton>(app, "reconnect-first").disabled).toBe(false);
  },
);

it("a tab holding its key past activation, on the ordinary server, takes the stop path with no owner key sent", async () => {
  saveHeldKey();
  const t = initialOwnerStrings.en;
  const { app, requests } = await mount({
    resolution: false,
    intercept(path, _body, headers) {
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return Response.json({
          claimed: true,
          state: { ...initial, status: "committed", consumptionIntent: true },
        });
      if (path.endsWith("/resolution/stop")) return Response.json({ restarting: true });
    },
  });
  await expect.poll(() => q(app, "start-again")).not.toBeNull();
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  expect(q(app, "successor-heading")).toBeNull();
  await click(app, "confirm-stop");
  await expect.poll(() => app.shadowRoot!.textContent).toContain(t.stopped);
  expect(stopRequests(requests)).toHaveLength(1);
  expect(stopRequests(requests)[0]!.headers.has("X-Waitron-Setup-Owner")).toBe(false);
  expect(recoveryRequests(requests)).toEqual([]);
});

it("the stop confirmation says it cannot be undone and ends the setup for whoever is doing it", () => {
  const { en, es } = initialOwnerStrings;
  expect(en.stopAsk).toBe(
    "First this setup must be stopped. Stopping cannot be undone: it ends the setup for whoever is doing it, but deletes nothing. Cancel keeps everything as it is.",
  );
  expect(es.stopAsk).toBe(
    "Primero hay que detener esta configuración. Detenerla no se puede deshacer: termina la configuración para quien la esté haciendo, pero no borra nada. Cancelar lo deja todo como está.",
  );
  expect(en.stopConfirm).toBe("Stop this setup");
  expect(es.stopConfirm).toBe("Detener esta configuración");
  expect(en.stopped).toBe("This setup is stopped, and nothing is deleted.");
  expect(es.stopped).toBe("Esta configuración está detenida y no se ha borrado nada.");
  expect(en.stopNotAccepted).toBe(
    "The box didn't stop this setup, because the request didn't come from the box's own page over a secure connection. Nothing was changed. Set up the secure connection, then try again.",
  );
  expect(es.stopNotAccepted).toBe(
    "El servidor no ha detenido esta configuración, porque la petición no venía de la página del propio servidor con una conexión segura. No se ha cambiado nada. Configura la conexión segura y vuelve a intentarlo.",
  );
  expect(es.stopReadUnanswered).toBe(
    "No se ha podido leer la respuesta del servidor, así que esta página no ha detenido esta configuración. Pulsa «Reconectar» para volver a intentarlo.",
  );
  expect(es.stopUnanswered).toBe(
    "No se ha podido leer la respuesta del servidor, así que esta configuración puede haberse detenido o no. Pulsa «Reconectar» para comprobarlo.",
  );
});

it.each([
  ["en-GB", initialOwnerStrings.en.wipeFault, initialOwnerStrings.en.stopped],
  [
    "ca-ES-valencia",
    "Un error de Waitron impedix esborrar esta configuració. No s’ha canviat res.",
    "La configuració s’ha parat i no s’ha esborrat res.",
  ],
] as const)(
  "a stop the box refuses as Start again would draws the summary's refusal words in %s",
  async (locale, words, stopped) => {
    const { app, requests } = await mount({
      resolution: false,
      intercept(path) {
        if (path.endsWith("/resolution/stop"))
          return Response.json({ error: { code: "setup.not_ready", params: {} } }, { status: 409 });
      },
    });
    setLocale(locale);
    await app.updateComplete;
    await click(app, "start-again");
    await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
    await click(app, "confirm-stop");
    await expect.poll(() => q(app, "start-again-refused")?.textContent).toBe(words);
    expect(stopRequests(requests)).toHaveLength(1);
    expect(app.shadowRoot!.textContent).not.toContain(stopped);
    expect(q(app, "confirm-stop")).toBeNull();
  },
);

it.each([
  ["en-GB", initialOwnerStrings.en.heldChanged, initialOwnerStrings.en.stopped],
  [
    "ca-ES",
    "No s’ha executat aquesta petició. Pot ser que la configuració hagi canviat des de l’última lectura. Prem «Torna a connectar» per veure en quin punt es troba.",
    "La configuració s’ha aturat i no s’ha esborrat res.",
  ],
] as const)(
  "a stop refused setup.attempt_conflict says the setup changed in %s",
  async (locale, words, stopped) => {
    const { app } = await mount({
      resolution: false,
      intercept(path) {
        if (path.endsWith("/resolution/stop"))
          return Response.json(
            { error: { code: "setup.attempt_conflict", params: {} } },
            { status: 409 },
          );
      },
    });
    setLocale(locale);
    await app.updateComplete;
    await click(app, "start-again");
    await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
    await click(app, "confirm-stop");
    await expect.poll(() => formErrors(app).filter(Boolean)).toEqual([words]);
    expect(app.shadowRoot!.textContent).not.toContain(stopped);
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  },
);

it("the owner's tab, a tab holding its key, after another page stopped the setup, says this page no longer holds it and offers Start again", async () => {
  saveHeldKey();
  let stopped = false;
  const { app, requests } = await mount({
    resolution: false,
    intercept(path) {
      if (path.endsWith("/first-setup/abandon"))
        return Response.json(
          { error: { code: "setup.owner_required", params: {} } },
          { status: 409 },
        );
      if (path.endsWith("/first-setup/status") && stopped)
        return Response.json({ claimed: true, resolution: true });
    },
  });
  await expect.poll(() => q(app, "abandon-attempt")).not.toBeNull();
  await click(app, "abandon-attempt");
  await expect.poll(() => formErrors(app)).toContain(shellEn["shell.first_setup.owner_required"]);
  stopped = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "start-again")).not.toBeNull();
  expectEnabledRow(app, "start-again");
  expect(q(app, "recover-backup")).not.toBeNull();
  expect(q(app, "reconnect-first")).toBeNull();
  expect(q(app, "confirm-stop")).toBeNull();
  expect(stopRequests(requests)).toEqual([]);
});

it("after a stop, Reconnect answered from the repair page offers recovery without a second Stop", async () => {
  let stopped = false;
  const { app, requests } = await mount({
    resolution: false,
    intercept(path) {
      if (path.endsWith("/resolution/stop")) {
        stopped = true;
        return Response.json({ restarting: true });
      }
      if (path.endsWith("/first-setup/status") && stopped)
        return Response.json({ claimed: true, resolution: true });
    },
  });
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  await click(app, "confirm-stop");
  await expect.poll(() => app.shadowRoot!.textContent).toContain(initialOwnerStrings.en.stopped);
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "start-again")).not.toBeNull();
  expect(q(app, "recover-backup")).not.toBeNull();
  expect(q(app, "reconnect-first")).toBeNull();
  expect(stopRequests(requests)).toHaveLength(1);
});
