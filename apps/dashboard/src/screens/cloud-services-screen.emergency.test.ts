import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "../widgets/test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { DashboardApi } from "../api/client.js";
import { dashboardQuery } from "../api/live-queries.js";
import { CloudServicesScreen } from "./cloud-services-screen.js";
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  setLocale(locale);
  cleanupWidgets();
});
const status = {
  state: "complete",
  configured: true,
  isPrimary: true,
  code: "",
  accountUrl: "https://cloud.test/account",
  registration: { installationId: "first" },
  installation: { state: "active", revision: 1, services: [] },
};
const facts = (monthly = 10005, closedReason: string | null = null, stale = false) => ({
  asOf: "2026-11-10T12:00:00.000Z",
  stale,
  emergency: {
    status: "ready",
    open: closedReason === null,
    closedReason,
    address: "https://emergency.example.test/",
  },
  prices: {
    status: "published",
    currency: "EUR",
    taxExclusive: true,
    vatRateBasisPoints: 2100,
    registeredMonthlyCents: 0,
    connectedMonthlyCents: 3000,
    hostedMonthlyCents: monthly,
    hostedDayDivisor: 30,
    revision: 1,
    effectiveFrom: "2026-11-01",
  },
});
async function open(value: unknown, connected = status, canManageEmergency = false) {
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/people")) return Response.json([]);
    return Response.json(
      String(url).endsWith("/emergency")
        ? value
        : String(url).endsWith("/billing")
          ? { billing: { status: "unavailable" }, prices: { status: "unavailable" } }
          : connected,
    );
  });
  return mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    canManageEmergency,
  });
}
const section = (el: CloudServicesScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=cloud-emergency]");

async function openEmergency(el: CloudServicesScreen, value: string) {
  const row = el.shadowRoot!.querySelector("wt-menu-row#emergency-row");
  expect(row?.getAttribute("value")).toBe(value);
  const dialog = section(el)!.closest("wt-modal")!;
  expect(dialog.open).toBe(false);
  row!.shadowRoot!.querySelector("button")!.click();
  await expect.poll(() => dialog.open).toBe(true);
  expect(dialog.heading).toBe(t("cloud.emergency"));
  await dialog.updateComplete;
}

it.each([403, 503])(
  "keeps Cloud facts visible when the separate people read fails with %i",
  async (statusCode) => {
    let displayReads = 0;
    let release!: () => void;
    const wait = new Promise<void>((r) => {
      release = r;
    });
    const api = new DashboardApi("", async (url) => {
      const path = String(url);
      if (path.endsWith("/emergency")) {
        displayReads++;
        if (displayReads > 1)
          return Response.json(
            { error: { code: "cloud.unavailable", params: {} } },
            { status: 503 },
          );
      }
      if (path.endsWith("/people")) {
        await wait;
        return Response.json(
          {
            error: {
              code: statusCode === 403 ? "authorization.not_permitted" : "cloud.unavailable",
              params: {},
            },
          },
          { status: statusCode },
        );
      }
      return Response.json(
        path.endsWith("/emergency")
          ? facts()
          : path.endsWith("/billing")
            ? { billing: { status: "unavailable" }, prices: { status: "unavailable" } }
            : status,
      );
    });
    try {
      const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
        api,
        canManageEmergency: true,
      });
      await expect
        .poll(() => section(el)?.querySelector('a[href="https://emergency.example.test/"]'))
        .toBeInstanceOf(HTMLAnchorElement);
      release();
      await expect
        .poll(() => section(el)?.textContent)
        .toContain(
          t(
            statusCode === 403
              ? "cloud.emergency_permission"
              : "cloud.emergency_people_unavailable",
          ),
        );
      expect(
        section(el)!.querySelector('a[href="https://emergency.example.test/"]'),
      ).not.toBeNull();
      expect(displayReads).toBe(1);
    } finally {
      release();
    }
  },
);

it("the card has no Show code and its rows are Cloud address, Authorised users and the two-factor list", async () => {
  const paths: string[] = [];
  const api = new DashboardApi("", async (url) => {
    const path = String(url);
    paths.push(path);
    if (path.endsWith("/people"))
      return Response.json([
        { personId: "a", displayName: "Alex", hasAuthenticator: true },
        { personId: "b", displayName: "Beatrice", hasAuthenticator: false },
      ]);
    return Response.json(
      path.endsWith("/emergency")
        ? facts()
        : path.endsWith("/billing")
          ? { billing: { status: "unavailable" }, prices: { status: "unavailable" } }
          : status,
    );
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    canManageEmergency: true,
  });
  await expect.poll(() => section(el)?.textContent).toContain("Beatrice");
  const card = section(el)!;
  expect(card.querySelector("#show-emergency-code")).toBeNull();
  expect(card.querySelector("#hide-emergency-code")).toBeNull();
  expect(card.textContent).not.toContain("Show code");
  expect(card.textContent).toContain(t("cloud.emergency_first_step"));
  expect([...card.querySelectorAll("dt")].map((n) => n.textContent!.trim())).toEqual([
    t("cloud.emergency_address"),
    t("cloud.emergency_people"),
    t("cloud.emergency_needs_authenticator"),
  ]);
  expect([...card.querySelectorAll("dd")].map((n) => n.textContent!.trim())).toEqual([
    "emergency.example.test",
    "Alex",
    "Beatrice",
  ]);
  expect(card.querySelector("dd a")!.getAttribute("href")).toBe("https://emergency.example.test/");
  expect(paths.some((path) => path.endsWith("/code"))).toBe(false);
  await expectNoA11yViolations(host);
});
for (const language of ["en", "es"] as const) {
  it(`${language} shows the emergency address, check time and exactly rounded daily price accessibly`, async () => {
    setLocale(language);
    const { el, host } = await open(facts());
    await expect
      .poll(() => section(el)?.querySelector("a")?.getAttribute("href"))
      .toBe("https://emergency.example.test/");
    expect(section(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      fill("cloud.emergency_daily", {
        amount: language === "en" ? "€3.34" : "3,34 €",
        vat: language === "en" ? "21%" : "21 %",
      }),
    );
    expect([...section(el)!.querySelectorAll("time")].map((n) => n.dateTime)).toEqual([
      "2026-11-10T12:00:00.000Z",
    ]);
    expect([...section(el)!.querySelectorAll("dt")].map((n) => n.textContent)).toEqual([
      t("cloud.emergency_address"),
    ]);
    await expectNoA11yViolations(host);
  });
}
it.each([
  [9000, "€3.00"],
  [10000, "€3.33"],
  [14, "€0.00"],
  [15, "€0.01"],
])("projects monthly %i to daily %s", async (monthly, amount) => {
  const { el } = await open(facts(monthly as number));
  await expect
    .poll(() => section(el)?.textContent)
    .toContain(fill("cloud.emergency_daily", { amount: String(amount), vat: "21%" }));
});
it.each(["setting_off", "level_inactive", "no_payment_method", "not_provisioned"] as const)(
  "explains %s and links to the owner's Cloud account",
  async (reason) => {
    const { el } = await open(facts(9000, reason));
    await expect.poll(() => section(el)?.textContent).toContain(t(`cloud.emergency_${reason}`));
    await openEmergency(el, "Not available");
    expect(
      el.shadowRoot!.querySelector('wt-disclosure a[href="https://cloud.test/account"]'),
    ).not.toBeNull();
  },
);
it("a closed card with an address shows the closure and the address row, but no first step", async () => {
  const { el } = await open(facts(9000, "setting_off"));
  await expect.poll(() => section(el)?.textContent).toContain(t("cloud.emergency_setting_off"));
  expect([...section(el)!.querySelectorAll("dt")].map((n) => n.textContent)).toEqual([
    t("cloud.emergency_address"),
  ]);
  expect(section(el)!.querySelector('dd a[href="https://emergency.example.test/"]')).not.toBeNull();
  expect(section(el)!.textContent).not.toContain(t("cloud.emergency_first_step"));
});
it("labels old facts as stale and keeps unpublished prices independent of availability", async () => {
  const value = {
    ...facts(9000, null, true),
    prices: { status: "unavailable", reason: "not_published" },
  };
  const { el } = await open(value);
  await expect.poll(() => section(el)?.textContent).toContain(t("cloud.emergency_stale"));
  expect(section(el)!.textContent).toContain(t("cloud.billing_prices_unpublished"));
  expect(section(el)!.textContent).not.toContain("€0.00");
});
it("shows an explicit unavailable message without inventing an emergency link", async () => {
  const { el } = await open({
    asOf: "2026-11-10T12:00:00.000Z",
    stale: false,
    emergency: { status: "unavailable", reason: "state_not_ready" },
    prices: { status: "unavailable", reason: "not_published" },
  });
  await expect.poll(() => section(el)?.textContent).toContain(t("cloud.emergency_unavailable"));
  await openEmergency(el, "");
  expect(section(el)!.textContent).toContain(
    "Cloud may not provide emergency hosting for this venue yet.",
  );
  expect(section(el)!.querySelector('a[href="https://emergency.example.test/"]')).toBeNull();
});
it("polls the emergency read passively without database subscriptions", async () => {
  const calls: RequestInit[] = [],
    paths: string[] = [];
  const api = new DashboardApi("", async (url, init) => {
    paths.push(String(url));
    calls.push(init!);
    return Response.json(facts());
  });
  const query = dashboardQuery(api, "getCloudEmergency", []);
  expect(query.dependencies).toEqual([]);
  expect(query.refreshMs).toBe(60000);
  expect(query.quietWhileConnected).toBe(false);
  await query.read();
  await query.read();
  expect(paths).toEqual(["/management-api/cloud/emergency", "/management-api/cloud/emergency"]);
  expect(calls[0]!.method).toBe("GET");
  expect(new Headers(calls[1]!.headers).get("x-waitron-live")).toBe("1");
});

it("clears old registration details while the replacement's read is pending", async () => {
  let replaced = false,
    entered = false,
    release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/emergency")) {
      if (replaced) {
        entered = true;
        await gate;
      }
      const value = facts();
      if (replaced) value.emergency.address = "https://replacement.example.test/";
      return Response.json(value);
    }
    if (String(url).endsWith("/billing"))
      return Response.json({
        billing: { status: "unavailable" },
        prices: { status: "unavailable" },
      });
    return Response.json({
      ...status,
      registration: { installationId: replaced ? "second" : "first" },
    });
  });
  try {
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect
      .poll(() => section(el)?.querySelector('a[href="https://emergency.example.test/"]'))
      .toBeInstanceOf(HTMLAnchorElement);
    replaced = true;
    el.shadowRoot!.querySelector<HTMLElement>("#refresh")!.click();
    await expect.poll(() => entered).toBe(true);
    await el.updateComplete;
    expect(section(el)).toBeNull();
    release();
    await expect
      .poll(() => section(el)?.querySelector('a[href="https://replacement.example.test/"]'))
      .toBeInstanceOf(HTMLAnchorElement);
  } finally {
    release();
  }
});

it("links to the existing recovery-pack dialog on Backups", async () => {
  const { el } = await open(facts(), status, true);
  await expect.poll(() => section(el)).not.toBeNull();
  const link = section(el)!.querySelector<HTMLAnchorElement>(
    'a[href="/backup?recovery-pack=make"]',
  );
  expect(link).not.toBeNull();
  expect(link!.textContent).toContain(t("cloud.emergency_print_pack"));
});

it("keeps Print in Emergency start and the account link only in More", async () => {
  const { el } = await open(facts(), status, true);
  await expect.poll(() => section(el)).toBeTruthy();
  await openEmergency(el, "Available");
  expect(section(el)!.querySelector('a[href="/backup?recovery-pack=make"]')).not.toBeNull();
  const links = el.shadowRoot!.querySelectorAll(`a[href="${status.accountUrl}"]`);
  expect(links).toHaveLength(1);
  expect(links[0]!.closest("wt-disclosure")).not.toBeNull();
});

it("names each failed Cloud read separately when the box answers", async () => {
  let emergencyRetries = 0;
  let hold = false;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/status")) return Response.json(status);
    if (hold && String(url).endsWith("/emergency")) emergencyRetries++;
    if (hold && String(url).endsWith("/billing")) await wait;
    return Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 });
  });
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    canManageEmergency: true,
  });
  const errors = () =>
    [...el.shadowRoot!.querySelectorAll("[data-first-read-failed] [role=alert]")].map((node) =>
      node.textContent?.trim(),
    );
  await expect.poll(errors).toHaveLength(3);
  expect(errors()).toEqual(
    expect.arrayContaining([
      "Your plan's details could not be loaded.",
      "The emergency-start details could not be loaded.",
      "Who can start could not be loaded.",
    ]),
  );
  const [plan, emergency] =
    el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
  hold = true;
  plan!.click();
  try {
    await el.updateComplete;
    expect(plan!.loading).toBe(true);
    expect(emergency!.loading).toBe(false);
    emergency!.click();
    await expect.poll(() => emergencyRetries).toBe(1);
  } finally {
    release();
  }
});

const cards = (el: CloudServicesScreen) =>
  ["billing", "emergency"].filter((name) =>
    el.shadowRoot!.querySelector(`[data-test=cloud-${name}]`),
  );
const plan = { billing: { status: "unavailable" }, prices: { status: "unavailable" } };
const down = () =>
  Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 });
/** Each service answers what `answers` holds when it is asked; `read` changes one and asks again. */
async function openWith(
  answers: Record<string, () => Response | Promise<Response>>,
  canManageEmergency = true,
) {
  const reads: string[] = [];
  const api = new DashboardApi("", async (url) => {
    const part = String(url).split("/").pop()!;
    reads.push(part);
    return answers[part]?.() ?? Response.json(part === "people" ? [] : status);
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
    canManageEmergency,
  });
  const read = async (service: string, answer: () => Response | Promise<Response>) => {
    answers[service] = answer;
    const count = () => reads.filter((part) => part === service).length;
    const before = count();
    api.liveData.refresh();
    await expect.poll(count).toBeGreaterThan(before);
    await new Promise((r) => setTimeout(r, 50));
    await el.updateComplete;
  };
  return { el, host, read, reads };
}

it.each(["billing", "emergency"])(
  "draws the %s card only once Cloud offers it, and leaves the other card alone",
  async (service) => {
    const offered = () => Response.json(service === "billing" ? plan : facts());
    let release!: (response: Response) => void;
    const { el, host, read } = await openWith({
      billing: () => Response.json(plan),
      emergency: () => Response.json(facts()),
      [service]: () => new Promise<Response>((resolve) => (release = resolve)),
    });
    const other = ["billing", "emergency"].filter((name) => name !== service);
    await expect.poll(() => cards(el)).toEqual(other);
    // Longer than the shared loading line waits before it shows.
    await new Promise((r) => setTimeout(r, 600));
    expect(cards(el)).toEqual(other);
    release(Response.json(null));
    await read(service, () => Response.json(null));
    expect(cards(el)).toEqual(other);
    await expectNoA11yViolations(host);
    await read(service, down);
    expect(cards(el)).toEqual(other);
    await read(service, offered);
    await expect.poll(() => cards(el)).toEqual(["billing", "emergency"]);
    const dialog = () =>
      el.shadowRoot!.querySelector(`[data-test=cloud-${service}]`)!.closest("wt-modal")!;
    el.shadowRoot!.querySelector("#" + service + "-row")!
      .shadowRoot!.querySelector("button")!
      .click();
    await expect.poll(() => dialog().open).toBe(true);
    await read(service, () => Response.json(null));
    await expect.poll(() => cards(el)).toEqual(other);
    await read(service, offered);
    expect(dialog().open).toBe(false);
  },
);

it("keeps one Open Cloud account link in More while details load, fail and return", async () => {
  let release!: (response: Response) => void;
  const { el, host, read } = await openWith({
    billing: () => Response.json(null),
    emergency: () => new Promise<Response>((resolve) => (release = resolve)),
  });
  const links = () =>
    [...el.shadowRoot!.querySelectorAll(`a[href="${status.accountUrl}"]`)].map(
      (link) => link.closest("wt-disclosure")?.heading,
    );
  await expect.poll(() => release).toBeDefined();
  expect(links()).toEqual(["More"]);
  release(Response.json(null));
  await read("emergency", () => Response.json(null));
  expect(
    el.shadowRoot!.querySelector('wt-menu-row[href="/backup"]')!.getBoundingClientRect().height,
  ).toBeGreaterThan(56);
  await expectNoA11yViolations(host);
  await read("emergency", down);
  expect(links()).toEqual(["More"]);
  await read("billing", () => Response.json(plan));
  await expect.poll(links).toEqual(["More"]);
});

const failures = (el: CloudServicesScreen) =>
  el.shadowRoot!.querySelectorAll("[data-first-read-failed]").length;
const unreachable = () => Promise.reject(new TypeError("offline"));

it("keeps the last address and check time without claiming availability when the open window loses the box", async () => {
  let offline = false;
  const { el, read } = await openWith({
    people: () => (offline ? unreachable() : Response.json([])),
    billing: () => Response.json(plan),
    emergency: () => Response.json(facts()),
  });
  await expect
    .poll(() => section(el)?.querySelector("time")?.dateTime)
    .toBe("2026-11-10T12:00:00.000Z");
  await openEmergency(el, "Available");
  offline = true;
  await read("emergency", unreachable);
  const card = section(el)!;
  expect(card.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
  expect(card.querySelector("dd a")?.getAttribute("href")).toBe("https://emergency.example.test/");
  expect(card.querySelector("time")?.dateTime).toBe("2026-11-10T12:00:00.000Z");
  expect(card.textContent).not.toContain(t("cloud.emergency_open"));
  expect(el.shadowRoot!.querySelector("#emergency-row")?.getAttribute("value")).toBe("");
  await read("emergency", down);
  expect(section(el)!.querySelector("dd a")).toBeNull();
});

it("stops reading who can start while emergency start is not offered, and reads it again once it is", async () => {
  let release!: (response: Response) => void;
  const answers: Record<string, () => Response | Promise<Response>> = {
    billing: () => Response.json(plan),
    emergency: () => new Promise<Response>((resolve) => (release = resolve)),
    people: unreachable,
  };
  const { el, read, reads } = await openWith(answers);
  const people = () => reads.filter((part) => part === "people").length;
  // Both first reads leave together, and the people read's failure shows until Cloud answers.
  await expect.poll(() => failures(el)).toBe(1);
  expect(people()).toBe(1);
  release(Response.json(null));
  await expect.poll(() => failures(el)).toBe(0);
  await read("emergency", () => Response.json(null));
  await read("emergency", down);
  expect([people(), failures(el)]).toEqual([1, 0]);
  answers.people = () =>
    Response.json([{ personId: "a", displayName: "Alex", hasAuthenticator: true }]);
  await read("emergency", () => Response.json(facts()));
  await expect.poll(() => section(el)?.textContent).toContain("Alex");
  expect(people()).toBe(2);
  // One refresh reads the people once; the emergency answer must not add another read.
  await read("emergency", () => Response.json(facts()));
  expect(people()).toBe(3);
  await read("emergency", () => Response.json(null));
  const before = people();
  await read("emergency", () => Response.json(null));
  expect(people()).toBe(before);
});

it("does not read who can start for someone who may not manage it, once emergency start is offered", async () => {
  const { el, read, reads } = await openWith(
    { billing: () => Response.json(plan), emergency: () => Response.json(null) },
    false,
  );
  await expect.poll(() => cards(el)).toEqual(["billing"]);
  await read("emergency", () => Response.json(facts()));
  await expect.poll(() => cards(el)).toEqual(["billing", "emergency"]);
  expect(reads).not.toContain("people");
});
