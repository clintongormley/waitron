import { afterEach, expect, it, onTestFinished } from "vitest";
import {
  cleanupWidgets,
  openDisclosure,
  mountWidget,
  expectNoA11yViolations,
} from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { userEvent } from "vitest/browser";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import { DashboardApi } from "../api/client.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { CloudServicesScreen } from "./cloud-services-screen.js";
afterEach(cleanupWidgets);
const requestId = "11111111-1111-4111-8111-111111111111",
  organisationId = "22222222-2222-4222-8222-222222222222",
  legalBusinessId = "33333333-3333-4333-8333-333333333333";
async function flush(el: CloudServicesScreen) {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
const retryRead = (el: CloudServicesScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
function click(el: CloudServicesScreen, id: string) {
  const control = el.shadowRoot!.querySelector<HTMLElement>(`#${id}`)!;
  if (control.matches("wt-menu-row")) control.shadowRoot!.querySelector("button")!.click();
  else control.click();
}
it.each([
  ["en", "This box is not connected to Waitron Cloud"],
  ["es", "Este servidor no está conectado a Waitron Cloud"],
])("explains a server without Cloud configuration in %s", async (locale, message) => {
  const previous = currentLocale();
  try {
    setLocale(locale);
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "not_connected",
        configured: false,
        isPrimary: true,
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect.poll(() => el.shadowRoot!.textContent).toContain(message);
  } finally {
    setLocale(previous);
  }
});

it("shows Cloud loading shapes before the connection status answers", async () => {
  let answer!: (response: Response) => void;
  const read = new Promise<Response>((resolve) => (answer = resolve));
  const api = new DashboardApi("", () => read);
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-placeholder")?.checkVisibility()).toBe(true);
  expect(root.querySelector("h1")?.checkVisibility()).toBe(true);
  expect(root.querySelector("[data-first-read-retry]")).toBeNull();
  // The shapes draw their own frame, so no page card frames them a second time.
  expect(root.querySelector("wt-card")).toBeNull();
  expect(getComputedStyle(root.querySelector(".read-list-shapes")!).borderTopStyle).toBe("solid");
  answer(Response.json({ state: "not_connected", configured: false, isPrimary: true }));
  await expect.poll(() => root.textContent).toContain(t("cloud.not_configured"));
  expect(root.querySelector(".first dashboard-status-dot")?.getAttribute("tone")).toBe("muted");
  expect(root.querySelector("wt-placeholder")).toBeNull();
});

it("can turn automatic error reports on and off before Cloud is connected", async () => {
  const calls: unknown[] = [];
  const api = new DashboardApi("", async (url, request) => {
    if (String(url).endsWith("/error-reports")) {
      const choice = JSON.parse(String(request?.body));
      calls.push(choice);
      return Response.json(choice);
    }
    return Response.json({
      state: "not_connected",
      configured: false,
      isPrimary: true,
      errorReportsEnabled: false,
    });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const button = () => el.shadowRoot!.querySelector<HTMLElement>("#error-reports-toggle");
  await expect.poll(() => button()).not.toBeNull();
  const input = () => button()!.shadowRoot!.querySelector<HTMLInputElement>('[role="switch"]')!;
  expect(input()?.ariaLabel).toBe("Automatic error reports");
  expect(input().checked).toBe(false);
  expect(button()!.shadowRoot!.querySelector("label")?.textContent).toBe("Automatic error reports");
  expect(button()!.closest("section")!.textContent).not.toContain("Off");
  input().focus();
  await userEvent.keyboard(" ");
  await expect.poll(() => input().checked && !input().disabled).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(button());
  expect(input().ariaLabel).toBe("Automatic error reports");
  input().click();
  await expect.poll(() => input().checked).toBe(false);
  expect(calls).toEqual([{ enabled: true }, { enabled: false }]);
});

async function openReport(el: CloudServicesScreen) {
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("#error-reports-toggle")).not.toBeNull();
  const link = root.querySelector<HTMLElement>("#what-is-sent");
  expect(link?.textContent?.trim()).toBe("What is sent");
  expect(root.querySelector("wt-text-preview")?.checkVisibility()).not.toBe(true);
  link!.click();
  const modal = root.querySelector<HTMLElementTagNameMap["wt-modal"]>("#report-dialog")!;
  await expect.poll(() => modal.shadowRoot?.querySelector("dialog")?.open).toBe(true);
  expect(modal.heading).toBe("What is sent");
  expect(modal.querySelector("p")?.textContent).toBe(
    "Error codes, where they happened, the Waitron version, times and counts, with this box’s Cloud registration.",
  );
  return modal;
}

async function closeReport(el: CloudServicesScreen) {
  const modal = el.shadowRoot!.querySelector("#report-dialog")!;
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  click(el, "report-close");
  await closed;
}

it("shows an example report while reporting is on or off, and keeps it after a check", async () => {
  const body = JSON.stringify({
    code: "route.dish_not_sent",
    source: "device",
    version: "1.10.0",
    time: 1767225720000,
    count: 2,
    logs: [],
  });
  const api = new DashboardApi("", async (url, request) => {
    if (String(url).endsWith("/error-reports"))
      return Response.json(JSON.parse(String(request?.body)));
    if (String(url).endsWith("/check"))
      return Response.json({
        state: "awaiting_cloud",
        configured: true,
        isPrimary: true,
        requestId,
        code: "12345678",
        expiresAt: "2099-01-01T12:00:00Z",
      });
    return Response.json({
      state: "awaiting_cloud",
      configured: true,
      isPrimary: true,
      requestId,
      code: "12345678",
      expiresAt: "2099-01-01T12:00:00Z",
      errorReportsEnabled: false,
      errorReportExample: body,
    });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const modal = await openReport(el);
  const example = () =>
    modal
      .querySelector("wt-text-preview")
      ?.shadowRoot?.querySelector<HTMLElement>("pre[role=region]");
  await expect.poll(() => example()?.textContent).toBe(JSON.stringify(JSON.parse(body), null, 2));
  expect(example()!.getAttribute("aria-label")).toBe("Example report");
  expect(getComputedStyle(example()!).whiteSpace).toBe("pre-wrap");
  await expectNoA11yViolations(el);
  await closeReport(el);
  el.shadowRoot!.querySelector("#error-reports-toggle")!
    .shadowRoot!.querySelector("input")!
    .click();
  await expect
    .poll(() =>
      el.shadowRoot!.querySelector("wt-switch#error-reports-toggle")?.hasAttribute("checked"),
    )
    .toBe(true);
  await openReport(el);
  expect(example()?.textContent).toBe(JSON.stringify(JSON.parse(body), null, 2));
  await closeReport(el);
  click(el, "check");
  await flush(el);
  await openReport(el);
  expect(example()?.textContent).toBe(JSON.stringify(JSON.parse(body), null, 2));
});

it("shows only the explanation without an example report", async () => {
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      configured: false,
      isPrimary: true,
      errorReportsEnabled: false,
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const modal = await openReport(el);
  expect(modal.querySelector("wt-text-preview")).toBeNull();
  expect(modal.textContent?.replace(/\s+/g, " ").trim()).toBe(
    modal.querySelector("p")!.textContent + " Close",
  );
});

it("uses fresh local confirmation for Cloud sign-in and keeps the tab across that retry", async () => {
  const calls: unknown[] = [];
  const key = "waitron-cloud-sign-in-tab";
  const old = sessionStorage.getItem(key);
  onTestFinished(() =>
    old === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, old),
  );
  sessionStorage.removeItem(key);
  const freshSignIn = createFreshSignInGate({
    sessionGeneration: () => 0,
    prompt: async () => true,
  });
  const api = new DashboardApi(
    "",
    async (url, options) => {
      if (String(url).endsWith("/sign-in/start")) {
        calls.push(JSON.parse(String(options?.body)));
        if (calls.length === 1)
          return Response.json(
            { error: { code: "management_session.proof_required", params: {} } },
            { status: 400 },
          );
        return Response.json({});
      }
      return Response.json({
        state: "not_connected",
        code: "",
        configured: true,
        isPrimary: true,
        sameTabSignIn: true,
      });
    },
    undefined,
    undefined,
    false,
    { freshSignIn },
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await flush(el);
  click(el, "connect");
  await expect.poll(() => calls.length).toBe(2);
  const tab = sessionStorage.getItem(key);
  expect(tab).toMatch(/^[a-f0-9-]{36}$/);
  expect(calls).toEqual([{ tab }, { tab }]);
});

function refusedCloudSignIn(code: string, params: object, status: number) {
  return new DashboardApi("", async (url) =>
    String(url).endsWith("/sign-in/start")
      ? Response.json({ error: { code, params } }, { status })
      : Response.json({
          state: "not_connected",
          code: "",
          configured: true,
          isPrimary: true,
          sameTabSignIn: true,
        }),
  );
}

it.each([false, true])(
  "names the pending transfer when signing in after setup, returning %s",
  async (returning) => {
    const accountUrl = "https://cloud.example.test/account";
    if (returning)
      sessionStorage.setItem("waitron-cloud-sign-in-result", "transfer_pending:" + accountUrl);
    const api = refusedCloudSignIn(
      "cloud.binding_conflict",
      { reason: "transfer_pending", accountUrl },
      409,
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await flush(el);
    if (!returning) click(el, "connect");
    await expect
      .poll(() => cloudError(el)?.textContent?.trim())
      .toBe("This business has a pending transfer offer.");
    expect(el.shadowRoot!.querySelector("#cloud-account")?.getAttribute("href")).toBe(accountUrl);
  },
);

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "links to the box's own address when Cloud sign-in is refused at this one (%s)",
  async (locale) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale(locale);
    const address = "https://waitron.local";
    const api = refusedCloudSignIn("cloud.wrong_address", { address }, 403);
    const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await flush(el);
    if (locale === "en") {
      expect(el.shadowRoot!.querySelector(".first")?.textContent?.trim()).toBe(
        "Not connected to Waitron Cloud",
      );
      expect(el.shadowRoot!.textContent).not.toContain("After restoring a backup");
      expect(el.shadowRoot!.textContent).not.toContain(
        "Connect this venue to your Waitron Cloud account.",
      );
    }
    click(el, "connect");
    const link = () => cloudError(el)?.querySelector<HTMLAnchorElement>("a");
    await expect.poll(() => link()?.getAttribute("href")).toBe(address + "/cloud");
    expect(link()!.textContent).toBe(address);
    expect(getComputedStyle(link()!).display).toBe("inline-block");
    const words = codeMessage("cloud.wrong_address", locale, { address });
    expect(cloudError(el)!.textContent).toContain(words);
    if (locale === "en")
      expect(words).toBe(
        "Cloud sign-in for the box at https://waitron.local cannot be used at this address.",
      );
    else expect(words).not.toContain("cannot be used");
    await expectNoA11yViolations(host);
  },
);

it("offers restored server reconnection and a synchronous busy guard", async () => {
  setLocale("en");
  let release!: (response: Response) => void;
  const calls: string[] = [];
  const api = new DashboardApi("", async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("/replacement/prepare"))
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    return Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementEligible: true,
      replacement: null,
      endingMenus: [{ menu: "Lunch", address: "lunch" }],
    });
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await flush(el);
  expect(el.shadowRoot!.querySelector("#connect")?.textContent).toContain(t("cloud.connect"));
  const warning = el.shadowRoot!.querySelector("wt-banner")!;
  expect(warning.textContent).toContain("/lunch");
  expect(warning.getBoundingClientRect().bottom).toBeLessThan(
    el.shadowRoot!.querySelector("#connect")!.getBoundingClientRect().top,
  );
  el.style.width = "704px";
  const request = el.shadowRoot!.querySelector("#request-reconnection")!;
  expect(request.previousElementSibling?.id).toBe("connect");
  await expect
    .poll(
      () =>
        request.getBoundingClientRect().left -
        request.previousElementSibling!.getBoundingClientRect().right,
    )
    .toBe(8);
  expect(request.getBoundingClientRect().right).toBe(
    request.parentElement!.getBoundingClientRect().right,
  );
  click(el, "request-reconnection");
  click(el, "request-reconnection");
  expect(calls.filter((url) => url.endsWith("/replacement/prepare"))).toHaveLength(1);
  release(
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementEligible: true,
      replacement: {
        state: "awaiting_owner",
        oldInstallationId: "old",
        legalBusinessName: "Test Business",
      },
    }),
  );
  await expect.poll(() => el.shadowRoot!.textContent).toContain("Waiting for the Cloud owner");
  expect(el.shadowRoot!.querySelector("#check-reconnection")).not.toBeNull();
  click(el, "connect");
  await expect.poll(() => calls).toContain("/management-api/cloud/start");
  await expectNoA11yViolations(host);
});

it("reopens Cloud approval with the original code after the owner's tab is closed", async () => {
  setLocale("en");
  const approvalUrl = `https://cloud.example/recover#request=${requestId}`;
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementEligible: true,
      replacementPending: true,
      replacementApproval: { requestId, code: "12345678", openCloudUrl: approvalUrl },
      replacement: {
        state: "awaiting_owner",
        oldInstallationId: "old-installation",
        legalBusinessName: "Business",
      },
    }),
  );
  const { el, host } = await mountWidget<CloudServicesScreen>(
    "dashboard-cloud-services-screen",
    { api },
    "light",
  );
  await expect.poll(() => el.shadowRoot!.textContent).toContain("12345678");
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("#replacement-open-cloud");
  expect(link?.href).toBe(approvalUrl);
  expect(link?.target).toBe("_blank");
  expect(link?.rel).toBe("noopener noreferrer");
  await expectNoA11yViolations(host);
});

it.each([
  ["the first request reply was lost", false],
  ["the replacement record was saved", true],
])("checks Cloud reconnection when %s", async (_case, hasReplacement) => {
  setLocale("en");
  const checks: Array<[string, unknown]> = [];
  const registration = {
    venueId: "44444444-4444-4444-8444-444444444444",
    installationId: "55555555-5555-4555-8555-555555555555",
    organisationId,
    legalBusinessId,
  };
  const replacement: NonNullable<CloudConnectionStatus["replacement"]> = {
    state: "awaiting_owner",
    requestId,
    pointId: "66666666-6666-4666-8666-666666666666",
    venueId: registration.venueId,
    oldInstallationId: "77777777-7777-4777-8777-777777777777",
    nodeId: "88888888-8888-4888-8888-888888888888",
    environment: "test",
    publicKey: "restored-public-key",
    peerPublicKey: "cloud-public-key",
    expiresAt: "2099-12-01T10:00:00Z",
    legalBusinessName: "Business",
    registration: null,
  };
  const pending: CloudConnectionStatus = {
    state: "not_connected",
    code: "",
    configured: true,
    isPrimary: true,
    replacementEligible: true,
    replacementPending: true,
    replacementApproval: null,
    replacementError: null,
    replacement: hasReplacement ? replacement : null,
  };
  const api = new DashboardApi("", async (url, request) => {
    if (request.method === "POST") {
      checks.push([url, JSON.parse(String(request.body))]);
      return Response.json({
        ...pending,
        replacement: { ...replacement, state: "complete", registration },
      } satisfies CloudConnectionStatus);
    }
    return Response.json(pending);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect.poll(() => el.shadowRoot!.querySelector("#check-reconnection")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("#request-reconnection")).toBeNull();
  expect(el.shadowRoot!.querySelector("#connect")).not.toBeNull();
  click(el, "check-reconnection");
  await expect.poll(() => el.shadowRoot!.textContent).toContain("Cloud owner approved");
  expect(el.shadowRoot!.querySelector("#connect")).toBeNull();
  expect(checks).toEqual([["/management-api/cloud/replacement/check", {}]]);
});

it("shows owner approval when registration import is still pending", async () => {
  setLocale("en");
  const key = "waitron-cloud-sign-in-result";
  onTestFinished(() => sessionStorage.removeItem(key));
  sessionStorage.setItem(key, "cancelled");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      sameTabSignIn: true,
      replacementEligible: true,
      replacementPending: true,
      replacement: {
        state: "complete",
        oldInstallationId: "old-installation",
        legalBusinessName: "Business",
      },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.textContent).toContain("Cloud owner approved");
  expect(el.shadowRoot!.textContent).not.toContain(t("cloud.sign_in_cancelled"));
  expect(el.shadowRoot!.textContent).not.toContain("Waiting for the Cloud owner");
  expect(el.shadowRoot!.querySelector("#check-reconnection")).not.toBeNull();
});

it.each([
  ["en", "The saved Cloud reconnection request on this box cannot be read."],
  ["es", "No se puede leer la solicitud guardada de reconexión con Cloud de este servidor."],
])("shows a saved reconnection refusal in %s", async (locale, message) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale(locale);
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementEligible: true,
      replacementPending: false,
      replacement: null,
      replacementError: "cloud.replacement_state_invalid",
    }),
  );
  const { el, host } = await mountWidget<CloudServicesScreen>(
    "dashboard-cloud-services-screen",
    { api },
    "dark",
  );
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-test=cloud-error]")?.textContent?.trim())
    .toBe(message);
  expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
  expect(el.shadowRoot!.querySelector("#connect")?.textContent?.trim()).toBe(t("cloud.connect"));
  expect(el.shadowRoot!.querySelector("#request-reconnection")).toBeNull();
  await expectNoA11yViolations(host);
});

it("offers a fresh reconnection request on the primary only when the saved request is unreadable", async () => {
  setLocale("en");
  const calls: string[] = [];
  let primary = false;
  let replacementError = "cloud.replacement_state_invalid";
  const api = new DashboardApi("", async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("/replacement/reissue"))
      return Response.json({
        state: "not_connected",
        code: "",
        configured: true,
        isPrimary: true,
        replacementEligible: true,
        replacementPending: true,
        replacementError: null,
        replacementApproval: {
          requestId,
          code: "87654321",
          openCloudUrl: `https://cloud.example/recover#request=${requestId}`,
        },
        replacement: {
          state: "awaiting_owner",
          oldInstallationId: "old",
          legalBusinessName: "Test Business",
        },
      });
    return Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: primary,
      replacementEligible: true,
      replacementPending: false,
      replacement: null,
      replacementError,
    });
  });
  const mount = async () =>
    (await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api })).el;
  let el = await mount();
  await flush(el);
  expect(el.shadowRoot!.querySelector("[data-test=cloud-error]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("#reissue-reconnection")).toBeNull();
  cleanupWidgets();
  primary = true;
  replacementError = "cloud.failed";
  el = await mount();
  await flush(el);
  expect(el.shadowRoot!.querySelector("#reissue-reconnection")).toBeNull();
  cleanupWidgets();
  replacementError = "cloud.replacement_state_invalid";
  el = await mount();
  await flush(el);
  const reissue = el.shadowRoot!.querySelector("#reissue-reconnection");
  expect(reissue?.textContent?.trim()).toBe("Get a fresh reconnection request");
  click(el, "reissue-reconnection");
  click(el, "reissue-reconnection");
  await expect.poll(() => el.shadowRoot!.textContent).toContain("87654321");
  expect(calls.filter((url) => url.endsWith("/replacement/reissue"))).toHaveLength(1);
  expect(el.shadowRoot!.textContent).toContain("Waiting for the Cloud owner");
  expect(el.shadowRoot!.querySelector("[data-test=cloud-error]")).toBeNull();
  expect(el.shadowRoot!.querySelector("#reissue-reconnection")).toBeNull();
  expect(el.shadowRoot!.querySelector("#check-reconnection")).not.toBeNull();
});

it("shows Spanish replacement approval status and keeps a non-primary from checking", async () => {
  setLocale("es");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: false,
      replacementEligible: true,
      replacement: {
        state: "awaiting_owner",
        oldInstallationId: "old-installation",
        legalBusinessName: "Business",
      },
    }),
  );
  const { el, host } = await mountWidget<CloudServicesScreen>(
    "dashboard-cloud-services-screen",
    { api },
    "dark",
  );
  await expect.poll(() => el.shadowRoot!.textContent).toContain("Esperando a que el propietario");
  expect(el.shadowRoot!.textContent).toContain("old-installation");
  expect(el.shadowRoot!.querySelector("#check-reconnection")).toBeNull();
  await expectNoA11yViolations(host);
});
it("offers explicit start, check and final confirmation; uses the offered business and separates service configuration", async () => {
  setLocale("en");
  const calls: { url: string; body: unknown }[] = [];
  const state = {
    state: "not_connected",
    configured: true,
    isPrimary: true,
    code: "",
    requestId,
    organisationId,
    legalBusinessId,
    legalBusinessName: "Sun SL",
    openCloudUrl: `https://cloud.example/connect#request=${requestId}&code=12345678`,
    expiresAt: "2099-01-01T12:00:00Z",
  };
  const api = new DashboardApi("", async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (String(url).endsWith("/start")) {
      state.state = "awaiting_cloud";
      state.code = "12345678";
    }
    if (String(url).endsWith("/check")) state.state = "awaiting_local";
    if (String(url).endsWith("/complete")) state.state = "complete";
    return Response.json({ ...state });
  });
  const { el, host } = await mountWidget<CloudServicesScreen>(
    "dashboard-cloud-services-screen",
    { api },
    "light",
  );
  await flush(el);
  expect(calls.map((c) => c.url)).toEqual(["/management-api/cloud/status"]);
  click(el, "connect");
  await flush(el);
  await expect.poll(() => el.shadowRoot!.textContent).toContain("12345678");
  const link = el.shadowRoot!.querySelector("a")!;
  expect(link.href).toBe(state.openCloudUrl);
  expect(link.rel).toBe("noopener noreferrer");
  expect(link.target).toBe("_blank");
  expect(calls.some((c) => c.url.endsWith("/complete"))).toBe(false);
  click(el, "check");
  await flush(el);
  await expect.poll(() => el.shadowRoot!.textContent).toContain("Sun SL");
  expect(calls.some((c) => c.url.endsWith("/complete"))).toBe(false);
  click(el, "confirm");
  await flush(el);
  await expect.poll(() => el.shadowRoot!.textContent).toContain(t("cloud.access_pending"));
  // Once connected the screen reads the plan (A1185); nothing else follows the confirmation.
  await expect.poll(() => calls.at(-1)?.url).toBe("/management-api/cloud/billing");
  expect(calls.slice(calls.findIndex((c) => c.url.endsWith("/complete")))).toEqual([
    {
      url: "/management-api/cloud/complete",
      body: { requestId, organisationId, legalBusinessId },
    },
    { url: "/management-api/cloud/billing", body: null },
  ]);
  expect(el.shadowRoot!.textContent).toContain(t("cloud.access_pending"));
  expect(el.shadowRoot!.querySelector('wt-menu-row[href="/backup"]')?.getAttribute("label")).toBe(
    t("nav.backup"),
  );
  expect(el.shadowRoot!.textContent).not.toContain("Not configured");
  await expectNoA11yViolations(host);
});
it("shows Spanish refusal and permits an explicit retry without automatic writes", async () => {
  setLocale("es");
  let failure = true;
  let calls = 0;
  const api = new DashboardApi("", async () => {
    calls++;
    return failure
      ? Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 })
      : Response.json({ state: "not_connected", configured: true, isPrimary: false, code: "" });
  });
  const { el, host } = await mountWidget<CloudServicesScreen>(
    "dashboard-cloud-services-screen",
    { api },
    "dark",
  );
  await flush(el);
  expect(el.shadowRoot!.textContent).toContain("Cloud");
  expect(calls).toBe(1);
  failure = false;
  retryRead(el)!.click();
  await flush(el);
  expect(calls).toBe(2);
  expect(el.shadowRoot!.querySelector("#connect")).toBeNull();
  await expectNoA11yViolations(host);
});
it("shows a failed request's refusal as one alert, with no form summary, and moves focus to it", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=cloud-error]")).not.toBeNull();
  await flush(el);
  const alert = el.shadowRoot!.querySelector<HTMLElement>("[data-test=cloud-error]")!;
  const panel = alert.querySelector("[data-first-read-failed] [role=alert]");
  expect(panel?.textContent!.trim()).toBe(
    `${t("cloud.status_load_error")} ${codeMessage("cloud.unavailable")}`,
  );
  expect(el.shadowRoot!.querySelectorAll("[role=alert]")).toHaveLength(1);
  expect(el.shadowRoot!.activeElement).toBe(alert);
  // Focus placed by script draws no ring, and the panel's outline is its only frame.
  expect(getComputedStyle(alert).outlineStyle).toBe("none");
  expect(el.shadowRoot!.querySelector("wt-card")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
});
it("ignores a delayed reply after removal and reloads when the screen is reconnected", async () => {
  setLocale("en");
  let release!: (response: Response) => void;
  let calls = 0;
  const api = new DashboardApi("", async () => {
    calls++;
    if (calls === 1)
      return new Promise<Response>((r) => {
        release = r;
      });
    return Response.json({ state: "not_connected", configured: false, isPrimary: false, code: "" });
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  el.remove();
  host.appendChild(el);
  release(
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      code: "",
      legalBusinessName: "Old account",
    }),
  );
  await expect
    .poll(() => el.shadowRoot!.textContent)
    .toContain("This box is not connected to Waitron Cloud");
  expect(el.shadowRoot!.textContent).not.toContain("Old account");
  expect(calls).toBe(2);
});
it("keeps Start again available after an unavailable request and a later network failure", async () => {
  setLocale("en");
  let checks = 0;
  const starts: unknown[] = [];
  const api = new DashboardApi("", async (url, init) => {
    if (String(url).endsWith("/start")) starts.push(JSON.parse(String(init?.body)));
    if (String(url).endsWith("/check"))
      return Response.json(
        {
          error: {
            code: ++checks === 1 ? "cloud.request_unavailable" : "cloud.unavailable",
            params: {},
          },
        },
        { status: 409 },
      );
    return Response.json({
      state: "awaiting_cloud",
      configured: true,
      isPrimary: true,
      requestId,
      code: "12345678",
      expiresAt: "2099-01-01T12:00:00Z",
    });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  click(el, "check");
  await expect.poll(() => el.shadowRoot!.querySelector("#restart")).not.toBeNull();
  click(el, "check");
  await expect.poll(() => checks).toBe(2);
  await flush(el);
  expect(el.shadowRoot!.querySelector("#restart")).not.toBeNull();
  click(el, "restart");
  await expect.poll(() => starts).toEqual([{ restart: true }]);
});

it.each([
  ["en", "Can't reach Waitron Cloud"],
  ["es", "No se puede conectar con Waitron Cloud"],
  ["ca-ES", "No es pot connectar amb Waitron Cloud"],
  ["ca-ES-valencia", "No es pot connectar amb Waitron Cloud"],
  ["gl-ES", "Non se pode conectar con Waitron Cloud"],
  ["eu-ES", "Ezin da Waitron Cloudekin konektatu"],
])(
  "shows a single warning and the last contact when Cloud is unavailable (%s)",
  async (locale, words) => {
    setLocale(locale);
    const at = "2026-12-26T10:00:00Z";
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "complete",
        configured: true,
        isPrimary: false,
        code: "",
        installation: {
          state: "unavailable",
          lastContactAt: at,
          leaseExpiresAt: "2026-12-27T10:00:00Z",
          services: [],
        },
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector('[role="status"]')?.textContent?.trim()).toBe(words);
    expect(root.querySelector("dashboard-status-dot")?.getAttribute("tone")).toBe("warning");
    expect([...root.querySelectorAll("time")].map((time) => time.dateTime)).toEqual([at]);
    expect(root.querySelector("#refresh")).toBeNull();
  },
);

for (const locale of ["en", "es"] as const)
  it(`${locale} links to Backups without repeating its status and explicitly confirms stopping Cloud access`, async () => {
    setLocale(locale);
    const calls: string[] = [];
    let lost = true;
    const state = {
      state: "complete",
      configured: true,
      isPrimary: true,
      code: "",
      legalBusinessName: "Sun SL",
      skippedMenus: ["Lunch"],
      installation: {
        state: "active",
        revision: 2,
        lastContactAt: new Date().toISOString(),
        leaseExpiresAt: new Date(Date.now() + 3600000).toISOString(),
        services: [
          {
            service: "remote_access",
            state: "ready",
            health: "healthy",
            failure: null,
            observedAt: new Date().toISOString(),
          },
          {
            service: "continuous_backup",
            state: "unconfigured",
            health: "unknown",
            failure: null,
            observedAt: null,
          },
          {
            service: "retained_snapshots",
            state: "failed",
            health: "failed",
            failure: "storage",
            observedAt: new Date().toISOString(),
          },
        ],
      },
    };
    const api = new DashboardApi("", async (url) => {
      calls.push(String(url));
      if (String(url).endsWith("/revoke")) {
        if (lost) {
          lost = false;
          return Response.json(
            { error: { code: "cloud.unavailable", params: {} } },
            { status: 503 },
          );
        }
        state.installation.state = "revoked";
      }
      return Response.json(state);
    });
    const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector(".page > p:has(wt-notice) + .card .first")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-notice")?.textContent).toContain(
      locale === "en"
        ? "The switch to live sales did not put Lunch online."
        : "no puso Lunch en línea.",
    );
    const backup = el.shadowRoot!.querySelector('wt-menu-row[href="/backup"]');
    expect(backup?.shadowRoot?.querySelector("a")?.textContent).toContain(t("nav.backup"));
    expect(el.shadowRoot!.textContent).not.toContain(t("cloud.health_failed"));
    expect(el.shadowRoot!.textContent).not.toContain(
      locale === "en" ? "Not configured" : "Sin configurar",
    );
    await openDisclosure(el.shadowRoot!.querySelector("wt-disclosure")!);
    click(el, "stop-access");
    await flush(el);
    expect(calls.filter((v) => v.endsWith("/revoke"))).toHaveLength(0);
    expect(el.shadowRoot!.querySelector("#stop-dialog")?.getAttribute("description")).toContain(
      locale === "en" ? "Connecting again later" : "Si vuelves a conectar más tarde",
    );
    click(el, "cancel-stop");
    await flush(el);
    expect(el.shadowRoot!.querySelector("#confirm-stop")).toBeNull();
    click(el, "stop-access");
    await flush(el);
    await expectNoA11yViolations(host);
    click(el, "confirm-stop");
    click(el, "confirm-stop");
    await flush(el);
    expect(calls.filter((v) => v.endsWith("/revoke"))).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("#confirm-stop")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector("#stop-dialog [data-test=cloud-error]")!.getBoundingClientRect()
        .height,
    ).toBeGreaterThan(0);
    click(el, "confirm-stop");
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain(
      locale === "en"
        ? "Cloud access for this box has ended."
        : "El acceso a Cloud de este servidor ha terminado.",
    );
    expect(el.shadowRoot!.querySelector("#stop-access")).toBeNull();
    expect(el.shadowRoot!.querySelector("#refresh")).toBeNull();
    expect(el.shadowRoot!.querySelector("#connect-again")).not.toBeNull();
  });

it("ages a displayed observation without extending the login or reading the status again", async () => {
  setLocale("en");
  const calls: string[] = [];
  const api = new DashboardApi("", async (url) => {
    calls.push(String(url));
    return Response.json({
      state: "complete",
      remoteAccessEnabled: true,
      configured: true,
      isPrimary: true,
      code: "",
      installation: {
        state: "active",
        revision: 0,
        lastContactAt: new Date().toISOString(),
        leaseExpiresAt: new Date(Date.now() + 3600000).toISOString(),
        services: [
          {
            service: "remote_access",
            state: "ready",
            health: "degraded",
            failure: null,
            observedAt: new Date(Date.now() - 299500).toISOString(),
          },
          {
            service: "content_translation",
            state: "ready",
            health: "failed",
            failure: null,
            observedAt: new Date(Date.now() - 299500).toISOString(),
          },
        ],
      },
    });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await flush(el);
  const label = () =>
    el.shadowRoot!.querySelector("[data-test=remote-access-status]")?.textContent?.trim();
  const translation = () => el.shadowRoot!.querySelector('wt-menu-row[label="Translate all"]');
  expect(translation()?.getAttribute("value")).toBe("Not working");
  expect(label()).toBe("Needs attention");
  await expect.poll(label, { timeout: 2000 }).toBe("Not working");
  expect(translation()).toBeNull();
  // The plan's one opening read (A1185) is the only request besides the status.
  expect(calls).toEqual(["/management-api/cloud/status", "/management-api/cloud/billing"]);
});

it("draws each label at the normal weight, small and muted, and each value bold, as the typography roles say", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementEligible: true,
      replacementPending: true,
      replacement: {
        state: "complete",
        oldInstallationId: "old-installation",
        legalBusinessName: "Business",
      },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("dt")).not.toBeNull();
  const resolve = (property: "fontWeight" | "color" | "fontSize", token: string) => {
    const probe = document.createElement("span");
    probe.style[property] = `var(${token})`;
    el.shadowRoot!.append(probe);
    const value = getComputedStyle(probe)[property];
    probe.remove();
    return value;
  };
  const bold = resolve("fontWeight", "--wt-font-weight-bold");
  const normal = resolve("fontWeight", "--wt-font-weight-normal");
  const muted = resolve("color", "--wt-color-text-muted");
  const text = resolve("color", "--wt-color-text");
  const small = resolve("fontSize", "--wt-font-size-sm");
  const body = resolve("fontSize", "--wt-font-size-md");
  expect([bold, normal]).toEqual(["600", "400"]);
  expect(muted).not.toBe(text);
  expect(small).not.toBe(body);
  const labels = [...el.shadowRoot!.querySelectorAll("dt")].map((dt) => getComputedStyle(dt));
  const values = [...el.shadowRoot!.querySelectorAll("dd")].map((dd) => getComputedStyle(dd));
  expect(labels.length).toBeGreaterThan(1);
  expect(values).toHaveLength(labels.length);
  for (const label of labels) {
    expect([label.fontWeight, label.color, label.fontSize]).toEqual([normal, muted, small]);
  }
  for (const value of values) {
    expect([value.fontWeight, value.color, value.fontSize]).toEqual([bold, text, body]);
  }
});

for (const shown of ["complete", "awaiting_cloud"] as const)
  it(`writes the ${shown} screen's dates in the dashboard's language, not the browser's`, async () => {
    const at = "2026-10-29T13:43:33Z";
    vi.setSystemTime(new Date("2026-10-30T12:00:00Z"));
    const before = currentLocale();
    setLocale("es");
    try {
      const state =
        shown === "complete"
          ? {
              state: "complete",
              configured: true,
              isPrimary: true,
              code: "",
              legalBusinessName: "Sun SL",
              installation: {
                state: "active",
                revision: 2,
                lastContactAt: at,
                leaseExpiresAt: at,
                services: [
                  {
                    service: "remote_access",
                    state: "ready",
                    health: "healthy",
                    failure: null,
                    observedAt: at,
                  },
                ],
              },
            }
          : {
              state: "awaiting_cloud",
              configured: true,
              isPrimary: true,
              code: "12345678",
              requestId,
              organisationId,
              legalBusinessId,
              expiresAt: at,
            };
      const api = new DashboardApi("", async () => Response.json(state));
      const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
        api,
      });
      await flush(el);
      const times = [...el.shadowRoot!.querySelectorAll("time")];
      expect(times.length).toBeGreaterThan(0);
      for (const time of times) expect(time.textContent).toBe("Ayer 13:43");
    } finally {
      setLocale(before);
      vi.useRealTimers();
    }
  });

const awaitingCloud = {
  state: "awaiting_cloud",
  configured: true,
  isPrimary: true,
  requestId,
  code: "12345678",
  expiresAt: "2099-01-01T12:00:00Z",
};
const isStatus = (url: unknown) => String(url).endsWith("/management-api/cloud/status");
const cloudError = (el: CloudServicesScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=cloud-error]");

it.each(["awaiting_cloud", "complete"])(
  "leaves the unreadable reconnection request behind once Connect starts (%s)",
  async (state) => {
    const api = new DashboardApi("", async () =>
      Response.json({
        ...awaitingCloud,
        state,
        replacementError: "cloud.replacement_state_invalid",
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect
      .poll(() => el.shadowRoot!.textContent)
      .toContain(state === "complete" ? t("cloud.access_pending") : awaitingCloud.code);
    expect(cloudError(el)).toBeNull();
  },
);

it("fills in a screen opened while the server could not be reached once it answers again, and the message goes", async () => {
  setLocale("en");
  let reachable = false;
  const api = new DashboardApi("", async () => {
    if (!reachable) throw new TypeError("Failed to fetch");
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect
    .poll(() => cloudError(el)?.querySelector("[role=alert]")?.textContent?.trim())
    .toBe(readStateCopy(currentLocale()).unreachable);
  reachable = true;
  api.liveData.refresh();
  await expect.poll(() => el.shadowRoot!.textContent).toContain("12345678");
  expect(cloudError(el)).toBeNull();
});

it("keeps an action's connection failure when the status read's failure recovers", async () => {
  setLocale("en");
  let reachable = true;
  let statusReads = 0;
  const api = new DashboardApi("", async (url) => {
    if (!reachable || !isStatus(url)) throw new TypeError("Failed to fetch");
    statusReads++;
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  reachable = false;
  api.liveData.refresh();
  await expect.poll(() => retryRead(el)).not.toBeNull();
  click(el, "check");
  await flush(el);
  reachable = true;
  api.liveData.refresh();
  await expect.poll(() => statusReads).toBe(2);
  await flush(el);
  await flush(el);
  expect(cloudError(el)?.textContent?.trim()).toBe(codeMessage("connection.failed"));
});

it("keeps Start again after an unavailable request when the status is read again in the background", async () => {
  setLocale("en");
  let statusReads = 0;
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/check"))
      return Response.json(
        { error: { code: "cloud.request_unavailable", params: {} } },
        { status: 409 },
      );
    statusReads++;
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  click(el, "check");
  await expect.poll(() => el.shadowRoot!.querySelector("#restart")).not.toBeNull();
  api.liveData.refresh();
  await expect.poll(() => statusReads).toBe(2);
  await flush(el);
  await flush(el);
  expect(el.shadowRoot!.querySelector("#restart")).not.toBeNull();
});

it("shows Connect to Cloud beside the refusal when Confirm finds no saved request", async () => {
  setLocale("en");
  let saved = true;
  const checks: string[] = [];
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/check")) checks.push(String(url));
    if (String(url).endsWith("/complete")) {
      saved = false;
      return Response.json(
        { error: { code: "cloud.request_not_found", params: {} } },
        { status: 400 },
      );
    }
    return Response.json(
      saved
        ? {
            ...awaitingCloud,
            state: "awaiting_local",
            organisationId,
            legalBusinessId,
            legalBusinessName: "Sun SL",
          }
        : { state: "not_connected", configured: true, isPrimary: true, code: "" },
    );
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#confirm")).not.toBeNull();
  click(el, "confirm");
  await expect.poll(() => el.shadowRoot!.querySelector("#connect")).not.toBeNull();
  expect(cloudError(el)?.textContent?.trim()).toBe(codeMessage("cloud.request_not_found"));
  expect(el.shadowRoot!.textContent).not.toContain("Sun SL");
  expect(checks).toEqual([]);
});

it.each([
  ["en", "Waitron Cloud says another box is still connected for this venue."],
  ["es", "Waitron Cloud indica que otro servidor sigue conectado para este local."],
  ["ca-ES", "Waitron Cloud indica que un altre servidor continua connectat per a aquest local."],
  [
    "ca-ES-valencia",
    "Waitron Cloud indica que un altre servidor continua connectat per a este local.",
  ],
  ["gl-ES", "Waitron Cloud indica que outro servidor segue conectado para este local."],
] as const)(
  "%s: says another box is still connected, and the same press works once Cloud accepts it",
  async (locale, sentence) => {
    setLocale(locale);
    let accepts = false;
    const waiting = {
      ...awaitingCloud,
      state: "awaiting_local",
      organisationId,
      legalBusinessId,
      legalBusinessName: "Sun SL",
    };
    const api = new DashboardApi("", async (url) => {
      if (!String(url).endsWith("/complete")) return Response.json(waiting);
      return accepts
        ? Response.json({ ...waiting, state: "complete" })
        : Response.json(
            { error: { code: "cloud.registration_conflict", params: {} } },
            { status: 409 },
          );
    });
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect.poll(() => el.shadowRoot!.querySelector("#confirm")).not.toBeNull();
    click(el, "confirm");
    await expect.poll(() => cloudError(el)?.textContent?.trim()).toBe(sentence);
    for (const id of ["check", "confirm"])
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`#${id}`)!.disabled,
      ).toBe(false);
    accepts = true;
    click(el, "confirm");
    await expect.poll(() => el.shadowRoot!.textContent).toContain(t("cloud.access_pending"));
  },
);

it("does not move focus to a failure of a status read made in the background", async () => {
  setLocale("en");
  let reachable = true;
  const api = new DashboardApi("", async () => {
    if (!reachable) throw new TypeError("Failed to fetch");
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  reachable = false;
  api.liveData.refresh();
  await expect.poll(() => retryRead(el)).not.toBeNull();
  await flush(el);
  expect(el.shadowRoot!.activeElement).toBeNull();
});

it("keeps the screen the person acted on while their action runs, whatever a background read answers", async () => {
  setLocale("en");
  let statusReads = 0;
  let releaseRead!: () => void;
  let releaseCheck!: () => void;
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/check")) {
      await new Promise<void>((resolve) => (releaseCheck = resolve));
      return Response.json({
        ...awaitingCloud,
        state: "awaiting_local",
        organisationId,
        legalBusinessId,
        legalBusinessName: "Sun SL",
      });
    }
    if (++statusReads === 2) {
      await new Promise<void>((resolve) => (releaseRead = resolve));
      return Response.json({ state: "not_connected", configured: true, isPrimary: true, code: "" });
    }
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  api.liveData.refresh();
  await expect.poll(() => statusReads).toBe(2);
  click(el, "check");
  await flush(el);
  releaseRead();
  await flush(el);
  await flush(el);
  expect(el.shadowRoot!.textContent).toContain("12345678");
  expect(el.shadowRoot!.querySelector("#connect")).toBeNull();
  releaseCheck();
  await expect.poll(() => el.shadowRoot!.querySelector("#confirm")).not.toBeNull();
  expect(el.shadowRoot!.textContent).toContain("Sun SL");
});

it("takes a failed opening read's message away when Retry then loads the status", async () => {
  setLocale("en");
  let reachable = false;
  const api = new DashboardApi("", async () => {
    if (!reachable) throw new TypeError("Failed to fetch");
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => retryRead(el)).not.toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("Checking");
  retryRead(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await flush(el);
  expect(cloudError(el)).not.toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("Checking");
  await expect.poll(() => retryRead(el)?.loading).toBe(false);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(retryRead(el));
  reachable = true;
  retryRead(el)!.click();
  await expect.poll(() => el.shadowRoot!.textContent).toContain("12345678");
  await flush(el);
  expect(cloudError(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it("moves focus from Try again to the heading once the status loads", async () => {
  setLocale("en");
  let answer: ((response: Response) => void) | undefined;
  let reads = 0;
  const api = new DashboardApi("", async () => {
    reads++;
    if (reads === 1) throw new TypeError("Failed to fetch");
    return new Promise<Response>((resolve) => (answer = resolve));
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => retryRead(el)).not.toBeNull();
  retryRead(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => answer).toBeDefined();
  expect(reads).toBe(2);
  answer!(Response.json(awaitingCloud));
  await expect.poll(() => el.shadowRoot!.textContent).toContain("12345678");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
});

it.each([
  ["fails again", false],
  ["loads", true],
] as const)(
  "shows the grey shapes while a slow Try again reads, and places focus when it %s",
  async (_, loads) => {
    setLocale("en");
    let release: ((ok: boolean) => void) | undefined;
    let reads = 0;
    const api = new DashboardApi("", async () => {
      if (++reads === 1) throw new TypeError("Failed to fetch");
      const ok = await new Promise<boolean>((resolve) => (release = resolve));
      if (!ok) throw new TypeError("Failed to fetch");
      return Response.json(awaitingCloud);
    });
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    const root = el.shadowRoot!;
    await expect.poll(() => retryRead(el)).not.toBeNull();
    retryRead(el)!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => release).toBeDefined();
    await expect.poll(() => root.querySelector("wt-placeholder")?.checkVisibility()).toBe(true);
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    release!(loads);
    if (loads) {
      await expect.poll(() => root.textContent).toContain("12345678");
      await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    } else {
      await expect.poll(() => root.querySelector("[data-first-read-failed]")).not.toBeNull();
      expect(root.querySelector("wt-placeholder")).toBeNull();
      await expect.poll(() => root.activeElement).toBe(retryRead(el));
    }
  },
);

it("names the Cloud status in the failed panel when the box answers with an unknown failure", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect
    .poll(() => cloudError(el)?.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("The Cloud status could not be loaded.");
  expect(el.shadowRoot!.textContent).not.toContain(codeMessage("server.internal"));
});

it("does not call a refusal the box answered an unreachable box", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({ error: { code: "connection.failed", params: {} } }, { status: 502 }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => retryRead(el)).not.toBeNull();
  const alert = cloudError(el)?.querySelector("[role=alert]")?.textContent?.trim();
  expect(alert).toBe(`${t("cloud.status_load_error")} ${codeMessage("connection.failed")}`);
  expect(alert).not.toBe(readStateCopy(currentLocale()).unreachable);
});

it("focuses the refusal above Check connection without a ring after a keyboard press", async () => {
  setLocale("en");
  const api = new DashboardApi("", async (url) =>
    String(url).endsWith("/check")
      ? Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 })
      : Response.json(awaitingCloud),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  el.shadowRoot!.querySelector<HTMLElement>("#check")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => el.shadowRoot!.activeElement?.matches("[data-test=cloud-error]:has(.form-message)"))
    .toBe(true);
  const line = el.shadowRoot!.activeElement as HTMLElement;
  expect(line.dataset.test).toBe("cloud-error");
  expect(line.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(line).outlineStyle).toBe("none");
  expect(line.nextElementSibling?.querySelector("#check")).toBeTruthy();
});

it("keeps what the person's action showed when a status read started before it answers afterwards", async () => {
  setLocale("en");
  let statusReads = 0;
  let releaseRead!: () => void;
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/check"))
      return Response.json({
        ...awaitingCloud,
        state: "awaiting_local",
        organisationId,
        legalBusinessId,
        legalBusinessName: "Sun SL",
      });
    if (++statusReads === 2) {
      await new Promise<void>((resolve) => (releaseRead = resolve));
      return Response.json(awaitingCloud);
    }
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  api.liveData.refresh();
  await expect.poll(() => statusReads).toBe(2);
  click(el, "check");
  await expect.poll(() => el.shadowRoot!.querySelector("#confirm")).not.toBeNull();
  releaseRead();
  await flush(el);
  await flush(el);
  expect(el.shadowRoot!.querySelector("#confirm")).not.toBeNull();
  expect(el.shadowRoot!.textContent).toContain("Sun SL");
});

it("asks again before stopping Cloud access after a background read saw it stopped and then active", async () => {
  setLocale("en");
  let installationState = "active";
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      code: "",
      legalBusinessName: "Sun SL",
      installation: {
        state: installationState,
        revision: 2,
        lastContactAt: null,
        leaseExpiresAt: null,
        services: [],
      },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#stop-access")).not.toBeNull();
  click(el, "stop-access");
  await expect.poll(() => el.shadowRoot!.querySelector("#confirm-stop")).not.toBeNull();
  installationState = "revoked";
  api.liveData.refresh();
  await expect.poll(() => el.shadowRoot!.querySelector("#confirm-stop")).toBeNull();
  installationState = "active";
  api.liveData.refresh();
  await expect.poll(() => el.shadowRoot!.querySelector("#refresh")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("#confirm-stop")).toBeNull();
  expect(el.shadowRoot!.querySelector("#stop-access")).not.toBeNull();
});
it("draws Confirm stop as dangerous with Keep Cloud access in the Cancel slot", async () => {
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      code: "",
      installation: { state: "active", services: [] },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#stop-access")).not.toBeNull();
  click(el, "stop-access");
  await flush(el);
  const confirm = el.shadowRoot!.querySelector<HTMLElement & { variant: string }>("#confirm-stop");
  const cancel = el.shadowRoot!.querySelector("#cancel-stop");
  expect({ confirm: confirm?.variant, cancel: cancel?.slot }).toEqual({
    confirm: "danger",
    cancel: "cancel",
  });
});
it("says Cloud access has ended and connects again from the start on the primary", async () => {
  setLocale("en");
  const calls: { url: string; body: unknown }[] = [];
  let status: Record<string, unknown> = {
    state: "complete",
    configured: true,
    isPrimary: true,
    code: "",
    legalBusinessName: "Sun SL",
    remoteAccessEnabled: true,
    installation: {
      state: "revoked",
      revision: 2,
      lastContactAt: null,
      leaseExpiresAt: null,
      services: [],
    },
  };
  const api = new DashboardApi("", async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (String(url).endsWith("/start"))
      status = {
        state: "awaiting_cloud",
        configured: true,
        isPrimary: true,
        code: "87654321",
        requestId,
        expiresAt: "2099-01-01T12:00:00Z",
      };
    return Response.json(status);
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect.poll(() => el.shadowRoot!.querySelector("#connect-again")).not.toBeNull();
  const text = el.shadowRoot!.textContent!;
  expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent).toContain(
    "Cloud access for this box has ended.",
  );
  expect(text).toContain("as a new venue");
  expect(text).not.toContain(t("cloud.access_pending"));
  expect(text).not.toContain("Sun SL");
  for (const id of ["refresh", "stop-access", "remote-access", "remote-access-heading"])
    expect(el.shadowRoot!.querySelector(`#${id}`)).toBeNull();
  expect(el.shadowRoot!.querySelector("dl")).toBeNull();
  await expectNoA11yViolations(host);
  click(el, "connect-again");
  await expect.poll(() => el.shadowRoot!.textContent).toContain("87654321");
  expect(calls.filter((c) => c.url.endsWith("/start"))).toEqual([
    { url: "/management-api/cloud/start", body: { reconnect: true } },
  ]);
  expect(el.shadowRoot!.textContent).not.toContain("has ended");
});
it.each([
  ["production", "Your subscription is not cancelled.", "as a new venue"],
  [
    "test",
    "Connecting again later adds the box to Waitron Cloud as a new venue.",
    "the same venue",
  ],
] as const)(
  "explains the effects of stopping Cloud access on a %s box",
  async (environment, shown, absent) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en");
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        environment,
        code: "",
        installation: { state: "active", services: [] },
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect.poll(() => el.shadowRoot!.querySelector("#stop-access")).not.toBeNull();
    click(el, "stop-access");
    await flush(el);
    const warning = el
      .shadowRoot!.querySelector("#stop-dialog")!
      .shadowRoot!.querySelector(".description");
    expect(warning?.textContent).toContain(shown);
    expect(warning?.textContent).not.toContain(absent);
    expect(
      warning?.textContent?.includes(
        "printed QR codes and new Cloud backups stop working. Sales go on. Backups already in Cloud stay there.",
      ),
    ).toBe(true);
    const [own, other] =
      environment === "production"
        ? (["cloud.stop_help_live", "cloud.stop_help"] as const)
        : (["cloud.stop_help", "cloud.stop_help_live"] as const);
    for (const locale of ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"]) {
      setLocale(locale);
      el.requestUpdate();
      await flush(el);
      expect(warning?.textContent?.trim()).toBe(t(own));
      expect(warning?.textContent?.trim()).not.toBe(t(other));
    }
  },
);
it.each([
  ["production", true, "Connect again to use the same venue in Waitron Cloud."],
  ["production", false, "Connect again to use the same venue in Waitron Cloud."],
  ["test", true, "Connect again to add this venue to Waitron Cloud as a new venue."],
  ["test", false, "Connect again to add this venue to Waitron Cloud as a new venue."],
] as const)(
  "says what connecting again does only beside its button (%s box, main box: %s)",
  async (environment, isPrimary, sentence) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en");
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "complete",
        configured: true,
        isPrimary,
        environment,
        code: "",
        installation: { state: "revoked", services: [] },
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect
      .poll(() => el.shadowRoot!.textContent)
      .toContain("Cloud access for this box has ended.");
    expect(el.shadowRoot!.querySelector("#connect-again") !== null).toBe(isPrimary);
    expect(el.shadowRoot!.textContent!.includes(sentence)).toBe(isPrimary);
    if (environment === "production")
      expect(el.shadowRoot!.textContent).not.toContain("as a new venue");
  },
);
it("warns that stopping a Cloud Demo permanently ends its Cloud access", async () => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      code: "",
      demo: true,
      installation: { state: "active", services: [] },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#stop-access")).not.toBeNull();
  click(el, "stop-access");
  await flush(el);
  const confirmation = el.shadowRoot!.querySelector('#stop-dialog[heading="Stop Cloud access?"]');
  expect(confirmation?.getAttribute("description")).toContain(
    "This permanently ends Cloud access for this demo.",
  );
  expect(confirmation?.getAttribute("description")).not.toContain("Connect again");
});
it.each([
  ["en", true, "Cloud demo expired."],
  ["es", true, "La demo de Cloud ha caducado."],
  ["en", false, "Cloud access for this demo has ended."],
] as const)("shows a revoked Cloud Demo in %s (expired: %s)", async (locale, expired, message) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale(locale);
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      code: "",
      demo: true,
      installation: { state: "revoked", ...(expired && { demoExpired: true }), services: [] },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect
    .poll(() => el.shadowRoot!.querySelector('[role="status"]')?.textContent)
    .toContain(message);
  expect(el.shadowRoot!.querySelector("#connect-again")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("as a new venue");
});
it.each([
  ["en", false, "Cloud says another box took over; this box could not confirm it."],
  [
    "es",
    false,
    "Cloud indica que otro servidor tomó el control; este servidor no pudo confirmarlo.",
  ],
  [
    "es",
    true,
    "Cloud indica que otro servidor tomó el control; este servidor no pudo confirmarlo.",
  ],
] as const)(
  "shows the unconfirmed Cloud takeover in %s (Demo: %s)",
  async (locale, demo, message) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale(locale);
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        code: "",
        ...(demo && { demo: true }),
        installation: {
          state: "revoked",
          emergencyChartUnconfirmed: true,
          ...(demo && { demoExpired: true }),
          services: [],
        },
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect
      .poll(() => el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim())
      .toBe(message);
    expect(el.shadowRoot!.querySelector("#connect-again") !== null).toBe(!demo);
  },
);
const replacedBox = {
  state: "complete",
  configured: true,
  isPrimary: true,
  environment: "production",
  code: "",
  installation: { state: "revoked", replaced: true, services: [] },
};
it("says another box has replaced this one, and Connect again asks before it sends anything, in five languages", async () => {
  onTestFinished(() => setLocale("en"));
  setLocale("en");
  const sent: unknown[] = [];
  const api = new DashboardApi("", async (url, init) => {
    if (isStatus(url)) return Response.json(replacedBox);
    sent.push([String(url), JSON.parse(String(init?.body))]);
    return Response.json(awaitingCloud);
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  const again = () => root.querySelector("#connect-again");
  await expect.poll(again).not.toBeNull();
  const line = root.querySelector('[role="status"]')!;
  const modal = root.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!;
  const [cancel, confirm] = modal.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
    "wt-form-actions wt-button",
  );
  const lines = new Set<string>();
  for (const locale of ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "en"]) {
    setLocale(locale);
    el.requestUpdate();
    await flush(el);
    expect(line.textContent?.trim()).toBe(t("cloud.replaced"));
    expect([modal.heading, modal.description]).toEqual([
      t("cloud.connect_replaced"),
      t("cloud.connect_replaced_help"),
    ]);
    expect(root.textContent).not.toContain(t("cloud.ended"));
    expect(root.textContent).not.toContain(t("cloud.ended_help_live"));
    lines.add([t("cloud.replaced"), modal.heading, modal.description].join());
  }
  expect(lines.size).toBe(5);
  expect([line.textContent?.trim(), modal.heading, modal.description]).toEqual([
    "Another box has replaced this one in Waitron Cloud.",
    "Connect this box again?",
    "If the Cloud owner approves, the other box loses its Cloud access, and printed QR codes will not open the menu until remote access is turned on here.",
  ]);
  for (const close of [() => cancel!.click(), () => userEvent.keyboard("{Escape}")]) {
    await userEvent.click(again()!);
    await expect.poll(() => root.activeElement).toBe(cancel);
    expect([modal.open, cancel!.slot, confirm!.variant]).toEqual([true, "cancel", "danger"]);
    await expectNoA11yViolations(el);
    const closed = new Promise((resolve) =>
      modal.addEventListener("wt-close", resolve, { once: true }),
    );
    await close();
    await closed;
    expect(modal.open).toBe(false);
    await expect.poll(() => root.activeElement).toBe(again());
  }
  expect(sent).toEqual([]);
  click(el, "connect-again");
  await flush(el);
  confirm!.click();
  await expect.poll(() => root.querySelector(".code")?.textContent).toBe(awaitingCloud.code);
  expect(sent).toEqual([["/management-api/cloud/start", { reconnect: true }]]);
});
it("says another box has replaced this one, without Connect again, on a box that is not the main one", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () => Response.json({ ...replacedBox, isPrimary: false }));
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.textContent).toContain(t("cloud.replaced"));
  expect(el.shadowRoot!.querySelector("#connect-again")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
});
it("says only that the restaurant sells elsewhere on a replaced preparation box, even with a chart unconfirmed", async () => {
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      environment: "test",
      code: "",
      installation: {
        state: "revoked",
        wentLive: true,
        emergencyChartUnconfirmed: true,
        services: [],
      },
    }),
  );
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect
    .poll(() => el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim())
    .toBe(t("cloud.went_live"));
  expect(el.shadowRoot!.querySelector("#connect-again")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain(t("cloud.ended_help"));
  await expectNoA11yViolations(host);
});
it("says Cloud access has ended without offering to connect again on a box that is not the primary", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: false,
      code: "",
      legalBusinessName: "Sun SL",
      installation: { state: "revoked", revision: 2, services: [] },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect
    .poll(() => el.shadowRoot!.textContent)
    .toContain("Cloud access for this box has ended.");
  expect(el.shadowRoot!.querySelector("#connect-again")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain(t("cloud.access_pending"));
});
for (const [locale, label] of [
  ["en", "Translate all"],
  ["es", "Traducir todo"],
] as const)
  it(`${locale} names the Translate all service when it fails`, async () => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const service = (name: string) => ({
        service: name,
        state: name === "content_translation" ? "ready" : "unconfigured",
        health: name === "content_translation" ? "failed" : "unknown",
        failure: null,
        observedAt: new Date().toISOString(),
      });
      const api = new DashboardApi("", async () =>
        Response.json({
          state: "complete",
          configured: true,
          isPrimary: true,
          code: "",
          legalBusinessName: "Sun SL",
          installation: {
            state: "active",
            revision: 1,
            lastContactAt: new Date().toISOString(),
            leaseExpiresAt: new Date(Date.now() + 3600000).toISOString(),
            services: [
              "remote_access",
              "continuous_backup",
              "retained_snapshots",
              "content_translation",
            ].map(service),
          },
        }),
      );
      const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
        api,
      });
      await flush(el);
      expect(
        [...el.shadowRoot!.querySelectorAll("wt-menu-row")].map((row) =>
          row.shadowRoot?.querySelector(".label")?.textContent?.trim(),
        ),
      ).toContain(label);
    } finally {
      setLocale(before);
    }
  });

const receivedLocale = currentLocale();
afterEach(() => setLocale(receivedLocale));

it("shows the approval code and Cloud link for a pending reconnection before its record arrives", async () => {
  setLocale("en");
  const approvalUrl = `https://cloud.example/recover#request=${requestId}`;
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementPending: true,
      replacementApproval: { requestId, code: "87654321", openCloudUrl: approvalUrl },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.textContent).toContain(t("cloud.replacement_pending"));
  expect(el.shadowRoot!.querySelector(".code")?.textContent).toBe("87654321");
  expect(el.shadowRoot!.querySelector<HTMLAnchorElement>("#replacement-open-cloud")?.href).toBe(
    approvalUrl,
  );
  expect(el.shadowRoot!.querySelector("#check-reconnection")).not.toBeNull();
});

it.each([
  ["a pending reconnection without Check", { replacementPending: true }, "check-reconnection"],
  [
    "an eligible reconnection without Request",
    { replacementEligible: true },
    "request-reconnection",
  ],
])("shows a box that is not the primary %s", async (_case, replacement, hiddenButton) => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: false,
      ...replacement,
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect.poll(() => el.shadowRoot!.textContent).toContain(t("cloud.replacement_intro"));
  expect(el.shadowRoot!.textContent).toContain(t("cloud.not_primary"));
  expect(el.shadowRoot!.querySelector(`#${hiddenButton}`)).toBeNull();
  expect(el.shadowRoot!.querySelector("#connect")).toBeNull();
});

it.each([
  ["cancelled", "cloud.sign_in_cancelled", false],
  ["cancelled", "cloud.sign_in_cancelled", true],
  ["retry", "cloud.sign_in_retry", false],
] as const)("reports Cloud sign-in %s once (#%#)", async (result, wording, restored) => {
  setLocale("en");
  const key = "waitron-cloud-sign-in-result";
  onTestFinished(() => sessionStorage.removeItem(key));
  sessionStorage.setItem(key, result);
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "not_connected",
      code: "",
      configured: true,
      isPrimary: true,
      replacementEligible: restored,
      sameTabSignIn: true,
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect
    .poll(() => el.shadowRoot!.querySelector("p[role=status]")?.textContent?.trim())
    .toBe(t(wording));
  expect(el.shadowRoot!.querySelector("#connect")?.textContent).toContain(t("cloud.sign_in"));
  expect(sessionStorage.getItem(key)).toBeNull();
});

it("offers to start again, with no expiry, when the Cloud code request has no expiry yet", async () => {
  setLocale("en");
  const api = new DashboardApi("", async () =>
    Response.json({
      state: "awaiting_cloud",
      configured: true,
      isPrimary: true,
      requestId,
      code: "12345678",
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#retry-start")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".code")?.textContent).toBe("12345678");
  expect(el.shadowRoot!.textContent).not.toContain(t("cloud.expires"));
  expect(el.shadowRoot!.querySelector("time")).toBeNull();
  expect(el.shadowRoot!.querySelector("#restart")).toBeNull();
});

it("names the missing menu right and offers in-place sign-in at Cloud confirmation", async () => {
  setLocale("en");
  const fetched = vi.fn<typeof fetch>(async (url) =>
    String(url).endsWith("/complete")
      ? Response.json(
          { error: { code: "authorization.not_permitted", params: { permission: "menu.manage" } } },
          { status: 403 },
        )
      : Response.json({
          ...awaitingCloud,
          state: "awaiting_local",
          organisationId,
          legalBusinessId,
          legalBusinessName: "Sun SL",
        }),
  );
  const api = new DashboardApi("", fetched);
  const confirmations = () =>
    fetched.mock.calls.filter(([url]) => String(url).endsWith("/complete")).length;
  let requested: { permission: string; title: string } | undefined;
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    permissionContinuation: {
      async signIn({ permission, title }: { permission: string; title: string }) {
        requested = { permission, title };
        return "signed-in";
      },
    } as CloudServicesScreen["permissionContinuation"],
  });
  await expect.poll(() => el.shadowRoot!.querySelector("#confirm")).not.toBeNull();
  click(el, "confirm");
  await expect.poll(() => cloudError(el)).not.toBeNull();
  expect(cloudError(el)!.textContent).toContain("Manage menus");
  click(el, "permission-sign-in");
  expect(requested).toEqual({ permission: "menu.manage", title: "permission_sign_in.cloud" });
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
  expect(confirmations()).toBe(1);
  click(el, "confirm");
  await expect.poll(confirmations).toBe(2);
});

const menuRefused = {
  connect: { state: "not_connected" },
  confirm: { state: "awaiting_local", organisationId, legalBusinessId },
};
async function refusedMenu(id: keyof typeof menuRefused, given: Partial<CloudServicesScreen>) {
  setLocale("en");
  const api = new DashboardApi("", async (url) =>
    String(url).endsWith("/status")
      ? Response.json({ ...awaitingCloud, ...menuRefused[id] })
      : Response.json(
          { error: { code: "cloud.menu_changed", params: { menuId: "lunch", menu: "Lunch" } } },
          { status: 409 },
        ),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    ...given,
  });
  await expect.poll(() => el.shadowRoot!.querySelector(`#${id}`)).not.toBeNull();
  click(el, id);
  await expect.poll(() => cloudError(el)).not.toBeNull();
  return el;
}

it.each(["connect", "confirm"] as const)(
  "links a changed menu to Review and publish (%s)",
  async (id) => {
    const el = await refusedMenu(id, { canManageMenus: true });
    const root = el.shadowRoot!;
    expect(cloudError(el)!.textContent).toContain("Lunch is unpublished.");
    const review = root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[href]")!;
    await review.updateComplete;
    expect(review.textContent).toBe("Review and publish");
    expect(review.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe(
      "/menus/menu/lunch/view/preview",
    );
    expect(root.querySelector("#permission-sign-in")).toBeNull();
    const { top, bottom } = review.getBoundingClientRect();
    expect(top - cloudError(el)!.getBoundingClientRect().bottom).toBeCloseTo(8);
    const next = root.querySelector(id === "connect" ? "wt-card > p" : "#check")!;
    expect(next.getBoundingClientRect().top - bottom).toBeCloseTo(id === "connect" ? 16 : 12);
  },
);

async function withEndingMenus(id: keyof typeof menuRefused, endingMenus?: object[]) {
  setLocale("en");
  const posts: string[] = [];
  const api = new DashboardApi("", async (url) => {
    if (!String(url).endsWith("/status")) posts.push(String(url).split("/").at(-1)!);
    return Response.json({ ...awaitingCloud, ...menuRefused[id], endingMenus });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector(`#${id}`)).not.toBeNull();
  return { el, posts };
}

it.each([
  ["connect", "start"],
  ["confirm", "complete"],
] as const)("warns above the button and leaves it working (%s)", async (id, action) => {
  const { el, posts } = await withEndingMenus(id, [
    { menu: "Lunch", address: "lunch" },
    { menu: "Dinner", address: "evening" },
  ]);
  const strips = [...el.shadowRoot!.querySelectorAll("wt-banner")];
  expect(strips.map((strip) => strip.tone)).toEqual(["warning", "warning"]);
  expect(strips.map((strip) => strip.textContent!.trim())).toEqual([
    "Lunch: links and printed QR codes for addresses ending in /lunch will stop working when you connect.",
    "Dinner: links and printed QR codes for addresses ending in /evening will stop working when you connect.",
  ]);
  const button = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`#${id}`)!;
  const [first, second] = strips.map((strip) => strip.getBoundingClientRect());
  expect(second!.top - first!.bottom).toBeCloseTo(8, 1);
  expect(second!.bottom).toBeLessThan(button.getBoundingClientRect().top);
  expect(button.disabled).toBe(false);
  click(el, id);
  await expect.poll(() => posts).toEqual([action]);
});

it("breaks a long menu address inside its strip", async () => {
  const address = "a".repeat(63);
  const { el } = await withEndingMenus("confirm", [{ menu: "Lunch", address }]);
  el.style.width = "300px";
  const strip = el.shadowRoot!.querySelector("wt-banner")!;
  await expect
    .poll(() => strip.querySelector("[slot=message]")!.getBoundingClientRect().width)
    .toBeGreaterThan(0);
  const words = strip.querySelector("[slot=message]")!.getBoundingClientRect();
  const card = el.shadowRoot!.querySelector("wt-card")!.getBoundingClientRect();
  expect(words.right).toBeLessThan(card.right);
});

it.each([[undefined], [[]]])("shows no warning when the reply names no menu (%j)", async (none) => {
  const { el } = await withEndingMenus("confirm", none);
  expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
});

it("shows no warning on a box that is not the main one", async () => {
  setLocale("en");
  const endingMenus = [{ menu: "Lunch", address: "lunch" }];
  const reply = { ...awaitingCloud, ...menuRefused.confirm, isPrimary: false, endingMenus };
  const api = new DashboardApi("", async () => Response.json(reply));
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("#confirm")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
});

it("offers sign-in to someone without Manage menus", async () => {
  let requested: string | undefined;
  const el = await refusedMenu("connect", {
    permissionContinuation: {
      async signIn({ permission }: { permission: string }) {
        requested = permission;
        return "stopped";
      },
    } as CloudServicesScreen["permissionContinuation"],
  });
  expect(cloudError(el)!.textContent).toContain("Lunch is unpublished.");
  expect(el.shadowRoot!.querySelector("wt-button[href]")).toBeNull();
  click(el, "permission-sign-in");
  expect(requested).toBe("menu.manage");
});

it("keeps slow Cloud cards away and retries a shared outage without rereading successful sections", async () => {
  const calls: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let offline = true;
  const api = new DashboardApi("", async (url) => {
    const part = String(url).split("/").pop()!;
    calls.push(part);
    if (part === "status" && !(offline && calls.length > 1))
      return Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        registration: { installationId: "first" },
        installation: { state: "active", services: [] },
      });
    if (offline) {
      await wait;
      throw new TypeError("offline");
    }
    if (part === "people") return Response.json([]);
    if (part === "emergency")
      return Response.json({
        asOf: "2026-11-10T12:00:00.000Z",
        emergency: { status: "ready", open: true, address: "https://emergency.example.test/" },
        prices: { status: "unavailable" },
      });
    return Response.json({ billing: { status: "unavailable" }, prices: { status: "unavailable" } });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    canManageEmergency: true,
  });
  const root = el.shadowRoot!;
  try {
    await expect
      .poll(() => [...calls].sort())
      .toEqual(["billing", "emergency", "people", "status"]);
    await el.updateComplete;
    expect(root.querySelector("[data-test=cloud-billing], [data-test=cloud-emergency]")).toBeNull();
  } finally {
    release();
  }
  await expect.poll(() => root.querySelectorAll("[data-first-read-retry]").length).toBe(1);
  expect(root.querySelector("[data-first-read-failed]")?.textContent).toContain(
    readStateCopy(currentLocale()).unreachable,
  );
  el.style.width = "1000px";
  const panel = root.querySelector("h1 + [data-first-read-failed]")!.getBoundingClientRect();
  const card = root.querySelector(".page > .card")!.getBoundingClientRect();
  expect.soft(panel.width).toBeCloseTo(card.width);
  expect(card.top - panel.bottom).toBeCloseTo(12);
  offline = false;
  calls.length = 0;
  retryRead(el)!.click();
  await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeNull();
  expect(calls.sort()).toEqual(["billing", "emergency", "people"]);
  expect(root.querySelector("a[href='https://emergency.example.test/']")).toBeTruthy();
  expect(root.textContent).toContain(t("cloud.emergency_nobody"));

  offline = true;
  api.liveData.refresh();
  await expect.poll(() => calls.includes("status")).toBe(true);
  await flush(el);
  await expect.poll(() => retryRead(el)).not.toBeNull();
  expect(
    [...root.querySelectorAll("[role=alert]")]
      .map((node) => node.textContent?.trim())
      .filter(Boolean),
  ).toHaveLength(1);
  calls.length = 0;
  offline = false;
  retryRead(el)!.click();
  await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeNull();
  expect(calls.sort()).toEqual(["billing", "emergency", "people", "status"]);
});

it("focuses a refused action when the background status read also fails", async () => {
  let failing = false;
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const api = new DashboardApi("", async (url) => {
    if (isStatus(url)) {
      if (failing) throw new TypeError("offline");
      return Response.json(awaitingCloud);
    }
    await wait;
    return Response.json({ error: { code: "cloud.busy", params: {} } }, { status: 409 });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  click(el, "check");
  failing = true;
  api.liveData.refresh();
  try {
    await expect.poll(() => retryRead(el)).not.toBeNull();
  } finally {
    finish();
  }
  await expect
    .poll(() => el.shadowRoot!.activeElement?.textContent?.trim())
    .toBe(codeMessage("cloud.busy"));
});

it("focuses the failed status retry when the screen reopens with a previous answer", async () => {
  let failed = false;
  const api = new DashboardApi("", async () =>
    failed
      ? Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 })
      : Response.json(awaitingCloud),
  );
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  el.remove();
  failed = true;
  host.append(el);
  await expect.poll(() => retryRead(el)).not.toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(retryRead(el));
});

const refused = {
  ...awaitingCloud,
  environment: "production",
  openCloudUrl: "https://cloud.example.test/connect",
  refusal: "venue_in_other_business",
};
const refusedLine = (el: CloudServicesScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=cloud-refusal] [role=alert]");

it("says the venue belongs to another business, and Connect again asks before it gives up the codes, in five languages", async () => {
  setLocale("en");
  const sent: unknown[] = [];
  let answerCheck!: (response: Response) => void;
  const api = new DashboardApi("", async (url, init) => {
    if (isStatus(url)) return Response.json(awaitingCloud);
    if (String(url).endsWith("/check")) return new Promise((resolve) => (answerCheck = resolve));
    sent.push([String(url), JSON.parse(String(init?.body))]);
    const error = { code: "cloud.request_unavailable", params: {} };
    return Response.json({ error }, { status: 409 });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  const again = () => root.querySelector("#connect-again")!;
  const check = async () => {
    await expect.poll(() => root.querySelector("#check:not([disabled])")).not.toBeNull();
    click(el, "check");
    await flush(el);
    expect(refusedLine(el)).toBeNull();
    answerCheck(Response.json(refused));
    await expect.poll(() => refusedLine(el)).not.toBeNull();
  };
  await check();
  await check();
  expect(root.querySelector(".code")?.textContent).toBe(awaitingCloud.code);
  expect(root.querySelector(`a[href="${refused.openCloudUrl}"]`)).not.toBeNull();
  expect(root.querySelector("[data-test=cloud-refusal] + wt-form-actions #check")).not.toBeNull();
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  expect(refusedLine(el)?.textContent).toContain("belongs to a different business from the one");
  expect(box("#connect-again").top - box("#check").bottom).toBeGreaterThanOrEqual(16);
  expect(box("#connect-again").left).toBe(box(".code").left);

  const modal = root.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!;
  const [cancel, confirm] = modal.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
    "wt-form-actions wt-button",
  );
  const lines = new Set<string>();
  const titles = new Set<string>();
  for (const locale of ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "en"]) {
    setLocale(locale);
    el.requestUpdate();
    await flush(el);
    expect(refusedLine(el)?.textContent?.trim()).toBe(t("cloud.other_business"));
    expect([modal.heading, modal.description]).toEqual([
      t("cloud.connect_new_venue"),
      t("cloud.codes_lost"),
    ]);
    expect([cancel, confirm].map((b) => b!.textContent!.trim())).toEqual([
      t("action.cancel"),
      t("cloud.connect_again"),
    ]);
    lines.add(t("cloud.other_business"));
    titles.add(modal.heading);
  }
  expect(modal.heading).toBe("Connect again as a new venue?");
  // Valencian shares the Catalan title.
  expect([lines.size, titles.size]).toEqual([5, 4]);
  for (const close of [() => cancel!.click(), () => userEvent.keyboard("{Escape}")]) {
    await userEvent.click(again());
    await expect.poll(() => root.activeElement).toBe(cancel);
    expect([modal.size, cancel!.slot, confirm!.variant]).toEqual(["compact", "cancel", "danger"]);
    const [left, right] = [cancel!, confirm!].map((b) => b.getBoundingClientRect().left);
    expect(left).toBeLessThan(right!);
    await expectNoA11yViolations(el);
    const closed = new Promise((resolve) =>
      modal.addEventListener("wt-close", resolve, { once: true }),
    );
    await close();
    await closed;
    expect(modal.open).toBe(false);
    await expect.poll(() => root.activeElement).toBe(again());
  }
  expect(sent).toEqual([]);
  click(el, "connect-again");
  await flush(el);
  confirm!.click();
  await expect.poll(() => root.querySelector("#restart")).not.toBeNull();
  expect(cloudError(el)?.textContent?.trim()).toBe(codeMessage("cloud.request_unavailable"));
  await expect.poll(() => root.activeElement).toBe(cloudError(el));
  expect(again()).toBeNull();
  expect(sent).toEqual([
    ["/management-api/cloud/start", { reconnect: true, refusedRequestId: awaitingCloud.requestId }],
  ]);
});

it.each([
  ["says the venue belongs to another business", "on a box that is not the main one", false],
  ["offers only Start again", "once the refused request has expired", true],
])("%s, without Connect again, %s", async (_, _when, expired) => {
  setLocale("en");
  const patch = expired ? { expiresAt: "2020-01-01T12:00:00Z" } : { isPrimary: false };
  const api = new DashboardApi("", async () => Response.json({ ...refused, ...patch }));
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  await expect.poll(() => el.shadowRoot!.querySelector("#check")).not.toBeNull();
  expect(refusedLine(el) === null).toBe(expired);
  expect(el.shadowRoot!.querySelector("#restart") !== null).toBe(expired);
  expect(el.shadowRoot!.querySelector("#connect-again")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
});
