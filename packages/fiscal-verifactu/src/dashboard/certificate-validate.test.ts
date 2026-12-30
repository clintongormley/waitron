import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { held, permission, savedCard, taxWindow } from "../../test/certificate-window-fixtures.js";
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
const locale = currentLocale();
const size = { width: window.innerWidth, height: window.innerHeight };
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanup();
  setLocale(locale);
  await page.viewport(size.width, size.height);
});

async function open({
  card: over = {} as Partial<CertificateCardView>,
  readOnly = false,
  auth = permission(),
  theme = "light" as "light" | "dark",
} = {}) {
  cleanup();
  await mountThemed("<div></div>", theme);
  const box = { card: { ...savedCard, installed, ...over } };
  const calls: { args: unknown[]; signal: AbortSignal; wait: ReturnType<typeof held> }[] = [];
  const card = document.createElement("dashboard-aeat-certificate-card");
  card.client = new AeatCertificateClient(((...args: unknown[]) => {
    if (args[1] === "GET") return Promise.resolve(box.card);
    const wait = held();
    calls.push({ args, signal: (args[3] as { signal: AbortSignal }).signal, wait });
    return wait.promise;
  }) as DashboardRequest);
  Object.assign(card, { taxWindow, permissionContinuation: auth.hook, readOnly });
  host.append(card);
  const onCard = (selector: string) => card.shadowRoot!.querySelector<HTMLElement>(selector);
  await vi.waitFor(() => expect(onCard("[data-state=loaded]")).not.toBeNull());
  await userEvent.click(onCard("[data-test=certificate-validate]")!);
  const panel = card.shadowRoot!.querySelector("dashboard-aeat-certificate-validate")!;
  await panel.updateComplete;
  const root = panel.shadowRoot!;
  const find = (name: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${name}]`);
  const press = (name = "validate") => userEvent.click(find(name)!);
  const words = (selector: string) =>
    [...root.querySelectorAll(selector)].map((el) => el.textContent.replace(/\s+/g, " ").trim());
  const look = (name = "validate") => {
    const button = find(name);
    return button && `${button.variant} ${button.textContent.trim()}`;
  };
  const error = () => root.querySelector("wt-form-actions")!.error;
  const native = root.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!;
  const answer = async (value: Record<string, unknown>) => {
    await press(find("validate-again") ? "validate-again" : "validate");
    calls.at(-1)!.wait[value.code ? "reject" : "resolve"](value);
    await vi.waitFor(() => expect(find("validate")!.loading).toBe(false));
  };
  return { card, onCard, panel, auth, box, calls, find, press, words, look, error, answer, native };
}

it.each([
  ["Sample Alex", "12345678Z", "Sample Alex · 12345678Z"],
  [null, null, "not recorded"],
])(
  "shows the same personal holder in Validate and on the card (%s)",
  async (legalName, taxId, who) => {
    const holder = { kind: "person" as const, legalName, taxId };
    const { card, words } = await open({
      card: {
        installed: { ...installed, organisation: null, taxId: null, taxIdMatches: null, holder },
      },
    });
    const row = (key: string) =>
      card.shadowRoot!.querySelector(`dd[data-test=${key}]`)!.textContent.trim();
    expect.soft(row("issued-to")).toBe(legalName ?? "not recorded");
    expect.soft(row("tax-id")).toBe(taxId ?? "not recorded");
    expect(words("dd")[0]).toBe(who);
  },
);

it.each([
  [1280, 448],
  [390, 382],
])("keeps the compact width before and after a refusal at %i px", async (width, expected) => {
  await page.viewport(width, 844);
  const { native, answer } = await open();
  expect(native.offsetWidth).toBe(expected);
  await answer({ reason: "aeat_refused" });
  expect(native.offsetWidth).toBe(expected);
  expect(native.scrollWidth).toBe(native.clientWidth);
});

it("opening sends nothing, and a fast double press sends one request", async () => {
  const { calls, find, look, words, panel, press, native } = await open();
  expect(words("dl")).toEqual([
    "Installed certificate CASA DELGADO SL · B12345674 Valid until 14 Mar 2028",
  ]);
  expect(look()).toBe("primary Validate");
  expect(calls).toHaveLength(0);
  const status = panel.shadowRoot!.querySelector("[role=status]")!;
  find("validate")!.click();
  find("validate")!.click();
  await press();
  expect(calls.map(({ args }) => args)).toEqual([
    [
      "/management-api/fiscal-certificate/validate",
      "POST",
      { expectedRevision: "revision-1" },
      { signal: calls[0]!.signal, timeLimitMs: 45_000, activity: "none" },
    ],
  ]);
  expect(look()).toBe("primary Validate");
  calls[0]!.wait.resolve({ reason: "valid" });
  await vi.waitFor(() => expect(status.textContent.trim()).toBe("Valid"));
  expect(status.isConnected).toBe(true);
  let left: string[] = [];
  native.addEventListener("beforetoggle", () => (left = words("[role=status]")), { once: true });
  await press("validate-close");
  await vi.waitFor(() => expect(left).toEqual(["Valid"]));
});

it.each([
  ["valid", false, "secondary Validate again", null, "success"],
  ["unreachable", false, "primary Validate again", null, "warning"],
  ["other_taxpayer", false, "primary Replace certificate", null, "danger"],
  ["not_accepted", false, "primary Replace certificate", "secondary Validate again", "danger"],
  ["aeat_refused", false, "primary Replace certificate", "secondary Validate again", "danger"],
  ["aeat_refused", true, "secondary Validate again", null, "danger"],
])("after %s (read-only %s) the main button is %s", async (reason, readOnly, main, again, tone) => {
  const { answer, look, panel, words } = await open({ readOnly });
  await answer({ reason });
  expect(panel.shadowRoot!.querySelector("dashboard-status-dot")!.tone).toBe(tone);
  expect(words("[role=status] p")).toHaveLength(tone === "success" ? 1 : 2);
  expect(look()).toBe(main);
  expect(look("validate-again")).toBe(again);
});

it("Validate again keeps focus in the window, and Replace certificate opens Replace", async () => {
  const { answer, calls, find, look, words, press, onCard, panel } = await open();
  await answer({ reason: "not_accepted" });
  await press("validate-again");
  expect(words("[role=status]")).toEqual([""]);
  expect(look()).toBe("primary Validate again");
  expect(find("validate")!.matches(":focus-within")).toBe(true);
  calls[1]!.wait.resolve({ reason: "other_taxpayer" });
  await vi.waitFor(() => expect(look()).toBe("primary Replace certificate"));
  await press();
  await vi.waitFor(() => expect(onCard("dashboard-aeat-certificate-dialog")).not.toBeNull());
  expect(panel.isConnected).toBe(false);
});

it("a failed check and a lost reply give the red line alone", async () => {
  const { answer, error, words, look } = await open();
  for (const value of [{ reason: "check_failed" }, { code: "connection.failed" }]) {
    await answer(value);
    expect(error()).toBe("Request unsuccessful, please try again.");
    expect(words("[role=status]")).toEqual([""]);
    expect(look()).toBe("primary Validate");
  }
});

it.each(["Close", "Escape", "removal", "account change", "new card"])(
  "%s stops the request and drops its late answer",
  async (how) => {
    const { calls, press, card, onCard, auth, box, words, error, panel, native } = await open();
    let stoppedFirst = false;
    const leaving = () => (stoppedFirst = calls[0]!.signal.aborted);
    native.addEventListener("beforetoggle", leaving, { once: true });
    await press();
    if (how === "Close") await press("validate-close");
    else if (how === "Escape") await userEvent.keyboard("{Escape}");
    else if (how === "removal") card.remove();
    else if (how === "account change") auth.change();
    else {
      box.card = { ...box.card, revision: "revision-2" };
      document.dispatchEvent(new Event("venue-identity-changed"));
    }
    await vi.waitFor(() => expect(calls[0]!.signal.aborted).toBe(true));
    calls[0]!.wait.resolve({ reason: "valid" });
    await calls[0]!.wait.promise;
    await panel.updateComplete;
    expect(words("[role=status]")).toEqual([""]);
    if (how === "Close" || how === "Escape") {
      expect(stoppedFirst).toBe(true);
      expect(panel.isConnected).toBe(false);
      const opener = onCard("[data-test=certificate-validate]")!;
      await vi.waitFor(() => expect(opener.matches(":focus-within")).toBe(true));
    } else if (how !== "removal") {
      expect(error()).toBe("");
      await press();
      calls[1]!.wait.resolve({ reason: "valid" });
      await vi.waitFor(() => expect(words("[role=status]")).toEqual(["Valid"]));
    }
  },
);

it("a certificate changed meanwhile is said in red, read again, and can be validated", async () => {
  const { answer, box, words, error, look, press, calls } = await open();
  box.card = { ...box.card, revision: "revision-2", installed: { ...installed, taxId: null } };
  await answer({ code: "fiscal.certificate_changed" });
  const who = "CASA DELGADO SL · not shown on the certificate";
  await vi.waitFor(() => expect(words("dd")).toContain(who));
  expect(error()).toBe("The installed certificate changed.");
  expect(look()).toBe("primary Validate");
  await press();
  expect(calls[1]!.args[2]).toEqual({ expectedRevision: "revision-2" });
  expect(error()).toBe("");
});

it("a refusal that a Valid answer ended has left the card once the window closes", async () => {
  const at = "2027-01-11T09:00:00.000Z";
  const refused = { practice: true, installed: { ...installed, notAcceptedAt: at } } as const;
  const { onCard, box, answer, press } = await open({ card: refused });
  const line = () => onCard("[data-test=certificate-status]");
  await answer({ reason: "valid" });
  expect(line()!.textContent).toContain("did not accept this certificate");
  box.card = { ...box.card, installed };
  await press("validate-close");
  await vi.waitFor(() => expect(line()).toBeNull());
  await vi.waitFor(() =>
    expect(onCard("[data-test=certificate-validate]")!.matches(":focus-within")).toBe(true),
  );
});

it("a reader signs in in place, and a permission lost later asks again", async () => {
  const auth = permission(["fiscal.view"]);
  const signIn = vi.spyOn(auth.hook, "signIn");
  const { find, words, press, answer, error } = await open({ readOnly: true, auth });
  expect(find("validate")!.disabled).toBe(true);
  expect(words("p")).toEqual([
    "Sign in to validate this certificate. Sign-in can change the dashboard account.",
  ]);
  expect(find("validate-sign-in")!.textContent!.trim()).toBe("Sign in as a manager");
  await press("validate-sign-in");
  expect(signIn.mock.calls[0]![0].permission).toBe("system.manage");
  auth.change(["system.manage"]);
  await vi.waitFor(() => expect(find("validate")!.disabled).toBe(false));
  expect(find("validate-sign-in")).toBeNull();
  await answer({ code: "authorization.not_permitted" });
  expect(find("validate-sign-in")).not.toBeNull();
  expect(error()).toBe("");
});

const past = { ...installed, stage: "expired" as const };
it.each([
  [past, { reason: "valid" }, "Expired on 14 Mar 2028", "fault"],
  [installed, { reason: "not_yet_valid" }, "Valid from 14 Mar 2026", "fault"],
  [null, { reason: "valid" }, "not recorded", ""],
  [past, { reason: "not_accepted", unrecorded: true }, "not recorded", ""],
])("says the certificate's own dates (%#)", async (onBox, given, line, look) => {
  const { answer, words, panel } = await open({ card: { installed: onBox } });
  await answer({ ...given, date: "2026-03-14" });
  const who = line === "not recorded" ? line : "CASA DELGADO SL · B12345674";
  expect(words("dd")).toEqual([who, line]);
  expect(panel.shadowRoot!.querySelector("dd:last-child")!.className).toBe(look);
});

it.each(["light", "dark"] as const)("has no accessibility violations (%s)", async (theme) => {
  setLocale(theme === "light" ? "en" : "es");
  await page.viewport(390, 844);
  await open({ theme, readOnly: true, auth: permission([]) });
  await expectNoA11yViolations(host);
  const { answer, press } = await open({ theme });
  for (const reason of ["closed", "aeat_refused", "valid", "check_failed"]) {
    await answer({ reason });
    await expectNoA11yViolations(host);
  }
  await press();
  await expectNoA11yViolations(host);
});
