import { afterEach, expect, it } from "vitest";
import { type WtAddressLookup } from "@waitron/ui";
import { userEvent } from "vitest/browser";
import { venue, wizardApi } from "../test/first-setup-browser.js";
import { es } from "./i18n/strings.js";
import { currentLocale, format, setLocale } from "./i18n/t.js";
import { dispatchProvisionRequested, dispatchSetupGoto, dispatchSetupPatch } from "./events.js";
import { SetupApp } from "./setup-app.js";
import { expectNoA11yViolations } from "./widgets/test-helpers.js";

const route = "/setup-api/cloud/sign-in/address-lookup";
const staffEmailRoute = "/setup-api/cloud/sign-in/staff-email";
const startRoute = "/setup-api/cloud/sign-in/start";
const resultRoute = "/setup-api/cloud/result";
const accountRoute = "/setup-api/cloud/sign-in/account";
const tab = "bd185bdc-b7dd-4abb-991a-a9c3d613d38e";
const suggestion = "Calle Mayor 1, Madrid";
const placeId = "ChIJ_synthetic-1";
const adminDisplay = {
  firstNames: venue.admin.firstNames,
  lastNames: venue.admin.lastNames,
  displayName: venue.admin.displayName,
  email: venue.admin.email,
};
let app: SetupApp | undefined;
const locale = currentLocale();
afterEach(() => {
  app?.remove();
  for (const key of ["tab", "return", "result", "signed-in"])
    sessionStorage.removeItem("waitron-setup-cloud-" + key);
  history.replaceState(null, "", location.pathname + location.search);
  setLocale(locale);
});

it("resumes a Demo in the same tab", async () => {
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode: "demo", locale: "es", admin: adminDisplay }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          demoCloudSignInAvailable: true,
        });
      if (path === "/setup-api/provision")
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  await expect.poll(() => screen("venue")).not.toBeNull();
  expect(currentLocale()).toBe("es");
  expect(sessionStorage.getItem("waitron-setup-cloud-signed-in")).toBe(tab);
  expect(requests.some(({ path }) => path === route || path === staffEmailRoute)).toBe(false);
  dispatchSetupGoto(screen("venue")!, "admin");
  await expect.poll(() => screen("admin")).not.toBeNull();
  expect(
    screen("admin")!.shadowRoot!.querySelector<{ value: string } & Element>("[data-test=email]")
      ?.value,
  ).toBe(adminDisplay.email);
  dispatchSetupPatch(screen("admin")!, {
    venue: { ...venue, admin: { ...venue.admin, password: "", pin: "" } },
  });
  dispatchSetupGoto(screen("admin")!, "review");
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchProvisionRequested(screen("review")!);
  await expect
    .poll(() => screen("cloud-sign-in")?.shadowRoot?.querySelector("[role=alert]"))
    .toBeTruthy();
  const provision = requests.find(({ path }) => path === "/setup-api/provision");
  expect(provision?.headers.get("X-Waitron-Setup-Cloud-Tab")).toBe(tab);
  expect(provision?.body).toMatchObject({
    mode: "demo",
    demoCloudSignIn: true,
  });
});

it.each([
  [
    "expired",
    "Your Waitron Cloud sign-in has expired. Press Sign in to Waitron Cloud to sign in again.",
  ],
  ["cancelled", undefined],
  [
    "retry",
    "Signing in to Waitron Cloud didn't finish. Press Sign in to Waitron Cloud to try again, or Skip to continue without it.",
  ],
])("says how an unfinished Cloud sign-in came back (%s)", async (outcome, sentence) => {
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode: "prepare", locale: "en", admin: adminDisplay }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", outcome);
  const { api } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          boxName: "box-cfac",
        });
      if (path === startRoute) return Response.json({ error: {} }, { status: 503 });
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const form = () => app!.shadowRoot?.querySelector("[data-test=screen-cloud-sign-in]")?.shadowRoot;
  await expect.poll(() => form()?.querySelector("[data-test=sign-in]")).toBeTruthy();
  const alert = () => form()!.querySelector("[role=alert]")?.textContent?.trim();
  expect(alert()).toBe(sentence);
  expect(form()!.querySelector("[data-test=box-name]")?.textContent).toBe("Box box-cfac");
  await userEvent.click(form()!.querySelector("[data-test=sign-in]")!);
  await expect
    .poll(alert)
    .toBe(
      "Signing in to Waitron Cloud didn't finish. Press Sign in to Waitron Cloud to try again, or Skip to continue without it.",
    );
});

it("offers Prepare with a Cloud address, and Demo only with its switch", async () => {
  let demoSwitch = false;
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          ...(demoSwitch && { demoCloudSignInAvailable: true }),
        });
    },
  });
  const mount = () => {
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
  };
  mount();
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  const details = async (choice: "demo" | "prepare") => {
    await expect.poll(() => screen("mode")).not.toBeNull();
    await userEvent.click(
      screen("mode")!.shadowRoot!.querySelector(`[data-test="choose-${choice}"]`)!,
    );
    await expect.poll(() => screen("admin")).not.toBeNull();
    dispatchSetupPatch(screen("admin")!, { venue: { admin: venue.admin } });
    dispatchSetupGoto(screen("admin")!, "venue");
  };
  await details("prepare");
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
  app!.remove();
  mount();
  await details("demo");
  await expect.poll(() => screen("venue")).not.toBeNull();
  app!.remove();
  demoSwitch = true;
  mount();
  await details("demo");
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
  await userEvent.click(screen("cloud-sign-in")!.shadowRoot!.querySelector('[data-test="skip"]')!);
  await expect.poll(() => screen("venue")).not.toBeNull();
  expect(requests.some(({ path }) => path === startRoute)).toBe(false);
});

it("starts Demo sign-in on the same tab after leaving Prepare and shows Cloud's refusal", async () => {
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem("waitron-setup-cloud-signed-in", tab);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode: "prepare", locale: "en", admin: adminDisplay }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          demoCloudSignInAvailable: true,
        });
      if (path === startRoute)
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  await expect.poll(() => screen("venue")).not.toBeNull();
  dispatchSetupGoto(screen("venue")!, "mode");
  await expect.poll(() => screen("mode")).not.toBeNull();
  await userEvent.click(screen("mode")!.shadowRoot!.querySelector('[data-test="choose-demo"]')!);
  await expect.poll(() => screen("admin")).not.toBeNull();
  dispatchSetupPatch(screen("admin")!, { venue: { admin: venue.admin } });
  dispatchSetupGoto(screen("admin")!, "venue");
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
  const form = screen("cloud-sign-in")!.shadowRoot!;
  await userEvent.click(form.querySelector('[data-test="sign-in"]')!);
  await expect
    .poll(() => form.querySelector('[role="alert"]')?.textContent)
    .toBe(
      "Signing in to Waitron Cloud didn't finish. Press Sign in to Waitron Cloud to try again, or Skip to continue without it.",
    );
  expect(requests.find(({ path }) => path === startRoute)?.body).toMatchObject({
    tab,
    setupIntent: "demo",
  });
  expect(sessionStorage.getItem("waitron-setup-cloud-signed-in")).toBeNull();
  await userEvent.click(form.querySelector('[data-test="skip"]')!);
  await expect.poll(() => screen("venue")).not.toBeNull();
});

it.each(["missing", "partial"])(
  "keeps manual entry available after a %s Cloud address draft and starts a new search",
  async (draft) => {
    sessionStorage.setItem("waitron-setup-cloud-tab", tab);
    sessionStorage.setItem(
      "waitron-setup-cloud-return",
      JSON.stringify({ mode: "prepare", locale: "en", admin: adminDisplay }),
    );
    sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
    const { api, requests } = wizardApi({
      intercept: (path, body) => {
        if (path === "/setup-api/status")
          return Response.json({
            provisioned: false,
            environment: "preproduction",
            needs: ["venue"],
            cloudSignInAvailable: true,
          });
        if (path !== route) return;
        const { kind } = body as { kind: string };
        if (kind === "available") return Response.json({ available: true });
        if (kind === "suggest")
          return Response.json({
            candidates: [{ text: suggestion, ...(draft === "partial" && { placeId }) }],
          });
        if (
          requests.filter(
            (r) => r.path === route && (r.body as { kind: string }).kind === "validate",
          ).length === 1
        )
          return Response.json(
            draft === "missing"
              ? {}
              : {
                  fields: {
                    addressLine1: "",
                    addressLine2: null,
                    postalCode: "",
                    city: "Madrid",
                    province: "Madrid",
                    countryCode: "ES",
                  },
                },
          );
        return Response.json({
          fields: {
            addressLine1: "Calle Mayor 1",
            addressLine2: null,
            postalCode: "28013",
            city: "Madrid",
            province: "Madrid",
            countryCode: "ES",
          },
        });
      },
    });
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
    const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
    await expect.poll(() => screen("venue")).not.toBeNull();
    const form = screen("venue")!.shadowRoot!;
    const street = form.querySelector<WtAddressLookup>("[data-test=addressLine1]")!;
    const postal = form.querySelector("[data-test=postalCode]") as HTMLInputElement;
    await expect.poll(() => street.provider).toBeDefined();
    postal.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "28001" },
        bubbles: true,
        composed: true,
      }),
    );
    street.delay = 0;
    const input = street.shadowRoot!.querySelector("input")!;
    const option = () => street.shadowRoot!.querySelector('[role="option"]');
    const search = async (query: string) => {
      await userEvent.fill(input, query);
      await expect.poll(() => option()?.textContent).toContain(suggestion);
    };
    await search("Mayor");
    expect(option()?.textContent).toContain("Google Maps");
    await search("Calle Mayor");
    await userEvent.click(option()!);
    if (draft === "missing") {
      await expect
        .poll(() => street.shadowRoot!.querySelector('[role="status"]')?.textContent)
        .toBe("This address couldn't be filled in automatically. Type it yourself.");
      expect(street.value).toBe("Calle Mayor");
      expect(postal.value).toBe("28001");
    } else {
      const city = form.querySelector("[data-test=city]") as HTMLInputElement;
      await expect.poll(() => city.value).toBe("Madrid");
      expect(street.value).toBe("");
      expect(postal.value).toBe("");
      await userEvent.fill(postal.shadowRoot!.querySelector("input")!, "28010");
      expect(postal.value).toBe("28010");
    }

    await search("Calle Mayor 1");
    await userEvent.click(option()!);
    await expect.poll(() => street.value).toBe("Calle Mayor 1");
    expect(postal.value).toBe("28013");
    expect((form.querySelector("[data-test=province]") as HTMLInputElement).value).toBe("28");

    const bodies = requests.filter((r) => r.path === route).map((r) => r.body);
    const first = (bodies[1] as { workflowId: string }).workflowId;
    const second = (bodies[4] as { workflowId: string }).workflowId;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    const selected =
      draft === "partial" ? { selectedPlaceId: placeId } : { selectedText: suggestion };
    expect(bodies).toEqual([
      { tab, kind: "available" },
      { tab, kind: "suggest", workflowId: first, query: "Mayor", language: "en" },
      { tab, kind: "suggest", workflowId: first, query: "Calle Mayor", language: "en" },
      { tab, kind: "validate", workflowId: first, ...selected },
      { tab, kind: "suggest", workflowId: second, query: "Calle Mayor 1", language: "en" },
      { tab, kind: "validate", workflowId: second, ...selected },
    ]);
  },
);

async function openCloudEmailStep(
  check = (): Response | Promise<Response> => Response.json({ status: "available" }),
  {
    signedIn = true,
    signInAvailable = true,
    signInAddress = undefined as string | undefined,
    requireAdmin = false,
    configurationImport = false,
    cloudEmail = undefined as boolean | undefined,
  } = {},
) {
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode: "prepare", locale: "en", admin: adminDisplay }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: signInAvailable,
          cloudSignInAddress: signInAddress,
        });
      if (path.endsWith("/sign-in/start") && requireAdmin)
        return Response.json(
          { error: { code: "setup.request_invalid", params: { field: "admin.pin" } } },
          { status: 400 },
        );
      if (path === route) return new Response(null, { status: 503 });
      if (path === staffEmailRoute) return check();
      if (path === "/setup-api/email-test") return Response.json({ accepted: true });
      if (path === "/setup-api/provision")
        return Response.json({
          provisioned: true,
          restarting: true,
          ...(cloudEmail !== undefined && { cloudEmail }),
        });
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  const start = signInAvailable ? "venue" : "mode";
  await expect.poll(() => screen(start)).not.toBeNull();
  if (!signInAvailable) dispatchSetupPatch(screen(start)!, { mode: "prepare" });
  if (!signedIn) sessionStorage.removeItem("waitron-setup-cloud-signed-in");
  if (configurationImport) dispatchSetupPatch(screen(start)!, { configurationImport });
  dispatchSetupGoto(screen(start)!, "email");
  await expect.poll(() => screen("email")).not.toBeNull();
  const emailRoot = () => screen("email")!.shadowRoot!;
  const mayContinue = () =>
    emailRoot().querySelector<HTMLElement & { disabled: boolean }>("[data-test=next]")!.disabled ===
    false;
  const status = () =>
    (
      emailRoot().querySelector("#cloud-email-status [data-first-read-failed] [role=alert]") ??
      emailRoot().querySelector("[data-test=cloud-staff-email-status]")
    )?.textContent?.trim() ?? "";
  const button = (name: string, step = "email") =>
    screen(step)!
      .shadowRoot!.querySelector(`[data-test=${name}]`)!
      .shadowRoot!.querySelector("button")!;
  return { screen, requests, mayContinue, status, button };
}

it("omits a previously saved mail server from the next Cloud-only Provision request", async () => {
  const { screen, requests, mayContinue } = await openCloudEmailStep();
  await expect.poll(mayContinue).toBe(true);
  dispatchSetupPatch(screen("email")!, {
    email: {
      server: "smtp.example.test",
      from: "venue@example.test",
      port: 587,
      encryption: "starttls",
    },
  });
  dispatchSetupGoto(screen("email")!, "review");
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchSetupGoto(screen("review")!, "email");
  await expect.poll(() => screen("email")).not.toBeNull();
  dispatchSetupPatch(screen("email")!, { email: undefined });
  dispatchSetupGoto(screen("email")!, "review");
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchProvisionRequested(screen("review")!);
  const provision = () => requests.find(({ path }) => path === "/setup-api/provision")?.body;
  await expect.poll(provision).toMatchObject({ prepareCloudSignIn: true });
  expect(provision()).not.toHaveProperty("email");
});

it("identifies a lost box during the email check", async () => {
  const { screen } = await openCloudEmailStep(() => Promise.reject(new TypeError()));
  await expect
    .poll(() => screen("email")!.shadowRoot!.querySelector("[data-stage=unreachable]"))
    .not.toBeNull();
});

it("shows a pending Cloud email check and retries a failed answer independently of address lookup", async () => {
  let complete!: (response: Response) => void;
  const firstCheck = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  let next = firstCheck;
  const { screen, mayContinue, status } = await openCloudEmailStep(() => next);
  const root = screen("email")!.shadowRoot!;
  await expect
    .poll(() => root.querySelector("#cloud-email-status [data-stage=placeholder]"))
    .not.toBeNull();
  expect(root.querySelector("#cloud-email-status wt-placeholder")).toBeNull();
  expect(status()).toContain(
    "Checking Cloud email… If you continue now, setup uses your mail server.",
  );
  expect(mayContinue()).toBe(false);
  complete(Response.json({}));
  await expect
    .poll(status)
    .toBe(
      "This box couldn't check whether Waitron Cloud can send your emails. Try again, or set up your mail server below.",
    );
  next = Promise.resolve(Response.json({ status: "available" }));
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(screen("email")!.shadowRoot!.activeElement).toBe(
    screen("email")!.shadowRoot!.querySelector("[data-test=cloud-staff-email-status]"),
  );
  await expect.poll(mayContinue).toBe(true);
});

it.each([
  ["setup.owner_required", 403],
  ["cloud.binding_conflict", 409],
])("offers Cloud sign-in after %s", async (code, statusCode) => {
  const { screen, status, button } = await openCloudEmailStep(() =>
    Response.json({ error: { code, params: {} } }, { status: statusCode }),
  );
  await expect
    .poll(status)
    .toBe(
      "This page no longer has your Waitron Cloud sign-in. Sign in again to check whether Waitron Cloud can send your emails.",
    );
  await userEvent.click(button("sign-in-cloud-staff-email"));
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
});

it.each([
  {
    signedIn: false,
    signInAvailable: true,
    message: /^Sign in to see if Waitron Cloud can send your emails/,
  },
  {
    signedIn: true,
    signInAvailable: false,
    message:
      /^This box can't sign in to Waitron Cloud, so Waitron Cloud can't send your emails\. Set up your mail server below\.$/,
  },
  {
    configurationImport: true,
    message:
      /^Waitron Cloud can't send your emails when you import a configuration export\. Set up your mail server below\.$/,
  },
])(
  "explains a missing Cloud check before the mail-server fields",
  async ({ message, ...options }) => {
    const { requests, status } = await openCloudEmailStep(undefined, options);
    await expect.poll(status).toMatch(message);
    expect(requests.some(({ path }) => path === staffEmailRoute)).toBe(false);
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "links to the box's own address when Setup is open at another (%s)",
  async (locale) => {
    const signInAddress = "https://box.example.test";
    const { screen, requests, status } = await openCloudEmailStep(undefined, {
      signInAvailable: false,
      signInAddress,
    });
    setLocale(locale);
    const words = format("email.cloud_wrong_address", { address: signInAddress });
    await expect.poll(status).toBe(words);
    if (locale === "en-GB")
      expect(words).toBe(
        "You can only sign in to Waitron Cloud when this box is open at https://box.example.test. Open this page there, or set up your mail server below.",
      );
    else expect(words).not.toContain("cannot be used");
    const link = screen("email")!.shadowRoot!.querySelector(
      "[data-test=cloud-staff-email-status] a",
    )!;
    expect(link.getAttribute("href")).toBe(signInAddress);
    expect(link.textContent).toBe(signInAddress);
    expect(requests.some(({ path }) => path === staffEmailRoute)).toBe(false);
    await expectNoA11yViolations(app!);
  },
);

it("returns to Cloud sign-in after replacing expired administrator details", async () => {
  const { screen, status, button } = await openCloudEmailStep(
    () => Response.json({ status: "expired" }),
    { requireAdmin: true },
  );
  await expect
    .poll(status)
    .toBe(
      "This page no longer has your Waitron Cloud sign-in. Sign in again to check whether Waitron Cloud can send your emails.",
    );
  await userEvent.click(button("sign-in-cloud-staff-email"));
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
  await userEvent.click(button("sign-in", "cloud-sign-in"));
  await expect.poll(() => screen("admin")).not.toBeNull();
  for (const name of ["password", "pin"] as const)
    screen("admin")!
      .shadowRoot!.querySelector(`[data-test=${name}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: venue.admin[name] },
          bubbles: true,
          composed: true,
        }),
      );
  await userEvent.click(button("next", "admin"));
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
});

it("explains a definite Cloud email refusal and leaves the mail-server fields available", async () => {
  const { mayContinue, status, screen } = await openCloudEmailStep(() =>
    Response.json({ status: "unavailable" }),
  );
  await expect
    .poll(status)
    .toBe("Waitron Cloud can't send your emails for this setup. Set up your mail server below.");
  expect(mayContinue()).toBe(false);
  expect(screen("email")!.shadowRoot!.querySelector("[data-test=server]")).not.toBeNull();
});

it.each([
  [true, "Waitron Cloud sends your emails.", false],
  [
    false,
    "Waitron Cloud isn't sending this venue's emails. Set up your own mail server to send them. Open System → Email",
    true,
  ],
])("says on the last page whether Cloud sends (%s)", async (cloudEmail, words, link) => {
  const { screen, mayContinue, button } = await openCloudEmailStep(undefined, { cloudEmail });
  await expect.poll(mayContinue).toBe(true);
  await userEvent.click(button("next"));
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchProvisionRequested(screen("review")!);
  const notice = () => screen("done")?.shadowRoot?.querySelector('[data-test="cloud-email"]');
  await expect.poll(() => notice()?.textContent?.replace(/\s+/g, " ").trim()).toBe(words);
  expect(notice()!.querySelector('a[href="/email"]') !== null).toBe(link);
});

it("says nothing about Cloud email on the last page of a setup with its own mail server", async () => {
  const mail = {
    server: "smtp.example.test",
    port: 587,
    encryption: "starttls",
    user: "venue",
    password: "secret",
    from: "venue@example.test",
  } as const;
  const { screen, requests, button, mayContinue } = await openCloudEmailStep();
  dispatchSetupPatch(screen("email")!, { email: mail });
  dispatchSetupGoto(screen("email")!, "review");
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchSetupGoto(screen("review")!, "email");
  await expect.poll(() => screen("email")).not.toBeNull();
  await userEvent.click(button("test"));
  await expect.poll(mayContinue).toBe(true);
  await userEvent.click(button("next"));
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchProvisionRequested(screen("review")!);
  await expect
    .poll(() => requests.find(({ path }) => path === "/setup-api/provision")?.body)
    .toMatchObject({ email: mail, prepareCloudSignIn: true });
  await expect.poll(() => screen("done")?.shadowRoot?.querySelector("h1")).toBeTruthy();
  expect(screen("done")!.shadowRoot!.querySelector('[data-test="cloud-email"]')).toBeNull();
});

it("opens Admin before Cloud sign-in in Prepare and keeps the administrator after a cancelled trip", async () => {
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
        });
      if (path === "/setup-api/cloud/sign-in/start") return Response.json({});
      if (path === "/setup-api/provision")
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
      if (path === route) return Response.json({ available: false });
    },
  });
  const mount = () => {
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
  };
  mount();
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  const click = async (step: string, name: string) => {
    await expect.poll(() => screen(step)).not.toBeNull();
    const control = screen(step)!.shadowRoot!.querySelector(`[data-test=${name}]`)!;
    await userEvent.click(control.shadowRoot!.querySelector("button")!);
  };
  await click("mode", "choose-prepare");
  await expect.poll(() => screen("admin")).not.toBeNull();
  for (const [field, value] of Object.entries(venue.admin)) {
    screen("admin")!
      .shadowRoot!.querySelector(`[data-test=${field}]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  }
  await click("admin", "next");
  expect(requests.some(({ path }) => path.endsWith("/sign-in/start"))).toBe(false);
  await click("cloud-sign-in", "sign-in");
  await expect.poll(() => screen("venue")).not.toBeNull();
  const start = requests.find(({ path }) => path.endsWith("/sign-in/start"))?.body;
  expect(start).toMatchObject({ prepare: true, admin: venue.admin });

  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({
      mode: "prepare",
      locale: "es-ES",
      admin: adminDisplay,
    }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "cancelled");
  app!.remove();
  mount();
  await click("cloud-sign-in", "skip");
  await expect.poll(() => screen("venue")).not.toBeNull();
  expect(currentLocale()).toBe("es-ES");
  await click("venue", "back");
  await expect.poll(() => screen("admin")).not.toBeNull();
  const field = (name: string) =>
    screen("admin")!.shadowRoot!.querySelector(`[data-test=${name}]`) as HTMLElement & {
      value: string;
      required: boolean;
      hint: string;
    };
  expect(field("email").value).toBe(venue.admin.email);
  expect(field("password").value).toBe("");
  expect(field("password").required).toBe(false);
  expect(field("pin").value).toBe("");
  expect(field("pin").required).toBe(false);
  expect(field("password").hint).toBe(es["admin.password.held_hint"]);
  expect(field("pin").hint).toBe(es["admin.pin.held_hint"]);

  await click("admin", "next");
  await expect.poll(() => screen("venue")).not.toBeNull();
  dispatchSetupPatch(screen("venue")!, { venue: { name: "El Olivo" } });
  dispatchSetupGoto(screen("venue")!, "review");
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchProvisionRequested(screen("review")!);
  await expect.poll(() => screen("admin")).not.toBeNull();
  expect(field("password").required).toBe(true);
  expect(field("pin").required).toBe(true);
  expect(screen("admin")!.shadowRoot!.querySelector("wt-form-actions")?.error).toContain(
    "Este servidor ya no tiene los datos de administrador que introdujiste. Vuelve a introducirlos.",
  );
  for (const name of ["password", "pin"] as const)
    field(name).dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: venue.admin[name] },
        bubbles: true,
        composed: true,
      }),
    );
  await click("admin", "next");
  await expect.poll(() => screen("venue")).not.toBeNull();
  const venueName = screen("venue")!.shadowRoot!.querySelector("[data-test=name]");
  expect(venueName).toHaveProperty("value", "El Olivo");
});

async function refusedCloudSave(mode: "prepare" | "demo", patch: object) {
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode, locale: "en", admin: adminDisplay }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  let refuse = true;
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          demoCloudSignInAvailable: true,
        });
      if (path === startRoute) return Response.json({ authorizationUrl: "#cloud" });
      if (path === route) return Response.json({ available: false });
      if (path === "/setup-api/provision") {
        if (!refuse) return Response.json({ provisioned: true, restarting: true });
        refuse = false;
        return Response.json(
          { error: { code: "cloud.request_unavailable", params: {} } },
          { status: 409 },
        );
      }
    },
  });
  const mount = () => {
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
  };
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  const current = () =>
    app!.shadowRoot?.querySelector("[data-test^=screen-]")?.getAttribute("data-test");
  const click = async (step: string, name: string) => {
    const control = screen(step)!.shadowRoot!.querySelector(`[data-test=${name}]`)!;
    await userEvent.click(control.shadowRoot!.querySelector("button")!);
  };
  const save = async () => {
    dispatchSetupGoto(screen("venue")!, "review");
    await expect.poll(current).toBe("screen-review");
    dispatchProvisionRequested(screen("review")!);
  };
  const visitCloud = async (outcome: string) => {
    await click("cloud-sign-in", "sign-in");
    const stored = () => sessionStorage.getItem("waitron-setup-cloud-return");
    await expect.poll(stored).not.toBeNull();
    const text = stored()!;
    sessionStorage.setItem("waitron-setup-cloud-result", outcome);
    app!.remove();
    mount();
    return text;
  };
  mount();
  await expect.poll(current).toBe("screen-venue");
  dispatchSetupPatch(screen("venue")!, patch);
  await save();
  return { requests, screen, current, click, save, visitCloud };
}

it.each([
  ["Skip", undefined, null],
  ["a signed-in trip", "signed-in", tab],
  ["a cancelled trip, then Skip", "cancelled", tab],
  ["an expired trip, then Skip", "expired", tab],
])(
  "offers Cloud sign-in again after a refused save and keeps the venue through %s",
  async (_, outcome, savedTab) => {
    const secrets = ["mail-secret", "certificate-secret", "certificate-file"];
    const { requests, screen, current, click, save, visitCloud } = await refusedCloudSave(
      "prepare",
      {
        venue: { ...venue, name: "El Olivo", admin: { ...venue.admin, password: "", pin: "" } },
        email: { server: "smtp.example.test", password: secrets[0] },
        aeatCert: { passphrase: secrets[1], pfxBase64: secrets[2] },
      },
    );
    await expect.poll(current).toBe("screen-admin");
    dispatchSetupPatch(screen("admin")!, { venue: { admin: venue.admin } });
    dispatchSetupGoto(screen("admin")!, "venue");
    await expect.poll(current).toBe("screen-cloud-sign-in");
    if (outcome) {
      const stored = await visitCloud(outcome);
      for (const secret of [venue.admin.password, venue.admin.pin, "smtp.example.test", ...secrets])
        expect(stored).not.toContain(secret);
    }
    if (outcome !== "signed-in") {
      await expect.poll(current).toBe("screen-cloud-sign-in");
      await click("cloud-sign-in", "skip");
    }
    await expect.poll(current).toBe("screen-venue");
    const value = (name: string) =>
      screen("venue")!.shadowRoot!.querySelector<HTMLElement & { value: string }>(
        `[data-test=${name}]`,
      )!.value;
    expect(value("name")).toBe("El Olivo");
    expect(value("addressLine1")).toBe(venue.addressLine1);
    sessionStorage.setItem("waitron-setup-cloud-return", "abandoned trip");
    await save();
    await expect.poll(current).toBe("screen-done");
    expect(sessionStorage.getItem("waitron-setup-cloud-return")).toBeNull();
    const saves = requests.filter(({ path }) => path === "/setup-api/provision");
    expect(saves.map(({ headers }) => headers.get("X-Waitron-Setup-Cloud-Tab"))).toEqual([
      tab,
      savedTab,
    ]);
    const { admin, ...details } = venue;
    expect(saves[1]!.body).toMatchObject({
      venue: { ...details, name: "El Olivo", admin: { email: admin.email } },
    });
  },
);

it.each([
  [
    "a different one with a second line",
    { street: "Calle Fiscal 2", line2: "Piso 3", postalCode: "28014" },
    "Calle Fiscal 2, Piso 3, 28014 Madrid",
  ],
  [
    "the venue's own, typed separately",
    { street: venue.addressLine1, line2: "", postalCode: venue.postalCode },
    "Main Street 1, 28001 Madrid",
  ],
])(
  "keeps the registered address as typed through a Cloud trip: %s",
  async (_, typed, taxpayerDomicile) => {
    const { requests, screen, current, click, visitCloud } = await refusedCloudSave("prepare", {
      registeredAddress: { sameAsVenue: false, ...typed, city: "Madrid", province: "Madrid" },
      venue: { ...venue, taxpayerDomicile, admin: { ...venue.admin, password: "", pin: "" } },
    });
    await expect.poll(current).toBe("screen-admin");
    dispatchSetupPatch(screen("admin")!, { venue: { admin: venue.admin } });
    dispatchSetupGoto(screen("admin")!, "venue");
    await expect.poll(current).toBe("screen-cloud-sign-in");
    await visitCloud("signed-in");
    await expect.poll(current).toBe("screen-venue");
    const field = (name: string) =>
      screen("venue")!.shadowRoot!.querySelector(`[data-test=${name}]`);
    expect(field("registeredSameAsVenue")).toHaveProperty("checked", false);
    expect(field("registeredStreet")).toHaveProperty("value", typed.street);
    expect(field("registeredLine2")).toHaveProperty("value", typed.line2);
    await click("venue", "next");
    await expect.poll(current).toBe("screen-email");
    dispatchSetupGoto(screen("email")!, "review");
    await expect.poll(current).toBe("screen-review");
    dispatchProvisionRequested(screen("review")!);
    await expect.poll(current).toBe("screen-done");
    const saves = requests.filter(({ path }) => path === "/setup-api/provision");
    expect(saves[1]!.body).toMatchObject({ venue: { taxpayerDomicile } });
  },
);

it("opens an empty venue form after a first Cloud trip", async () => {
  const { api } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
        });
      if (path === startRoute) return Response.json({ authorizationUrl: "#cloud" });
      if (path === route) return Response.json({ available: false });
    },
  });
  const mount = () => {
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
  };
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  mount();
  await expect.poll(() => screen("mode")).toBeTruthy();
  dispatchSetupPatch(screen("mode")!, { mode: "prepare" });
  dispatchSetupGoto(screen("mode")!, "admin");
  await expect.poll(() => screen("admin")).toBeTruthy();
  dispatchSetupPatch(screen("admin")!, { venue: { admin: venue.admin } });
  dispatchSetupGoto(screen("admin")!, "venue");
  await expect.poll(() => screen("cloud-sign-in")).toBeTruthy();
  await userEvent.click(
    screen("cloud-sign-in")!.shadowRoot!.querySelector<HTMLElement>("[data-test=sign-in]")!,
  );
  await expect.poll(() => sessionStorage.getItem("waitron-setup-cloud-return")).not.toBeNull();
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  app!.remove();
  mount();
  await expect.poll(() => screen("venue")).toBeTruthy();
  for (const name of ["taxId", "legalName", "name", "addressLine1", "postalCode", "city"])
    expect(screen("venue")!.shadowRoot!.querySelector(`[data-test=${name}]`), name).toHaveProperty(
      "value",
      "",
    );
});

it.each(["automatic", "custom"] as const)(
  "keeps a Demo's %s venue name through a Cloud trip",
  async (demoVenueNameSource) => {
    const { requests, screen, current, click, visitCloud } = await refusedCloudSave("demo", {
      demoVenueNameSource,
      venue: { ...venue, name: "El Olivo", admin: { ...venue.admin, password: "", pin: "" } },
    });
    await expect.poll(current).toBe("screen-cloud-sign-in");
    await visitCloud("signed-in");
    await expect.poll(current).toBe("screen-venue");
    expect((app as unknown as { draft: unknown }).draft).toMatchObject({
      demoVenueNameSource,
      venue: { name: "El Olivo" },
    });
    await click("venue", "next");
    await expect.poll(current).toBe("screen-review");
    dispatchProvisionRequested(screen("review")!);
    await expect.poll(current).toBe("screen-done");
    const body = requests.filter(({ path }) => path === "/setup-api/provision")[1]!.body;
    expect(body).toMatchObject({
      demoVenueNameSource,
      venue: {
        addressLine1: venue.addressLine1,
        name: demoVenueNameSource === "custom" ? "El Olivo" : expect.not.stringMatching("El Olivo"),
      },
    });
  },
);

it.each([undefined, null, "El Olivo", ["El Olivo"]])(
  "ignores unusable venue details %j in a Cloud return",
  async (saved) => {
    sessionStorage.setItem("waitron-setup-cloud-tab", tab);
    sessionStorage.setItem(
      "waitron-setup-cloud-return",
      JSON.stringify({
        mode: "prepare",
        admin: adminDisplay,
        venue: saved,
        registeredAddress: saved,
        demoVenueNameSource: saved,
      }),
    );
    sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
    const { api } = wizardApi({
      intercept: (path) =>
        path === "/setup-api/status"
          ? Response.json({
              provisioned: false,
              environment: "preproduction",
              needs: ["venue"],
              cloudSignInAvailable: true,
            })
          : path === route
            ? Response.json({ available: false })
            : undefined,
    });
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
    await expect
      .poll(() => app!.shadowRoot?.querySelector("[data-test=screen-venue]"))
      .toBeTruthy();
    expect((app as unknown as { draft: unknown }).draft).toEqual({
      mode: "prepare",
      venue: { admin: { ...adminDisplay, password: "", pin: "" } },
    });
  },
);

it.each([undefined, "{", "null", JSON.stringify({ mode: "live" })])(
  "discards an unusable Cloud return %s without signing in on a non-development box",
  async (saved) => {
    sessionStorage.setItem("waitron-setup-cloud-tab", tab);
    if (saved) sessionStorage.setItem("waitron-setup-cloud-return", saved);
    sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
    const { api } = wizardApi({
      intercept: (path) => {
        if (path === "/setup-api/status")
          return Response.json({
            provisioned: false,
            environment: "preproduction",
            needs: ["venue"],
            cloudSignInAvailable: true,
          });
      },
    });
    app = new SetupApp();
    app.api = api;
    document.body.append(app);
    await expect.poll(() => app!.shadowRoot?.querySelector("[data-test=screen-mode]")).toBeTruthy();
    expect(sessionStorage.getItem("waitron-setup-cloud-signed-in")).toBeNull();
    expect(sessionStorage.getItem("waitron-setup-cloud-return")).toBeNull();
    expect(sessionStorage.getItem("waitron-setup-cloud-result")).toBeNull();
  },
);

it("names the box when the connection check, not the first load, reads its name", async () => {
  let checked = false;
  const { api } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/discovery") return Response.json({ caDownloadAvailable: true });
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          ...(checked && { cloudSignInAvailable: true, boxName: "box-cfac" }),
        });
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  await expect.poll(() => screen("connection")).toBeTruthy();
  checked = true;
  screen("connection")!.dispatchEvent(new CustomEvent("connection-continue"));
  await expect.poll(() => screen("mode")).toBeTruthy();
  dispatchSetupPatch(screen("mode")!, { mode: "prepare", venue });
  dispatchSetupGoto(screen("mode")!, "cloud-sign-in");
  await expect
    .poll(
      () =>
        screen("cloud-sign-in")?.shadowRoot?.querySelector("[data-test=box-name] strong")
          ?.textContent,
    )
    .toBe("box-cfac");
});

async function openSignedInVenue({
  mode = "prepare",
  account = (): Response | Promise<Response> =>
    Response.json({ accountEmail: "owner@cloud.example.test" }),
  start = (): Response | Promise<Response> => Response.json({ authorizationUrl: "#cloud" }),
} = {}) {
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode, locale: "en", admin: adminDisplay, venue: { name: "El Olivo" } }),
  );
  sessionStorage.setItem("waitron-setup-cloud-result", "signed-in");
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          demoCloudSignInAvailable: true,
        });
      if (path === route) return Response.json({ available: false });
      if (path === accountRoute) return account();
      if (path === startRoute) return start();
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  await expect.poll(() => screen("venue")).not.toBeNull();
  const part = (name: string) => screen("venue")!.shadowRoot!.querySelector(`[data-test=${name}]`);
  const starts = () => requests.filter(({ path }) => path === startRoute);
  return { screen, part, requests, starts };
}

it.each(["prepare", "demo"])(
  "names the account Cloud gave on the venue page (%s)",
  async (mode) => {
    const { part, requests } = await openSignedInVenue({ mode });
    await expect
      .poll(() => part("cloud-account")?.textContent?.trim())
      .toBe("Signed in to Waitron Cloud as owner@cloud.example.test.");
    expect(app!.shadowRoot!.textContent).not.toContain(adminDisplay.email);
    expect(requests.find(({ path }) => path === accountRoute)?.body).toEqual({ tab });
    await expectNoA11yViolations(app!);
  },
);

it.each([
  ["an older Cloud", () => Response.json({})],
  ["another browser's sign-in", () => new Response(null, { status: 409 })],
])("shows no account line with %s", async (_name, account) => {
  const { part, requests } = await openSignedInVenue({ account });
  await expect.poll(() => requests.some(({ path }) => path === accountRoute)).toBe(true);
  await expect.poll(() => part("other-cloud-account")).not.toBeNull();
  expect(part("cloud-account")).toBeNull();
});

it("goes back to Cloud for another account with the administrator and venue kept", async () => {
  const { part, starts } = await openSignedInVenue();
  await expect.poll(() => part("cloud-account")).not.toBeNull();
  await userEvent.click(part("other-cloud-account")!);
  await expect.poll(() => location.hash).toBe("#cloud");
  expect(starts().map(({ body }) => body)).toEqual([
    {
      tab,
      prepare: true,
      otherAccount: true,
      admin: { ...adminDisplay, password: "", pin: "" },
    },
  ]);
  expect(sessionStorage.getItem("waitron-setup-cloud-signed-in")).toBeNull();
  expect(JSON.parse(sessionStorage.getItem("waitron-setup-cloud-return")!)).toMatchObject({
    admin: adminDisplay,
    venue: { name: "El Olivo" },
  });
  await expect.poll(() => part("other-cloud-account")).toBeNull();
  expect(part("cloud-account")).toBeNull();
});

it("asks before another account drops venue details typed on the page", async () => {
  const { part, starts } = await openSignedInVenue();
  await expect.poll(() => part("cloud-account")).not.toBeNull();
  part("name")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Bar" }, bubbles: true, composed: true }),
  );
  await userEvent.click(part("other-cloud-account")!);
  await expect
    .poll(() => app!.shadowRoot!.querySelector("wt-unsaved-changes"))
    .toHaveProperty("open", true);
  expect(starts()).toEqual([]);
  expect(part("name")).toHaveProperty("value", "Bar");
});

it("ignores a late answer about another account once the person has left the venue page", async () => {
  let answer!: (response: Response) => void;
  const { part, screen, starts } = await openSignedInVenue({
    start: () => new Promise<Response>((resolve) => (answer = resolve)),
  });
  await expect.poll(() => part("cloud-account")).not.toBeNull();
  await userEvent.click(part("other-cloud-account")!);
  await expect.poll(() => starts().length).toBe(1);
  dispatchSetupGoto(screen("venue")!, "admin");
  await expect.poll(() => screen("admin")).not.toBeNull();
  dispatchSetupPatch(screen("admin")!, { venue: { admin: venue.admin } });
  dispatchSetupGoto(screen("admin")!, "venue");
  await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
  dispatchSetupGoto(screen("cloud-sign-in")!, "venue");
  await expect.poll(() => screen("venue")).not.toBeNull();
  answer(Response.json({ authorizationUrl: "#cloud" }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(location.hash).toBe("");
  expect((app as unknown as { draft: unknown }).draft).toHaveProperty(
    "venue.admin.password",
    venue.admin.password,
  );
});

it("keeps asking for another account after a failed press, until the box no longer holds the sign-in", async () => {
  const answers = ["cloud.busy", "cloud.binding_conflict", "cloud.unavailable"];
  const { part, screen, starts } = await openSignedInVenue({
    start: () =>
      Response.json({ error: { code: answers[starts().length - 1], params: {} } }, { status: 409 }),
  });
  await expect.poll(() => part("cloud-account")).not.toBeNull();
  await userEvent.click(part("other-cloud-account")!);
  const step = () => screen("cloud-sign-in")?.shadowRoot;
  await expect
    .poll(() => step()?.querySelector("[role=alert]")?.textContent)
    .toBe(
      "Signing in to Waitron Cloud didn't finish. Press Sign in to Waitron Cloud to try again, or Skip to continue without it.",
    );
  for (const presses of [2, 3]) {
    await userEvent.click(step()!.querySelector("[data-test=sign-in]")!);
    await expect.poll(() => starts().length).toBe(presses);
    await expect.poll(() => step()!.querySelector("[role=alert]")).toBeTruthy();
  }
  expect(starts().map(({ body }) => (body as { otherAccount?: true }).otherAccount)).toEqual([
    true,
    true,
    undefined,
  ]);
});

it.each([
  ["signed in", true],
  ["signed in and then pressed Skip", false],
  ["came back from Cloud without signing in", false],
  ["came back from Cloud with an error", false],
  ["signed in for a development Live venue", false],
])("says on the last page whether the box connected only to who %s", async (arrival, told) => {
  const live = arrival.includes("Live");
  sessionStorage.setItem("waitron-setup-cloud-tab", tab);
  sessionStorage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({ mode: live ? "live" : "prepare", locale: "en", admin: adminDisplay, venue }),
  );
  sessionStorage.setItem(
    "waitron-setup-cloud-result",
    arrival.startsWith("signed in")
      ? "signed-in"
      : arrival.endsWith("error")
        ? "retry"
        : "cancelled",
  );
  const { api, requests } = wizardApi({
    intercept: (path) => {
      if (path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          needs: ["venue"],
          cloudSignInAvailable: true,
          developmentMode: live,
        });
      if (path === "/setup-api/provision")
        return Response.json({ provisioned: true, restarting: true });
      if (path === resultRoute) return Response.json({ connected: "yes" });
    },
  });
  app = new SetupApp();
  app.api = api;
  document.body.append(app);
  const screen = (name: string) => app!.shadowRoot?.querySelector(`[data-test=screen-${name}]`);
  const open = () => app!.shadowRoot?.querySelector("[data-test^=screen-]");
  await expect.poll(open).toBeTruthy();
  if (arrival.includes("Skip")) {
    await expect.poll(() => screen("venue")).not.toBeNull();
    dispatchSetupGoto(screen("venue")!, "cloud-sign-in");
  }
  if (!told && !live) {
    await expect.poll(() => screen("cloud-sign-in")).not.toBeNull();
    dispatchSetupGoto(screen("cloud-sign-in")!, "venue");
  }
  await expect.poll(() => screen("venue")).not.toBeNull();
  dispatchSetupGoto(screen("venue")!, "review");
  await expect.poll(() => screen("review")).not.toBeNull();
  dispatchProvisionRequested(screen("review")!);
  await expect.poll(() => screen("done")).not.toBeNull();
  const save = requests.find(({ path }) => path === "/setup-api/provision")!;
  expect(save.headers.get("X-Waitron-Setup-Cloud-Tab")).toBe(tab);
  expect(save.body).toHaveProperty("venue.admin.email", adminDisplay.email);
  expect((save.body as { prepareCloudSignIn?: true }).prepareCloudSignIn).toBe(told || undefined);
  const line = () =>
    screen("done")!.shadowRoot!.querySelector("setup-done-cloud-line")?.shadowRoot?.textContent;
  if (told) await expect.poll(line).toContain("Connected to Waitron Cloud.");
  else {
    expect(line()).toBeUndefined();
    expect(requests.some(({ path }) => path === resultRoute)).toBe(false);
  }
});
