import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import type { SetupApp } from "./setup-app.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import { setLocale } from "./i18n/t.js";
import { initialOwnerStrings } from "./screens/initial-owner-strings.js";
import { shellEn, shellEs } from "./i18n/strings/shell.js";
import { initial } from "../test/first-setup-browser.js";
import { click, formErrors, namedSummary, q, shown } from "../test/missing-database-browser.js";
import { heldFixture, refusedCause, settled } from "../test/held-database-browser.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";

beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
});
const locales = ["en-GB", "es-ES"] as const;
const stringsFor = (locale: string) => initialOwnerStrings[locale.startsWith("es") ? "es" : "en"];
const shellFor = (locale: string) => (locale.startsWith("es") ? shellEs : shellEn);
const text = (app: SetupApp) => app.shadowRoot!.textContent!;
const startAgainSends = (requests: { path: string }[]) =>
  requests.filter((r) => r.path.endsWith("/resolution/start-again"));
function expectNoConfirmation(app: SetupApp, t: ReturnType<typeof stringsFor>) {
  expect(q(app, "start-again-deletes")).toBeNull();
  for (const words of [t.heldLost, t.noInvoiceSent]) expect(text(app)).not.toContain(words);
  expect(q(app, "retire-confirmed")).toBeNull();
  expect(q(app, "confirm-start-again")).toBeNull();
}
const refusalWords = (app: SetupApp) => q(app, "start-again-refused")?.textContent!.trim();
async function confirmAndSend(app: SetupApp, requests: { path: string }[]) {
  await click(app, "start-again");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(q<HTMLInputElement>(app, "retire-confirmed")!);
  await app.updateComplete;
  await click(app, "confirm-start-again");
  await expect.poll(() => startAgainSends(requests)).toHaveLength(1);
}

for (const locale of locales) {
  it(`${locale}: a send refused kept-records after the confirmation closes it, says the setup changed, and Start again then draws the fault`, async () => {
    const t = stringsFor(locale);
    let summaries = 0;
    const { app, requests } = await heldFixture({
      locale,
      // The first read draws the confirmation and the second is the send's own check.
      summary: () => (summaries++ < 2 ? Response.json(namedSummary) : refusedCause("kept-records")),
      startAgain: () => refusedCause("kept-records"),
    });
    await confirmAndSend(app, requests);
    await expect.poll(() => q(app, "retire-confirmed")).toBeNull();
    await settled(app);
    expect(formErrors(app)).toContain(t.heldChanged);
    expect(q<WtButton>(app, "start-again")!.disabled).toBe(false);
    await click(app, "start-again");
    await expect.poll(() => refusalWords(app)).toBe(t.keptFault);
    await settled(app);
    expect(formErrors(app)).not.toContain(t.heldChanged);
    expect(q(app, "start-again")).toBeNull();
    expectNoConfirmation(app, t);
    expect(startAgainSends(requests)).toHaveLength(1);
  });
}

for (const locale of locales) {
  it(`${locale}: a summary refused kept-records: draws the fault and offers no confirmation`, async () => {
    const t = stringsFor(locale);
    const { app, requests } = await heldFixture({
      locale,
      summary: () => refusedCause("kept-records"),
    });
    await click(app, "start-again");
    await expect.poll(() => refusalWords(app)).toBe(t.keptFault);
    await settled(app);
    expectNoConfirmation(app, t);
    expect(q(app, "start-again")).toBeNull();
    expect(q(app, "reconnect-first")).not.toBeNull();
    expect(startAgainSends(requests)).toEqual([]);
  });
}

it("where an invalid setup envelope has no revision: no Start again, and the page says deleting is not offered", async () => {
  const t = stringsFor("en-GB");
  const { app, requests } = await heldFixture({
    inspection: () => ({
      revision: null,
      ownerGeneration: null,
    }),
  });
  await settled(app);
  expect(q<WtButton>(app, "start-again")!.disabled).toBe(true);
  expect(refusalWords(app)).toBe(t.wipeUnavailable);
  expect(app.shadowRoot!.querySelector(".form-message")).toBeNull();
  expect(requests.filter((r) => r.path.endsWith("/start-again/summary"))).toEqual([]);
});

it("a setup that saved its trading settings still offers Start again and Recover from backup", async () => {
  const { app } = await heldFixture({
    inspection: () => ({
      artifacts: [{ name: "trading.env", status: "present", digest: "c".repeat(64) }],
    }),
  });
  await settled(app);
  expect(q<WtButton>(app, "start-again")!.disabled).toBe(false);
  expect(q<WtButton>(app, "recover-backup")!.disabled).toBe(false);
});

for (const locale of locales) {
  it(`${locale}: the summary refused because the setup finished: says so, and Start again is no longer offered`, async () => {
    const t = stringsFor(locale);
    const { app, requests } = await heldFixture({
      locale,
      summary: () => refusedCause("setup-finished"),
    });
    await click(app, "start-again");
    await expect.poll(() => refusalWords(app)).toBe(t.setupFinished);
    await settled(app);
    expect(q(app, "start-again")).toBeNull();
    expect(shown(app)).not.toContain(shellFor(locale)["shell.not_ready"]);
    expect(text(app)).not.toContain(t.wipeUnavailable);
    expect(q(app, "reconnect-first")).not.toBeNull();
    expect(startAgainSends(requests)).toEqual([]);
  });
}

it("Start again refused at the send with setup-finished: the page says why, and Start again is no longer offered", async () => {
  const t = stringsFor("en-GB");
  const { app, requests } = await heldFixture({ startAgain: () => refusedCause("setup-finished") });
  await confirmAndSend(app, requests);
  await expect.poll(() => text(app)).toContain(t.setupFinished);
  await settled(app);
  expect(q(app, "start-again")).toBeNull();
  expect(q(app, "retire-confirmed")).toBeNull();
  const refusal = q(app, "start-again-refused")!;
  expect(refusal.querySelector('.form-message[role="alert"]')?.textContent).toBe(t.setupFinished);
  expect(refusal.nextElementSibling).toBe(q(app, "reconnect-first"));
  expect(app.shadowRoot!.activeElement).toBe(refusal);
  expect(shown(app)).not.toContain(t.statusUnreadable);
  expect(shown(app)).not.toContain(shellEn["shell.not_ready"]);
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "start-again")?.disabled).toBe(false);
  expect(refusalWords(app)).toBeUndefined();
  expect(startAgainSends(requests)).toHaveLength(1);
});

it("Start again refused at the send with a cause the page has no words for keeps the confirmation and the generic refusal", async () => {
  const t = stringsFor("en-GB");
  const { app, requests } = await heldFixture({ startAgain: () => refusedCause("other-cause") });
  await confirmAndSend(app, requests);
  await settled(app);
  expect(q(app, "retire-confirmed")).not.toBeNull();
  expect(formErrors(app)).toContain(shellEn["shell.provision.failed"]);
  expect(text(app)).not.toContain(t.setupFinished);
  expect(q(app, "start-again-refused")).toBeNull();
});

it("Reconnect after a refusal reads the box again and forgets it", async () => {
  const t = stringsFor("en-GB");
  const { app } = await heldFixture({ summary: () => refusedCause("setup-finished") });
  await click(app, "start-again");
  await expect.poll(() => text(app)).toContain(t.setupFinished);
  await settled(app);
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "start-again")?.disabled).toBe(false);
  expect(text(app)).not.toContain(t.setupFinished);
});
