import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { held, permission } from "../../test/diagnosis-browser-fixtures.js";
import { AeatCertificateClient, type CertificateCardView } from "./client.js";
import "./certificate-card.js";

const installed: NonNullable<CertificateCardView["installed"]> = {
  kind: "representante",
  organisation: "CASA DELGADO SL",
  taxId: "B12345674",
  taxIdMatches: true,
  issuer: "FNMT-RCM",
  validFrom: "2026-03-14T08:00:00.000Z",
  validUntil: "2028-03-14T08:00:00.000Z",
  daysLeft: 441,
  stage: null,
  installedAt: "2026-12-28T09:20:00.000Z",
  source: "dashboard",
  installedByName: "Marta Puig",
  lastAcceptedAt: null,
};
const saved: CertificateCardView = {
  filing: true,
  revision: "rev-1",
  timeZone: "Europe/Madrid",
  installed,
};
const FAILED = "Request unsuccessful, please try again.";

let locale = "";
const size = { width: window.innerWidth, height: window.innerHeight };
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(async () => {
  cleanup();
  setLocale(locale);
  await page.viewport(size.width, size.height);
});

async function open(
  over: Partial<CertificateCardView> = {},
  readOnly = false,
  auth = permission(),
  theme: "light" | "dark" = "light",
) {
  cleanup();
  await mountThemed("<div></div>", theme);
  const reads = { answer: { ...saved, ...over } as CertificateCardView };
  const calls: { body: unknown; signal: AbortSignal; wait: ReturnType<typeof held<unknown>> }[] =
    [];
  const request = vi.fn((_path: string, method: string, body?: unknown, options?: object) => {
    if (method === "GET") return Promise.resolve(reads.answer);
    const wait = held<unknown>();
    calls.push({ body, signal: (options as { signal: AbortSignal }).signal, wait });
    return wait.promise;
  });
  const card = document.createElement("dashboard-aeat-certificate-card");
  card.client = new AeatCertificateClient(request as unknown as DashboardRequest);
  card.permissionContinuation = auth.hook;
  card.readOnly = readOnly;
  host.append(card);
  await vi.waitFor(() =>
    expect(card.shadowRoot!.querySelector("[data-state=loaded]")).not.toBeNull(),
  );
  const root = () =>
    card.shadowRoot!.querySelector("dashboard-aeat-certificate-validate")?.shadowRoot;
  const find = (name: string) =>
    root()?.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${name}]`) ?? null;
  const look = (name: string) => {
    const button = find(name);
    return button && `${button.variant} ${button.textContent.trim()}`;
  };
  const words = (selector: string) =>
    root()?.querySelector(selector)?.textContent.replace(/\s+/g, " ").trim();
  const error = () => root()!.querySelector("wt-form-actions")!.error;
  await userEvent.click(card.shadowRoot!.querySelector("[data-test=certificate-validate]")!);
  await vi.waitFor(() => expect(find("validate-close")).not.toBeNull());
  const answer = async (value: unknown) => {
    await userEvent.click(find("validate-again") ?? find("validate")!);
    calls.at(-1)!.wait[Object.hasOwn(value ?? {}, "code") ? "reject" : "resolve"](value);
    await vi.waitFor(() => expect(find("validate")!.loading).toBe(false));
  };
  return { card, auth, reads, request, calls, root, find, look, words, error, answer };
}

it("opening sends nothing, and a fast double press sends one request", async () => {
  const { calls, find, look, words, root } = await open();
  expect(words(".cert")).toBe(
    "Installed certificate CASA DELGADO SL · B12345674 Valid until 14 Mar 2028",
  );
  expect(look("validate")).toBe("primary Validate");
  expect(calls).toHaveLength(0);
  const status = root()!.querySelector("[role=status]");
  find("validate")!.click();
  find("validate")!.click();
  await userEvent.click(find("validate")!);
  expect(calls.map((call) => call.body)).toEqual([{ expectedRevision: "rev-1" }]);
  expect(look("validate")).toBe("primary Validate");
  calls[0]!.wait.resolve({ reason: "valid" });
  await vi.waitFor(() => expect(words("[role=status]")).toBe("Valid"));
  expect(root()!.querySelector("[role=status]")).toBe(status);
});

it.each([
  ["valid", false, "secondary Validate again", null],
  ["unreachable", false, "primary Validate again", null],
  ["other_taxpayer", false, "primary Replace certificate", null],
  ["not_accepted", false, "primary Replace certificate", "secondary Validate again"],
  ["aeat_refused", false, "primary Replace certificate", "secondary Validate again"],
  ["other_taxpayer", true, "secondary Validate again", null],
  ["aeat_refused", true, "secondary Validate again", null],
])("after %s (read-only %s) the main button is %s", async (reason, readOnly, main, again) => {
  const { answer, look } = await open({}, readOnly);
  await answer({ reason });
  expect(look("validate")).toBe(main);
  expect(look("validate-again")).toBe(again);
});

it("Validate again under the answer checks again and keeps focus in the window", async () => {
  const { answer, calls, find, look, words } = await open();
  await answer({ reason: "not_accepted" });
  await userEvent.click(find("validate-again")!);
  expect(calls).toHaveLength(2);
  expect(words("[role=status]")).toBe("");
  expect(look("validate")).toBe("primary Validate again");
  expect(find("validate")!.matches(":focus-within")).toBe(true);
});

it("Replace certificate closes this window and opens Replace", async () => {
  const { answer, card, find, root } = await open();
  await answer({ reason: "other_taxpayer" });
  await userEvent.click(find("validate")!);
  await vi.waitFor(() =>
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
  );
  expect(root()).toBeUndefined();
});

it.each([
  ["check_failed", { reason: "check_failed" }],
  ["an unknown reason", { reason: "future" }],
  ["a missing date", { reason: "expired" }],
  ["an empty reply", null],
  ["a lost reply", { code: "connection.failed" }],
])("%s gives the red line alone", async (_name, value) => {
  const { answer, error, words, look } = await open();
  await answer(value);
  expect(error()).toBe(FAILED);
  expect(words("[role=status]")).toBe("");
  expect(look("validate")).toBe("primary Validate");
});

it.each(["Close", "removal", "account change", "new card"])(
  "%s stops the request and drops its late answer",
  async (how) => {
    const { calls, find, card, auth, reads, words, error, request } = await open();
    const panel = card.shadowRoot!.querySelector("dashboard-aeat-certificate-validate")!;
    await userEvent.click(find("validate")!);
    if (how === "Close") await userEvent.click(find("validate-close")!);
    else if (how === "removal") card.remove();
    else if (how === "account change") auth.change();
    else {
      reads.answer = { ...saved, revision: "rev-2" };
      document.dispatchEvent(new Event("venue-identity-changed"));
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    }
    await vi.waitFor(() => expect(calls[0]!.signal.aborted).toBe(true));
    calls[0]!.wait.resolve({ reason: "valid" });
    await calls[0]!.wait.promise;
    await panel.updateComplete;
    expect(panel.shadowRoot!.querySelector("[role=status]")!.textContent.trim()).toBe("");
    if (how === "Close" || how === "removal") return;
    expect(error()).toBe("");
    await userEvent.click(find("validate")!);
    calls[1]!.wait.resolve({ reason: "valid" });
    await vi.waitFor(() => expect(words("[role=status]")).toBe("Valid"));
  },
);

it("a certificate changed meanwhile is said in red, read again, and can be validated", async () => {
  const { calls, find, reads, words, error, look } = await open();
  await userEvent.click(find("validate")!);
  reads.answer = {
    ...saved,
    revision: "rev-2",
    installed: { ...installed, organisation: "NEW SL" },
  };
  calls[0]!.wait.reject({ code: "fiscal.certificate_changed" });
  await vi.waitFor(() => expect(words(".cert")).toContain("NEW SL"));
  expect(error()).toBe("The installed certificate changed.");
  expect(look("validate")).toBe("primary Validate");
  await userEvent.click(find("validate")!);
  expect(calls[1]!.body).toEqual({ expectedRevision: "rev-2" });
  expect(error()).toBe("");
});

it("a reader signs in in place, and the window comes back on the page that follows", async () => {
  const auth = permission(["fiscal.view"]);
  const signIn = vi.spyOn(auth.hook, "signIn");
  const { find, words } = await open({}, true, auth);
  expect(find("validate")!.disabled).toBe(true);
  expect(words(".authority p")).toBe(
    "Sign in to inspect this certificate. Sign-in can change the dashboard account.",
  );
  await userEvent.click(find("validate-sign-in")!);
  const asked = signIn.mock.calls[0]![0];
  expect(asked).toMatchObject({ permission: "system.manage" });
  auth.change(["system.manage"]);
  await vi.waitFor(() => expect(find("validate")!.disabled).toBe(false));
  expect(find("validate-sign-in")).toBeNull();

  auth.hook.takeHandOver = (key) =>
    key === asked.handOver!.key ? asked.handOver!.value : undefined;
  const next = document.createElement("dashboard-aeat-certificate-card");
  next.client = new AeatCertificateClient((async () => saved) as unknown as DashboardRequest);
  next.permissionContinuation = auth.hook;
  host.append(next);
  await vi.waitFor(() =>
    expect(next.shadowRoot!.querySelector("dashboard-aeat-certificate-validate")).not.toBeNull(),
  );
});

it("a permission lost while checking offers the sign-in", async () => {
  const { find, error, answer } = await open();
  await answer({ code: "authorization.not_permitted" });
  expect(find("validate-sign-in")).not.toBeNull();
  expect(error()).toBe("");
});

it.each([
  [{ stage: "expired" as const }, { reason: "valid" }, "Expired on 14 Mar 2028"],
  [{}, { reason: "not_yet_valid", date: "2026-03-14" }, "Valid from 14 Mar 2026"],
])("shows the date at fault in red", async (over, value, line) => {
  const { answer, words } = await open({ installed: { ...installed, ...over } });
  await answer(value);
  expect(words(".cert .fault")).toBe(line);
});

it("says what is not recorded or not on the certificate", async () => {
  const unrecorded = await open({ installed: null });
  expect(unrecorded.words(".cert")).toBe(
    "Installed certificate not recorded Valid until not recorded",
  );
  const noTaxId = await open({ installed: { ...installed, taxId: null } });
  expect(noTaxId.words(".cert")).toContain("CASA DELGADO SL · not shown on the certificate");
});

it("Escape while checking closes the window and focus goes back to the card's button", async () => {
  const { card, find, root, calls } = await open();
  await userEvent.click(find("validate")!);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(root()).toBeUndefined());
  expect(calls[0]!.signal.aborted).toBe(true);
  await vi.waitFor(() =>
    expect(
      card.shadowRoot!.querySelector("[data-test=certificate-validate]")!.matches(":focus-within"),
    ).toBe(true),
  );
});

it.each([
  ["light", "en"],
  ["dark", "es"],
  ["dark", "en"],
  ["light", "es"],
] as const)("has no accessibility violations (%s, %s, 390 px)", async (theme, language) => {
  setLocale(language);
  await page.viewport(390, 844);
  const { answer, find } = await open({}, false, permission(), theme);
  await expectNoA11yViolations(host);
  for (const reason of ["closed", "aeat_refused", "valid", "check_failed"]) {
    await answer({ reason });
    await expectNoA11yViolations(host);
  }
  await userEvent.click(find("validate")!);
  await expectNoA11yViolations(host);
});
