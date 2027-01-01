import { certificateVenue } from "./screens/cert-screen.js";
import replies from "../../../packages/fiscal-verifactu/src/testing/aeat-replies.json";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { es as setupEs } from "./i18n/strings.js";
import { page, userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { VENUE_SETUP_COUNTRY_PACKS } from "@waitron/country-packs";
import { actionRefusal } from "./widgets/test-helpers.js";
import { SetupApp } from "./setup-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import { shellCa, shellEn } from "./i18n/strings/shell.js";
import { initialOwnerCa, initialOwnerStrings } from "./i18n/initial-owner-strings.js";
import { venue, initial, wizardApi } from "../test/first-setup-browser.js";
const mounted: HTMLElement[] = [];
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  mounted.splice(0).forEach((el) => el.remove());
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  for (const key of ["tab", "return", "result", "signed-in"])
    sessionStorage.removeItem("waitron-setup-cloud-" + key);
  await new Promise((resolve) => setTimeout(resolve, 0));
});
async function mountLive(options: Parameters<typeof wizardApi>[0] = {}, retained = initial) {
  return mount({
    ...options,
    intercept(path, body, headers) {
      const reply = options.intercept?.(path, body, headers);
      if (path.endsWith("/claim") && reply)
        return Promise.resolve(reply).then(async (response) => {
          if (response.ok) retained = (await response.clone().json()).state;
          return response;
        });
      if (reply) return reply;
      if (path.endsWith("/preparation")) return clockResponse(body, retained);
      if (path.endsWith("/candidates")) {
        retained = {
          ...retained,
          status: "consumption-intent",
          consumptionIntent: true,
          revision: retained.revision + 1,
        };
        return Response.json({ state: retained });
      }
      if (path.endsWith("/request"))
        return Response.json({
          attemptId: retained.attemptId,
          modules: [{ module: "fiscal-verifactu", request: publicRequest }],
        });
      if (path.endsWith("/input"))
        return Response.json({ state: { ...retained, revision: retained.revision + 1 } });
    },
  });
}
async function mount(options: Parameters<typeof wizardApi>[0] = {}) {
  const fixture = wizardApi(options);
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  mounted.push(host);
  const app = new SetupApp();
  app.api = fixture.api;
  host.append(app);
  await app.updateComplete;
  return { app, ...fixture };
}
function emit(app: SetupApp, name: string, detail?: unknown) {
  app
    .shadowRoot!.querySelector("main")!
    .dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}
async function screen(app: SetupApp, name: string) {
  await expect
    .poll(() => app.shadowRoot!.querySelector(`[data-test=screen-${name}]`))
    .not.toBeNull();
  const el = app.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    `[data-test=screen-${name}]`,
  )!;
  await el.updateComplete;
  return el;
}
async function liveVenue(app: SetupApp, mode = "live") {
  await screen(app, "mode");
  emit(app, "setup-patch", { patch: { mode, venue } });
  emit(app, "setup-goto", { screen: "venue" });
  await screen(app, "venue");
  emit(app, "setup-advance");
}

it("a refused Provision stays a form refusal", async () => {
  const { app } = await mountLive({
    intercept(path) {
      if (path.endsWith("/fiscal-test"))
        return Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 });
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-patch", {
    patch: { aeatCert: { pfxBase64: "certificate", passphrase: "password" } },
  });
  emit(app, "setup-goto", { screen: "email" });
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  const owner = await screen(app, "first-owner");
  await expect.poll(() => owner.querySelector("wt-form-actions")?.error).toBeTruthy();
  expect(owner.querySelector("[data-first-read-failed]")).toBeNull();
});
it("retries a refused passphrase on the same claimed Live setup from Review", async () => {
  let attempts = 0;
  const { app, requests } = await mountLive({
    intercept(path) {
      if (path.endsWith("/fiscal-test") && ++attempts === 1)
        return Response.json(
          {
            error: {
              code: "setup.certificate_refused",
              params: { field: "passphrase", reason: "passphrase_wrong" },
            },
          },
          { status: 422 },
        );
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  const claims = requests.filter((r) => r.path.endsWith("/claim"));
  expect(claims).toHaveLength(1);
  expect(claims[0]!.body).toMatchObject({ venue });
  emit(app, "setup-patch", {
    patch: {
      aeatCert: { pfxBase64: "certificate", passphrase: "certificate password" },
    },
  });
  emit(app, "setup-goto", { screen: "email" });
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  await expect.poll(() => attempts).toBe(1);
  expect(actionRefusal(await screen(app, "review"))?.textContent).toContain(
    "The certificate password is incorrect.",
  );
  emit(app, "setup-goto", { screen: "cert" });
  const cert = await screen(app, "cert");
  await userEvent.fill(nativeInput(cert, "passphrase"), "corrected");
  clickStep(cert, "next");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  await screen(app, "done");
  expect(requests.filter((r) => r.path.endsWith("/fiscal-test")).at(-1)?.body).toMatchObject({
    firstSetup: { attemptId: initial.attemptId },
    aeatCert: { passphrase: "corrected" },
  });
  const read = requests.find((r) => r.path.endsWith("/fiscal-test"))!;
  expect(read.headers.get("X-Waitron-Setup-Attempt")).toBe(initial.attemptId);
  expect(read.body).toEqual({
    mode: "live",
    firstSetup: { attemptId: initial.attemptId, revision: 1 },
    aeatCert: { pfxBase64: "certificate", passphrase: "certificate password" },
  });
  expect(requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
  expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).not.toContain(venue.admin.password);
});

it.each([
  ["en", "English"],
  ["ca", "Catalan"],
  ["ca-ES-valencia", "Valencian"],
])(
  "sends the chosen %s working language in the real Live claim request",
  async (staffLanguage, label) => {
    const { app, requests } = await mount();
    await screen(app, "mode");
    emit(app, "setup-patch", { patch: { mode: "live", venue } });
    emit(app, "setup-goto", { screen: "venue" });
    const form = await screen(app, "venue");
    const picker = page.elementLocator(
      form.shadowRoot!.querySelector("[data-test=staffLanguage]")!,
    );
    await picker.getByRole("combobox").click();
    await picker.getByRole("option", { name: label, exact: true }).click();
    await form.updateComplete;
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!.click();
    await expect.poll(() => requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
    expect(requests.find((r) => r.path.endsWith("/claim"))!.body).toMatchObject({
      venue: { staffLanguage, invoiceLocales: ["es-ES"] },
    });
  },
);
/** How the claim refuses a configuration import as a new taxpayer under the export's own tax ID
 * (`freezeConfiguration` in apps/server/src/boot.ts). */
const sameTaxIdRefusal = () =>
  Response.json(
    { error: { code: "setup.request_invalid", params: { field: "taxId" } } },
    { status: 400 },
  );
async function importShop(app: SetupApp, newTaxpayer = true) {
  await screen(app, "mode");
  emit(app, "setup-patch", {
    patch: { mode: "live", venue, configurationImport: true, newTaxpayer },
  });
  emit(app, "setup-goto", { screen: "venue" });
  await screen(app, "venue");
  emit(app, "setup-advance");
}
const claims = <T extends { path: string }>(requests: T[]) =>
  requests.filter((r) => r.path.endsWith("/claim"));

it.each([
  ["ca-ES", "No s’ha pogut completar la sol·licitud. Torna-ho a provar.", "Torna a connectar"],
  [
    "ca-ES-valencia",
    "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
    "Torna a connectar",
  ],
  ["eu-ES", "Eragiketak huts egin du, saiatu berriro.", "Konektatu berriro"],
])("keeps Reconnect after an unknown claim refusal in %s", async (locale, words, reconnect) => {
  let claimed = false;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/claim")) {
        claimed = true;
        return sameTaxIdRefusal();
      }
      if (claimed && path.endsWith("/first-setup/status")) return Response.json({ claimed: true });
    },
  });
  const previous = currentLocale();
  try {
    await screen(app, "mode");
    setLocale(locale);
    await importShop(app);
    const owner = await screen(app, "first-owner");
    await expect.poll(() => ownerWords(owner)).toBe(words);
    expect(owner.querySelector("[data-test=reconnect-first]")?.textContent?.trim()).toBe(reconnect);
  } finally {
    setLocale(previous);
  }
});

it("paints the first owner's secure connection link with the brand text colour", async () => {
  const { app } = await mount({ claimed: true, resolution: false });
  const owner = await screen(app, "first-owner");
  app.style.setProperty("--wt-color-primary-text", "rgb(7, 8, 9)");
  const link = owner.querySelector<HTMLAnchorElement>("[data-test=secure-connection]")!;
  expect(getComputedStyle(link).color).toBe("rgb(7, 8, 9)");
});

it("returns to editable details after confirming an internal code refusal left no claim", async () => {
  let refused = false;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/claim") && !refused) {
        refused = true;
        return Response.json(
          { error: { code: "setup.request_invalid", params: { field: "fullSeriesCode" } } },
          { status: 400 },
        );
      }
    },
  });
  await liveVenue(app);
  await expect.poll(() => claims(requests)).toHaveLength(1);
  const form = await screen(app, "venue");
  expect(form).toHaveProperty(
    "errorMessage",
    "This box didn't accept these details. Check them and try again.",
  );
  emit(app, "setup-advance");
  await screen(app, "cert");
  expect(claims(requests)).toHaveLength(2);
});

it("sends a venue detail the claim refuses back under the field it names, and Next claims again", async () => {
  let refusals = 0;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/claim") && refusals++ === 0) return sameTaxIdRefusal();
    },
  });
  await importShop(app);
  await expect.poll(() => claims(requests)).toHaveLength(1);
  const form = await screen(app, "venue");
  const input = form.shadowRoot!.querySelector<
    HTMLElement & { error: string; updateComplete: Promise<unknown> }
  >("[data-test=taxId]")!;
  await expect.poll(() => input.hasAttribute("invalid")).toBe(true);
  expect(input.error).toBe("Check the tax ID. A new business needs its own.");
  expect(app.shadowRoot!.querySelector("[data-test=screen-first-owner]")).toBeNull();
  expect(
    (form.shadowRoot!.querySelector("[data-test=next]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(false);

  emit(app, "setup-patch", { patch: { venue: { taxId: "B76365782" } } });
  emit(app, "setup-advance");
  await screen(app, "cert");
  expect(claims(requests)).toHaveLength(2);
});
it.each([
  ["says a setup is claimed", () => Response.json({ claimed: true })],
  ["cannot be read", () => Promise.reject(new TypeError("network unavailable"))],
])(
  "keeps a refused claim on the owner step when the box's status %s",
  async (_, status: () => Response | Promise<Response>) => {
    let claimed = false;
    const { app, requests } = await mount({
      intercept(path) {
        if (path.endsWith("/claim")) {
          claimed = true;
          return sameTaxIdRefusal();
        }
        if (claimed && path.endsWith("/first-setup/status")) return status();
      },
    });
    await importShop(app);
    const owner = await screen(app, "first-owner");
    await expect.poll(() => ownerWords(owner)).toBe("Request unsuccessful, please try again.");
    expect(app.shadowRoot!.querySelector("[data-test=screen-venue]")).toBeNull();
    expect(claims(requests)).toHaveLength(1);
  },
);
it.each(["refused claim", "retry"])("replacing an abandoned setup: %s", async (scenario) => {
  let attempts = 0;
  let abandoned = false;
  const { app, requests } = await mountLive({
    intercept(path) {
      if (path.endsWith("/abandon")) {
        abandoned = true;
        return Response.json({
          state: {
            ...initial,
            venue: { ...initial.venue, admin: { ...initial.venue.admin, locale: "es-ES" } },
            status: "abandoned",
            revision: 2,
          },
        });
      }
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: venue.taxId, legalName: "Certificate Company" });
      if (path.endsWith("/claim") && abandoned) {
        if (scenario === "refused claim") return sameTaxIdRefusal();
        const state = {
          ...initial,
          attemptId: "bd185bdc-b7dd-4abb-991a-a9c3d613d38f",
          revision: ++attempts,
        };
        return Response.json({ state, capability: "B".repeat(43), ownerGeneration: 1 });
      }
      if (path.endsWith("/fiscal-test") && attempts === 1)
        return Response.json({ status: "uncertain" });
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-goto", { screen: "venue" });
  const owner = await screen(app, "first-owner");
  owner.querySelector<HTMLElement>("[data-test=abandon-attempt]")!.click();
  await expect.poll(() => owner.querySelector("[data-test=replace-attempt]")).not.toBeNull();
  owner.querySelector<HTMLElement>("[data-test=replace-attempt]")!.click();
  await screen(app, "admin");
  emit(app, "setup-patch", { patch: { venue } });
  emit(app, "setup-goto", { screen: "venue" });
  const replacementCert = await screen(app, "cert");
  await selectCertificate(replacementCert, "replacement");
  clickStep(replacementCert, "next");
  const details = await screen(app, "venue");
  expect(nativeInput(details, "legalName").value).toBe(venue.legalName);
  emit(app, "setup-advance");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  await expect.poll(() => claims(requests)).toHaveLength(2);
  expect(claims(requests)[1]?.body).not.toHaveProperty("venue.admin.locale");
  if (scenario === "retry") {
    clickStep(await screen(app, "review"), "provision");
    await screen(app, "done");
    expect(requests.filter((r) => r.path.endsWith("/fiscal-test"))).toHaveLength(2);
    expect(
      requests.find((r) => r.path.endsWith("/provision"))?.headers.get("X-Waitron-Setup-Attempt"),
    ).toBe(claims(requests)[2]?.headers.get("X-Waitron-Setup-Attempt"));
    return;
  }
  const refused = await screen(app, "first-owner");
  await expect.poll(() => ownerWords(refused)).toBe("Request unsuccessful, please try again.");
  expect(app.shadowRoot!.querySelector("[data-test=screen-venue]")).toBeNull();
});
it.each(["demo", "prepare"])("keeps %s free of custody claims", async (mode) => {
  const { app, requests } = await mount();
  await liveVenue(app, mode);
  await screen(app, mode === "prepare" ? "email" : "review");
  expect(
    requests.filter((r) => r.path.endsWith("/claim") || r.path.endsWith("/offerings")),
  ).toEqual([]);
});
it("skips the owner activation flow when the host offers none", async () => {
  const { app, requests } = await mount({ offering: false });
  await liveVenue(app);
  await screen(app, "cert");
  expect(requests.filter((r) => r.path.endsWith("/offerings"))).toHaveLength(1);
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
});
it.each([
  ["releaseBlocked", "The box's time is earlier than this Waitron release."],
  ["rangeBlocked", "The date is outside the range Waitron supports."],
  [
    "minute_not_later",
    "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
  ],
  ["minute_in_use", "The venue cannot be started. This is a fault in Waitron."],
] as const)("explains %s on Review", async (reason, words) => {
  const { app } = await mountLive({
    developmentMode: true,
    intercept(path, body) {
      if (path.endsWith("/preparation")) return clockResponse(body, initial, true, reason);
      if (path.endsWith("/candidates"))
        return Response.json(
          { error: { code: "sif.allocation_invalid", params: { reason } } },
          { status: 409 },
        );
    },
  });
  await liveVenue(app);
  await screen(app, "review");
  emit(app, "provision-requested");
  await expect
    .poll(() => {
      const review = app.shadowRoot!.querySelector<HTMLElement>("[data-test=screen-review]");
      return review && actionRefusal(review)?.textContent?.trim();
    })
    .toBe(words);
});

it.each(["taken minute", "lost reply", "history error"])(
  "checks selection after a %s",
  async (failure) => {
    let selections = 0;
    const { app, requests } = await mountLive({
      developmentMode: true,
      intercept(path) {
        if (path.endsWith("/candidates") && ++selections === 1) {
          if (failure === "lost reply") throw new TypeError("lost reply");
          const params =
            failure === "history error"
              ? { reason: "history_invalid" }
              : { reason: "minute_in_use", remainingMs: 100, recheckInMs: 100 };
          return Response.json(
            { error: { code: "sif.allocation_invalid", params } },
            { status: 409 },
          );
        }
      },
    });
    await liveVenue(app);
    await screen(app, "review");
    emit(app, "provision-requested");
    if (failure === "taken minute") await screen(app, "done");
    else
      await expect
        .poll(() =>
          requests
            .filter((r) => /\/(candidates|status)$/.test(r.path))
            .slice(-2)
            .map((r) => r.path),
        )
        .toEqual(["/setup-api/first-setup/candidates", "/setup-api/first-setup/status"]);
    expect(selections).toBe(failure === "taken minute" ? 2 : 1);
  },
);

it("claims development Live and activates from Review with no certificate or email", async () => {
  const { app, requests } = await mountLive({ developmentMode: true });
  await liveVenue(app);
  await screen(app, "review");
  expect(requests.filter((r) => r.path.endsWith("/offerings"))).toHaveLength(1);
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
  expect(app.shadowRoot!.querySelector("[data-test=screen-cert]")).toBeNull();
  expect(app.shadowRoot!.querySelector("[data-test=screen-email]")).toBeNull();
  expect(requests.some((r) => r.path.endsWith("/candidates"))).toBe(false);
  emit(app, "provision-requested");
  await screen(app, "done");
  expect(
    requests
      .filter((r) => /\/(candidates|input|provision)$/.test(r.path))
      .map((r) => r.path.split("/").pop()),
  ).toEqual(["candidates", "input", "provision"]);
  const body = requests.find((r) => r.path.endsWith("/provision"))!.body as Record<string, unknown>;
  expect(body).toMatchObject({ mode: "live", firstSetup: { attemptId: initial.attemptId } });
  expect(body.aeatCert).toBeUndefined();
  expect(body.email).toBeUndefined();
  expect(requests.filter((r) => r.path.endsWith("/fiscal-test"))).toEqual([]);
});

it("with no venue name pending, asks the box for discovery once, when it loads, and not at Provision", async () => {
  const { app, requests } = await mountLive({ developmentMode: true });
  const openings = () => requests.filter((r) => r.path === "/setup-api/discovery").length;
  await liveVenue(app);
  await screen(app, "review");
  expect(openings()).toBe(1);
  emit(app, "provision-requested");
  await screen(app, "done");
  expect(openings()).toBe(1);
});
type Intercept = NonNullable<Parameters<typeof wizardApi>[0]>["intercept"];
/** Claims in one tab, closes it, and opens a second tab holding the first one's saved key. */
async function reloadHoldingKey(intercept?: Intercept, retained?: typeof initial) {
  const first = await mount();
  await liveVenue(first.app);
  await screen(first.app, "cert");
  first.app.remove();
  await expect
    .poll(async () =>
      (await navigator.locks.query()).held?.some(
        (lock) => lock.name === `waitron:first-setup:attempt:${initial.attemptId}`,
      ),
    )
    .toBe(false);
  return retained
    ? mountLive({ claimed: true, intercept }, retained)
    : mount({ claimed: true, intercept });
}
const ownerStatus = (state: Record<string, unknown>): NonNullable<Intercept> =>
  function (path, _body, headers) {
    if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
      return Response.json({ claimed: true, state: { ...initial, ...state } });
  };
const firstSetupPaths = (requests: { path: string }[]) =>
  requests.map((r) => r.path).filter((path) => path.startsWith("/setup-api/first-setup/"));
const enabled = (owner: HTMLElement, name: string) =>
  (owner.querySelector(`[data-test=${name}]`) as (HTMLElement & { disabled: boolean }) | null)
    ?.disabled === false;

it.each(["claimed", "consumption-intent"])(
  "a reload with a saved key carries on to the next step, sends no password, and claims and activates nothing again (%s)",
  async (status) => {
    const { app, requests } = await reloadHoldingKey(ownerStatus({ status }));
    await screen(app, "cert");
    expect(firstSetupPaths(requests)).toEqual([
      "/setup-api/first-setup/status",
      "/setup-api/first-setup/status",
      "/setup-api/first-setup/offerings",
    ]);
    expect(requests.filter((r) => r.headers.has("X-Waitron-Setup-Owner"))).toHaveLength(1);
    expect(JSON.stringify(requests.map((r) => r.body))).not.toContain(venue.admin.password);
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).not.toContain(venue.admin.password);
    emit(app, "setup-goto", { screen: "review" });
    await screen(app, "review");
  },
);
it.each(["claimed", "consumption-intent"])(
  "a reloaded tab reports a failed next-step read and Reconnect carries on (%s)",
  async (status) => {
    let resume!: (reply: Response) => void;
    const next = new Promise<Response>((resolve) => {
      resume = resolve;
    });
    let offeringReads = 0;
    const { app, requests } = await reloadHoldingKey(function (path, body, headers) {
      if (path.endsWith("/offerings") && ++offeringReads === 1)
        return new Response(null, { status: 503 });
      if (path.endsWith("/offerings")) return next;
      return ownerStatus({ status })!(path, body, headers);
    });
    const owner = await screen(app, "first-owner");
    await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
    const words = owner.querySelector("[data-first-read-failed] [role=alert]")!.textContent;
    expect(words).toBe("This page couldn't read the next step of this setup. Try again.");
    owner.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => owner.querySelector("wt-placeholder")).not.toBeNull();
    expect(getComputedStyle(owner.querySelector(".read-list-shapes")!).borderTopWidth).toBe("0px");
    resume(Response.json({ modules: [{ module: "fiscal-verifactu", version: "0.0.0" }] }));
    await screen(app, "cert");
    expect(offeringReads).toBe(2);
    expect(
      requests.filter((r) => r.path.endsWith("/claim") || r.path.endsWith("/provision")),
    ).toEqual([]);
  },
);
it("shows why details cannot be edited when a reloaded tab returns from the certificate screen, and Reconnect carries on", async () => {
  const { app, requests } = await reloadHoldingKey(ownerStatus({ status: "claimed" }));
  await screen(app, "cert");
  emit(app, "setup-goto", { screen: "venue" });
  const owner = await screen(app, "first-owner");
  const words = owner.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
  expect(words).toBe("This setup has already started, so its details can't be changed.");
  expect(enabled(owner, "abandon-attempt")).toBe(true);
  owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
  await screen(app, "cert");
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
});
it("the words for a reloaded tab whose next-step read fails, and for frozen details, in Spanish", async () => {
  try {
    let offeringReads = 0;
    const { app } = await reloadHoldingKey(function (path, body, headers) {
      if (path.endsWith("/offerings") && ++offeringReads === 1)
        return new Response(null, { status: 503 });
      return ownerStatus({ status: "claimed" })!(path, body, headers);
    });
    setLocale("es-ES");
    const owner = await screen(app, "first-owner");
    await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
    await app.updateComplete;
    expect(owner.querySelector("[data-first-read-failed] [role=alert]")!.textContent).toBe(
      "Esta página no ha podido leer el siguiente paso de esta configuración. Vuelve a intentarlo.",
    );
    owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
    await screen(app, "cert");
    emit(app, "setup-goto", { screen: "venue" });
    const frozen = await screen(app, "first-owner");
    expect(frozen.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error).toBe(
      "Esta configuración ya ha empezado, así que sus datos no se pueden cambiar.",
    );
  } finally {
    setLocale("en-GB");
  }
});
it("a tab holding its key that reaches the box through the connection screen's Continue carries on", async () => {
  let keylessReads = 0;
  const { app, requests } = await reloadHoldingKey(function (path, _body, headers) {
    if (path.endsWith("/discovery")) return Response.json({ caDownloadAvailable: true });
    if (path.endsWith("/first-setup/status") && !headers.has("X-Waitron-Setup-Owner"))
      return Response.json({ claimed: ++keylessReads > 1 });
  });
  const connection = await screen(app, "connection");
  await new Promise((resolve) => setTimeout(resolve, 0));
  connection.dispatchEvent(
    new CustomEvent("connection-continue", { bubbles: true, composed: true }),
  );
  await screen(app, "cert");
  expect(requests.filter((r) => r.path.endsWith("/offerings"))).toHaveLength(1);
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
});
it.each(["claimed", "consumption-intent"])(
  "deliberately: a reload with a saved key at %s carries on when the setup database was deleted under the running server; the next server start shows the repair page",
  async (status) => {
    const { app, requests } = await reloadHoldingKey(function (path, body, headers) {
      if (path.endsWith("/first-setup/resolution"))
        return Response.json({
          version: 2,
          inspectionId: "a".repeat(64),
          pair: "valid",
          database: "missing",
          revision: 1,
          ownerGeneration: 1,
          emptyDatabase: false,
          artifacts: [],
        });
      return ownerStatus({ status })!(path, body, headers);
    });
    await screen(app, "cert");
    expect(requests.filter((r) => r.path.endsWith("/first-setup/resolution"))).toEqual([]);
  },
);
it("a reload while the box is on its repair page reads the inspection and offers Start again", async () => {
  const { app, requests } = await reloadHoldingKey(function (path, _body, headers) {
    if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
      return Response.json({
        claimed: true,
        resolution: true,
        salesReadable: true,
        unsentRecords: 2,
      });
  });
  const owner = await screen(app, "first-owner");
  expect(owner.textContent).toContain("2 invoice records on this box");
  const row = owner.querySelector("wt-choice-row[data-test=start-again]")!;
  expect(row.closest("[inert]")).toBeNull();
  await expect.poll(() => row.shadowRoot?.querySelector("button")?.disabled).toBe(false);
  expect(requests.filter((r) => r.path.endsWith("/first-setup/resolution"))).toHaveLength(1);
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
});
it.each(["reload", "Reconnect"])(
  "%s before restart waits for the replacement pack when the held setup is complete",
  async (entry) => {
    let complete = entry === "reload";
    const { app, requests } = await reloadHoldingKey((...args) =>
      ownerStatus({ status: complete ? "complete" : "publication" })(...args),
    );
    if (!complete) {
      const owner = await screen(app, "first-owner");
      complete = true;
      owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
    }
    const done = await screen(app, "done");
    expect(done).toHaveProperty("replacementEmail", initial.venue.admin.email);
    expect(requests.some((r) => r.path.endsWith("/provision"))).toBe(false);
  },
);
it.each(["activation-started", "committed", "publication"])(
  "a reload after a failed activation draws Start again and Recover from backup, and no Finish setup (%s)",
  async (status) => {
    const { app, requests } = await reloadHoldingKey(ownerStatus({ status }));
    const owner = await screen(app, "first-owner");
    await expect.poll(() => enabled(owner, "start-again")).toBe(true);
    expect(enabled(owner, "recover-backup")).toBe(true);
    const reconnect = owner.querySelector("[data-test=reconnect-first]")!;
    expect(reconnect.getBoundingClientRect().right).toBe(owner.getBoundingClientRect().right);
    expect(owner.textContent).not.toContain("Finish setup");
    expect(
      requests.filter((r) => r.path.endsWith("/claim") || r.path.endsWith("/provision")),
    ).toEqual([]);
  },
);
it.each([
  ["abandoned", false],
  ["abandoned", true],
  ["uncertain", false],
  ["uncertain", true],
] as const)(
  "a reload of an abandoned or uncertain attempt reports lost control and offers Start again (%s, consumed %s)",
  async (status, consumptionIntent) => {
    const { app } = await reloadHoldingKey(ownerStatus({ status, consumptionIntent }));
    const owner = await screen(app, "first-owner");
    await expect.poll(() => enabled(owner, "start-again")).toBe(true);
    expect(owner.textContent).toContain(
      "This page no longer controls this setup, so it can't continue it. This setup may have been continued or stopped from another page or device.",
    );
    expect(owner.textContent).not.toContain("resolve the incident");
  },
);
it.each(["en-GB", "es-ES"])(
  "beside Start again, the words about losing control of setup name no button (%s)",
  async (locale) => {
    try {
      const { app } = await reloadHoldingKey(ownerStatus({ status: "abandoned" }));
      setLocale(locale);
      const owner = await screen(app, "first-owner");
      await expect.poll(() => enabled(owner, "start-again")).toBe(true);
      const words = owner.querySelector("[data-test=owner-required]")!.textContent!;
      expect(words).toBe(
        locale === "es-ES"
          ? setupEs["shell.first_setup.owner_required"]
          : "This page no longer controls this setup, so it can't continue it. This setup may have been continued or stopped from another page or device.",
      );
    } finally {
      setLocale("en-GB");
    }
  },
);
it.each([false, true])(
  "a refused saved key shows the appropriate page without claiming again (stopped %s)",
  async (resolution) => {
    const { app, requests } = await reloadHoldingKey(function (path, _body, headers) {
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return Response.json(
          { error: { code: "setup.owner_required", params: {} } },
          { status: 403 },
        );
      if (path.endsWith("/first-setup/status"))
        return Response.json({ claimed: true, resolution, mayHaveSales: false });
    });
    const owner = await screen(app, "first-owner");
    if (resolution) await expect.poll(() => enabled(owner, "start-again")).toBe(true);
    await expect
      .poll(() => owner.textContent)
      .toContain(
        resolution
          ? "Setup stopped before it finished"
          : "This page no longer controls this setup, so it can't continue it. This setup may have been continued or stopped from another page or device.",
      );
    expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
  },
);

it("ignores a late offering answer after navigation, before sending any claim", async () => {
  let release!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/offerings")) return pending;
    },
  });
  await liveVenue(app);
  await screen(app, "first-owner");
  emit(app, "setup-goto", { screen: "mode" });
  await screen(app, "mode");
  release(Response.json({ modules: [{ module: "fiscal-verifactu", version: "0.0.0" }] }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await app.updateComplete;
  expect(app.shadowRoot!.querySelector("[data-test=screen-mode]")).not.toBeNull();
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
});
it("checks saved ownership again on connection Continue", async () => {
  let checks = 0;
  const fixture = wizardApi({
    intercept(path) {
      if (path.endsWith("/first-setup/status")) return Response.json({ claimed: ++checks > 1 });
      if (path.endsWith("/discovery")) return Response.json({ caDownloadAvailable: true });
    },
  });
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  mounted.push(host);
  const app = new SetupApp();
  app.api = fixture.api;
  host.append(app);
  const connection = await screen(app, "connection");
  await new Promise((resolve) => setTimeout(resolve, 0));
  connection.dispatchEvent(
    new CustomEvent("connection-continue", { bubbles: true, composed: true }),
  );
  await screen(app, "first-owner");
  expect(
    fixture.requests.filter((r) => r.path.endsWith("/claim") || r.path.endsWith("/provision")),
  ).toEqual([]);
});

it("shows the duplicate-tab refusal without discarding the original owner's proof", async () => {
  const first = await mount();
  await liveVenue(first.app);
  await screen(first.app, "cert");
  const saved = sessionStorage.getItem(FIRST_SETUP_SESSION_KEY);
  const second = await mount({ claimed: true });
  const recovery = await screen(second.app, "first-owner");
  expect(
    (recovery.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
  ).toContain(
    "This request wasn't carried out. This setup may have changed after this page last read it. Reload this page to see how far this setup has got.",
  );
  expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toBe(saved);
  expect(first.app.shadowRoot!.querySelector("[data-test=screen-cert]")).not.toBeNull();
  expect(second.requests.filter((request) => request.path.endsWith("/claim"))).toEqual([]);
});

it.each(["committed", "publication"])(
  "retries unchanged Provision after a known failure in %s",
  async (status) => {
    let failed = false;
    const { app, requests } = await mountLive({
      intercept(path, _body, headers) {
        if (path.endsWith("/certificate/inspect"))
          return Response.json({ taxId: venue.taxId, legalName: venue.legalName });
        if (path.endsWith("/provision") && !failed) {
          failed = true;
          return Response.json({ error: { code: "server.internal" } }, { status: 500 });
        }
        if (failed && path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
          return Response.json({
            claimed: true,
            state: { ...initial, status, consumptionIntent: true, revision: 7 },
          });
      },
    });
    const cert = await certificateFirst(app);
    await selectCertificate(cert, "retry");
    clickStep(cert, "next");
    await screen(app, "venue");
    emit(app, "setup-patch", { patch: { email: testEmail } });
    emit(app, "setup-goto", { screen: "review" });
    clickStep(await screen(app, "review"), "provision");
    await expect.poll(() => failed).toBe(true);
    await expect
      .poll(() =>
        app
          .shadowRoot!.querySelector("setup-provisioning-screen")
          ?.shadowRoot?.querySelector("[data-test=retry]"),
      )
      .toBeTruthy();
    const retry = await screen(app, "provisioning");
    expect(retry.shadowRoot!.textContent).toContain("Request unsuccessful, please try again.");
    clickStep(retry, "retry");
    await screen(app, "done");
    const calls = requests.filter((r) => r.path.endsWith("/provision"));
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual({
      ...(calls[0]!.body as object),
      firstSetup: { attemptId: initial.attemptId, revision: 7 },
    });
    expect(requests.filter((r) => r.path.endsWith("/fiscal-test"))).toHaveLength(1);
  },
);

const activationReplies = [
  {
    name: "publication finishes after 90 seconds without leaving the waiting page",
    status: "publication",
    finishes: 90,
    reply: () => Promise.reject(new TypeError("lost response")),
    resultWords: "Recovery pack",
  },
  {
    name: "publication finishes after 5 seconds without leaving the waiting page",
    status: "publication",
    finishes: 5,
    reply: () => Promise.reject(new TypeError("lost response")),
    resultWords: "Recovery pack",
  },
  {
    name: "keeps recovery after a lost reply even when Reconnect sees publication",
    status: "publication",
    reply: () => Promise.reject(new TypeError("lost response")),
    resultWords: "First setup was interrupted",
  },
  {
    name: "returns to interrupted setup if the restart check finds the unfinished attempt",
    status: "publication",
    offline: true,
    reply: () => Promise.reject(new TypeError("lost response")),
    resultWords: "First setup was interrupted",
  },
  {
    name: "reads back a completed activation after a lost response and offers no second activation",
    status: "complete",
    reply: () => Promise.reject(new TypeError("lost response")),
    resultWords: "Recovery pack",
  },
  {
    name: "waits for trading after the setup routes disappear with the reply",
    status: "complete",
    gone: true,
    reply: () => Promise.reject(new TypeError("lost response")),
    resultWords: "Recovery pack",
  },
  {
    name: "reads back an unfinished activation after a 500 and offers no second activation",
    status: "activation-started",
    reply: () => Response.json({ error: { code: "server.internal" } }, { status: 500 }),
    resultWords: "First setup was interrupted",
  },
] as const;

const publicRequest = {
  kind: "waitron-hour-setup",
  status: "selected",
  identity: "0CRHE",
  input: {
    allocation: {
      installationIdentity: "0CRHE",
      series: [
        { code: "A-0CRHE", purpose: "standard" },
        { code: "FF-0CRHE", purpose: "full" },
        { code: "R-0CRHE", purpose: "corrective" },
      ],
    },
  },
};
const instant = Date.parse("2026-10-18T12:30:00Z");
function clockResponse(_body: unknown, retained: typeof initial, online = true, blocked = "") {
  return Response.json({
    state: retained,
    preparation:
      (_body as { proposal: { action: string } }).proposal.action === "clock-challenge"
        ? { id: "challenge" }
        : {
            id: "comparison",
            clock: {
              usable: (online
                ? ["box", "browser", "internet"]
                : blocked === "same_machine"
                  ? ["box"]
                  : ["box", "browser"]
              ).map((source) => ({
                source,
                lowerMs: instant,
                upperMs: instant,
              })),
              unavailable: online
                ? []
                : [
                    ...(blocked === "same_machine"
                      ? [{ source: "browser", result: "unavailable", reason: blocked }]
                      : []),
                    { source: "internet", result: "unavailable", reason: "offline" },
                  ],
              secondClock: blocked !== "same_machine",
              disagreement: false,
              releaseBlocked: blocked === "releaseBlocked",
              rangeBlocked: blocked === "rangeBlocked",
            },
          },
  });
}
async function checkActivationReply(scenario: (typeof activationReplies)[number]) {
  const { status, reply, resultWords } = scenario;
  let offline = "offline" in scenario;
  let retained = { ...initial };
  const { app, requests } = await mount({
    intercept(path, _body, headers) {
      if (path.endsWith("/preparation")) return clockResponse(_body, retained);
      if (path.endsWith("/candidates")) {
        retained = {
          ...retained,
          status: "consumption-intent",
          consumptionIntent: true,
          revision: 3,
        };
        return Response.json({ state: retained });
      }
      if (path.endsWith("/request"))
        return Response.json({
          attemptId: initial.attemptId,
          modules: [{ module: "fiscal-verifactu", request: publicRequest }],
        });
      if (path.endsWith("/input")) {
        retained = { ...retained, revision: 4 };
        return Response.json({ state: retained });
      }
      if (path.endsWith("/provision")) {
        retained = { ...retained, status, revision: 7 };
        return reply();
      }
      if (offline && retained.status === "publication" && path.endsWith("/first-setup/status")) {
        offline = false;
        throw new TypeError("connection lost during restart");
      }
      if (retained.status === "complete") {
        if (path === "/health")
          return Response.json({ ok: true, startedAt: "2026-12-22T09:00:00Z" });
        if (path === "/setup-api/status" || "gone" in scenario)
          return new Response(null, { status: 404 });
      }
      if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
        return Response.json({ claimed: true, busy: "finishes" in scenario, state: retained });
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-patch", {
    patch: {
      aeatCert: {
        pfxBase64: "public-test-cert",
        passphrase: "certificate password",
      },
    },
  });
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  expect(
    requests.filter((r) =>
      /\/(reconfirm|node-key|recovery-document|recovery-document-kept|enrol|current-master)$/.test(
        r.path,
      ),
    ),
  ).toEqual([]);
  if (status === "publication") {
    const waiting = await screen(app, "done");
    expect(waiting.shadowRoot!.textContent).not.toContain("Setup complete");
    Object.assign(waiting, { pollIntervalMs: 40 });
    const elapsed = vi.spyOn(performance, "now");
    const start = performance.now();
    const polls = (suffix: string) => requests.filter((r) => r.path.endsWith(suffix)).length;
    const checks = polls("/setup-api/status");
    const reads = polls("/first-setup/status");
    try {
      elapsed.mockReturnValue(start + 5000);
      await expect.poll(() => polls("/setup-api/status")).toBeGreaterThan(checks);
      expect.soft(waiting.shadowRoot!.textContent).toContain("Provisioning… Keep this page open.");
      if (!("finishes" in scenario) || scenario.finishes === 90) {
        elapsed.mockReturnValue(start + 60000);
        if ("finishes" in scenario) {
          await expect.poll(() => polls("/first-setup/status")).toBeGreaterThan(reads + 1);
          expect(waiting.isConnected).toBe(true);
          expect(waiting.shadowRoot!.textContent).toContain(
            "This is taking longer than usual. Keep this page open so it can keep checking.",
          );
          elapsed.mockReturnValue(start + 90000);
        } else {
          const stopped = await screen(app, "first-owner");
          const reconnect = stopped.querySelector("[data-test=reconnect-first]")!;
          await expect
            .poll(() => {
              const line = stopped
                .querySelector("wt-form-actions")
                ?.shadowRoot?.querySelector("[role=alert]");
              return (
                line && reconnect.getBoundingClientRect().top - line.getBoundingClientRect().bottom
              );
            })
            .toBe(12);
          const line = stopped
            .querySelector("wt-form-actions")!
            .shadowRoot!.querySelector("[role=alert]")!;
          const previous = stopped.querySelector("[data-test=recover-backup]")!;
          expect(line.getBoundingClientRect().top - previous.getBoundingClientRect().bottom).toBe(
            16,
          );
        }
      }
      if ("finishes" in scenario) {
        retained = { ...retained, status: "complete" };
        await expect
          .poll(() => waiting.shadowRoot!.querySelector("wt-input")?.type)
          .toBe("password");
        expect(polls("/provision")).toBe(1);
        return;
      }
    } finally {
      elapsed.mockRestore();
    }
    if ("offline" in scenario) {
      const interrupted = await screen(app, "first-owner");
      await expect.poll(() => interrupted.textContent).toContain(resultWords);
      expect(requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
      return;
    }
  }
  if (status === "complete") {
    const done = await screen(app, "done");
    expect(done.shadowRoot!.querySelector("wt-input")).toBeNull();
    await expect.poll(() => done.shadowRoot!.textContent).toContain(resultWords);
    expect(done.shadowRoot!.textContent).toContain(initial.venue.admin.email);
    expect(done.shadowRoot!.querySelector("wt-input")?.type).toBe("password");
    expect(requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
    return;
  }
  const owner = await screen(app, "first-owner");
  await expect
    .poll(() => ownerWords(owner))
    .toBe(
      status === "activation-started"
        ? "Request unsuccessful, please try again."
        : "The box didn't confirm whether it carried out this request. Reload this page to check.",
    );
  expect(requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
  expect(requests.find((r) => r.path.endsWith("/provision"))!.body).toEqual({
    mode: "live",
    firstSetup: { attemptId: initial.attemptId, revision: 4 },
    aeatCert: {
      pfxBase64: "public-test-cert",
      passphrase: "certificate password",
    },
  });
  owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
  await expect.poll(() => owner.textContent).toContain(resultWords);
  expect(owner.textContent).not.toContain("resolve the incident");
  expect(app.shadowRoot!.querySelector("[data-test=screen-review]")).toBeNull();
  emit(app, "provision-requested");
  await app.updateComplete;
  expect(requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
}
it.each(activationReplies)("$name", checkActivationReply, 60_000);

/** Claims and sends activation, which `refusal` answers. */
async function activationRefused(refusal: { code: string; params: Record<string, unknown> }) {
  const fixture = await mountLive({
    intercept(path) {
      if (path.endsWith("/provision"))
        return Response.json(
          { error: refusal },
          { status: refusal.code === "storage.disk_full" ? 507 : 500 },
        );
    },
  });
  const { app } = fixture;
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-patch", {
    patch: { aeatCert: { pfxBase64: "public-test-cert", passphrase: "pw" } },
  });
  emit(app, "setup-goto", { screen: "review" });
  await screen(app, "review");
  emit(app, "provision-requested");
  const owner = await screen(app, "first-owner");
  await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
  expect(fixture.requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
  return { ...fixture, owner };
}
const ownerWords = (owner: HTMLElement) =>
  owner.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;

it("names the missing fiscal test during activation", async () => {
  const { owner } = await activationRefused({ code: "setup.fiscal_test_required", params: {} });
  expect(ownerWords(owner)).toBe(shellEn["shell.fiscal_test.required"]);
});

it("explains why an installed host refused the disk slot during activation", async () => {
  const { owner } = await activationRefused({
    code: "box_host.unavailable",
    params: { reason: "unsupported", detail: "unknown_request" },
  });
  expect(ownerWords(owner)).toBe(
    "This box couldn't prepare its disk for the master key, because its disk service wasn't available. Try again in a minute.",
  );
  expect(enabled(owner, "reconnect-first")).toBe(true);
});

for (const [locale, expected, ownerStrings] of [
  [
    "en-GB",
    "This box's time was set from this device, but the record of that change couldn't be saved, so setup hasn't finished. Try again.",
    initialOwnerStrings.en,
  ],
  ["es-ES", setupEs["shell.first_setup.clock_step_unsaved"], initialOwnerStrings.es],
  ["ca-ES", shellCa["shell.first_setup.clock_step_unsaved"], initialOwnerCa],
  ["ca-ES-valencia", shellCa["shell.first_setup.clock_step_unsaved"], initialOwnerCa],
] as const)
  it(`${locale}: activation says why setup cannot finish when the clock note cannot be saved`, async () => {
    try {
      const { app, owner } = await activationRefused({
        code: "setup.clock_step_unsaved",
        params: {},
      });
      setLocale(locale);
      await app.updateComplete;
      expect(ownerWords(owner)).toBe(expected);
      expect(ownerWords(owner)).not.toBe(ownerStrings.requestUnconfirmed);
    } finally {
      setLocale("en-GB");
    }
  });

const UNREADABLE_EXPORT = {
  "en-GB":
    "This box can no longer read the configuration export you imported, so this setup can't continue. Reload this page to see how to continue.",
  "es-ES": setupEs["shell.first_setup.configuration_unreadable"],
} as const;
const ownerControls = (owner: HTMLElement) =>
  [...owner.querySelectorAll("wt-button")].map((button) => button.getAttribute("data-test"));

for (const [locale, ownerStrings] of [
  ["en-GB", initialOwnerStrings.en],
  ["es-ES", initialOwnerStrings.es],
] as const)
  it(`${locale}: a claim refused because the staged export cannot be read says so, not to leave activation alone`, async () => {
    try {
      const { app, requests } = await mount({
        intercept(path) {
          if (path.endsWith("/claim"))
            return Response.json(
              { error: { code: "setup.configuration_unreadable", params: {} } },
              { status: 422 },
            );
        },
      });
      await screen(app, "mode");
      emit(app, "setup-patch", { patch: { mode: "live", venue, configurationImport: true } });
      emit(app, "setup-goto", { screen: "venue" });
      await screen(app, "venue");
      emit(app, "setup-advance");
      const owner = await screen(app, "first-owner");
      await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
      expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
      setLocale(locale);
      await app.updateComplete;
      expect(ownerWords(owner)).toBe(UNREADABLE_EXPORT[locale]);
      expect(ownerWords(owner)).not.toBe(ownerStrings.requestUnconfirmed);
      expect(ownerControls(owner)).toEqual(["reconnect-first"]);
    } finally {
      setLocale("en-GB");
    }
  });

for (const locale of ["en-GB", "es-ES"] as const)
  it(`${locale}: an activation refused because the staged export cannot be read gives the same words, beside Abandon and Reconnect`, async () => {
    try {
      const { app, owner } = await activationRefused({
        code: "setup.configuration_unreadable",
        params: {},
      });
      setLocale(locale);
      await app.updateComplete;
      expect(ownerWords(owner)).toBe(UNREADABLE_EXPORT[locale]);
      expect(ownerControls(owner)).toEqual(["abandon-attempt", "reconnect-first"]);
    } finally {
      setLocale("en-GB");
    }
  });

it.each([
  [{}, shellEn["shell.first_setup.disk_full_restart_unknown"]],
  [{ restartDeletesLogs: true }, shellEn["shell.first_setup.disk_full"]],
])("an activation refused storage.disk_full (%o) says the disk is full", async (params, words) => {
  const { owner } = await activationRefused({ code: "storage.disk_full", params });
  expect(ownerWords(owner)).toBe(words);
});

it("abandons an unconsumed attempt explicitly and collects fresh details before replacing it", async () => {
  let abandoned = false;
  const replacement = {
    ...initial,
    attemptId: "46e8d046-783d-450b-a355-a6343d33f551",
    nodeId: "8319e8c4-f671-45bf-bdd2-df3d99118c28",
    administratorId: "c3ef72ed-f19b-4f85-8eef-413843ed8475",
  };
  returnFromCloud("signed-in");
  const { app, requests } = await mount({
    ...cloudRehearsal,
    intercept(path) {
      if (path.endsWith("/abandon")) {
        abandoned = true;
        return Response.json({ state: { ...initial, status: "abandoned", revision: 2 } });
      }
      if (path.endsWith("/claim") && abandoned)
        return Response.json({
          state: replacement,
          capability: "B".repeat(43),
          ownerGeneration: 1,
        });
      return cloudRehearsal.intercept(path);
    },
  });
  await completeCloudVenue(app);
  await screen(app, "review");
  emit(app, "setup-goto", { screen: "venue" });
  const owner = await screen(app, "first-owner");
  expect((owner.querySelector("wt-form-actions") as HTMLElement & { error: string }).error).toBe(
    "This setup has already started, so its details can't be changed.",
  );
  owner.querySelector<HTMLElement>("[data-test=abandon-attempt]")!.click();
  await expect.poll(() => owner.querySelector("[data-test=replace-attempt]")).not.toBeNull();
  owner.querySelector<HTMLElement>("[data-test=replace-attempt]")!.click();
  const admin = await screen(app, "admin");
  expect(
    admin.shadowRoot!.querySelector("[data-test=password]")!.shadowRoot!.querySelector("input")!
      .required,
  ).toBe(true);
  emit(app, "setup-patch", { patch: { venue } });
  emit(app, "setup-goto", { screen: "venue" });
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "review");
  expect(requests.filter((request) => request.path.endsWith("/claim"))).toHaveLength(2);
  expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.attemptId).toBe(
    replacement.attemptId,
  );
});
it.each(["abandoned", "uncertain"])(
  "does not offer a replacement for a consumed %s attempt",
  async (status) => {
    const { app, requests } = await mount({
      intercept(path, _body, headers) {
        if (path.endsWith("/first-setup/status") && headers.has("X-Waitron-Setup-Owner"))
          return Response.json({
            claimed: true,
            state: { ...initial, status, consumptionIntent: true, revision: 3 },
          });
      },
    });
    await liveVenue(app);
    await screen(app, "cert");
    emit(app, "setup-goto", { screen: "venue" });
    const owner = await screen(app, "first-owner");
    owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
    await expect
      .poll(() => owner.textContent)
      .toContain(
        "This page no longer controls this setup, so it can't continue it. This setup may have been continued or stopped from another page or device.",
      );
    expect(owner.querySelector("[data-test=replace-attempt]")).toBeNull();
    expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
  },
);
it("keeps the attempt when abandonment is refused", async () => {
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/abandon"))
        return Response.json(
          { error: { code: "setup.attempt_conflict", params: {} } },
          { status: 409 },
        );
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-goto", { screen: "venue" });
  const owner = await screen(app, "first-owner");
  owner.querySelector<HTMLElement>("[data-test=abandon-attempt]")!.click();
  await expect
    .poll(
      () =>
        (owner.querySelector("wt-form-actions") as (HTMLElement & { error: string }) | null)?.error,
    )
    .toContain("This setup may have changed");
  expect(owner.querySelector("[data-test=replace-attempt]")).toBeNull();
});
it("refuses a direct provision action while owner confirmations are incomplete", async () => {
  const { app, requests } = await mount();
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "provision-requested");
  await screen(app, "first-owner");
  expect(requests.filter((r) => r.path.endsWith("/provision"))).toEqual([]);
});

it("refuses a scope edit after claim and keeps the frozen venue details", async () => {
  const { app, requests } = await mount();
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-patch", { patch: { venue: { legalName: "Another venue" } } });
  const owner = await screen(app, "first-owner");
  expect((owner.querySelector("wt-form-actions") as HTMLElement & { error: string }).error).toBe(
    "This setup has already started, so its details can't be changed.",
  );
  expect(
    (app as unknown as { draft: { venue: { legalName: string } } }).draft.venue.legalName,
  ).toBe(venue.legalName);
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
});
it("lets a new navigation begin after retiring a late offering answer", async () => {
  let release!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/offerings") && ++reads === 1) return pending;
    },
  });
  await liveVenue(app);
  await screen(app, "first-owner");
  emit(app, "setup-goto", { screen: "mode" });
  await screen(app, "mode");
  release(Response.json({ modules: [{ module: "fiscal-verifactu", version: "0.0.0" }] }));
  await liveVenue(app);
  await screen(app, "cert");
});
it("can choose a host without an offering after explicitly abandoning an unconsumed attempt", async () => {
  let reads = 0;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/offerings") && ++reads > 1) return Response.json({ modules: [] });
      if (path.endsWith("/abandon"))
        return Response.json({ state: { ...initial, status: "abandoned", revision: 2 } });
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-goto", { screen: "venue" });
  const owner = await screen(app, "first-owner");
  owner.querySelector<HTMLElement>("[data-test=abandon-attempt]")!.click();
  await expect.poll(() => owner.querySelector("[data-test=replace-attempt]")).not.toBeNull();
  owner.querySelector<HTMLElement>("[data-test=replace-attempt]")!.click();
  await screen(app, "admin");
  emit(app, "setup-patch", {
    patch: { venue: { ...venue, ...venue, fiscalTerritory: "GB-vat" } },
  });
  emit(app, "setup-goto", { screen: "venue" });
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  await screen(app, "review");
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
});

it("returns to editable details only after reconnect confirms an offering failure created no claim", async () => {
  let reads = 0;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/offerings") && ++reads === 1)
        return Promise.reject(new TypeError("network unavailable"));
    },
  });
  await liveVenue(app);
  const owner = await screen(app, "first-owner");
  await expect
    .poll(() => owner.querySelector("[data-first-read-failed] [role=alert]")?.textContent)
    .toBe("Can't reach the box.");
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toEqual([]);
  owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "cert");
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
});

it("omits series bases on the owner-bound review", async () => {
  const { app } = await mount();
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-goto", { screen: "review" });
  const review = await screen(app, "review");
  expect(review.shadowRoot!.textContent).not.toMatch(/series/i);
});

it.each([false, true])(
  "binds the selected staged configuration at claim, new taxpayer %s",
  async (newTaxpayer) => {
    const { app, requests } = await mount();
    await screen(app, "mode");
    emit(app, "setup-patch", {
      patch: { mode: "live", venue, configurationImport: true, newTaxpayer },
    });
    emit(app, "setup-goto", { screen: "venue" });
    await screen(app, "venue");
    emit(app, "setup-advance");
    await screen(app, "cert");
    expect(requests.find((r) => r.path.endsWith("/claim"))?.body).toMatchObject({
      configurationImport: true,
      newTaxpayer,
    });
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).not.toContain("configurationImport");
  },
);

it("resumes Prepare in the chosen language after returning from Cloud", async () => {
  const locale = currentLocale();
  sessionStorage.setItem("waitron-setup-cloud-tab", initial.attemptId);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode: "prepare", locale: "es", admin: initial.venue.admin }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  try {
    const { app, requests } = await mount({
      intercept: (path) =>
        path === "/setup-api/status"
          ? Response.json({
              provisioned: false,
              environment: "preproduction",
              needs: ["venue"],
              cloudSignInAvailable: true,
            })
          : undefined,
    });
    await screen(app, "venue");
    expect(currentLocale()).toBe("es");
    emit(app, "setup-patch", { patch: { venue: { ...venue, admin: undefined } } });
    emit(app, "setup-advance");
    await screen(app, "email");
    emit(app, "provision-requested");
    await screen(app, "done");
    expect(
      requests
        .find((r) => r.path === "/setup-api/provision")
        ?.headers.get("X-Waitron-Setup-Cloud-Tab"),
    ).toBe(initial.attemptId);
    const saved = requests.find((r) => r.path === "/setup-api/provision")?.body;
    expect(saved).toMatchObject({
      venue: { admin: { email: initial.venue.admin.email, password: "", pin: "" } },
    });
    expect(sessionStorage.getItem("waitron-setup-cloud-signed-in")).toBeNull();
  } finally {
    setLocale(locale);
  }
});

const cloudRehearsal = {
  developmentMode: true,
  intercept: (path: string) =>
    path === "/setup-api/status"
      ? Response.json({
          provisioned: false,
          environment: "preproduction",
          developmentMode: true,
          needs: ["venue"],
          cloudSignInAvailable: true,
        })
      : undefined,
};
function returnFromCloud(outcome: "signed-in" | "cancelled") {
  const tab = crypto.randomUUID();
  const admin = { ...venue.admin, password: undefined, pin: undefined };
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem("waitron-setup-cloud-return", JSON.stringify({ mode: "live", admin }));
  sessionStorage.setItem("waitron-setup-cloud-result", outcome);
  return tab;
}
async function completeCloudVenue(app: SetupApp) {
  await screen(app, "venue");
  const admin = { ...venue.admin, password: "", pin: "" };
  emit(app, "setup-patch", { patch: { venue: { ...venue, admin } } });
  emit(app, "setup-advance");
}
it("keeps the original Cloud sign-in when development Live resumes a held setup after reload", async () => {
  const tab = returnFromCloud("signed-in");
  const first = await mount(cloudRehearsal);
  const admin = { ...venue.admin, password: "", pin: "" };
  await completeCloudVenue(first.app);
  await screen(first.app, "review");
  const claim = first.requests.find((r) => r.path.endsWith("/claim"))!;
  expect(claim.headers.get("X-Waitron-Setup-Cloud-Tab")).toBe(tab);
  expect(claim.body).toMatchObject({ venue: { admin } });
  first.app.remove();
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
  const { app, requests } = await mountLive({
    ...cloudRehearsal,
    claimed: true,
    resolution: false,
  });
  await screen(app, "review");
  emit(app, "provision-requested");
  await screen(app, "done");
  expect(
    requests.find((r) => r.path.endsWith("/provision"))?.headers.get("X-Waitron-Setup-Cloud-Tab"),
  ).toBe(tab);
});

it("returns a development Live claim with an expired Cloud draft to Admin", async () => {
  returnFromCloud("cancelled");
  const { app, requests } = await mount({
    ...cloudRehearsal,
    intercept: (path, _, headers) => {
      if (path.endsWith("/claim") && headers.has("X-Waitron-Setup-Cloud-Tab"))
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
      return cloudRehearsal.intercept(path);
    },
  });
  const signIn = await screen(app, "cloud-sign-in");
  await userEvent.click(signIn.shadowRoot!.querySelector<HTMLElement>("[data-test=skip]")!);
  await completeCloudVenue(app);
  await screen(app, "admin");
  emit(app, "setup-patch", { patch: { venue } });
  emit(app, "setup-goto", { screen: "venue" });
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "review");
  expect(requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(2);
});

it("offers Cloud sign-in again when a development Live claim refuses this tab's sign-in", async () => {
  const tab = returnFromCloud("signed-in");
  const { app, requests } = await mount({
    ...cloudRehearsal,
    intercept: (path, _, headers) => {
      if (path.endsWith("/claim") && headers.has("X-Waitron-Setup-Cloud-Tab"))
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
      return cloudRehearsal.intercept(path);
    },
  });
  await completeCloudVenue(app);
  await screen(app, "admin");
  emit(app, "setup-patch", { patch: { venue: { admin: venue.admin } } });
  emit(app, "setup-goto", { screen: "venue" });
  const signIn = await screen(app, "cloud-sign-in");
  await userEvent.click(signIn.shadowRoot!.querySelector<HTMLElement>("[data-test=skip]")!);
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "review");
  const claims = requests.filter((r) => r.path.endsWith("/claim"));
  expect(claims.map(({ headers }) => headers.get("X-Waitron-Setup-Cloud-Tab"))).toEqual([
    tab,
    null,
  ]);
  expect(claims[1]!.body).toMatchObject({ venue: { name: venue.name } });
});

it("keeps a development Live venue through a new Cloud trip after a refused claim", async () => {
  const tab = returnFromCloud("signed-in");
  const first = await mount({
    ...cloudRehearsal,
    intercept: (path) => {
      if (path.endsWith("/claim"))
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
      if (path.endsWith("/sign-in/start")) return Response.json({ authorizationUrl: "#cloud" });
      return cloudRehearsal.intercept(path);
    },
  });
  await completeCloudVenue(first.app);
  await screen(first.app, "admin");
  emit(first.app, "setup-patch", { patch: { venue: { admin: venue.admin } } });
  emit(first.app, "setup-goto", { screen: "venue" });
  const signIn = await screen(first.app, "cloud-sign-in");
  await userEvent.click(signIn.shadowRoot!.querySelector<HTMLElement>("[data-test=sign-in]")!);
  await expect.poll(() => sessionStorage.getItem("waitron-setup-cloud-return")).not.toBeNull();
  history.replaceState(null, "", location.pathname + location.search);
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  first.app.remove();
  const { app, requests } = await mount(cloudRehearsal);
  await screen(app, "venue");
  emit(app, "setup-goto", { screen: "admin" });
  expect(await screen(app, "admin")).toHaveProperty("heldCredentials", true);
  emit(app, "setup-goto", { screen: "venue" });
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "review");
  const claim = requests.find((r) => r.path.endsWith("/claim"))!;
  expect(claim.headers.get("X-Waitron-Setup-Cloud-Tab")).toBe(tab);
  expect(claim.body).toMatchObject({
    venue: { ...venue, admin: { ...venue.admin, password: "", pin: "" } },
  });
});

it.each([
  ["prepare", false, true],
  ["live", true, true],
  ["live", false, false],
] as const)(
  "routes %s to Cloud sign-in only on supported test paths (development: %s)",
  async (mode, developmentMode, offered) => {
    if (mode === "prepare")
      sessionStorage.setItem("waitron-setup-cloud-signed-in", initial.attemptId);
    const { app, requests } = await mount({
      intercept: (path) =>
        path === "/setup-api/status"
          ? Response.json({
              provisioned: false,
              environment: "preproduction",
              needs: ["venue"],
              cloudSignInAvailable: true,
              developmentMode,
            })
          : undefined,
    });
    const choice = await screen(app, "mode");
    const click = async (owner: HTMLElement, selector: string) => {
      const control = owner.shadowRoot!.querySelector<HTMLElement>(selector)!;
      await userEvent.click(control.shadowRoot!.querySelector<HTMLElement>("button, input")!);
    };
    await click(choice, `[data-test=choose-${mode}]`);
    if (mode === "live") {
      await click(choice, "[data-test=understand]");
      await click(choice, "[data-test=confirm-live]");
      await click(await screen(app, "live-source"), "[data-test=empty]");
    }
    const admin = await screen(app, "admin");
    if (mode === "live" && developmentMode) {
      await click(admin, "[data-test=back]");
      await click(await screen(app, "live-source"), "[data-test=empty]");
      await screen(app, "admin");
    }
    if (offered) {
      emit(app, "setup-patch", { patch: { venue } });
      emit(app, "setup-goto", { screen: "venue" });
      const signIn = await screen(app, "cloud-sign-in");
      await click(signIn, "[data-test=skip]");
    }
    await screen(app, offered ? "venue" : "admin");
    expect(requests.some((request) => request.path.includes("/cloud/sign-in/"))).toBe(false);
    if (mode === "prepare") {
      emit(app, "setup-advance");
      await screen(app, "email");
      emit(app, "provision-requested");
      await screen(app, "done");
      expect(
        requests
          .find((r) => r.path.endsWith("/provision"))
          ?.headers.get("X-Waitron-Setup-Cloud-Tab"),
      ).toBeNull();
    }
  },
);

it("keeps a fresh Live choice when Start empty goes straight on from an untouched import screen", async () => {
  const { app, requests } = await mountLive({
    intercept(path) {
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: venue.taxId, legalName: venue.legalName });
    },
  });
  const mode = await screen(app, "mode");
  const nativeClick = async (owner: HTMLElement, selector: string) => {
    const host = owner.shadowRoot!.querySelector<HTMLElement>(selector)!;
    await userEvent.click(host.shadowRoot!.querySelector<HTMLElement>("button, input")!);
  };
  await nativeClick(mode, "[data-test=choose-live]");
  await (mode as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await nativeClick(mode, "[data-test=understand]");
  await nativeClick(mode, "[data-test=confirm-live]");
  const source = await screen(app, "live-source");
  await nativeClick(source, "[data-test=empty]");
  const warning = app.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
    "wt-unsaved-changes",
  )!;
  await screen(app, "admin");
  expect(warning.open).toBe(false);
  expect((app as unknown as { draft: { mode: string } }).draft.mode).toBe("live");
  emit(app, "setup-patch", { patch: { venue } });
  emit(app, "setup-goto", { screen: "venue" });
  const cert = await screen(app, "cert");
  await selectCertificate(cert, "fresh");
  clickStep(cert, "next");
  await screen(app, "venue");
  emit(app, "setup-advance");
  await screen(app, "email");
  expect(claims(requests)).toHaveLength(0);
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  await screen(app, "done");
  expect(requests.filter((request) => request.path.endsWith("/claim"))).toHaveLength(1);
});

const testEmail = {
  server: "smtp.example.test",
  port: 465,
  encryption: "tls" as const,
  from: "owner@example.test",
  user: "owner",
  password: "mail-password",
};
it("goes back from Review and clears Live mail without resetting port or encryption", async () => {
  const { app, requests } = await mountLive({
    intercept(path) {
      if (path.endsWith("/email-test")) return Response.json({ accepted: true });
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-patch", {
    patch: { email: testEmail, aeatCert: { pfxBase64: "certificate", passphrase: "password" } },
  });
  emit(app, "setup-goto", { screen: "email" });
  const first = await screen(app, "email");
  clickStep(first, "test");
  await expect
    .poll(() => first.shadowRoot!.querySelector("[data-test=next]")!.hasAttribute("disabled"))
    .toBe(false);
  clickStep(first, "next");
  clickStep(await screen(app, "review"), "back");
  const mail = await screen(app, "email");
  for (const field of ["server", "user", "password", "from"]) {
    const input = nativeInput(mail, field);
    expect(input.value).not.toBe("");
    await userEvent.clear(input);
  }
  expect(nativeInput(mail, "port").value).toBe("465");
  expect(mail.shadowRoot!.querySelector("[data-test=encryption]")).toHaveProperty("value", "tls");
  expect(mail.shadowRoot!.querySelector("[data-test=next]")!.hasAttribute("disabled")).toBe(false);
  clickStep(mail, "next");
  clickStep(await screen(app, "review"), "provision");
  await screen(app, "done");
  for (const route of ["/fiscal-test", "/provision"]) {
    const sent = requests.filter((r) => r.path.endsWith(route));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).not.toHaveProperty("email");
  }
});

it("tests email as the current owner without sending a replacement administrator", async () => {
  const email = testEmail;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/email-test")) return Response.json({ accepted: true });
    },
  });
  await liveVenue(app);
  await screen(app, "cert");
  emit(app, "setup-patch", { patch: { email } });
  emit(app, "setup-goto", { screen: "email" });
  const emailScreen = await screen(app, "email");
  const test = emailScreen.shadowRoot!.querySelector<HTMLElement>("[data-test=test]")!;
  await userEvent.click(test.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
  await expect.poll(() => requests.some((r) => r.path.endsWith("/email-test"))).toBe(true);
  const sent = requests.find((r) => r.path.endsWith("/email-test"))!;
  expect(sent.body).toEqual({ email });
  expect(sent.headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
  expect(sent.headers.get("X-Waitron-Setup-Attempt")).toBe(initial.attemptId);
  expect(sent.headers.get("X-Waitron-Setup-Revision")).toBe("1");
  await expect
    .poll(() =>
      emailScreen
        .shadowRoot!.querySelector<HTMLElement>("[data-test=next]")!
        .hasAttribute("disabled"),
    )
    .toBe(false);
});
it("claims a staged preview's venue with only the venue fields the claim accepts", async () => {
  const { admin, ...exported } = venue;
  const preview = {
    venue: {
      ...exported,
      dayCutover: "05:00:00",
      somethingNew: "not a setup field",
    },
    modules: ["core"],
    stationsWithoutOutput: [],
    reconnectModules: [],
  };
  returnFromCloud("signed-in");
  const { app, api, requests } = await mount(cloudRehearsal);
  api.stageConfiguration = () => Promise.resolve(preview);
  await screen(app, "venue");
  emit(app, "setup-goto", { screen: "admin" });
  const original = await screen(app, "admin");
  await userEvent.click(original.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!);
  await screen(app, "live-source");
  emit(app, "configuration-requested", {
    request: { artifact: new File(["encrypted"], "prepared.waitron-config"), passphrase: "pass" },
  });
  const choice = await screen(app, "configuration-preview");
  choice.shadowRoot!.querySelector<HTMLElement>("wt-choice-row[data-test=same-tax-id]")!.click();
  const importAdmin = await screen(app, "admin");
  const password = importAdmin.shadowRoot!.querySelector("[data-test=password]")!;
  expect(password.shadowRoot!.querySelector("input")!.required).toBe(true);
  emit(app, "setup-patch", { patch: { venue: { admin } } });
  emit(app, "setup-goto", { screen: "venue" });
  const venueScreen = await screen(app, "venue");
  venueScreen.shadowRoot!.querySelector<HTMLElement>("wt-button[data-test=next]")!.click();
  await expect.poll(() => requests.filter((r) => r.path.endsWith("/claim"))).toHaveLength(1);
  const claim = requests.find((r) => r.path.endsWith("/claim"))!.body as {
    venue: Record<string, unknown>;
  };
  expect(Object.keys(claim.venue).sort()).toEqual(
    [
      "admin",
      "addressLine1",
      "addressLine2",
      "city",
      "country",
      "dayCutover",
      "fiscalTerritory",
      "fullSeriesCode",
      "fullCorrectiveSeriesCode",
      "invoiceLocales",
      "legalName",
      "name",
      "postalCode",
      "province",
      "correctiveSeriesCode",
      "seriesCode",
      "staffLanguage",
      "taxId",
      "taxpayerDomicile",
      "timeZone",
    ].sort(),
  );
  expect(claim.venue.dayCutover).toBe("05:00:00");
});

const nativeInput = (form: HTMLElement, key: string) =>
  form.shadowRoot!.querySelector("[data-test=" + key + "]")!.shadowRoot!.querySelector("input")!;
const clickStep = (form: HTMLElement, action: string) =>
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=" + action + "]")!.click();

async function certificateFirst(app: SetupApp) {
  await screen(app, "mode");
  emit(app, "setup-patch", {
    patch: { mode: "live", venue: { ...venue, taxId: "", legalName: "" } },
  });
  emit(app, "setup-goto", { screen: "admin" });
  clickStep(await screen(app, "admin"), "next");
  return screen(app, "cert");
}

async function selectCertificate(form: HTMLElement, content: string) {
  form.shadowRoot!.querySelector("[data-test=pfx]")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { files: [new File([content], content + ".p12")] },
      bubbles: true,
    }),
  );
  await expect
    .poll(() => form.shadowRoot!.querySelector("[data-test=file-status]")?.textContent)
    .toContain(content + ".p12");
  await userEvent.fill(nativeInput(form, "passphrase"), "test passphrase");
}

const inspections = <T extends { path: string }>(requests: T[]) =>
  requests.filter((r) => r.path.endsWith("/certificate/inspect"));

it("claims only on Provision and retests corrected details on the same attempt after AEAT refuses", async () => {
  expect(
    VENUE_SETUP_COUNTRY_PACKS.flatMap(({ fiscalJurisdictions }) =>
      fiscalJurisdictions.filter(({ supported }) => supported).map(({ id }) => id),
    ),
  ).toEqual(["ES-common"]);
  let tests = 0;
  let testingScreen = false;
  const { app, requests } = await mountLive({
    intercept(path, _body, headers) {
      if (path.endsWith("/provision"))
        return Response.json({
          provisioned: true,
          restarting: true,
          masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
          recoveryPackPdf: btoa("%PDF-pack"),
        });
      if (path.endsWith("/preparation") && tests === 1)
        return clockResponse(_body, { ...initial, revision: 2 }, false);
      if (path.endsWith("/fiscal-test"))
        testingScreen = !!app.shadowRoot!.querySelector("setup-provisioning-screen");
      if (path.endsWith("/fiscal-test") && ++tests === 1)
        return Response.json({
          status: "rejected",
          rejections: [replies[4107]],
        });
      if (path.endsWith("/claim") && headers.has("X-Waitron-Setup-Owner"))
        return Response.json({ state: { ...initial, revision: 2 } });
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: "B12345674", legalName: "Certificate Company" });
    },
  });
  const cert = await certificateFirst(app);
  expect(claims(requests)).toHaveLength(0);
  await selectCertificate(cert, "certificate");
  clickStep(cert, "next");
  const details = await screen(app, "venue");
  expect(inspections(requests).map(({ body }) => body)).toEqual([
    {
      fiscalTerritory: "ES-common",
      aeatCert: {
        pfxBase64: btoa("certificate"),
        passphrase: "test passphrase",
      },
    },
  ]);
  expect(nativeInput(details, "taxId").value).toBe("B12345674");
  expect(nativeInput(details, "taxId").readOnly).toBe(true);
  const source = details.shadowRoot!.querySelector("[data-test=certificate-tax-id-source]");
  expect(source?.textContent).toContain("This tax ID comes from your certificate.");
  expect(source!.getBoundingClientRect().height).toBeGreaterThan(5);
  expect(nativeInput(details, "legalName").value).toBe("Certificate Company");
  expect(nativeInput(details, "legalName").readOnly).toBe(false);
  expect(claims(requests)).toHaveLength(0);

  emit(app, "setup-patch", { patch: { venue: { legalName: "Corrected Company" } } });
  clickStep(details, "back");
  clickStep(await screen(app, "cert"), "next");
  expect(nativeInput(await screen(app, "venue"), "legalName").value).toBe("Corrected Company");
  emit(app, "setup-advance");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  const review = await screen(app, "review");
  expect(claims(requests)).toHaveLength(0);
  clickStep(review, "provision");
  await expect
    .poll(() => {
      const current = app.shadowRoot!.querySelector<HTMLElement>("setup-review-screen");
      return current && actionRefusal(current)?.textContent;
    })
    .toContain(`4107: ${replies[4107].message}`);
  expect(claims(requests)).toHaveLength(1);
  expect(claims(requests)[0]!.body).toMatchObject({
    venue: { legalName: "Corrected Company", taxId: "B12345674" },
  });
  (await screen(app, "review"))
    .shadowRoot!.querySelector<HTMLElement>("wt-form-actions dl wt-button")!
    .click();
  const replacement = await screen(app, "cert");
  await selectCertificate(replacement, "replacement");
  clickStep(replacement, "next");
  await screen(app, "venue");
  expect(inspections(requests).at(-1)?.headers.get("X-Waitron-Setup-Attempt")).toBe(
    initial.attemptId,
  );
  emit(app, "setup-patch", { patch: { venue: { legalName: "New Company" } } });
  emit(app, "setup-advance");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  const yes = page.getByRole("button", { name: "Yes", exact: true });
  await expect.element(yes).toBeVisible();
  expect(app.shadowRoot!.querySelector("setup-review-screen")).not.toBeNull();
  expect(tests).toBe(1);
  const dialog = app
    .shadowRoot!.querySelector("setup-initial-setup-screen")!
    .shadowRoot!.querySelector("vf-first-fiscal-screen")!
    .shadowRoot!.querySelector("vf-first-setup-hour")!
    .shadowRoot!.querySelector("wt-box-time-dialog")!;
  const chooser = dialog.querySelector("wt-language-chooser")!;
  for (const locale of ["es-ES", "en-GB"]) {
    clickStep(chooser, "lang-trigger");
    await expect
      .poll(() => chooser.shadowRoot!.querySelector("[data-test=lang-" + locale + "]"))
      .not.toBeNull();
    clickStep(chooser, "lang-" + locale);
    await expect.poll(() => dialog.locale).toBe(locale);
    expect(dialog.open).toBe(true);
    expect(
      app.shadowRoot!.querySelector("header")?.querySelector("wt-language-chooser")?.active,
    ).toBe(locale);
  }
  await yes.click();
  await expect.poll(() => tests).toBe(2);
  expect(testingScreen).toBe(true);
  expect(claims(requests)[1]?.body).toMatchObject({ venue: { legalName: "New Company" } });
  expect(claims(requests)[1]?.headers.get("X-Waitron-Setup-Attempt")).toBe(initial.attemptId);
  expect(requests.filter((r) => r.path.endsWith("/fiscal-test")).map((r) => r.body)).toMatchObject([
    {
      firstSetup: { attemptId: initial.attemptId, revision: 1 },
      aeatCert: { pfxBase64: btoa("certificate") },
    },
    {
      firstSetup: { attemptId: initial.attemptId, revision: 2 },
      aeatCert: { pfxBase64: btoa("replacement") },
    },
  ]);
  expect(
    requests
      .filter((r) => /\/(preparation|fiscal-test)$/.test(r.path))
      .slice(0, 3)
      .map((r) => r.path.split("/").pop()),
  ).toEqual(["preparation", "preparation", "fiscal-test"]);
  const done = await screen(app, "done");
  expect(done.shadowRoot!.querySelector("wt-master-key-box")).not.toBeNull();
  expect(
    requests
      .filter((r) => /\/(fiscal-test|candidates|input|provision)$/.test(r.path))
      .map((r) => r.path.split("/").pop()),
  ).toEqual(["fiscal-test", "fiscal-test", "candidates", "input", "provision"]);
});

it.each(["claim", "edit", "lost edit", "certificate", "recipient", "lost recipient"])(
  "keeps a live setup editable after a refusal: %s",
  async (failure) => {
    let claimed = false,
      lost = false;
    const { app, requests } = await mountLive({
      intercept(path) {
        if (path.endsWith("/certificate/inspect"))
          return Response.json({ taxId: venue.taxId, legalName: venue.legalName });
        if (path.endsWith("/claim")) {
          if (failure === "claim" || (claimed && failure === "edit")) return sameTaxIdRefusal();
          if (claimed && failure === "lost recipient" && !lost) {
            lost = true;
            return Promise.reject(new TypeError("disconnected"));
          }
          if (claimed && failure === "lost edit")
            return Promise.reject(new TypeError("disconnected"));
          if (claimed) return Response.json({ state: { ...initial, revision: 2 } });
          claimed = true;
        }
        if (path.endsWith("/email-test")) return Response.json({ accepted: true });
        if (path.endsWith("/fiscal-test"))
          return failure === "certificate"
            ? Response.json(
                {
                  error: {
                    code: "setup.certificate_refused",
                    params: { field: "pfxBase64", reason: "expired" },
                  },
                },
                { status: 400 },
              )
            : Response.json({ status: "uncertain" });
      },
    });
    const cert = await certificateFirst(app);
    await selectCertificate(cert, "original");
    clickStep(cert, "next");
    await screen(app, "venue");
    emit(app, "setup-patch", { patch: { email: testEmail } });
    emit(app, "setup-advance");
    await screen(app, "email");
    emit(app, "setup-goto", { screen: "review" });
    clickStep(await screen(app, "review"), "provision");
    if (failure !== "claim") {
      await expect.poll(() => requests.some((r) => r.path.endsWith("/fiscal-test"))).toBe(true);
      const review = await screen(app, "review");
      if (failure === "certificate") {
        expect(actionRefusal(review)?.textContent).toContain(
          "This certificate has expired. Choose a current certificate.",
        );
        return;
      }
      if (failure.endsWith("recipient")) {
        emit(app, "setup-goto", { screen: "admin" });
        await screen(app, "admin");
        emit(app, "setup-patch", {
          patch: { venue: { admin: { email: "replacement@example.test" } } },
        });
        emit(app, "setup-goto", { screen: "email" });
      } else {
        clickStep(review, "provision");
        await expect.poll(() => claims(requests)).toHaveLength(2);
        if (failure === "lost edit") {
          expect(actionRefusal(await screen(app, "review"))?.textContent?.trim()).toBeTruthy();
          return;
        }
      }
    }
    if (!failure.endsWith("recipient")) {
      expect(
        (await screen(app, "venue"))
          .shadowRoot!.querySelector("[data-test=taxId]")
          ?.hasAttribute("invalid"),
      ).toBe(true);
      emit(app, "setup-advance");
    }
    const mail = await screen(app, "email");
    clickStep(mail, "test");
    if (failure === "lost recipient") {
      await expect.poll(() => actionRefusal(mail)?.textContent?.trim()).toBeTruthy();
      clickStep(mail, "test");
    }
    await expect.poll(() => requests.some((r) => r.path.endsWith("/email-test"))).toBe(true);
    if (failure.endsWith("recipient")) {
      expect(claims(requests)[1]?.body).toMatchObject({
        venue: { admin: { email: "replacement@example.test" } },
      });
      expect(
        requests
          .find((r) => r.path.endsWith("/email-test"))
          ?.headers.get("X-Waitron-Setup-Revision"),
      ).toBe("2");
    }
    await expect
      .poll(() => mail.shadowRoot!.querySelector("[data-test=next]")?.hasAttribute("disabled"))
      .toBe(false);
    clickStep(mail, "next");
    await screen(app, "review");
  },
);

it("drops the earlier company's details when the replacement identifies no company", async () => {
  let count = 0;
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/certificate/inspect"))
        return Response.json(
          count++ === 0
            ? { taxId: "B12345674", legalName: "Certificate Company" }
            : { taxId: null, legalName: null },
        );
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "company");
  clickStep(cert, "next");
  clickStep(await screen(app, "venue"), "back");
  const replacement = await screen(app, "cert");
  await selectCertificate(replacement, "personal");
  clickStep(replacement, "next");
  const details = await screen(app, "venue");
  expect(nativeInput(details, "taxId").value).toBe("");
  expect(nativeInput(details, "taxId").readOnly).toBe(false);
  expect(nativeInput(details, "legalName").value).toBe("");
});

it("keeps an invalid certificate tax number on the certificate step", async () => {
  const { app } = await mount({
    intercept(path) {
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: "B12345670", legalName: "Certificate Company" });
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "invalid");
  clickStep(cert, "next");
  const file = cert.shadowRoot!.querySelector<HTMLElement & { error: string }>("[data-test=pfx]")!;
  await expect
    .poll(() => file.error)
    .toContain("The tax ID in this certificate isn't valid. Choose another certificate.");
  expect(app.shadowRoot!.querySelector("[data-test=screen-venue]")).toBeNull();
});

it("ignores the certificate reply after the passphrase changes", async () => {
  let releaseStale!: (response: Response) => void;
  const stale = new Promise<Response>((resolve) => {
    releaseStale = resolve;
  });
  let count = 0;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/certificate/inspect"))
        return count++ === 0 ? stale : Response.json({ taxId: null, legalName: "Current" });
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "late");
  clickStep(cert, "next");
  await expect.poll(() => inspections(requests)).toHaveLength(1);
  await userEvent.fill(nativeInput(cert, "passphrase"), "new passphrase");
  releaseStale(
    Object.assign(new Response(), {
      text: async () => JSON.stringify({ taxId: "B12345674", legalName: "Stale" }),
    }),
  );
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(cert.isConnected).toBe(true);
  expect(app.shadowRoot!.querySelector("[data-test=screen-venue]")).toBeNull();
  const draft = (app as unknown as { draft: { venue: { taxId: string; legalName: string } } })
    .draft;
  expect(draft.venue).toMatchObject({ taxId: "", legalName: "" });
  clickStep(cert, "next");
  const details = await screen(app, "venue");
  expect(nativeInput(details, "legalName").value).toBe("Current");
  expect(nativeInput(details, "taxId").readOnly).toBe(false);
});

it.each(["reload", "Reconnect", "reload before selection"])(
  "%s takes the new certificate straight to email",
  async (entry) => {
    let unavailable = entry === "Reconnect";
    const selected = entry !== "reload before selection";
    const retained: typeof initial = {
      ...initial,
      status: selected ? "consumption-intent" : "claimed",
      consumptionIntent: selected,
    };
    const { app, requests } = await reloadHoldingKey((path, body, headers) => {
      if (path.endsWith("/offerings") && unavailable) {
        unavailable = false;
        return new Response(null, { status: 503 });
      }
      return ownerStatus(retained)(path, body, headers);
    }, retained);
    if (entry === "Reconnect") {
      const owner = await screen(app, "first-owner");
      await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
      owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
    }
    const cert = await screen(app, "cert");
    await selectCertificate(cert, "resume");
    clickStep(cert, "next");
    clickStep(await screen(app, "email"), "back");
    await screen(app, "cert");
    expect(inspections(requests)).toEqual([]);
    expect(claims(requests)).toEqual([]);
    expect(requests.filter((r) => r.path.endsWith("/fiscal-test"))).toEqual([]);
    clickStep(await screen(app, "cert"), "next");
    await screen(app, "email");
    emit(app, "setup-goto", { screen: "review" });
    clickStep(await screen(app, "review"), "provision");
    await screen(app, "done");
    expect(claims(requests)).toEqual([]);
    expect(requests.filter((r) => r.path.endsWith("/candidates"))).toHaveLength(selected ? 0 : 1);
    expect(requests.filter((r) => r.path.endsWith("/provision"))).toHaveLength(1);
  },
);

it("reselects Live and imports a different venue without carrying its earlier certificate", async () => {
  const { app, api, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: venue.taxId, legalName: "Original Company" });
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "original");
  clickStep(cert, "next");
  await screen(app, "venue");
  emit(app, "setup-goto", { screen: "mode" });
  const mode = await screen(app, "mode");
  clickStep(mode, "choose-live");
  await mode.updateComplete;
  await userEvent.click(nativeInput(mode, "understand"));
  clickStep(mode, "confirm-live");
  await screen(app, "live-source");
  api.stageConfiguration = () =>
    Promise.resolve({
      venue: { ...venue, taxId: "B76365782", legalName: "Imported Company" },
      modules: ["core"],
      stationsWithoutOutput: [],
      reconnectModules: [],
    });
  emit(app, "configuration-requested", {
    request: { artifact: new File(["encrypted"], "prepared.waitron-config"), passphrase: "pass" },
  });
  clickStep(await screen(app, "configuration-preview"), "same-tax-id");
  await screen(app, "admin");
  emit(app, "setup-goto", { screen: "venue" });
  const details = await screen(app, "venue");
  expect(nativeInput(details, "taxId").value).toBe("B76365782");
  expect(nativeInput(details, "taxId").readOnly).toBe(false);
  expect(nativeInput(details, "legalName").value).toBe("Imported Company");
  emit(app, "setup-advance");
  await screen(app, "cert");
  expect(inspections(requests)).toHaveLength(1);
});

it.each([
  "setup.attempt_conflict",
  "setup.attempt_uncertain",
  "setup.attempt_invalid",
  "setup.start_again_incomplete",
])("offers the held setup recovery when certificate inspection returns %s", async (code) => {
  let held = false;
  const { app, requests } = await mount({
    intercept(path) {
      if (path.endsWith("/certificate/inspect")) {
        held = true;
        return Response.json({ error: { code, params: {} } }, { status: 409 });
      }
      if (held && path.endsWith("/first-setup/status"))
        return code === "setup.attempt_invalid"
          ? Response.json({ error: { code, params: {} } }, { status: 409 })
          : Response.json({ claimed: true });
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "held");
  clickStep(cert, "next");
  const owner = await screen(app, "first-owner");
  await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
  const checked = requests.findIndex(({ path }) => path.endsWith("/certificate/inspect"));
  expect(
    requests.findIndex(
      ({ path }, index) => index > checked && path.endsWith("/first-setup/status"),
    ),
  ).toBeGreaterThan(checked);
  expect(claims(requests)).toEqual([]);

  held = false;
  owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
  const returned = await screen(app, "cert");
  clickStep(returned, "back");
  await screen(app, "admin");
});

it.each([true, false])("Preparation keeps only edits (personal %s)", async (personal) => {
  const { app } = await mount({
    intercept(path) {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
        });
      if (path.endsWith("/certificate/inspect")) return Response.json(personal ? adviser : company);
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "live");
  clickStep(cert, "next");
  await screen(app, "venue");
  if (!personal) emit(app, "setup-patch", { patch: { venue: { legalName: "Corrected Company" } } });
  emit(app, "setup-goto", { screen: "mode" });
  clickStep(await screen(app, "mode"), "choose-prepare");
  clickStep(await screen(app, "admin"), "next");
  const preparation = await screen(app, "venue");
  expect(nativeInput(preparation, "taxId").value).toBe("");
  expect(nativeInput(preparation, "taxId").readOnly).toBe(false);
  expect(nativeInput(preparation, "legalName").value).toBe(personal ? "" : "Corrected Company");
});

it.each(["reload", "reconnect", "start empty", "unchanged email", "offline recipient"])(
  "allows retry after %s",
  async (kind) => {
    let offline = false,
      tests = 0;
    const intercept: Intercept = (path, _body, headers) => {
      if (offline && !path.endsWith("/offerings")) return Promise.reject(new TypeError("offline"));
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: venue.taxId, legalName: venue.legalName });
      if (path.endsWith("/email-test")) return Response.json({ accepted: true });
      if (path.endsWith("/claim") && headers.has("X-Waitron-Setup-Owner"))
        return Response.json({ state: { ...initial, revision: 2 } });
      if (path.endsWith("/fiscal-test") && ++tests === 1)
        return Response.json({ status: "uncertain" });
    };
    const { app, requests } = await mountLive({ intercept });
    const cert = await certificateFirst(app);
    if (kind === "start empty") {
      emit(app, "setup-patch", {
        patch: {
          configurationImport: true,
          venue: {
            seriesCode: "OLD",
            fullSeriesCode: "OLDF",
            correctiveSeriesCode: "OLDR",
            fullCorrectiveSeriesCode: "OLDX",
          },
        },
      });
      emit(app, "setup-patch", { patch: { configurationImport: false } });
    }
    await selectCertificate(cert, "file");
    clickStep(cert, "next");
    await screen(app, "venue");
    emit(app, "setup-patch", { patch: { email: testEmail } });
    emit(app, "setup-advance");
    const mail = await screen(app, "email");
    clickStep(mail, "test");
    await expect
      .poll(() => mail.shadowRoot!.querySelector("[data-test=next]")?.hasAttribute("disabled"))
      .toBe(false);
    clickStep(mail, "next");
    clickStep(await screen(app, "review"), "provision");
    await expect.poll(() => tests).toBe(1);
    await screen(app, "review");
    if (kind === "start empty") {
      expect(claims(requests)[0]?.body).toMatchObject({
        venue: {
          seriesCode: "S",
          fullSeriesCode: "F",
          correctiveSeriesCode: "SR",
          fullCorrectiveSeriesCode: "FR",
        },
      });
      return;
    }
    if (kind === "reload") {
      app.remove();
      await expect
        .poll(async () =>
          (await navigator.locks.query()).held?.some((lock) =>
            lock.name?.endsWith(initial.attemptId),
          ),
        )
        .toBe(false);
      const resumed = await mountLive({
        claimed: true,
        intercept(path, body, headers) {
          return (
            ownerStatus({
              venue: {
                ...initial.venue,
                legalName: "Edited Company",
                admin: { ...initial.venue.admin, locale: "es-ES" },
              },
            })(path, body, headers) ?? intercept(path, body, headers)
          );
        },
      });
      const file = await screen(resumed.app, "cert");
      await selectCertificate(file, "again");
      clickStep(file, "next");
      expect(nativeInput(await screen(resumed.app, "venue"), "legalName").value).toBe(
        "Edited Company",
      );
      emit(resumed.app, "setup-goto", { screen: "admin" });
      const account = await screen(resumed.app, "admin");
      clickStep(account, "next");
      clickStep(await screen(resumed.app, "cert"), "next");
      await screen(resumed.app, "venue");
      emit(resumed.app, "setup-advance");
      await screen(resumed.app, "email");
      emit(resumed.app, "setup-goto", { screen: "review" });
      clickStep(await screen(resumed.app, "review"), "provision");
      await screen(resumed.app, "done");
      expect(claims(resumed.requests)[0]?.body).not.toHaveProperty("venue.admin.locale");
      expect(claims(resumed.requests)[0]?.body).toMatchObject({
        venue: { admin: { password: "", pin: "" }, legalName: "Edited Company" },
      });
      return;
    }
    if (kind === "offline recipient") {
      emit(app, "setup-goto", { screen: "admin" });
      await screen(app, "admin");
      emit(app, "setup-patch", { patch: { venue: { admin: { email: "changed@example.test" } } } });
      emit(app, "setup-goto", { screen: "email" });
      offline = true;
      clickStep(await screen(app, "email"), "test");
      const owner = await screen(app, "first-owner");
      offline = false;
      expect
        .soft(ownerWords(owner))
        .toBe(
          "The box didn't confirm whether it carried out this request. Reload this page to check.",
        );
      owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
      const email = await screen(app, "email");
      expect(email.shadowRoot!.querySelector("[data-test=next]")?.hasAttribute("disabled")).toBe(
        true,
      );
      return;
    }
    emit(app, "setup-goto", { screen: "venue" });
    await screen(app, "venue");
    emit(app, "setup-patch", { patch: { venue: { legalName: "Corrected SL" } } });
    emit(app, "setup-advance");
    const again = await screen(app, "email");
    if (kind === "unchanged email") {
      expect(again.shadowRoot!.querySelector("[data-test=next]")?.hasAttribute("disabled")).toBe(
        false,
      );
      clickStep(again, "back");
      await screen(app, "venue");
      return;
    }
    emit(app, "setup-goto", { screen: "review" });
    expect(actionRefusal(await screen(app, "review"))).toBeFalsy();
    offline = true;
    clickStep(await screen(app, "review"), "provision");
    const owner = await screen(app, "first-owner");
    offline = false;
    owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
    expect((await screen(app, "review")).shadowRoot!.textContent).toContain("Corrected SL");
  },
);

it("focuses the editable tax ID from the AEAT refusal", async () => {
  const { app } = await mountLive({
    intercept(path) {
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: null, legalName: null });
      if (path.endsWith("/fiscal-test"))
        return Response.json({ status: "rejected", rejections: [replies[4109]] });
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "personal");
  clickStep(cert, "next");
  await screen(app, "venue");
  emit(app, "setup-patch", {
    patch: { venue: { taxId: venue.taxId, legalName: venue.legalName } },
  });
  emit(app, "setup-advance");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  const edit = page.getByRole("button", { name: "Edit Tax ID", exact: true });
  await expect.element(edit).toBeVisible();
  const review = await screen(app, "review");
  const rows = actionRefusal(review)!.querySelector("slot")!.assignedElements()[0]!;
  expect(rows.querySelector("wt-button")?.ariaLabel).toBe("Edit Tax ID");
  await edit.click({ timeout: 3000 });
  const input = nativeInput(await screen(app, "venue"), "taxId");
  expect(input.readOnly).toBe(false);
  await expect.poll(() => input.matches(":focus")).toBe(true);
});

it("retries an imported shop on the same attempt with its taxpayer choice after refusal", async () => {
  let revision = 0;
  let tests = 0;
  const intent = { configurationImport: true, newTaxpayer: true };
  const { app, requests } = await mountLive({
    intercept(path) {
      if (path.endsWith("/claim"))
        return Response.json({
          state: { ...initial, ...intent, revision: ++revision },
          capability: "A".repeat(43),
          ownerGeneration: 1,
        });
      if (path.endsWith("/certificate/inspect"))
        return Response.json({ taxId: venue.taxId, legalName: venue.legalName });
      if (path.endsWith("/fiscal-test") && ++tests === 1)
        return Response.json({
          status: "rejected",
          rejections: [replies[4107]],
        });
    },
  });
  await importShop(app);
  const cert = await screen(app, "cert");
  await selectCertificate(cert, "import");
  clickStep(cert, "next");
  await screen(app, "venue");
  expect(inspections(requests)[0]?.headers.get("X-Waitron-Setup-Attempt")).toBe(initial.attemptId);
  for (const legalName of ["First Company", "Corrected Company"]) {
    emit(app, "setup-patch", { patch: { venue: { legalName } } });
    emit(app, "setup-advance");
    await screen(app, "email");
    emit(app, "setup-goto", { screen: "review" });
    clickStep(await screen(app, "review"), "provision");
    await expect.poll(() => tests).toBe(legalName === "First Company" ? 1 : 2);
    const edit = claims(requests).at(-1)!;
    expect(edit.body).toMatchObject({ ...intent, venue: { legalName } });
    expect(edit.headers.get("X-Waitron-Setup-Attempt")).toBe(initial.attemptId);
    if (tests === 1) {
      const review = await screen(app, "review");
      await expect.poll(() => actionRefusal(review)?.textContent).toContain("4107:");
      const edit = review.shadowRoot!.querySelector<HTMLElement>("wt-form-actions dl wt-button")!;
      expect(edit.ariaLabel).toBe("Edit AEAT certificate");
      edit.click();
      const replacement = await screen(app, "cert");
      await selectCertificate(replacement, "replacement");
      clickStep(replacement, "next");
      await screen(app, "venue");
    }
  }
  await screen(app, "done");
});

it("protects the kept taxpayer from a different certificate before and after reload", async () => {
  const state = { ...initial, configurationImport: true, newTaxpayer: false };
  const intercept: Intercept = (path, body, headers) => {
    if (path.endsWith("/claim"))
      return Response.json({ state, capability: "A".repeat(43), ownerGeneration: 1 });
    if (path.endsWith("/certificate/inspect"))
      return Response.json({ taxId: "B76365782", legalName: "Different Company" });
    return ownerStatus(state)(path, body, headers);
  };
  const { app } = await mount({ intercept });
  await importShop(app, false);
  async function mismatch(host: SetupApp) {
    const cert = await screen(host, "cert");
    await selectCertificate(cert, "wrong");
    clickStep(cert, "next");
    await expect
      .poll(
        () =>
          cert.shadowRoot!.querySelector<HTMLElement & { error: string }>("[data-test=pfx]")!.error,
      )
      .toContain(
        "This certificate is for tax ID B76365782, but the venue's tax ID is B12345674. Choose the venue's certificate or correct its tax ID.",
      );
  }
  await mismatch(app);
  app.remove();
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
  await mismatch((await mount({ claimed: true, intercept })).app);
});

it.each(["before", "after"])(
  "closes the internet time wait %s the fiscal test without losing details and reopens it on Provision",
  async (when) => {
    let tested = false;
    const { app, requests } = await mountLive({
      intercept(path, body) {
        if (path.endsWith("/certificate/inspect"))
          return Response.json({ taxId: venue.taxId, legalName: venue.legalName });
        if (path.endsWith("/fiscal-test")) tested = true;
        if (path.endsWith("/preparation") && (when === "before" || tested))
          return clockResponse(body, initial, false, "same_machine");
      },
    });
    const cert = await certificateFirst(app);
    await selectCertificate(cert, "retained");
    clickStep(cert, "next");
    await screen(app, "venue");
    emit(app, "setup-advance");
    await screen(app, "email");
    emit(app, "setup-patch", { patch: { email: testEmail } });
    emit(app, "setup-goto", { screen: "review" });
    const review = await screen(app, "review");
    clickStep(review, "provision");
    const close = page.getByRole("button", { name: "Close", exact: true });
    await close.click({ timeout: 2500 });
    await expect.poll(() => app.shadowRoot!.querySelector("setup-initial-setup-screen")).toBeNull();
    expect(tested).toBe(when === "after");
    const returned = await screen(app, "review");
    expect(returned).toMatchObject({
      draft: {
        email: testEmail,
        aeatCert: { pfxBase64: btoa("retained"), passphrase: "test passphrase" },
      },
    });
    clickStep(returned, "provision");
    await expect.element(close).toBeVisible();
    expect(claims(requests)).toHaveLength(2);
  },
);

it("Reconnect after publication reaches the pack when setup routes have disappeared", async () => {
  let restarted = false;
  const { app, requests } = await reloadHoldingKey((...args) => {
    if (!restarted) return ownerStatus({ status: "publication" })(...args);
    if (args[0] === "/health")
      return Response.json({ ok: true, startedAt: "2026-12-22T09:00:00Z" });
    return new Response(null, { status: 404 });
  });
  const owner = await screen(app, "first-owner");
  await expect.poll(() => enabled(owner, "reconnect-first")).toBe(true);
  restarted = true;
  owner.querySelector<HTMLElement>("[data-test=reconnect-first]")!.click();
  const done = await screen(app, "done");
  await expect.poll(() => done.shadowRoot!.querySelector("wt-input")?.type).toBe("password");
  expect(done.shadowRoot!.textContent).toContain(initial.venue.admin.email);
  expect(requests.some((r) => r.path.endsWith("/provision"))).toBe(false);
});

it("keeps the same waiting page while completed Setup still answers", async () => {
  let checks = 0;
  const { app } = await reloadHoldingKey((...args) => {
    if (args[0] === "/setup-api/status") checks++;
    return ownerStatus({ status: "complete" })(...args);
  });
  const done = await screen(app, "done");
  const before = checks;
  Object.assign(done, { pollIntervalMs: 30 });
  await expect.poll(() => !done.isConnected || checks >= before + 2).toBe(true);
  expect(done.isConnected).toBe(true);
});

it.each([true, false])(
  "only locks the start of day from a file (import %s)",
  async (configurationImport) => {
    const { app } = await mount();
    await screen(app, "mode");
    emit(app, "setup-patch", { patch: { mode: "live", venue, configurationImport } });
    emit(app, "setup-goto", { screen: "venue" });
    const form = await screen(app, "venue");
    const field = form.shadowRoot!.querySelector("[data-test=dayCutover]")!;
    expect(field).toHaveProperty("value", venue.dayCutover);
    expect(field.hasAttribute("readonly")).toBe(configurationImport);
    expect(
      form.shadowRoot!.textContent?.includes(
        "You can change this time in Venue settings after setup.",
      ),
    ).toBe(configurationImport);
  },
);

const company = { taxId: "B12345674", legalName: "Certificate Company" };
const bare = { taxId: null, legalName: null };
const adviser = {
  ...bare,
  person: { taxId: "00000000T", legalName: "TEST SAMPLE FIXTURE" },
};

it("suggests the adviser but claims the company typed over both fields", async () => {
  const { app, requests } = await mountLive({
    intercept(path) {
      if (path.endsWith("/certificate/inspect")) return Response.json(adviser);
    },
  });
  const cert = await certificateFirst(app);
  await selectCertificate(cert, "adviser");
  clickStep(cert, "next");
  const details = await screen(app, "venue");
  for (const key of ["taxId", "legalName"] as const) {
    const input = nativeInput(details, key);
    expect(input.value).toBe(adviser.person[key]);
    expect(input.readOnly).toBe(false);
    await userEvent.fill(input, venue[key]);
  }
  clickStep(details, "next");
  await screen(app, "email");
  emit(app, "setup-goto", { screen: "review" });
  clickStep(await screen(app, "review"), "provision");
  const saved = { taxId: "B12345674", legalName: "Olive SL" };
  await expect.poll(() => claims(requests)[0]?.body).toMatchObject({ venue: saved });
});

it("replaces only the personal suggestions and leaves imported details intact", () => {
  const session = { ...initial, status: "claimed", environment: "production" } as const;
  const imported = { ...session, configurationImport: true } as const;
  const own = { ...adviser, person: { taxId: "X0000000T", legalName: "OWNER TEST" } };
  const switchToPerson = (draft: typeof company) =>
    certificateVenue(draft, { ...own }, company, undefined, false, false);
  expect.soft(switchToPerson(company)).toEqual(own.person);
  expect(switchToPerson({ ...company, legalName: venue.legalName })).toEqual({
    legalName: venue.legalName,
  });
  for (const id of [own.person, { taxId: "Q0000000J", legalName: "Saved Company" }]) {
    const saved = { ...session, venue: { ...session.venue, ...id } };
    const wrong = certificateVenue(saved.venue, company, undefined, saved, false, true);
    expect(wrong).toMatchObject(company);
    const next = { ...adviser };
    const back = certificateVenue(wrong, next, company, saved, false, true);
    expect.soft(back).toMatchObject(id);
    expect.soft(certificateVenue(back, { ...adviser }, next, saved, false, true)).toMatchObject(id);
    if (id === own.person)
      expect(certificateVenue(wrong, { ...own }, company, saved, false, true)).toMatchObject(id);
  }
  const held = certificateVenue(own.person, own, undefined, undefined, false, false);
  expect(certificateVenue(held, { ...adviser }, own, undefined, false, false)).toEqual(held);
  const suggested = certificateVenue({}, adviser, undefined, undefined, false, false);
  expect(suggested).toEqual(adviser.person);
  expect(certificateVenue(suggested, bare, adviser, undefined, false, false)).toEqual({});
  for (const typed of [{ legalName: venue.legalName }, { taxId: venue.taxId }]) {
    const kept = certificateVenue(typed, { ...adviser }, undefined, undefined, false, false);
    expect(kept).toEqual(typed);
  }
  const edited = { ...adviser.person, legalName: "Fixture Test Sample" };
  const same = certificateVenue(edited, { ...adviser }, adviser, undefined, false, false);
  expect(same).toEqual(edited);
  const replace = (draft: typeof company, legalName: string | null = company.legalName) =>
    certificateVenue(draft, { ...company, legalName }, adviser, undefined, false, false);
  expect(replace(adviser.person)).toEqual(company);
  expect(replace(venue)).toEqual(venue);
  expect(replace({ ...adviser.person, taxId: company.taxId })).toEqual(company);
  expect.soft(replace({ ...adviser.person, legalName: venue.legalName })).toEqual(company);
  expect.soft(replace(edited)).toEqual(company);
  expect(replace(edited, null)).toEqual({ taxId: company.taxId });
  const first = { ...adviser };
  expect(certificateVenue(venue, first, undefined, imported, false, true)).toEqual(venue);
  expect(certificateVenue(venue, company, first, imported, false, true)).toEqual(venue);
  for (const state of [imported, session]) {
    expect(certificateVenue(company, { ...adviser }, company, state, false, true)).toEqual(company);
  }
});
