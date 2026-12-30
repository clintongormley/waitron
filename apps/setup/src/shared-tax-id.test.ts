import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED } from "@waitron/ui";
import type { WtInput } from "@waitron/ui/src/components/wt-input.js";
import type { WtSwitch } from "@waitron/ui/src/components/wt-switch.js";
import type { ProvisionBody, SetupApi } from "./api/client.js";
import type { SetupReviewScreen } from "./screens/review-screen.js";
import type { SetupVenueScreen } from "./screens/venue-screen.js";
import type { DeepPartial, Screen, SetupApp } from "./setup-app.js";
import "./setup-app.js";
import { setLocale } from "./i18n/t.js";
import { saveSetupCloudReturn } from "./setup-cloud-return.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";

const details = {
  country: "ES",
  taxId: "B12345674",
  legalName: "Deli del Sol SL",
  taxpayerDomicile: "Calle Mayor 1, 28013 Madrid",
  name: "Calle Mayor",
  fiscalTerritory: "ES-common",
  invoiceLocales: ["es-ES"],
  addressLine1: "Calle Mayor 1",
  addressLine2: null,
  postalCode: "28013",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "06:00",
};
const codes = (before: string) => ({
  seriesCode: `${before}S`,
  fullSeriesCode: `${before}F`,
  correctiveSeriesCode: `${before}SR`,
  fullCorrectiveSeriesCode: `${before}FR`,
});
const REASON = "Each venue's invoices must start differently. Cannot be changed once live.";

type Inside = { screen: Screen; draft: DeepPartial<ProvisionBody> };
let app: SetupApp & HTMLElement;
let inside: Inside;
const provision = vi.fn().mockResolvedValue({ provisioned: true, restarting: true });
const stageConfiguration = vi.fn();
const status = { environment: "preproduction", needs: ["venue"], cloudSignInAvailable: true };

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  provision.mockClear();
  for (const key of ["tab", "return", "result", "signed-in"])
    sessionStorage.removeItem(`waitron-setup-cloud-${key}`);
});

const page = () => app.shadowRoot!.querySelector<SetupVenueScreen>("setup-venue-screen")!;
const at = <T>(selector: string) => page().shadowRoot!.querySelector<T & HTMLElement>(selector)!;
const shared = () => at<WtSwitch>("[name=sharedTaxId]");
const letters = () => at<WtInput>("[name=invoiceNumberPrefix]");
const nextButton = () => at<{ disabled: boolean }>("[data-test=next]");
const tell = (from: HTMLElement, name: string, detail: object) =>
  from.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));

async function start(first: Screen, theme?: "light" | "dark") {
  const api = {
    firstSetupStatus: async () => ({ claimed: false }),
    firstSetupOfferings: async () => ({ modules: [] }),
    getDiscovery: async () => ({ caDownloadAvailable: false }),
    getStatus: async () => status,
    cloudAccount: async () => ({}),
    provision,
    stageConfiguration,
  } as unknown as SetupApi;
  const { el, host } = await mountWidget<SetupApp>("setup-app", { api }, theme);
  app = el;
  inside = el as unknown as Inside;
  await vi.waitFor(() => expect(inside.screen).toBe(first));
  return host;
}

async function open(screen: Screen) {
  inside.screen = screen;
  await app.updateComplete;
  const shown = app.shadowRoot!.querySelector<SetupReviewScreen>(`[data-test=screen-${screen}]`)!;
  await shown.updateComplete;
  return shown;
}

async function mount(held: object = {}, mode: ProvisionBody["mode"] = "prepare", theme?: "dark") {
  const host = await start("mode", theme);
  inside.draft = { mode, venue: { ...details, ...held } };
  await open("venue");
  return host;
}

async function toggle() {
  await userEvent.click(shared().shadowRoot!.querySelector("input")!);
  await page().updateComplete;
}

async function type(text: string) {
  await userEvent.fill(letters().shadowRoot!.querySelector("input")!, text);
  await page().updateComplete;
}

async function next() {
  nextButton().click();
  await app.updateComplete;
  await page()?.updateComplete;
}

/** The codes the box is sent once Next and then Review are pressed. */
async function sent() {
  await next();
  expect(inside.screen).not.toBe("venue");
  const review = await open("review");
  review.shadowRoot!.querySelector<HTMLElement>("[data-test=provision]")!.click();
  await vi.waitFor(() => expect(provision).toHaveBeenCalledOnce());
  const venue = provision.mock.calls[0]![0].venue;
  return Object.fromEntries(Object.keys(codes("")).map((key) => [key, venue[key]]));
}

it("off shows no line", async () => {
  await mount({}, "live");
  expect(shared().label).toBe("Another venue uses this same tax ID");
  expect(shared().checked).toBe(false);
  expect(shared().description).toBe("");
  expect(page().shadowRoot!.textContent).not.toContain(REASON);
  expect(letters()).toBeNull();
  await toggle();
  expect(shared().description).toBe(REASON);
  expect(page().shadowRoot!.textContent).toContain(REASON);
  const names = [...page().shadowRoot!.querySelectorAll("[name]")].map((each) =>
    each.getAttribute("name"),
  );
  expect(names.slice(1, 5)).toEqual(["taxId", "sharedTaxId", "invoiceNumberPrefix", "legalName"]);
});

it("Demo does not ask", async () => {
  await mount({}, "demo");
  expect([at("[name=country]") === null, shared()]).toEqual([false, null]);
});

it("off sends S, F, SR, FR when nothing was imported", async () => {
  await mount();
  expect(await sent()).toEqual(codes(""));
});

it.each([
  ["b2 sends B2-S, B2-F, B2-SR, B2-FR", "b2", "B2"],
  ["Bar 2 sends BAR2-S", " Bar 2 ", "BAR2"],
])("%s", async (_name, typed, tidied) => {
  await mount();
  await toggle();
  await type(typed);
  await userEvent.tab();
  await vi.waitFor(() => expect(letters().value).toBe(tidied));
  expect(await sent()).toEqual(codes(`${tidied}-`));
});

it("on and empty does not continue", async () => {
  const host = await mount({}, "prepare", "dark");
  await toggle();
  await userEvent.type(letters().shadowRoot!.querySelector("input")!, "{Enter}");
  await vi.waitFor(() => expect(letters().error).toBe(EMPTY_REQUIRED));
  expect(inside.screen).toBe("venue");
  expect(nextButton().disabled).toBe(true);
  await expectNoA11yViolations(host);
  await toggle();
  expect(nextButton().disabled).toBe(false);
});

it.each([
  ["bar-2", "BAR-2", "“-” is not a letter from A to Z or a digit."],
  ["pe\u00f1abar", "PE\u00d1ABAR", "“\u00d1” is not a letter from A to Z or a digit."],
  ["straße", "STRAßE", "“ß” is not a letter from A to Z or a digit."],
  ["barcentro", "BARCENTRO", "This is longer than 6 characters."],
])("refuses %s on Next, and then as the person types", async (typed, shown, words) => {
  await mount();
  await toggle();
  await type(typed);
  expect(letters().error).toBe("");
  await next();
  expect([letters().value, letters().error]).toEqual([shown, words]);
  await type("bar123");
  expect(letters().error).toBe("");
});

it("asks before Back drops typed letters, and Discard puts the switch back", async () => {
  await mount();
  const left = page();
  await toggle();
  await type("b2");
  at("[data-test=back]").click();
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(question.open).toBe(true));
  tell(question, "wt-unsaved-choice", { decision: "discard" });
  await vi.waitFor(() => expect(inside.screen).toBe("admin"));
  await left.updateComplete;
  expect(left.shadowRoot!.querySelector<WtSwitch>("[name=sharedTaxId]")!.checked).toBe(false);
});

it.each([
  ["an import with bar-S and the switch off sends bar-S unchanged", "bar-", "", "bar-"],
  ["an import with bar-S and the letters C3 typed sends the C3 codes", "bar-", "", "C3-"],
  ["an import with B2 opens with the switch on", "B2-", "B2", ""],
])("%s", async (_name, before, filledIn, after) => {
  const venue = { ...details, ...codes(before) };
  const preview = { venue, modules: [], stationsWithoutOutput: [], reconnectModules: [] };
  stageConfiguration.mockResolvedValue(preview);
  await mount();
  tell(app.shadowRoot!.querySelector("main")!, "configuration-requested", {
    request: { artifact: new File(["x"], "old.waitron-config"), passphrase: "passphrase" },
  });
  await vi.waitFor(() => expect(inside.screen).toBe("configuration-preview"));
  await open("venue");
  expect(shared().checked).toBe(filledIn !== "");
  if (filledIn === "") await toggle();
  expect(letters().value).toBe(filledIn);
  await type("C3");
  await toggle();
  await toggle();
  expect(letters().value).toBe("C3");
  if (after !== "C3-") await toggle();
  expect(await sent()).toEqual(codes(after));
});

it("comes back switched on, with its letters, from Cloud sign-in", async () => {
  const admin = { firstNames: "A", lastNames: "B", displayName: "A", email: "a@bar.example" };
  const venue = { ...details, ...codes("B2-"), admin };
  saveSetupCloudReturn(sessionStorage, { mode: "prepare", venue }, undefined);
  sessionStorage.setItem("waitron-setup-cloud-tab", "tab");
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  await start("venue");
  await vi.waitFor(() => expect(letters().value).toBe("B2"));
});

it("Review shows the row only with a prefix", async () => {
  await mount(codes("B2-"));
  const review = await open("review");
  const row = () => review.shadowRoot!.querySelector("[data-test=summary-invoiceNumberPrefix]");
  expect(row()!.textContent).toBe("B2");
  expect(row()!.previousElementSibling!.textContent).toBe("Invoice numbers start with");
  review.draft = { mode: "prepare", venue: { ...details, ...codes("bar-") } };
  await review.updateComplete;
  expect(row()).toBeNull();
});
