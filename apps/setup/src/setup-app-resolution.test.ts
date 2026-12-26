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
import { refusedCause } from "../test/held-database-browser.js";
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
      if (path.endsWith("/start-again/summary")) return Response.json({ reached: "named" });
      if (path.endsWith("/resolution/start-again")) return Response.json({ restarting: true });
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
/** Start again's confirmation is drawn once the box has said what Start again would delete. */
async function openStartAgain(app: SetupApp) {
  await userEvent.click(q<WtButton>(app, "start-again").shadowRoot!.querySelector("button")!);
  await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
}

it.each([
  ["a new tab", false],
  ["a tab holding the setup's key", true],
] as const)(
  "the repair page draws no password field and sends no password: %s",
  async (_name, held) => {
    if (held) saveHeldKey();
    const { app, requests } = await mount();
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
    if (!held) {
      await confirmStartAgain(app);
      await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
    }
    expect(requests.map((r) => JSON.stringify(r.body ?? null)).join()).not.toMatch(/password/i);
    expect(requests.some((r) => /\/(claim|resume|recover|provision)$/.test(r.path))).toBe(false);
  },
);

it("sends no Start again request until it is confirmed", async () => {
  const { app, requests } = await mount();
  await openStartAgain(app);
  expect(requests.some((r) => r.path.endsWith("/start-again"))).toBe(false);
  expect(q<WtButton>(app, "confirm-start-again").disabled).toBe(true);
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await app.updateComplete;
  await userEvent.click(
    q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
  );
  await expect.poll(() => requests.filter((r) => r.path.endsWith("/start-again"))).toHaveLength(1);
  expect(requests.find((r) => r.path.endsWith("/start-again"))!.body).toEqual({
    inspectionId: "a".repeat(64),
    revision: 1,
    ownerGeneration: 1,
  });
  await expect.poll(() => app.shadowRoot!.textContent).toContain("Reconnect");
  expect(requests.some((r) => /\/(claim|abandon|provision)$/.test(r.path))).toBe(false);
});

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
    "The setup database holds records that Waitron never deletes. An unfinished setup should hold none, so this is a fault in Waitron. Deleting this setup is not offered.",
  );
  expect(es.keptFault).toBe(
    "La base de datos de configuración guarda registros que Waitron nunca borra. Una configuración sin terminar no debería tener ninguno, así que es un fallo de Waitron. No se ofrece borrar esta configuración.",
  );
  expect(en.setupFinished).toBe("This setup already finished, so deleting it is not offered.");
  expect(es.setupFinished).toBe("Esta configuración ya terminó, así que no se ofrece borrarla.");
  expect(en.wipeUnavailable).toBe(
    "This box cannot confirm that deleting this setup is safe, so it is not offered.",
  );
  expect(es.wipeUnavailable).toBe(
    "Este servidor no puede confirmar que borrar esta configuración sea seguro, así que no se ofrece.",
  );
  expect(en.heldChanged).toBe("The setup changed after this page read it.");
  expect(es.heldChanged).toBe("La configuración cambió después de que esta página la leyera.");
  expect(en.setupDatabaseUnreadable).toBe("The previous setup process was unsuccessful.");
  expect(es.setupDatabaseUnreadable).toBe("El proceso de configuración anterior no tuvo éxito.");
  expect(initialOwnerStrings.en.retireConfirmed).toBe("Delete the old attempt and start again.");
  expect(initialOwnerStrings.en.restarting).toBe(
    "The old attempt is deleted. Reconnect to continue.",
  );
});

it.each(["en-GB", "es-ES"])(
  "in %s the confirmation says the attempt is deleted, and the page says so after Start again",
  async (locale) => {
    const t = initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
    const { app, requests } = await mount();
    setLocale(locale);
    await app.updateComplete;
    await openStartAgain(app);
    const section = q<HTMLElement>(app, "screen-first-owner");
    expect(q(app, "start-again-deletes").textContent!.trim()).toBe(
      `${t.heldLost} ${t.noInvoiceSent}`,
    );
    expect(q<HTMLInputElement>(app, "retire-confirmed").closest("label")!.textContent).toBe(
      t.retireConfirmed,
    );
    expect(section.textContent).not.toContain(t.restarting);
    await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
    await app.updateComplete;
    await userEvent.click(
      q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
    );
    await expect
      .poll(() => app.shadowRoot!.querySelector('[role="status"]')?.textContent)
      .toBe(t.restarting);
    expect(requests.filter((r) => r.path.endsWith("/start-again"))).toHaveLength(1);
  },
);

it.each(["en-GB", "es-ES"])(
  "with an empty setup database, the confirmation says what Start again deletes and that no invoice was sent, above the tick box, in %s",
  async (locale) => {
    const t = initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
    const { app } = await mount();
    setLocale(locale);
    await app.updateComplete;
    await openStartAgain(app);
    const deletes = q(app, "start-again-deletes");
    expect(deletes.textContent!.trim()).toBe(`${t.heldLost} ${t.noInvoiceSent}`);
    expect(
      deletes.compareDocumentPosition(q(app, "retire-confirmed")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  },
);

it.each(["occupied", "unknown", "corrupt"] as const)(
  "offers Start again beside a %s database, and asks the box what it deletes only on pressing",
  async (database) => {
    const { app, requests } = await mount({ inspection: { database, emptyDatabase: false } });
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(requests.some((r) => r.path.endsWith("/start-again/summary"))).toBe(false);
    await openStartAgain(app);
    expect(requests.filter((r) => r.path.endsWith("/start-again/summary"))).toHaveLength(1);
    expect(requests.some((r) => r.path.endsWith("/start-again"))).toBe(false);
  },
);

it("offers Start again beside a missing database, and pressing it draws what the setup reached", async () => {
  const { app, requests } = await mount({
    inspection: { database: "missing", emptyDatabase: false },
  });
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(requests.some((r) => r.path.endsWith("/start-again/summary"))).toBe(false);
  await userEvent.click(q<WtButton>(app, "start-again").shadowRoot!.querySelector("button")!);
  await expect.poll(() => q(app, "missing-reached")).not.toBeNull();
  expect(requests.filter((r) => r.path.endsWith("/start-again/summary"))).toHaveLength(1);
  expect(requests.some((r) => r.path.endsWith("/start-again"))).toBe(false);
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

it("offers no Start again while the setup cannot be read, and Reconnect reads it again", async () => {
  let reads = 0;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/resolution") && reads++ === 0)
        return Response.json({ error: { code: "setup.not_ready", params: {} } }, { status: 409 });
    },
  });
  expect(q(app, "start-again")).toBeNull();
  await click(app, "reconnect-first");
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

it("cancelling Start again sends nothing, and the next Start again opens with its tick box clear", async () => {
  const { app, requests } = await mount();
  await openStartAgain(app);
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await userEvent.click(
    q<WtButton>(app, "cancel-start-again").shadowRoot!.querySelector("button")!,
  );
  await app.updateComplete;
  expect(q(app, "confirm-start-again")).toBeNull();
  expect(requests.some((r) => r.path.endsWith("/start-again"))).toBe(false);
  await openStartAgain(app);
  expect(q<WtButton>(app, "confirm-start-again").disabled).toBe(true);
});

it("keeps retirement failures retryable and never reports them as a completed restart", async () => {
  let attempts = 0;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/start-again") && attempts++ === 0)
        return Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 });
    },
  });
  await openStartAgain(app);
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await userEvent.click(
    q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
  );
  await expect
    .poll(() =>
      [
        ...app.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>("wt-form-actions"),
      ].some((f) => Boolean(f.error)),
    )
    .toBe(true);
  expect(app.shadowRoot!.textContent).not.toContain(initialOwnerStrings.en.restarting);
  expect(q<WtButton>(app, "confirm-start-again").disabled).toBe(false);
  await userEvent.click(
    q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
  );
  await expect.poll(() => app.shadowRoot!.textContent).toContain(initialOwnerStrings.en.restarting);
});

it("does not publish a late retirement answer into a departed page", async () => {
  let answer!: (value: Response) => void;
  const { app, api, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/start-again"))
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
    },
  });
  const retirement = vi.spyOn(api, "startAgainFirstSetup");
  await openStartAgain(app);
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  const button = q<WtButton>(app, "confirm-start-again");
  button.dispatchEvent(new MouseEvent("click"));
  button.dispatchEvent(new MouseEvent("click"));
  await expect.poll(() => requests.filter((r) => r.path.endsWith("/start-again"))).toHaveLength(1);
  app.remove();
  answer(Response.json({ restarting: true }));
  await retirement.mock.results[0]!.value;
  await app.updateComplete;
  expect(app.shadowRoot!.textContent).not.toContain(initialOwnerStrings.en.restarting);
});

it("reports a failed Reconnect read", async () => {
  let reads = 0;
  const { app } = await mount({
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
    const { app, requests } = await mount();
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

it("the unfinished-deletion message is the owner's words, in English and Spanish", () => {
  expect(shellEn["shell.first_setup.start_again_incomplete"]).toBe(
    "Deletion interrupted. Reload the page to continue.",
  );
  expect(shellEs["shell.first_setup.start_again_incomplete"]).toBe(
    "Borrado interrumpido. Recarga la página para continuar.",
  );
});
it.each([
  ["setup.start_again_incomplete", "shell.first_setup.start_again_incomplete", "en-GB"],
  ["setup.start_again_incomplete", "shell.first_setup.start_again_incomplete", "es-ES"],
] as const)(
  "explains a refused Start again's %s (%s) on the repair page in %s",
  async (code, key, locale) => {
    const { app } = await mount({
      intercept(path) {
        if (path.endsWith("/start-again"))
          return Response.json({ error: { code, params: {} } }, { status: 409 });
      },
    });
    setLocale(locale);
    await app.updateComplete;
    await openStartAgain(app);
    await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
    await userEvent.click(
      q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
    );
    await expect
      .poll(() =>
        [
          ...app.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>("wt-form-actions"),
        ].map((f) => f.error),
      )
      .toContain(shellText(locale)[key]);
  },
);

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

const ownerHeader = "X-Waitron-Setup-Owner";
const startAgainRequests = <R extends { path: string }>(requests: R[]) =>
  requests.filter((r) => r.path.endsWith("/resolution/start-again"));
const summaryRequests = <R extends { path: string }>(requests: R[]) =>
  requests.filter((r) => r.path.endsWith("/start-again/summary"));
const readErrors = (app: SetupApp) =>
  [...app.shadowRoot!.querySelectorAll("[data-first-read-failed] [role=alert]")].map(
    (el) => el.textContent,
  );
const formErrors = (app: SetupApp) =>
  [...app.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>("wt-form-actions")].map(
    (f) => f.error,
  );
/** A damaged recovery-key record, as the box's summary says it, with Start again's confirmation open. */
async function damagedRecord(
  options: {
    locale?: string;
    /** Merged into every inspection read after the first send. */
    inspectionAfterSend?: Partial<FirstSetupInspection>;
    /** How many sends the box refuses `setup.attempt_conflict`. */
    refuseFlagged?: number;
  } = {},
) {
  let refusals = options.refuseFlagged ?? 0;
  let sent = false;
  const fixture = await mount({
    intercept(path) {
      if (path.endsWith("/start-again/summary"))
        return Response.json({ reached: "named", recoveryRecordDamaged: true });
      if (path.endsWith("/resolution/start-again")) {
        sent = true;
        if (refusals > 0) {
          refusals -= 1;
          return Response.json(
            { error: { code: "setup.attempt_conflict", params: {} } },
            { status: 409 },
          );
        }
      }
      if (path.endsWith("/resolution") && sent && options.inspectionAfterSend)
        return Response.json({ ...inspection, ...options.inspectionAfterSend });
    },
  });
  if (options.locale) {
    setLocale(options.locale);
    await fixture.app.updateComplete;
  }
  await openStartAgain(fixture.app);
  return fixture;
}
async function confirmDamagedRecord(app: SetupApp) {
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await app.updateComplete;
  await userEvent.click(
    q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
  );
}
async function cancelAtWarning() {
  const fixture = await damagedRecord();
  await userEvent.click(
    q<WtButton>(fixture.app, "cancel-start-again").shadowRoot!.querySelector("button")!,
  );
  await fixture.app.updateComplete;
  return fixture;
}

it.each(["en-GB", "es-ES"])(
  "a damaged recovery-key record's warning is shown above what Start again deletes, in %s",
  async (locale) => {
    const t = initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
    const { app, requests } = await damagedRecord({ locale });
    await app.updateComplete;
    const warning = q(app, "recovery-record-damaged");
    expect(warning.textContent).toBe(t.recoveryRecordDamaged);
    expect(
      warning.compareDocumentPosition(q(app, "start-again-deletes")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(q(app, "start-again-deletes").textContent!.trim()).toBe(
      `${t.heldLost} ${t.noInvoiceSent}`,
    );
    expect(q<HTMLInputElement>(app, "retire-confirmed").checked).toBe(false);
    expect(q<HTMLInputElement>(app, "retire-confirmed").closest("label")!.textContent).toBe(
      t.retireConfirmed,
    );
    expect(q(app, "cancel-start-again")).not.toBeNull();
    expect(q<WtButton>(app, "confirm-start-again").disabled).toBe(true);
    expect(startAgainRequests(requests)).toHaveLength(0);
  },
);

it("confirming sends the warning flag, with no owner header", async () => {
  const { app, requests } = await damagedRecord();
  await confirmDamagedRecord(app);
  await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
  const sent = startAgainRequests(requests)[0]!;
  expect(sent.body).toEqual({
    inspectionId: "a".repeat(64),
    revision: 1,
    ownerGeneration: 1,
    recoveryRecordDamagedShown: true,
  });
  expect(sent.headers.has(ownerHeader)).toBe(false);
  await expect.poll(() => app.shadowRoot!.textContent).toContain(initialOwnerStrings.en.restarting);
});

it("Cancel at the warning sends nothing", async () => {
  const { app, requests } = await damagedRecord();
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await userEvent.click(
    q<WtButton>(app, "cancel-start-again").shadowRoot!.querySelector("button")!,
  );
  await app.updateComplete;
  expect(q(app, "recovery-record-damaged")).toBeNull();
  expect(q(app, "confirm-start-again")).toBeNull();
  expect(startAgainRequests(requests)).toHaveLength(0);
});

it("Cancel at the warning lands on the page as it was, and Start again from there reads the box again and goes straight to the warning", async () => {
  const t = initialOwnerStrings.en;
  const { app, requests } = await cancelAtWarning();
  expect(app.shadowRoot!.querySelector("h1")!.textContent).toBe(t.interrupted);
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(q(app, "recover-backup")).not.toBeNull();
  expect(q(app, "abandon-attempt")).toBeNull();
  expect(summaryRequests(requests)).toHaveLength(1);

  await openStartAgain(app);
  expect(summaryRequests(requests)).toHaveLength(2);
  expect(q(app, "recovery-record-damaged").textContent).toBe(t.recoveryRecordDamaged);
  expect(q<HTMLInputElement>(app, "retire-confirmed").checked).toBe(false);
  await confirmDamagedRecord(app);
  await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
  const sent = startAgainRequests(requests)[0]!;
  expect(sent.body).toEqual({
    inspectionId: "a".repeat(64),
    revision: 1,
    ownerGeneration: 1,
    recoveryRecordDamagedShown: true,
  });
  expect(sent.headers.has(ownerHeader)).toBe(false);
  expect(requests.some((r) => /\/(recover|resume)$/.test(r.path))).toBe(false);
  await expect.poll(() => app.shadowRoot!.textContent).toContain(t.restarting);
});

it("a Start again on a readable record asks for no password and sends no damaged flag", async () => {
  const { app, requests } = await mount();
  await openStartAgain(app);
  expect(q(app, "recovery-record-damaged")).toBeNull();
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await userEvent.click(
    q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
  );
  await expect.poll(() => app.shadowRoot!.textContent).toContain(initialOwnerStrings.en.restarting);
  expect(startAgainRequests(requests)).toHaveLength(1);
  expect(startAgainRequests(requests)[0]!.body).toEqual({
    inspectionId: "a".repeat(64),
    revision: 1,
    ownerGeneration: 1,
  });
  expect(requests.some((r) => /\/(recover|resume)$/.test(r.path))).toBe(false);
});

it("the warning step draws neither Abandon nor Enter new setup details", async () => {
  const t = initialOwnerStrings.en;
  const { app } = await damagedRecord();
  expect(q(app, "abandon-attempt")).toBeNull();
  expect(q(app, "replace-attempt")).toBeNull();
  expect(app.shadowRoot!.textContent).not.toContain(t.abandon);
  expect(app.shadowRoot!.textContent).not.toContain(t.replace);
});

it.each([
  { name: "holding records", after: { database: "occupied", emptyDatabase: false } },
  { name: "missing", after: { database: "missing", emptyDatabase: false } },
] as const)(
  "a refused Start again at the warning closes it and says the setup changed; Start again then reads the page as it now is, with the database $name",
  async ({ name, after }) => {
    const { app, requests } = await damagedRecord({
      refuseFlagged: 1,
      inspectionAfterSend: after,
    });
    await confirmDamagedRecord(app);
    await expect.poll(() => formErrors(app)).toContain(initialOwnerStrings.en.heldChanged);
    for (const test of ["recovery-record-damaged", "confirm-start-again", "abandon-attempt"])
      expect(app.shadowRoot!.querySelector(`[data-test=${test}]`), test).toBeNull();
    expect(app.shadowRoot!.querySelector("h1")!.textContent).toBe(
      initialOwnerStrings.en.interrupted,
    );
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner).toBeUndefined();
    expect(startAgainRequests(requests)).toHaveLength(1);
    await userEvent.click(q<WtButton>(app, "start-again").shadowRoot!.querySelector("button")!);
    if (name === "missing") await expect.poll(() => q(app, "missing-reached")).not.toBeNull();
    else await expect.poll(() => q(app, "recovery-record-damaged")).not.toBeNull();
    expect(startAgainRequests(requests)).toHaveLength(1);
  },
);

const damagedSteps = {
  "the warning": () => damagedRecord(),
  "the page after Cancel at the warning": () => cancelAtWarning(),
};
it.each(Object.keys(damagedSteps) as (keyof typeof damagedSteps)[])(
  "Reconnect from %s lands on the page as it is, signed out, with Start again offered",
  async (step) => {
    const t = initialOwnerStrings.en;
    const { app } = await damagedSteps[step]();
    await click(app, "reconnect-first");
    await expect
      .poll(() => app.shadowRoot!.querySelector<WtButton>("[data-test=start-again]")?.disabled)
      .toBe(false);
    expect(app.shadowRoot!.querySelector("h1")!.textContent).toBe(t.interrupted);
    for (const name of ["confirm-start-again", "abandon-attempt", "replace-attempt"])
      expect(app.shadowRoot!.querySelector(`[data-test=${name}]`), name).toBeNull();
    expect(app.shadowRoot!.textContent).not.toContain(t.retired);
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner).toBeUndefined();
  },
);

/** The summary the box answers on pressing Start again with the setup database present. */
const presentSummary = { reached: "claimed" };
async function presentDatabase(
  options: {
    /** The summary's answer for each read, counted from 0; the summary itself when undefined. */
    summary?: (read: number) => Response | Promise<Response> | undefined;
    /** Merged into every inspection read. */
    inspection?: Partial<FirstSetupInspection>;
    /** The answer to each Start again, counted from 0; the default answer when undefined. */
    startAgain?: (send: number) => Response | Promise<Response> | undefined;
  } = {},
) {
  let startAgainSends = 0;
  let summaryReads = 0;
  const fixture = await mount({
    inspection: options.inspection,
    intercept(path) {
      if (path.endsWith("/start-again/summary"))
        return options.summary?.(summaryReads++) ?? Response.json(presentSummary);
      if (path.endsWith("/resolution/start-again") && options.startAgain) {
        const answer = options.startAgain(startAgainSends++);
        if (answer) return answer;
      }
    },
  });
  await expect
    .poll(() => fixture.app.shadowRoot!.querySelector("[data-test=start-again]"))
    .not.toBeNull();
  return fixture;
}
const click = (app: SetupApp, name: string) =>
  userEvent.click(q<WtButton>(app, name).shadowRoot!.querySelector("button")!);
/** Start again reads the inspection and the summary before it draws anything. */
const pressStartAgain = (app: SetupApp) => click(app, "start-again");

const refusal = (code: string, status: number) =>
  Response.json({ error: { code, params: {} } }, { status });

it.each(["en-GB", "es-ES"])(
  "with the database present, a summary read on pressing Start again refused with a code the page has no words for draws the general error words, in %s",
  async (locale) => {
    const words = shellText(locale)["shell.provision.failed"];
    const { app, requests } = await presentDatabase({
      summary: (read) => (read === 0 ? refusal("server.internal", 500) : undefined),
    });
    setLocale(locale);
    await app.updateComplete;
    await pressStartAgain(app);
    await expect.poll(() => formErrors(app).filter(Boolean)).toEqual([words]);
    expect(app.shadowRoot!.querySelector("[data-test=confirm-start-again]")).toBeNull();
    expect(startAgainRequests(requests)).toEqual([]);
  },
);

it("with the database present, a second click on Start again's outer element while the summary is being read reads the box and the summary once", async () => {
  const held: ((response: Response) => void)[] = [];
  const { app, requests } = await presentDatabase({
    summary: () => new Promise<Response>((done) => held.push(done)),
  });
  const reads = (suffix: string) => requests.filter((r) => r.path.endsWith(suffix)).length;
  const inspections = reads("/first-setup/resolution");
  q(app, "start-again").dispatchEvent(new MouseEvent("click"));
  await expect.poll(() => reads("/start-again/summary")).toBe(1);
  q(app, "start-again").dispatchEvent(new MouseEvent("click"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  for (const done of held) done(Response.json(presentSummary));
  await expect
    .poll(() => app.shadowRoot!.querySelector("[data-test=confirm-start-again]"))
    .not.toBeNull();
  expect(reads("/first-setup/resolution")).toBe(inspections + 1);
  expect(reads("/start-again/summary")).toBe(1);
});

it("with the database present, Cancel clicked on its outer element while Confirm's send is in flight keeps the confirmation open and draws the send's answer", async () => {
  let answer: (response: Response) => void = () => undefined;
  const { app, requests } = await presentDatabase({
    startAgain: () => new Promise<Response>((done) => (answer = done)),
  });
  await pressStartAgain(app);
  await expect
    .poll(() => app.shadowRoot!.querySelector("[data-test=confirm-start-again]"))
    .not.toBeNull();
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await app.updateComplete;
  await click(app, "confirm-start-again");
  await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
  q(app, "cancel-start-again").dispatchEvent(new MouseEvent("click"));
  answer(refusal("server.internal", 500));
  await expect
    .poll(() => formErrors(app).filter(Boolean))
    .toEqual([shellEn["shell.provision.failed"]]);
  expect(app.shadowRoot!.querySelector("[data-test=retire-confirmed]")).not.toBeNull();
  expect(app.shadowRoot!.querySelector("[data-test=confirm-start-again]")).not.toBeNull();
  expect(startAgainRequests(requests)).toHaveLength(1);
});

it.each(["en-GB", "es-ES"])(
  "with the database present and holding records, Start again is offered and, once pressed, says what Start again deletes and that no invoice was sent, in %s",
  async (locale) => {
    const t = initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
    const { app, requests } = await presentDatabase({
      inspection: { database: "occupied", emptyDatabase: false },
    });
    setLocale(locale);
    await app.updateComplete;
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    expect(app.shadowRoot!.querySelector("[data-test=start-again-refused]")).toBeNull();
    expect(app.shadowRoot!.textContent).not.toContain(t.wipeUnavailable);
    await pressStartAgain(app);
    await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
    expect(q(app, "start-again-deletes").textContent!.trim()).toBe(
      `${t.heldLost} ${t.noInvoiceSent}`,
    );
    const order = [
      q(app, "start-again-deletes"),
      q(app, "retire-confirmed"),
      q(app, "cancel-start-again"),
      q(app, "confirm-start-again"),
    ];
    for (const [index, element] of order.slice(1).entries())
      expect(
        order[index]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
        String(index),
      ).toBeTruthy();
    expect(startAgainRequests(requests)).toEqual([]);
    await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
    await app.updateComplete;
    await click(app, "confirm-start-again");
    await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
    expect(startAgainRequests(requests)[0]!.body).toEqual({
      inspectionId: "a".repeat(64),
      revision: 1,
      ownerGeneration: 1,
    });
    expect(startAgainRequests(requests)[0]!.headers.has(ownerHeader)).toBe(false);
    await expect.poll(() => app.shadowRoot!.textContent).toContain(t.restarting);
  },
);

it.each(["en-GB", "es-ES"])(
  "a setup database holding rows in a table other than the venue's is offered Start again, with the same words, in %s",
  async (locale) => {
    const t = initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
    const { app } = await presentDatabase({
      inspection: { database: "no-venue-rows", emptyDatabase: false },
    });
    setLocale(locale);
    await app.updateComplete;
    expect(q<WtButton>(app, "start-again").disabled).toBe(false);
    await pressStartAgain(app);
    await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
    expect(q(app, "start-again-deletes").textContent!.trim()).toBe(
      `${t.heldLost} ${t.noInvoiceSent}`,
    );
  },
);

it("a refused Start again from the held confirmation closes it and says the setup changed, with Start again offered again and nobody signed in", async () => {
  const { app, requests } = await presentDatabase({
    inspection: { database: "occupied", emptyDatabase: false },
    startAgain: (send) => (send === 0 ? refusal("setup.attempt_conflict", 409) : undefined),
  });
  await pressStartAgain(app);
  await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await app.updateComplete;
  await click(app, "confirm-start-again");
  await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
  await expect
    .poll(() => formErrors(app).filter(Boolean))
    .toEqual([initialOwnerStrings.en.heldChanged]);
  expect(app.shadowRoot!.querySelector("[data-test=confirm-start-again]")).toBeNull();
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner).toBeUndefined();
  expect(requests.some((r) => r.path.endsWith("/resolution/recover"))).toBe(false);
});

const DISK_FULL = {
  "en-GB":
    "The box's disk is full, so Waitron cannot save anything. The box can clear old logs and crash reports when it restarts. If the disk is still full afterwards, Waitron cannot free more space on its own. Reinstalling Waitron erases the box's data, including sales. Only data in a backup can be restored afterwards.",
  "es-ES":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Al arrancar, el servidor puede eliminar registros e informes de fallos antiguos. Si después el disco sigue lleno, Waitron no puede liberar más espacio por sí solo. Reinstalar Waitron borra los datos del servidor, incluidas las ventas. Después, solo se pueden restaurar los datos guardados en una copia de seguridad.",
} as const;
const DISK_FULL_RESTART_UNKNOWN = {
  "en-GB":
    "The box's disk is full, so Waitron cannot save anything. Reinstalling Waitron erases the box's data, including sales. Only data in a backup can be restored afterwards.",
  "es-ES":
    "El disco del servidor está lleno, así que Waitron no puede guardar nada. Reinstalar Waitron borra los datos del servidor, incluidas las ventas. Después, solo se pueden restaurar los datos guardados en una copia de seguridad.",
} as const;
const diskFull = (params: Record<string, unknown> = { restartDeletesLogs: true }) =>
  Response.json({ error: { code: "storage.disk_full", params } }, { status: 507 });

/** Opens the Start-again confirmation and confirms it. */
async function confirmStartAgain(app: SetupApp) {
  await openStartAgain(app);
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await userEvent.click(
    q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
  );
}

it.each(["en-GB", "es-ES"] as const)(
  "a full-disk answer without the field says nothing about restarting, in %s",
  async (locale) => {
    const { app } = await mount({
      intercept(path) {
        if (path.endsWith("/start-again")) return diskFull({});
      },
    });
    setLocale(locale);
    await app.updateComplete;
    await confirmStartAgain(app);
    await expect.poll(() => formErrors(app)).toContain(DISK_FULL_RESTART_UNKNOWN[locale]);
    expect(formErrors(app).join(" ")).not.toMatch(/restart/i);
    expect(formErrors(app).join(" ")).not.toMatch(/reinici/i);
  },
);

it.each(["en-GB", "es-ES"] as const)(
  "a Start again refused storage.disk_full says the disk is full, in %s",
  async (locale) => {
    const { app } = await mount({
      intercept(path) {
        if (path.endsWith("/start-again")) return diskFull();
      },
    });
    setLocale(locale);
    await app.updateComplete;
    await openStartAgain(app);
    await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
    await userEvent.click(
      q<WtButton>(app, "confirm-start-again").shadowRoot!.querySelector("button")!,
    );
    await expect.poll(() => formErrors(app)).toContain(DISK_FULL[locale]);
  },
);

it("with the database present, a summary read refused storage.disk_full says the disk is full", async () => {
  const { app } = await presentDatabase({
    summary: (read) => (read === 0 ? diskFull() : undefined),
  });
  await pressStartAgain(app);
  await expect.poll(() => formErrors(app)).toContain(DISK_FULL["en-GB"]);
  expect(app.shadowRoot!.querySelector("[data-test=confirm-start-again]")).toBeNull();
});

it("with the database present, a summary read refused storage.disk_full without the field says nothing about restarting", async () => {
  const { app } = await presentDatabase({
    summary: (read) => (read === 0 ? diskFull({}) : undefined),
  });
  await pressStartAgain(app);
  await expect.poll(() => formErrors(app)).toContain(DISK_FULL_RESTART_UNKNOWN["en-GB"]);
});

it("a damaged record's Start again refused storage.disk_full says the disk is full and keeps the confirmation open", async () => {
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/start-again/summary"))
        return Response.json({ reached: "named", recoveryRecordDamaged: true });
      if (path.endsWith("/resolution/start-again")) return diskFull();
    },
  });
  await openStartAgain(app);
  expect(q(app, "recovery-record-damaged")).not.toBeNull();
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await app.updateComplete;
  await click(app, "confirm-start-again");
  await expect.poll(() => formErrors(app)).toContain(DISK_FULL["en-GB"]);
  expect(q(app, "confirm-start-again")).not.toBeNull();
  expect(q(app, "recovery-record-damaged")).not.toBeNull();
  expect(startAgainRequests(requests)).toHaveLength(1);
  expect(startAgainRequests(requests)[0]!.headers.has(ownerHeader)).toBe(false);
});

it("the repair page's inspection read refused storage.disk_full says the disk is full", async () => {
  const { api } = wizardApi({
    claimed: true,
    intercept(path) {
      if (path.endsWith("/resolution")) return diskFull();
    },
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
  await expect.poll(() => q(app, "screen-first-owner")).not.toBeNull();
  await expect.poll(() => readErrors(app)).toContain(DISK_FULL["en-GB"]);
});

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
    .toBe("This page could not check the setup status.");
  expect(q(app, "screen-first-owner")).toBeNull();
});

it("a readable JSON record with an invalid setup envelope offers neither, and says why", async () => {
  const t = initialOwnerStrings.en;
  const { app, requests } = await mount({
    inspection: { pair: "invalid", revision: null, ownerGeneration: null },
  });
  for (const name of ["start-again", "recover-backup"])
    expect(q<WtButton>(app, name)?.disabled ?? true, name).toBe(true);
  expect(q(app, "start-again-refused").textContent).toBe(t.wipeUnavailable);
  q(app, "start-again")?.dispatchEvent(new MouseEvent("click"));
  q(app, "recover-backup")?.dispatchEvent(new MouseEvent("click"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(summaryRequests(requests)).toEqual([]);
  expect(startAgainRequests(requests)).toEqual([]);
  expect(requests.some((r) => r.path.endsWith("/recover"))).toBe(false);
});

it.each(["en-GB", "es-ES"] as const)(
  "after Start again the heading is First setup, in %s",
  async (locale) => {
    const t = initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
    const { app, requests } = await mount();
    setLocale(locale);
    await app.updateComplete;
    await confirmStartAgain(app);
    await expect.poll(() => startAgainRequests(requests)).toHaveLength(1);
    await expect
      .poll(() => app.shadowRoot!.querySelector("[role=status]")?.textContent)
      .toBe(t.restarting);
    expect(app.shadowRoot!.querySelector("h1")!.textContent).toBe(t.heading);
  },
);

/** Every button on the page that reads Start again, whichever step drew it. */
const startAgainButtons = (app: SetupApp) =>
  [...app.shadowRoot!.querySelectorAll("wt-button")].filter(
    (button) => button.textContent!.trim() === initialOwnerStrings.en.startAgain,
  );
const startAgainStates: Record<string, () => Promise<SetupApp>> = {
  closed: async () => (await presentDatabase()).app,
  "confirmation open": async () => {
    const { app } = await presentDatabase();
    await openStartAgain(app);
    return app;
  },
  "with an error": async () => {
    const { app } = await presentDatabase({
      summary: (read) => (read === 0 ? refusal("server.internal", 500) : undefined),
    });
    await pressStartAgain(app);
    await expect.poll(() => formErrors(app).filter(Boolean)).toHaveLength(1);
    return app;
  },
  busy: async () => {
    const { app } = await presentDatabase({ startAgain: () => new Promise<Response>(() => {}) });
    await confirmStartAgain(app);
    await expect.poll(() => q<WtButton>(app, "cancel-start-again")?.disabled).toBe(true);
    return app;
  },
  refused: async () => {
    const { app } = await presentDatabase({ summary: () => refusedCause("setup-finished") });
    await pressStartAgain(app);
    await expect.poll(() => q(app, "start-again-refused")).not.toBeNull();
    return app;
  },
  "missing database": async () => {
    const { app } = await mount({ inspection: { database: "missing", emptyDatabase: false } });
    await pressStartAgain(app);
    await expect.poll(() => q(app, "missing-reached")).not.toBeNull();
    return app;
  },
  "Recover's confirmation open": async () => {
    const { app } = await presentDatabase();
    await click(app, "recover-backup");
    await expect.poll(() => q(app, "confirm-recover")).not.toBeNull();
    return app;
  },
};
it.each(Object.keys(startAgainStates))(
  "at most one Start again button is drawn in every state: %s",
  async (state) => {
    const app = await startAgainStates[state]!();
    await app.updateComplete;
    expect(startAgainButtons(app).length).toBeLessThanOrEqual(1);
  },
);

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

it("a refused Start again draws its message once: the send, with the confirmation open", async () => {
  const words = shellEn["shell.provision.failed"];
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/resolution/start-again")) return failed();
    },
  });
  await openStartAgain(app);
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed"));
  await click(app, "confirm-start-again");
  await expect.poll(() => timesDrawn(app, words)).toBeGreaterThan(0);
  await app.updateComplete;
  expect(timesDrawn(app, words)).toBe(1);
});

it("a refused Start again draws its message once: the read of what it would delete", async () => {
  const words = shellEn["shell.provision.failed"];
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/start-again/summary")) return failed();
    },
  });
  await click(app, "start-again");
  await expect.poll(() => timesDrawn(app, words)).toBeGreaterThan(0);
  await app.updateComplete;
  expect(timesDrawn(app, words)).toBe(1);
});

it("a refused Start again draws its message once: the box says the setup finished", async () => {
  const t = initialOwnerStrings.en;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/start-again/summary")) return refusedCause("setup-finished");
    },
  });
  await click(app, "start-again");
  await expect.poll(() => timesDrawn(app, t.setupFinished)).toBeGreaterThan(0);
  await app.updateComplete;
  expect(timesDrawn(app, t.setupFinished)).toBe(1);
});

// No page path stores an owner beside a pending claim (every write of claimPending: true drops the
// owner), so the saved key is forced into that shape to reach the held error's guard.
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

const touchOrOverlap = (a: DOMRect, b: DOMRect) =>
  a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
const repairButtonBoxes = (app: SetupApp) =>
  [...app.shadowRoot!.querySelectorAll<WtButton>("wt-button")].map((button) => ({
    name: button.getAttribute("data-test")!,
    box: button.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
  }));
function expectNoButtonsOverlap(app: SetupApp) {
  const boxes = repairButtonBoxes(app);
  expect(boxes.length).toBeGreaterThanOrEqual(2);
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(touchOrOverlap(a.box, b.box), `${a.name} touches ${b.name}`).toBe(false);
}
const repairStates = {
  offer: {},
  "database missing": { inspection: { database: "missing", emptyDatabase: false } },
  "Start again confirmation": { open: "confirm-start-again", press: "start-again" },
  "Recover confirmation": { open: "confirm-recover", press: "recover-backup" },
  "database missing, its ask open": {
    inspection: { database: "missing", emptyDatabase: false },
    open: "confirm-start-again",
    press: "start-again",
  },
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
        if (state.press) {
          await click(app, state.press);
          await expect.poll(() => q(app, state.open!)).not.toBeNull();
        }
        await app.updateComplete;
        await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
        expect(innerWidth).toBe(375);
        expectNoButtonsOverlap(app);
      } finally {
        await page.viewport(previous[0]!, previous[1]!);
      }
    });

it("the repair page's words for a setup this page cannot carry on and an uncertain attempt, in English and Spanish", () => {
  expect(shellEn["shell.first_setup.owner_required"]).toBe(
    "The box no longer lets this page carry this setup on.",
  );
  expect(shellEs["shell.first_setup.owner_required"]).toBe(
    "El servidor ya no deja que esta página continúe esta configuración.",
  );
  expect(shellEn["shell.first_setup.attempt_uncertain"]).toBe("Setup was interrupted.");
  expect(shellEs["shell.first_setup.attempt_uncertain"]).toBe("Se interrumpió la configuración.");
});

const ATTEMPT_INVALID_EN =
  "Waitron cannot read or save part of what it keeps about this setup, so this step cannot go on.";
it("says why an unreadable or unsavable setup cannot continue, in English and Spanish", () => {
  expect(shellEn["shell.first_setup.attempt_invalid"]).toBe(ATTEMPT_INVALID_EN);
  expect(shellEs["shell.first_setup.attempt_invalid"]).toBe(
    "Waitron no puede leer o guardar parte de lo que conserva sobre esta configuración, así que este paso no puede seguir.",
  );
});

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
  await expect.poll(() => q<WtButton>(app, "start-again")?.disabled).toBe(false);
  expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
  expect(shownErrors(app)).toEqual([]);
});

it("a Start again summary the page cannot read shows the words beside Start again and Recover from backup", async () => {
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/start-again/summary")) return Response.json({ reached: "unknown" });
    },
  });
  await click(app, "start-again");
  await expect
    .poll(() => shownErrors(app))
    .toEqual(["This page could not read what would be deleted. No deletion request was sent."]);
  expect(q(app, "confirm-start-again")).toBeNull();
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  expect(q<WtButton>(app, "recover-backup").disabled).toBe(false);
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
    expect(q(app, "confirm-start-again")).toBeNull();
    expect(summaryRequests(requests)).toEqual([]);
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
    expect(startAgainRequests(requests)).toEqual([]);
  });

it("Recover from backup on the ordinary server asks to stop the setup first", async () => {
  const { app, requests } = await mount({ resolution: false });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "confirm-stop")).not.toBeNull();
  expect(q(app, "confirm-recover")).toBeNull();
  expect(summaryRequests(requests)).toEqual([]);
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
          ? "The box gave no readable reply to the stop request. It is unclear whether the setup stopped."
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
          ? "The box gave no readable reply when this page checked the setup. No stop was sent."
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
  expect(q(app, "confirm-start-again")).toBeNull();
  await click(app, "confirm-stop");
  await expect.poll(() => app.shadowRoot!.textContent).toContain(t.stopped);
  expect(stopRequests(requests)).toHaveLength(1);
  expect(stopRequests(requests)[0]!.headers.has("X-Waitron-Setup-Owner")).toBe(false);
  expect(summaryRequests(requests)).toEqual([]);
});

it("the stop confirmation says it cannot be undone and ends the setup for whoever is doing it", () => {
  const { en, es } = initialOwnerStrings;
  expect(en.stopAsk).toBe(
    "First this setup must be stopped. Stopping cannot be undone: it ends the setup for whoever is doing it, but deletes nothing. After Reconnect, Start again and Recover from backup show what they would delete before they delete anything. Cancel keeps everything as it is.",
  );
  expect(es.stopAsk).toBe(
    "Primero hay que detener esta configuración. Detenerla no se puede deshacer: termina la configuración para quien la esté haciendo, pero no borra nada. Después de reconectar, Empezar de nuevo y Recuperar desde una copia muestran lo que borrarían antes de borrar nada. Cancelar lo deja todo como está.",
  );
  expect(en.stopConfirm).toBe("Stop this setup");
  expect(es.stopConfirm).toBe("Detener esta configuración");
  expect(en.stopped).toBe(
    "This setup is stopped, and nothing is deleted. Reconnect: then Start again and Recover from backup show what they would delete before they delete anything.",
  );
  expect(es.stopped).toBe(
    "Esta configuración está detenida y no se ha borrado nada. Reconecta: después, Empezar de nuevo y Recuperar desde una copia muestran lo que borrarían antes de borrar nada.",
  );
  expect(en.stopNotAccepted).toBe(
    "The box did not accept a stop from this page, so nothing changed. It stops a setup only from its own page over a secure connection, so from this page Start again and Recover from backup are refused the same way.",
  );
  expect(es.stopNotAccepted).toBe(
    "El servidor no aceptó detener la configuración desde esta página, así que no cambió nada. Solo la detiene desde su propia página con una conexión segura, así que desde esta página Empezar de nuevo y Recuperar desde una copia se rechazan igual.",
  );
  expect(es.stopReadUnanswered).toBe(
    "El servidor no dio una respuesta legible al consultar la configuración. No se envió ninguna solicitud para detenerla.",
  );
  expect(es.stopUnanswered).toBe(
    "El servidor no dio una respuesta legible a la solicitud de detener la configuración. No se sabe si se detuvo.",
  );
});

it.each([
  ["en-GB", initialOwnerStrings.en.wipeFault, initialOwnerStrings.en.stopped],
  [
    "ca-ES-valencia",
    "Un error de Waitron impedix esborrar la configuració.",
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
    "La configuració ha canviat des que aquesta pàgina la va llegir.",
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

it("on the repair page Start again goes straight to what it deletes", async () => {
  const { app, requests } = await mount({ resolution: true });
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
  expect(q(app, "confirm-stop")).toBeNull();
  expect(stopRequests(requests)).toEqual([]);
});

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
  await reconnect(app);
  await expect.poll(() => q(app, "start-again")).not.toBeNull();
  expect(q<WtButton>(app, "start-again").disabled).toBe(false);
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
  expect(q(app, "confirm-stop")).toBeNull();
  expect(stopRequests(requests)).toEqual([]);
});

it("after a stop, Reconnect answered from the repair page goes straight to what Start again deletes", async () => {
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
  await reconnect(app);
  await expect.poll(() => q(app, "start-again")).not.toBeNull();
  await click(app, "start-again");
  await expect.poll(() => q(app, "confirm-start-again")).not.toBeNull();
  expect(stopRequests(requests)).toHaveLength(1);
});
