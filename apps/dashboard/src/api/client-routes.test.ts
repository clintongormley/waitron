import { t } from "../i18n/t.js";
import { DEFAULT_CUSTOMER_MENU_PRINT, SUPPORTED_LOCALES } from "@waitron/shared";
import { createFreshSignInGate } from "./fresh-sign-in.js";
import { cloudOwnerRecoveryRequest } from "../testing/cloud-owner-recovery-request.js";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { WAITRON_CHOICES, type ThemeChoices } from "@waitron/ui-core/theme";
import { DashboardApi, type ProductEditorInput } from "./client.js";
import { type BackupApplyBody } from "./backup-api.js";
import type { FoundVisitDto } from "./orders-api.js";
import { type ThemeLogoPrint } from "./email-theme-api.js";

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as Response;
}

function emptyResponse(): Response {
  return { ok: true, status: 204, json: async () => undefined, text: async () => "" } as Response;
}

function refusal(code: string, status: number): Response {
  return jsonResponse({ error: { code } }, false, status);
}

const BACKUP_BODY: BackupApplyBody = {
  destinations: [{ kind: "local-fs", dir: "/mnt/usb" }],
  schedule: { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
  retention: { count: 7, days: 30 },
};

type Call = [url: string, method: string, body: unknown];

function callsOf(fetchImpl: ReturnType<typeof vi.fn>): Call[] {
  return (fetchImpl.mock.calls as [string, RequestInit][]).map(([url, init]) => [
    url,
    init.method as string,
    init.body === undefined ? undefined : JSON.parse(init.body as string),
  ]);
}

describe("DashboardApi routes", () => {
  it("reads saved reports passively and deletes the selected report on the box", async () => {
    const reportId = "11111111-1111-4111-8111-111111111111";
    const reports = [{ reportId, deviceName: "Bar", description: "", time: 42 }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(reports))
      .mockResolvedValueOnce(jsonResponse({ text: "original preview" }))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.getSavedReports()).resolves.toEqual(reports);
    await expect(api.getSavedReport(reportId)).resolves.toEqual({ text: "original preview" });
    await api.deleteSavedReport(reportId);
    const base = "/management-api/problem-reports/saved";
    expect(callsOf(fetchImpl)).toEqual([
      [base, "GET", undefined],
      [`${base}/${reportId}`, "GET", undefined],
      [`${base}/${reportId}/delete`, "POST", undefined],
    ]);
    expect(
      fetchImpl.mock.calls.map(([, init]) =>
        new Headers((init as RequestInit).headers).get("x-waitron-live"),
      ),
    ).toEqual(["1", "1", null]);
  });

  it("reads diagnostic drafts passively and applies the selected decision", async () => {
    const printerReport = "11111111-1111-4111-8111-111111111111";
    const menuReport = "22222222-2222-4222-8222-222222222222";
    const drafts = [
      { reportId: printerReport, description: "Printer stopped", time: 42 },
      { reportId: menuReport, description: "Menu missing", time: 43 },
    ];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(drafts))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.getProblemDescriptions()).resolves.toEqual(drafts);
    await api.decideProblemDescription(printerReport, "discard");
    await api.decideProblemDescription(menuReport, "send");
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/problem-reports/descriptions", "GET", undefined],
      [`/management-api/problem-reports/descriptions/${printerReport}/discard`, "POST", undefined],
      [`/management-api/problem-reports/descriptions/${menuReport}/send`, "POST", undefined],
    ]);
    const [read, discard, send] = fetchImpl.mock.calls.map(([, init]) => init as RequestInit);
    expect(new Headers(read!.headers).get("x-waitron-live")).toBe("1");
    expect(new Headers(discard!.headers).has("x-waitron-live")).toBe(false);
    expect(new Headers(send!.headers).has("x-waitron-live")).toBe(false);
  });

  it("scans and submits Wi-Fi changes without changing the network or password bytes", async () => {
    const networks = [{ ssidHex: "2042617220", signal: 72, security: "sae" }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ networks }))
      .mockResolvedValueOnce(jsonResponse({}));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.scanBoxNetwork()).toEqual({ networks });
    const join = {
      ssidHex: "2042617220",
      keyMgmt: "sae" as const,
      psk: " pass word ",
      hidden: false,
    };
    expect(await api.joinBoxNetwork(join)).toEqual({});
    expect(callsOf(fetchImpl)).toEqual([
      ["/api/box/network/scan", "POST", {}],
      ["/api/box/network/join", "POST", join],
    ]);
  });

  it("forgets exactly the reported saved Wi-Fi network", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({}));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.forgetBoxNetwork({ ssidHex: "2042617220" })).toEqual({});
    expect(callsOf(fetchImpl)).toEqual([
      ["/api/box/network/forget", "POST", { ssidHex: "2042617220" }],
    ]);
  });

  it("reads the box network without a request body", async () => {
    const answer = {
      wired: { connected: true, address: "192.0.2.8" },
      wifi: { connectedSsidHex: null, savedSsidHex: null },
      change: null,
      bootCopy: { state: "absent", reason: "cable-only", failure: null },
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getBoxNetwork()).toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([["/api/box/network", "GET", undefined]]);
  });

  it("counts the menus the products are on, sending the IDs in the request body", async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(Response.json({ menus: 3 })));
    const onSuccess = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, onSuccess);
    expect(await api.countProductMenus(["a&b", "c d"])).toBe(3);
    expect(await api.countProductMenus(["a"], "delete")).toBe(3);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/products/menus", "POST", { productIds: ["a&b", "c d"] }],
      ["/management-api/products/menus", "POST", { productIds: ["a"], checkDelete: true }],
    ]);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("ends an unanswered product menu count after 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      const api = new DashboardApi("", () => new Promise(() => {}));
      const refused = vi.fn();
      void api.countProductMenus(["product"]).catch(refused);

      await vi.advanceTimersByTimeAsync(29_999);
      expect(refused).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(refused).toHaveBeenCalledExactlyOnceWith({ code: "connection.timed_out" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads venue departments for the receipt preview without changing their active state", async () => {
    const departments = [
      { id: "deli", name: "Deli", active: true },
      { id: "closed", name: "Closed", active: false },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ departments, zones: [] }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getVenueDepartments()).toEqual(departments);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/venue-service/departments-and-zones", "GET", undefined],
    ]);
  });

  it("offers no route that names tills", () => {
    const methods: string[] = [];
    let prototype: object = DashboardApi.prototype;
    while (prototype !== Object.prototype) {
      methods.push(...Object.getOwnPropertyNames(prototype));
      prototype = Object.getPrototypeOf(prototype) as object;
    }
    expect(methods.filter((name) => /tills/i.test(name))).toEqual([]);
  });

  it("passes Orders filters and the chosen printer to the management routes", async () => {
    const page = { rows: [], next: null, from: null, to: null };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(page));
    const api = new DashboardApi("", fetchImpl);

    await api.listOrdersPage({
      status: "unpaid",
      from: "2026-09-01",
      to: "2026-09-02",
      anyDate: false,
      credited: true,
      closedByBox: true,
      staff: "person-1",
      table: "Table 5",
      q: "A/12",
      page: 2,
      sortKey: "invoice",
      sortDirection: "ascending",
    });
    await api.reprintOrder("bill-1", "printer-2");

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/orders?status=unpaid&from=2026-09-01&to=2026-09-02&credited=true&closedByBox=true&staff=person-1&table=Table+5&q=A%2F12&counterLabel=" +
          encodeURIComponent(t("orders.counter")) +
          "&page=2&sortKey=invoice&sortDirection=ascending",
        "GET",
        undefined,
      ],
      ["/management-api/orders/bill-1/reprint", "POST", { printerId: "printer-2" }],
    ]);
  });

  it("sends what is typed for a customer in the request, never in its address", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ state: "preparing" }));
    await new DashboardApi("", fetchImpl).findCustomers("bo li", 1);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/customers/find", "POST", { text: "bo li", pages: 1 }],
    ]);
  });

  it("requests orders across all dates without sending the previous date range", async () => {
    const page = { rows: [], total: 0, page: 0, pageSize: 50, from: null, to: null };
    const fetchImpl = vi.fn().mockResolvedValue(Response.json(page));
    const api = new DashboardApi("", fetchImpl);

    await expect(
      api.listOrdersPage({
        status: "all",
        anyDate: true,
        from: "2026-09-01",
        to: "2026-09-02",
        credited: false,
        page: 0,
        sortKey: "opened",
        sortDirection: "descending",
      }),
    ).resolves.toEqual(page);
    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/orders?anyDate=true&page=0&sortKey=opened&sortDirection=descending",
        "GET",
        undefined,
      ],
    ]);
  });

  it("sends the session-scoped account and second-factor requests and returns their answers", async () => {
    const enrolment = {
      enrollmentId: "enr-1",
      secret: "JBSWY3DPEHPK3PXP",
      uri: "otpauth://totp/Waitron:alex",
      expiresAt: "2026-09-23T12:10:00Z",
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse({ email: "new@example.com" }))
      .mockResolvedValueOnce(jsonResponse(enrolment))
      .mockResolvedValueOnce(jsonResponse({ codes: ["aaaa-bbbb"] }))
      .mockResolvedValueOnce(jsonResponse({ codes: ["cccc-dddd"] }))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse({ personId: "p1", authenticated: true }));
    const api = new DashboardApi("", fetchImpl);
    const credentials = { totp: "123456" };

    await expect(api.passkeyOfferSeen()).resolves.toBeUndefined();
    await expect(api.confirmProfileEmail("842913")).resolves.toEqual({
      email: "new@example.com",
    });
    await expect(api.beginTotp(credentials)).resolves.toEqual(enrolment);
    await expect(api.finishTotp("enr-1", "654321")).resolves.toEqual({ codes: ["aaaa-bbbb"] });
    await expect(api.regenerateRecoveryCodes(credentials)).resolves.toEqual({
      codes: ["cccc-dddd"],
    });
    await expect(api.disableTotp(credentials)).resolves.toBeUndefined();
    await expect(api.unlinkGoogle({})).resolves.toBeUndefined();
    await expect(
      api.completeInvitationByCode({
        email: "invitee@example.test",
        code: "012345",
        password: "a new password",
        pin: "4321",
      }),
    ).resolves.toEqual({ personId: "p1", authenticated: true });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/session/me/passkey-offer", "POST", undefined],
      ["/management-api/session/me/profile/email/confirm", "POST", { code: "842913" }],
      ["/management-api/session/me/totp/begin", "POST", credentials],
      ["/management-api/session/me/totp/finish", "POST", { enrollmentId: "enr-1", code: "654321" }],
      ["/management-api/session/me/recovery-codes", "POST", credentials],
      ["/management-api/session/me/totp", "DELETE", credentials],
      ["/management-api/session/me/google", "DELETE", {}],
      [
        "/management-api/account-actions/complete",
        "POST",
        {
          email: "invitee@example.test",
          code: "012345",
          purpose: "invitation",
          password: "a new password",
          pin: "4321",
        },
      ],
    ]);
  });

  it("drives a staff member's invitation and active state by id", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ invitationSent: true }))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse({ invitationSent: false }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.resendInvitation("p-7")).resolves.toEqual({ invitationSent: true });
    await expect(api.deactivatePerson("p-7")).resolves.toBeUndefined();
    await expect(api.reactivatePerson("p-7")).resolves.toEqual({ invitationSent: false });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/staff/p-7/invitation", "POST", undefined],
      ["/management-api/staff/p-7/deactivate", "POST", undefined],
      ["/management-api/staff/p-7/reactivate", "POST", undefined],
    ]);
  });

  it("sends both the selected and previous access roles when saving a staff member", async () => {
    const person = "a0000000-0000-4000-8000-000000000001";
    const supervisor = "a0000000-0000-4000-8000-000000000002";
    const staff = "a0000000-0000-4000-8000-000000000003";
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.savePerson(person, {
      accessRoles: { roleIds: [supervisor], expectedRoleIds: [staff] },
      staffRoles: { staffRoleIds: ["chef"], expectedStaffRoleIds: ["waiter"] },
    });
    expect(callsOf(fetchImpl)).toEqual([
      [
        `/management-api/staff/${person}`,
        "PUT",
        {
          accessRoles: { roleIds: [supervisor], expectedRoleIds: [staff] },
          staffRoles: { staffRoleIds: ["chef"], expectedStaffRoleIds: ["waiter"] },
        },
      ],
    ]);
  });

  it("reads public language choices and sets them through Venue settings", async () => {
    const config = { defaultLanguage: "es", languages: ["es", "en"] };
    const answer = {
      content: config,
      contentSaved: true,
      receiptLanguage: {
        language: "ca-ES",
        choices: ["es-ES", "ca-ES"],
        fixed: null,
        copies: ["es-ES"],
      },
      contentRules: { required: ["es"], official: ["es"] },
      requiredNote: null,
      kitchenLanguage: "es",
      kitchenLanguages: ["en", "es"],
    };
    const change = {
      content: { expected: { defaultLanguage: "es", languages: ["es"] }, value: config },
      receiptLanguage: { expected: "es-ES", value: "ca-ES" },
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(config))
      .mockResolvedValueOnce(jsonResponse(answer))
      .mockResolvedValueOnce(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getContentLanguages()).resolves.toEqual(config);
    await expect(api.getVenueLanguages()).resolves.toEqual(answer);
    await expect(api.putVenueLanguages(change)).resolves.toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([
      ["/api/content-languages", "GET", undefined],
      ["/management-api/venue-languages", "GET", undefined],
      ["/management-api/venue-languages", "PUT", change],
    ]);
  });

  it("reads the venue's content-language rules from the management route", async () => {
    const rules = {
      required: ["ca", "es"],
      official: ["es", "ca", "gl", "eu"],
      foreignLanguageNotice: { minimumForeign: 1, text: { en: "One foreign language." } },
    };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(rules));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getContentLanguageRules()).resolves.toEqual(rules);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/content-language-rules", "GET", undefined],
    ]);
  });

  it("starts Translate all, reads suggestion pages and discards one suggestion by id", async () => {
    const run = {
      state: "sending",
      total: 3,
      progress: 0,
      done: 0,
      failed: 0,
      code: null,
      fits: null,
      waiting: 0,
      finishedAt: null,
      opened: false,
    };
    const read = {
      config: { defaultLanguage: "es", languages: ["es", "ca-ES-valencia"] },
      required: [],
      configuration: "configuration &1",
      waitingFixes: 0,
      run: null,
      suggestions: [],
      next: null,
      service: "on",
      cloudOrigin: "https://cloud.example.test",
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ run }))
      .mockResolvedValueOnce(jsonResponse(read))
      .mockResolvedValueOnce(jsonResponse(read))
      .mockResolvedValueOnce(jsonResponse({ deleted: "a/b c" }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.startContentSuggestions()).resolves.toEqual({ run });
    await expect(api.getContentSuggestions()).resolves.toEqual(read);
    await expect(
      api.getContentSuggestions({
        after: "s 1&x",
        configuration: "configuration &1",
        fixesOnly: true,
      }),
    ).resolves.toEqual(read);
    await expect(api.discardContentSuggestion("a/b c")).resolves.toEqual({ deleted: "a/b c" });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/content-suggestions/jobs", "POST", {}],
      ["/management-api/content-suggestions", "GET", undefined],
      [
        "/management-api/content-suggestions?after=s+1%26x&configuration=configuration+%261&fixesOnly=1",
        "GET",
        undefined,
      ],
      ["/management-api/content-suggestions/a%2Fb%20c", "DELETE", undefined],
    ]);
  });

  it("reads the missing-translations report from the management route", async () => {
    const report = [
      { language: "es", gaps: [] },
      {
        language: "ca",
        gaps: [{ kind: "product", id: "prod-1", name: "STAFF Bread", reason: "partial" }],
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(report));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getContentTranslationGaps()).resolves.toEqual(report);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/content-translation-gaps", "GET", undefined],
    ]);
  });

  it("reads the count of dishes carrying extras without sending a body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ dishCount: 2 }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getUnitAttachedExtrasCount("u1")).toEqual({ dishCount: 2 });
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/units/u1/attached-extras-count", "GET", undefined],
    ]);
  });

  it("lists a unit's products and reassigns them, sending a null target for Each", async () => {
    const using = [{ id: "prod-1", name: "Olives" }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(using))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse(using));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listUnitProducts("u-kg")).resolves.toEqual(using);
    await expect(api.reassignProductsUnit("u-kg", ["prod-1"], null)).resolves.toEqual([]);
    await expect(api.reassignProductsUnit("u-kg", ["prod-2"], "u-g")).resolves.toEqual(using);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/units/u-kg/products", "GET", undefined],
      [
        "/management-api/units/u-kg/products/reassign",
        "POST",
        { productIds: ["prod-1"], unitId: null },
      ],
      [
        "/management-api/units/u-kg/products/reassign",
        "POST",
        { productIds: ["prod-2"], unitId: "u-g" },
      ],
    ]);
  });

  it("reads, creates and replaces a product through its editor routes", async () => {
    const input = { name: "Spicy potatoes" } as unknown as ProductEditorInput;
    const stored = { id: "prod-9", name: "Spicy potatoes" };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(stored));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getProductEditor("prod-9")).resolves.toEqual(stored);
    await expect(api.createProductEditor(input)).resolves.toEqual(stored);
    await expect(api.updateProductEditor("prod-9", input)).resolves.toEqual(stored);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/products/prod-9/editor", "GET", undefined],
      ["/management-api/products/editor", "POST", input],
      ["/management-api/products/prod-9/editor", "PUT", input],
    ]);
  });

  it("reads a product's extra-list and menu usage", async () => {
    const usage = [
      {
        productId: "prod-9",
        productName: "Ham",
        lists: [{ id: "list-1", name: "Toppings", menus: [{ id: "menu-1", name: "Lunch" }] }],
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(usage));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getProductExtraUsage("prod-9")).resolves.toEqual(usage);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/products/prod-9/extra-usage", "GET", undefined],
    ]);
  });

  it("sends the selected scheduled versions to the product's declaration correction route", async () => {
    const answer = { menus: [{ menuId: "m-lunch", name: "Lunch" }] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.correctLiveDeclarations("prod-9", ["version-2"])).resolves.toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/products/prod-9/live-declarations", "POST", { queued: ["version-2"] }],
    ]);
  });

  it("ends a declaration correction whose reply never arrives", async () => {
    vi.useFakeTimers();
    try {
      const api = new DashboardApi("", () => new Promise(() => {}));
      const correction = api.correctLiveDeclarations("prod-9", []);
      const refused = expect(correction).rejects.toEqual({ code: "connection.timed_out" });
      await vi.advanceTimersByTimeAsync(30_000);
      await refused;
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads and saves the department's operation description with its receipt policy", async () => {
    const settings = {
      receipt: { operationDescription: "Restaurant service" },
      policy: { printTradingName: true },
      receiptLanguage: "es-ES",
      operationDescriptionRequired: true,
      languages: ["es-ES"],
      warningLanguages: [],
      venueAddress: [],
    };
    const input = { receipt: { operationDescription: "Takeaway" }, policy: settings.policy };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(settings))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.getDepartmentReceipt("bar")).resolves.toEqual(settings);
    await expect(api.putDepartmentReceipt("bar", input)).resolves.toBeUndefined();
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/venue-service/departments/bar/receipt", "GET", undefined],
      ["/management-api/venue-service/departments/bar/receipt", "PUT", input],
    ]);
  });

  it("asks for a preview of the receipt text and returns the drawn receipt", async () => {
    const answer = {
      preview: {
        widthDots: 512,
        columns: 42,
        text: "Bar Pepe\n",
        blocks: [{ kind: "text", text: "Bar Pepe\n" }],
        qrData: [],
        omittedGraphics: false,
        truncated: false,
        unsupported: false,
      },
      marks: { headerSubtitle: { start: 1, end: 2 }, footerMessage: null },
    };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);

    const draft = {
      departmentId: "dept",
      receipt: { headerSubtitle: { "es-ES": "Calle Mayor 1" } },
      policy: { printTradingName: true },
    };
    await expect(api.previewReceiptDraft(draft)).resolves.toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([["/management-api/receipt-preview", "POST", draft]]);
  });

  it("reads the receipt preview's paper widths without a body, passively from the background client", async () => {
    const answer = { paperWidths: ["58mm", "80mm"] };
    const fetchImpl = vi.fn(async () => jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.getReceiptPaperWidths()).resolves.toEqual(answer);
    await api.background.getReceiptPaperWidths();
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/receipt-preview/paper-widths", "GET", undefined],
      ["/management-api/receipt-preview/paper-widths", "GET", undefined],
    ]);
    const headers = (fetchImpl.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
      new Headers(init.headers).get("x-waitron-live"),
    );
    expect(headers).toEqual([null, "1"]);
  });

  it("asks for a preview at a chosen paper width", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ preview: {}, marks: { headerSubtitle: null, footerMessage: null } }),
    );
    const api = new DashboardApi("", fetchImpl);
    const draft = {
      departmentId: "dept",
      receipt: { footerMessage: { "es-ES": "Gracias" } },
      policy: { printTradingName: true },
      paperWidth: "58mm" as const,
    };
    await api.previewReceiptDraft(draft);
    expect(callsOf(fetchImpl)).toEqual([["/management-api/receipt-preview", "POST", draft]]);
  });

  it("asks for a preview in another receipt language, with no paper width unless one is given", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ preview: {}, marks: { headerSubtitle: null, footerMessage: null } }),
    );
    const api = new DashboardApi("", fetchImpl);
    const first = {
      departmentId: "dept",
      receipt: {},
      policy: { printTradingName: true },
      language: "gl-ES",
    };
    const second = {
      departmentId: "dept",
      receipt: {},
      policy: { printTradingName: true },
      paperWidth: "58mm" as const,
      language: "eu-ES",
    };
    await api.previewReceiptDraft(first);
    await api.previewReceiptDraft(second);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/receipt-preview", "POST", first],
      ["/management-api/receipt-preview", "POST", second],
    ]);
  });

  it("asks for the selected department's receipt preview without saving that choice", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ preview: {} }));
    const api = new DashboardApi("", fetchImpl);
    const draft = {
      departmentId: "aa000000-0000-4000-8000-000000000001",
      receipt: {},
      policy: { printTradingName: true },
    };
    await api.previewReceiptDraft(draft);
    expect(callsOf(fetchImpl)).toEqual([["/management-api/receipt-preview", "POST", draft]]);
  });

  it("reads and saves the venue defaults through one route, sending only the changed fields", async () => {
    const answer = {
      defaultTakeawayVatRate: "4.00",
      takeawayVat: true,
      vatRates: ["0.00", "4.00", "10.00", "21.00"],
    };
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getVenueDefaults()).resolves.toEqual(answer);
    await expect(api.putVenueDefaults({ defaultTakeawayVatRate: "4.00" })).resolves.toEqual(answer);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/venue-defaults", "GET", undefined],
      ["/management-api/venue-defaults", "PUT", { defaultTakeawayVatRate: "4.00" }],
    ]);
  });

  it("reads and saves the venue's privacy contact, sending only the changed fields", async () => {
    const answer = { privacyNoticeUrl: null, privacyEmail: "privacy@example.com" };
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getVenuePrivacy()).resolves.toEqual(answer);
    await expect(api.putVenuePrivacy({ privacyEmail: "privacy@example.com" })).resolves.toEqual(
      answer,
    );

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/venue-privacy", "GET", undefined],
      ["/management-api/venue-privacy", "PUT", { privacyEmail: "privacy@example.com" }],
    ]);
  });

  it("reads the themes and saves one theme's choices", async () => {
    const LEMON: ThemeChoices = { ...WAITRON_CHOICES, brandColor: "#f2d300" };
    const view = {
      id: "t1",
      name: "Lemon Bar",
      updatedAt: "2026-10-21T10:00:00.000Z",
      choices: LEMON,
      light: { "--wt-color-primary": "#f2d300" },
      dark: { "--wt-color-primary": "#f2d300" },
      warnings: [],
    };
    const list = { themes: [view], inUse: "t1" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(list))
      .mockResolvedValueOnce(jsonResponse(view));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listThemes()).resolves.toEqual(list);
    await expect(api.saveTheme("t1", LEMON)).resolves.toEqual(view);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/themes", "GET", undefined],
      ["/management-api/themes/t1", "PUT", { theme: LEMON }],
    ]);
  });

  it("creates, renames, deletes and switches themes", async () => {
    const LEMON: ThemeChoices = { ...WAITRON_CHOICES, brandColor: "#f2d300" };
    const created = {
      id: "t1",
      name: "Christmas",
      updatedAt: "2026-10-21T10:00:00.000Z",
      choices: LEMON,
      light: { "--wt-color-primary": "#f2d300" },
      dark: { "--wt-color-primary": "#f2d300" },
      warnings: [],
    };
    const renamed = { ...created, name: "Winter" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(created))
      .mockResolvedValueOnce(jsonResponse(renamed))
      .mockResolvedValueOnce(jsonResponse({ inUse: "t2" }))
      .mockResolvedValueOnce(jsonResponse({ inUse: null }));
    const api = new DashboardApi("", fetchImpl);

    await expect(
      api.createTheme({ name: "Christmas", theme: LEMON, inUse: false }),
    ).resolves.toEqual(created);
    await expect(api.renameTheme("t1", "Winter")).resolves.toEqual(renamed);
    await expect(api.deleteTheme("t1")).resolves.toEqual({ inUse: "t2" });
    await expect(api.useTheme(null)).resolves.toEqual({ inUse: null });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/themes", "POST", { name: "Christmas", theme: LEMON, inUse: false }],
      ["/management-api/themes/t1", "PATCH", { name: "Winter" }],
      ["/management-api/themes/t1", "DELETE", undefined],
      ["/management-api/theme-in-use", "PUT", { customThemeId: null }],
    ]);
  });

  it("asks how a theme logo prints, passively", async () => {
    const answer: ThemeLogoPrint = {
      address: "/media/renditions/v1/a.webp/display/5000-5000-100.webp",
      papers: {
        "80mm": {
          paperDots: 576,
          picture: { widthDots: 16, heightDots: 1, data: "8A8=" },
          blackDots: 8,
        },
        "58mm": {
          paperDots: 360,
          picture: { widthDots: 8, heightDots: 1, data: "8A==" },
          blackDots: 4,
        },
      },
    };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getThemeLogoPrint("a b.png")).resolves.toEqual(answer);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/theme-logo-print?image=a+b.png", "GET", undefined],
    ]);
    expect(
      fetchImpl.mock.calls.map(([, init]) => new Headers(init.headers).get("x-waitron-live")),
    ).toEqual(["1"]);
  });

  it("keeps background POST previews active unless the preview explicitly requests passive activity", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ preview: {}, marks: { headerSubtitle: null, footerMessage: null } }),
    );
    const api = new DashboardApi("", fetchImpl);
    const draft = {
      departmentId: "dept",
      receipt: { footerMessage: { "es-ES": "Gracias" } },
      policy: { printTradingName: true },
    };
    await api.previewReceiptDraft(draft);
    await api.background.previewReceiptDraft(draft);
    await api.background.previewReceiptDraft(draft, { passive: true });
    const headers = (fetchImpl.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
      new Headers(init.headers).get("x-waitron-live"),
    );
    expect(headers).toEqual([null, null, null]);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/receipt-preview", "POST", draft],
      ["/management-api/receipt-preview", "POST", draft],
      ["/management-api/receipt-preview", "POST", { ...draft, passive: true }],
    ]);
  });

  it("unwraps the device-profile list envelope, and addresses one profile by id", async () => {
    const profile = { id: "dp-1", name: "Bar till" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ deviceProfiles: [profile] }))
      .mockResolvedValueOnce(jsonResponse(profile))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listDeviceProfiles()).resolves.toEqual([profile]);
    await expect(api.getDeviceProfile("dp-1")).resolves.toEqual(profile);
    await expect(api.deleteDeviceProfile("dp-1")).resolves.toBeUndefined();

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/device-profiles", "GET", undefined],
      ["/management-api/device-profiles/dp-1", "GET", undefined],
      ["/management-api/device-profiles/dp-1", "DELETE", undefined],
    ]);
  });

  it("re-allows a revoked print agent by id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);

    await expect(api.allowAgent("ag-3")).resolves.toBeUndefined();

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/print-agents/ag-3/allow", "POST", undefined],
    ]);
  });

  it("drives the backup screen's status and apply routes, and sends rotate the typed master key", async () => {
    const status = { enabled: true, destinations: [] };
    const body = BACKUP_BODY;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(status))
      .mockResolvedValueOnce(jsonResponse(status))
      .mockResolvedValueOnce(jsonResponse(status));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getBackupStatus()).resolves.toEqual(status);
    await expect(api.applyBackup(body)).resolves.toEqual(status);
    await expect(api.rotateBackupKey({ masterKey: " abcd-efgh " })).resolves.toEqual(status);

    expect(callsOf(fetchImpl)).toEqual([
      ["/api/backup/status", "GET", undefined],
      [
        "/api/backup/apply",
        "POST",
        {
          destinations: [{ kind: "local-fs", dir: "/mnt/usb" }],
          schedule: body.schedule,
          retention: body.retention,
        },
      ],
      ["/api/backup/rotate", "POST", { masterKey: " abcd-efgh " }],
    ]);
  });

  it("sends each archive destination choice to apply as it was given", async () => {
    const choices: BackupApplyBody["destinations"][number][] = [
      { kind: "local-fs", dir: "/mnt/usb" },
      { kind: "stream-bucket" },
      {
        kind: "custom-s3",
        endpoint: "https://s3.example.test",
        region: "eu-west-1",
        bucket: "archive-bucket",
        prefix: "venue",
        accessKeyId: "AKIACUSTOM",
        secretAccessKey: "",
      },
    ];
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse({ enabled: true }));
    const api = new DashboardApi("", fetchImpl);
    for (const destination of choices)
      await api.applyBackup({ ...BACKUP_BODY, destinations: [destination] });
    expect(callsOf(fetchImpl)).toEqual(
      choices.map((destination) => [
        "/api/backup/apply",
        "POST",
        { ...BACKUP_BODY, destinations: [destination] },
      ]),
    );
  });

  it("starts an immediate backup with an explicit bodyless POST", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}", { status: 202 }));
    const api = new DashboardApi("", fetchImpl);
    await api.runBackupNow();
    expect(callsOf(fetchImpl)).toEqual([["/api/backup/run-now", "POST", undefined]]);
    expect(new Headers(fetchImpl.mock.calls[0][1].headers).get("x-waitron-live")).toBeNull();
  });

  it("asks for, cancels and deletes the backup to download, and names its file's address", async () => {
    const view = { status: "making", id: "f/1", askedByYou: true };
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse(view));
    const api = new DashboardApi("https://box.test", fetchImpl);
    expect(await api.getBackupDownload()).toEqual(view);
    expect(await api.startBackupDownload()).toEqual(view);
    expect(await api.cancelBackupDownload("f/1")).toEqual(view);
    expect(await api.deleteBackupDownload("f/1")).toEqual(view);
    const base = "https://box.test/api/backup/download";
    expect(callsOf(fetchImpl)).toEqual([
      [base, "GET", undefined],
      [base, "POST", undefined],
      [`${base}/f%2F1/cancel`, "POST", undefined],
      [`${base}/f%2F1`, "DELETE", undefined],
    ]);
    expect(api.backupDownloadFileUrl("f/1")).toBe(`${base}/f%2F1/file`);
  });

  it("switches scheduled backups off through the disable route and returns its answer", async () => {
    const answer = {
      enabled: false,
      storedDisabled: true,
      reloadErrorCode: "backup.reload_failed",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.disableBackup()).resolves.toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([["/api/backup/disable", "POST", undefined]]);
  });

  it("names Cloud explicitly when removing personal storage to switch location", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({}));
    await new DashboardApi("", fetchImpl).turnOffStream("cloud");
    expect(callsOf(fetchImpl)).toEqual([
      ["/api/backup/stream?destination=cloud", "DELETE", undefined],
    ]);
  });

  it("drives the bucket copy's settings, test and switch-off routes", async () => {
    const view = { isPrimary: true, configured: false, bucket: null, status: { state: "off" } };
    const bucket = {
      endpoint: "",
      region: "eu-west-1",
      bucket: "venue-copy",
      prefix: "",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "not-a-real-secret",
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(view))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse(view))
      .mockResolvedValueOnce(jsonResponse(view));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getStreamSettings()).resolves.toEqual(view);
    await expect(api.testStreamBucket(bucket)).resolves.toEqual({ ok: true });
    await expect(api.saveStreamSettings(bucket)).resolves.toEqual(view);
    await expect(api.turnOffStream()).resolves.toEqual(view);

    expect(callsOf(fetchImpl)).toEqual([
      ["/api/backup/stream", "GET", undefined],
      ["/api/backup/stream/test", "POST", bucket],
      ["/api/backup/stream", "PUT", bucket],
      ["/api/backup/stream", "DELETE", undefined],
    ]);
  });

  it("starts the bucket copy again", async () => {
    const view = { isPrimary: true, configured: true, bucket: null, status: { state: "opening" } };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(view));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.restartStream()).resolves.toEqual(view);
    expect(callsOf(fetchImpl)).toEqual([["/api/backup/stream/restart", "POST", undefined]]);
  });

  it("reads tip lists and saves a dated choice for one department", async () => {
    const choice = { method: "own" as const, from: "2026-12-26", personIds: ["p"] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(Response.json({ choice, first: true }));
    const api = new DashboardApi("", fetchImpl);
    const edit = {
      departmentId: "d",
      original: null,
      ...choice,
    };
    await expect(api.tipSharing()).resolves.toBeNull();
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("x-waitron-live")).toBe("1");
    await expect(api.saveTipSharing(edit)).resolves.toEqual({ choice, first: true });
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/tip-sharing", "GET", undefined],
      ["/management-api/payments/tip-sharing", "PUT", edit],
    ]);
  });

  it("saves tips and practice settings with the revision the manager edited", async () => {
    const saved = {
      tipsEnabled: true,
      tipRates: ["5", "10", "15"],
      revision: 4,
    };
    const fetchImpl = vi.fn().mockResolvedValue(Response.json(saved));
    const api = new DashboardApi("", fetchImpl);

    await expect(
      api.savePaymentSettings({ tipsEnabled: true, tipRates: ["5", "10", "15"], revision: 3 }),
    ).resolves.toEqual(saved);
    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/payments/settings",
        "PUT",
        { tipsEnabled: true, tipRates: ["5", "10", "15"], revision: 3 },
      ],
    ]);
  });

  it("saves an outside card terminal and returns the saved machines and new revision", async () => {
    const saved = {
      otherCardMachines: [
        { id: "a0000000-0000-4000-8000-000000000001", name: "Bar terminal", paysInto: "other" },
      ],
      revision: 8,
    };
    const fetchImpl = vi.fn().mockResolvedValue(Response.json(saved));
    const api = new DashboardApi("", fetchImpl);

    await expect(
      api.saveOtherCardMachines({
        otherCardMachines: [{ name: "Bar terminal", paysInto: "other" }],
        revision: 7,
      }),
    ).resolves.toEqual(saved);
    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/payments/other-card-machines",
        "PUT",
        {
          otherCardMachines: [{ name: "Bar terminal", paysInto: "other" }],
          revision: 7,
        },
      ],
    ]);
  });

  it("turns a card provider off through its state route", async () => {
    const saved = { enabled: false, revision: 5 };
    const fetchImpl = vi.fn().mockResolvedValue(Response.json(saved));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.setPaymentProviderState("stripe", false, 4)).resolves.toEqual(saved);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/providers/stripe/state", "PUT", { enabled: false, revision: 4 }],
    ]);
  });

  it("reads reader profile choices and sends the selected profile IDs", async () => {
    const counter = "a0000000-0000-4000-8000-000000000001";
    const kitchen = "a0000000-0000-4000-8000-000000000002";
    const reader = "a0000000-0000-4000-8000-000000000003";
    const choices = [
      { id: counter, name: "Counter", eligible: true },
      { id: kitchen, name: "Kitchen", eligible: false },
    ];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(Response.json(choices))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listReaderProfileChoices()).resolves.toEqual(choices);
    await api.assignReaderProfiles(reader, [counter]);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/reader-profile-choices", "GET", undefined],
      [`/management-api/payments/readers/${reader}/profiles`, "PUT", { profileIds: [counter] }],
    ]);
  });

  it("lists card providers and readers, disconnects a provider, and reads and sets a device's reader", async () => {
    const providers = [{ id: "sumup", name: "SumUp", state: "connected" }];
    const readers = [{ id: "r-1", name: "Bar", providerId: "sumup", active: true, devices: 1 }];
    const status = { status: "online" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(providers))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse(readers))
      .mockResolvedValueOnce(jsonResponse(status))
      .mockResolvedValueOnce(jsonResponse({ readerId: null }))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listPaymentProviders()).resolves.toEqual(providers);
    await expect(api.disconnectPaymentProvider("sumup")).resolves.toBeUndefined();
    await expect(api.listReaders()).resolves.toEqual(readers);
    await expect(api.readerStatus("r-1")).resolves.toEqual(status);
    await expect(api.getDeviceReader("dev-2")).resolves.toEqual({ readerId: null });
    await expect(api.setDeviceReader("dev-2", "r-1")).resolves.toBeUndefined();
    await expect(api.setDeviceReader("dev-2", null)).resolves.toBeUndefined();

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/providers", "GET", undefined],
      ["/management-api/payments/providers/sumup/disconnect", "POST", undefined],
      ["/management-api/payments/readers", "GET", undefined],
      ["/management-api/payments/readers/r-1/status", "GET", undefined],
      ["/management-api/payments/devices/dev-2/reader", "GET", undefined],
      ["/management-api/payments/devices/dev-2/reader", "PUT", { readerId: "r-1" }],
      ["/management-api/payments/devices/dev-2/reader", "PUT", { readerId: null }],
    ]);
  });

  it("reads who holds each reader, and reads and replaces a profile's reader list", async () => {
    const holders = [
      {
        readerId: "r-1",
        holder: { deviceId: "dev-1", deviceName: "Handheld 1", personName: "Ana" },
        paymentInProgressDeviceIds: [],
      },
    ];
    const list = { readerIds: ["r-2", "r-1"], defaultReaderId: "r-1" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(holders))
      .mockResolvedValueOnce(jsonResponse(list))
      .mockResolvedValueOnce(jsonResponse(list));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listReaderHolders()).resolves.toEqual(holders);
    await expect(api.getProfileReaders("p-1")).resolves.toEqual(list);
    await expect(api.setProfileReaders("p-1", list)).resolves.toEqual(list);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/reader-holders", "GET", undefined],
      ["/management-api/payments/device-profiles/p-1/readers", "GET", undefined],
      ["/management-api/payments/device-profiles/p-1/readers", "PUT", list],
    ]);
  });

  it("sends a device's drawer choice and a printer's portable switch", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);

    await api.updateDevice("dev-1", {
      name: "Till",
      profileId: "p-1",
      receiptPrinterId: null,
      paymentSlipPrinterId: null,
      cashDrawerPrinterId: "pr-9",
    });
    await api.updatePrinter("pr-2", { portable: true });

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/devices/dev-1",
        "PATCH",
        {
          name: "Till",
          profileId: "p-1",
          receiptPrinterId: null,
          paymentSlipPrinterId: null,
          cashDrawerPrinterId: "pr-9",
        },
      ],
      ["/management-api/printers/pr-2", "PATCH", { portable: true }],
    ]);
  });

  it("confirms a partial refund without a PIN or a browser-supplied balance", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ outcome: "released" }));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.releasePartialRefund("pay-1")).resolves.toEqual({ outcome: "released" });
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/partial-refunds/pay-1/release", "POST", undefined],
    ]);
  });

  it("sends the displayed net allocation for explicit retention", async () => {
    const answer = {
      outcome: "retained",
      remaining: "60.00",
      applied: "55.00",
      tip: "5.00",
      outstanding: "0.00",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    const allocation = { remaining: "60.00", applied: "55.00", tip: "5.00" };
    await expect(api.retainPartialRefund("pay-1", allocation)).resolves.toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/partial-refunds/pay-1/retain", "POST", allocation],
    ]);
  });

  it("lists held card payments and sends an outcome, leaving out a note that was not given", async () => {
    const held = [{ holdId: "h-1", orderNumber: 57 }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(held))
      .mockResolvedValueOnce(jsonResponse({ outcome: "put_on_bill" }))
      .mockResolvedValueOnce(jsonResponse({ outcome: "refunded_at_provider" }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listHeldPayments()).resolves.toEqual(held);
    await expect(
      api.recordHeldOutcome("h-1", { outcome: "put_on_bill", pin: "1234" }),
    ).resolves.toEqual({
      outcome: "put_on_bill",
    });
    await expect(
      api.recordHeldOutcome("h/2", {
        outcome: "refunded_at_provider",
        note: "Refunded in Stripe",
        pin: "1234",
      }),
    ).resolves.toEqual({ outcome: "refunded_at_provider" });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/held", "GET", undefined],
      [
        "/management-api/payments/held/h-1/outcome",
        "POST",
        { outcome: "put_on_bill", pin: "1234" },
      ],
      [
        "/management-api/payments/held/h%2F2/outcome",
        "POST",
        { outcome: "refunded_at_provider", note: "Refunded in Stripe", pin: "1234" },
      ],
    ]);
    expect(Object.keys(JSON.parse(fetchImpl.mock.calls[1]![1].body as string))).toEqual([
      "outcome",
      "pin",
    ]);
  });

  it("lists unresolved bill payments and refunds and sends confirmed outcomes with the manager PIN", async () => {
    const payment = [{ billPaymentId: "bp-1", orderNumber: 12 }];
    const refund = [{ refundId: "br-1", orderNumber: 12 }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(payment))
      .mockResolvedValueOnce(jsonResponse(refund))
      .mockResolvedValueOnce(jsonResponse({ outcome: "not_charged" }))
      .mockResolvedValueOnce(jsonResponse({ outcome: "failed" }))
      .mockResolvedValueOnce(jsonResponse({ outcome: "completed" }))
      .mockResolvedValueOnce(jsonResponse({ outcome: "completed" }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listStuckBillPayments()).resolves.toEqual(payment);
    await expect(api.listStuckBillRefunds()).resolves.toEqual(refund);
    await expect(api.resolveStuckBillPayment("bp-1")).resolves.toEqual({ outcome: "not_charged" });
    await expect(
      api.attestStuckBillPayment("bp-1", {
        outcome: "failed",
        note: "Provider confirmed no charge",
        pin: "1234",
      }),
    ).resolves.toEqual({ outcome: "failed" });
    await expect(api.resolveStuckBillRefund("br-1")).resolves.toEqual({ outcome: "completed" });
    await expect(
      api.attestStuckBillRefund("br-1", {
        outcome: "completed",
        note: "Provider confirmed refund",
        pin: "1234",
      }),
    ).resolves.toEqual({ outcome: "completed" });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/payments/bill-payments", "GET", undefined],
      ["/management-api/payments/bill-refunds", "GET", undefined],
      ["/management-api/payments/bill-payments/bp-1/resolve", "POST", undefined],
      [
        "/management-api/payments/bill-payments/bp-1/attest",
        "POST",
        { outcome: "failed", note: "Provider confirmed no charge", pin: "1234" },
      ],
      ["/management-api/payments/bill-refunds/br-1/resolve", "POST", undefined],
      [
        "/management-api/payments/bill-refunds/br-1/attest",
        "POST",
        { outcome: "completed", note: "Provider confirmed refund", pin: "1234" },
      ],
    ]);
  });

  it.each([
    ["finishTotp", "totp.invalid", 400, (api: DashboardApi) => api.finishTotp("enr-1", "000000")],
    [
      "deactivatePerson",
      "person.last_admin",
      409,
      (api: DashboardApi) => api.deactivatePerson("p-1"),
    ],
    [
      "putVenueLanguages",
      "content.languages_invalid",
      400,
      (api: DashboardApi) =>
        api.putVenueLanguages({
          content: {
            expected: { defaultLanguage: "es", languages: ["es"] },
            value: { defaultLanguage: "xx", languages: [] },
          },
        }),
    ],
    [
      "reassignProductsUnit",
      "unit.in_use",
      409,
      (api: DashboardApi) => api.reassignProductsUnit("u-kg", ["prod-1"], "u-g"),
    ],
    [
      "getProductEditor",
      "product.not_found",
      404,
      (api: DashboardApi) => api.getProductEditor("gone"),
    ],
    [
      "getDeviceProfile",
      "device_profile.not_found",
      404,
      (api: DashboardApi) => api.getDeviceProfile("gone"),
    ],
    ["allowAgent", "agent.not_found", 404, (api: DashboardApi) => api.allowAgent("gone")],
    ["applyBackup", "backup.not_primary", 409, (api: DashboardApi) => api.applyBackup(BACKUP_BODY)],
    [
      "disconnectPaymentProvider",
      "payment.provider_in_use",
      409,
      (api: DashboardApi) => api.disconnectPaymentProvider("sumup"),
    ],
    [
      "setDeviceReader",
      "reader.not_found",
      404,
      (api: DashboardApi) => api.setDeviceReader("d", "x"),
    ],
  ] as const)(
    "%s rejects with the refusal's code and status",
    async (_name, code, status, call) => {
      const onError = vi.fn();
      const api = new DashboardApi("", vi.fn().mockResolvedValue(refusal(code, status)), onError);
      await expect(call(api)).rejects.toEqual({ code, status });
      expect(onError).toHaveBeenCalledWith(code);
    },
  );

  it("retries the locale list after a failed read, and shares it once one succeeds", async () => {
    const locales = {
      locales: [{ code: "es", label: SUPPORTED_LOCALES[0].label }],
      venueDefault: "es",
      loginDefault: "es",
      venueName: "Parker Bar SL",
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(refusal("server.internal", 503))
      .mockResolvedValueOnce(jsonResponse(locales));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getLocales()).rejects.toEqual({ code: "server.internal", status: 503 });
    await expect(api.getLocales()).resolves.toEqual(locales);
    await expect(api.getLocales()).resolves.toEqual(locales);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reads the backup settings evidence as an ordinary GET, never passive", async () => {
    const evidence = { readAt: "2026-10-29T10:00:00.000Z", failures: [] };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(evidence));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getBackupSettingsEvidence()).resolves.toEqual(evidence);

    expect(callsOf(fetchImpl)).toEqual([["/api/backup/settings-evidence", "GET", undefined]]);
    const [, init] = (fetchImpl.mock.calls as [string, RequestInit][])[0]!;
    expect(new Headers(init.headers).get("x-waitron-live")).toBeNull();
  });

  it("marks a background read passive but never a background write", async () => {
    const onSuccess = vi.fn();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ enabled: false, destinations: [] }))
      .mockResolvedValueOnce(jsonResponse({ enabled: false, destinations: [] }));
    const api = new DashboardApi("", fetchImpl, undefined, onSuccess);

    await api.background.getBackupStatus();
    await api.background.disableBackup();

    const headers = (fetchImpl.mock.calls as [string, RequestInit][]).map(([, init]) =>
      new Headers(init.headers).get("x-waitron-live"),
    );
    expect(headers).toEqual(["1", null]);
  });
  it("maps the menu's internal name to the menu wire name and sends its presentation fields", async () => {
    const saved = { id: "c1", name: "Lunch", active: true };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(saved))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const details = {
      names: { en: "Lunch", es: "Almuerzo" },
      image: "lunch.png",
      color: "orange",
    } as const;
    await expect(api.createMenu("Lunch", details)).resolves.toEqual(saved);
    await expect(
      api.updateMenuDetails("c1", { internalName: "Weekday lunch", ...details }),
    ).resolves.toBeUndefined();
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus", "POST", { name: "Lunch", ...details }],
      ["/management-api/menus/c1", "PATCH", { name: "Weekday lunch", ...details }],
    ]);
  });

  it("duplicates a menu at its own duplicate route with the copy's name", async () => {
    const copy = { id: "c9", name: "Lunch (copy)", active: true };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(copy));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.duplicateMenu("c1", "Lunch (copy)")).resolves.toEqual(copy);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/c1/duplicate", "POST", { name: "Lunch (copy)" }],
    ]);
  });

  it("sends every section-editor request to its route and returns the answers", async () => {
    const section = {
      id: "s1",
      internalName: "Drinks",
      names: { es: "Drinks" },
      image: null,
      color: null,
      members: [],
    };
    const member = { id: "m1", position: 0, ref: { kind: "product", productId: "p1" } };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(section))
      .mockResolvedValueOnce(jsonResponse(section))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse([member]))
      .mockResolvedValueOnce(jsonResponse(member))
      .mockResolvedValueOnce(jsonResponse({ added: 2 }))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse([member]));
    const api = new DashboardApi("", fetchImpl);
    const ref = { kind: "section" as const, sectionId: "s2" };

    await expect(
      api.createSectionIn("root", { internalName: "Drinks", names: {} }),
    ).resolves.toEqual(section);
    await expect(api.updateSection("s1", { color: "teal" })).resolves.toEqual(section);
    await expect(api.deleteSection("s1")).resolves.toBeUndefined();
    await expect(api.listSectionMembers("s1")).resolves.toEqual([member]);
    await expect(api.addSectionMember("s1", ref)).resolves.toEqual(member);
    await expect(api.addSectionProducts("s1", ["p1", "p2"])).resolves.toEqual({ added: 2 });
    await expect(api.removeSectionMember("s1", "m1")).resolves.toBeUndefined();
    await expect(api.moveSectionMember("s1", "m1", 2)).resolves.toEqual([member]);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/sections/root/sections", "POST", { internalName: "Drinks", names: {} }],
      ["/management-api/sections/s1", "PATCH", { color: "teal" }],
      ["/management-api/sections/s1", "DELETE", undefined],
      ["/management-api/sections/s1/members", "GET", undefined],
      ["/management-api/sections/s1/members", "POST", { ref }],
      ["/management-api/sections/s1/members/products", "POST", { productIds: ["p1", "p2"] }],
      ["/management-api/sections/s1/members/m1", "DELETE", undefined],
      ["/management-api/sections/s1/members/m1/position", "PUT", { to: 2 }],
    ]);
  });

  it("moves several members into one list, removes several and deletes several sections, sending a position only when given", async () => {
    const member = { id: "m1", position: 0, ref: { kind: "product", productId: "p1" } };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([member]))
      .mockResolvedValueOnce(jsonResponse([member]))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const members = [
      { listId: "s1", memberId: "m1" },
      { listId: "s2", memberId: "m2" },
    ];

    await expect(api.moveSectionMembersInto("root", members, 0)).resolves.toEqual([member]);
    await expect(api.moveSectionMembersInto("root", members)).resolves.toEqual([member]);
    await expect(api.removeSectionMembers(members)).resolves.toBeUndefined();
    await expect(api.deleteSections(["s1", "s2"])).resolves.toBeUndefined();
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/sections/root/members/move-in", "POST", { members, position: 0 }],
      ["/management-api/sections/root/members/move-in", "POST", { members }],
      ["/management-api/section-members/remove", "POST", { members }],
      ["/management-api/sections/delete", "POST", { sectionIds: ["s1", "s2"] }],
    ]);
  });

  it("sets how one include shows its menu and returns the answer", async () => {
    const folder = {
      showAsFolder: true,
      overrides: { names: { es: "Copas" }, color: "teal" },
    } as const;
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(folder));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.setIncludeFolder("s1", "m1", folder)).resolves.toEqual(folder);
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/sections/s1/members/m1/folder", "PUT", folder],
    ]);
  });

  it("sets the supplement on a set-menu dish", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.updateMenuItem("c1", "mi1", { grossPrice: null })).resolves.toBeUndefined();
    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/c1/items/mi1", "PATCH", { grossPrice: null }],
    ]);
  });

  it("reads a menu's Device Home Page", async () => {
    const home = {
      homeSectionId: "s-home",
      shortcuts: [
        {
          memberId: "t1",
          position: 0,
          ref: { kind: "product" as const, productId: "p1" },
          missingName: null,
          name: "Burger",
          reachable: true,
        },
      ],
      order: "home_first",
    };
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(home));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.getMenuHome("c1")).resolves.toEqual(home);
    expect(callsOf(fetchImpl)).toEqual([["/management-api/menus/c1/home", "GET", undefined]]);
  });

  it("sends one ordered draft when saving the Device Home Page", async () => {
    const draft = {
      order: "menu_first" as const,
      shortcuts: [
        { memberId: "tile-1", ref: { kind: "section" as const, sectionId: "section-1" } },
      ],
    };
    const saved = {
      homeSectionId: "home",
      order: draft.order,
      shortcuts: [],
      dropped: [{ memberId: "tile-1", reason: "deleted" }],
    };
    const request = vi.fn().mockResolvedValue(jsonResponse(saved));
    const api = new DashboardApi("", request);

    await expect(api.saveMenuHome("c1", draft)).resolves.toEqual(saved);
    expect(callsOf(request)).toEqual([["/management-api/menus/c1/home", "PUT", draft]]);
  });

  it("reads menus' publication status and preview, and publishes the previewed hash", async () => {
    const current = {
      state: "current" as const,
      version: 2,
      publishedAt: "2026-09-26T10:00:00.000Z",
      hash: "a".repeat(64),
    };
    const statuses = { c1: current, c2: { state: "unpublished" as const } };
    const preview = {
      hash: "b".repeat(64),
      changes: [
        {
          kind: "price_changed" as const,
          productId: "p1",
          name: "Lemonade",
          from: "3.00",
          to: "2.50",
          source: "this_menu" as const,
        },
      ],
      warnings: [{ kind: "shortcut_missing" as const, name: "Burger" }],
    };
    const publishedAt = "2026-10-27T09:00:00.000Z";
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(statuses))
      .mockResolvedValueOnce(jsonResponse(current))
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse({ versionId: "v3", number: 3, publishedAt }))
      .mockResolvedValueOnce(refusal("menu.changed_since_preview", 409));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getMenuStatuses()).resolves.toEqual(statuses);
    await expect(api.getMenuStatus("c1")).resolves.toEqual(current);
    await expect(api.getMenuPreview("c1")).resolves.toEqual(preview);
    await expect(api.publishMenu("c1", preview.hash)).resolves.toEqual({
      versionId: "v3",
      number: 3,
      publishedAt,
    });
    await expect(api.publishMenu("c1", "stale")).rejects.toMatchObject({
      code: "menu.changed_since_preview",
      status: 409,
    });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/status", "GET", undefined],
      ["/management-api/menus/c1/status", "GET", undefined],
      ["/management-api/menus/c1/preview", "GET", undefined],
      ["/management-api/menus/c1/publish", "POST", { expectedHash: preview.hash }],
      ["/management-api/menus/c1/publish", "POST", { expectedHash: "stale" }],
    ]);
  });

  it("reads and saves a menu's customer settings, preview and style on its encoded routes", async () => {
    const settings = {
      online: { enabled: true, address: "lunch", photos: "large" as const },
      styleId: "style",
      print: DEFAULT_CUSTOMER_MENU_PRINT,
    };
    const preview = { state: "unpublished" as const };
    const style = {
      id: "style",
      isDefault: true,
      name: "Default",
      appearance: { pageColor: "#ffffff" },
      affectedMenus: [{ id: "m 2", name: "Dinner" }],
    };
    const copy = { ...style, id: "terrace", isDefault: false, name: "Terrace", affectedMenus: [] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(settings))
      .mockResolvedValueOnce(jsonResponse(settings))
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse([style]))
      .mockResolvedValueOnce(jsonResponse([{ ...style, name: "Paper menu" }]))
      .mockResolvedValueOnce(jsonResponse(style))
      .mockResolvedValueOnce(jsonResponse(copy));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getCustomerSettings("m/1")).resolves.toEqual(settings);
    await expect(api.saveCustomerSettings("m/1", settings)).resolves.toEqual(settings);
    await expect(api.getCustomerPreview("m/1", "es")).resolves.toEqual(preview);
    await expect(api.getCustomerPreview("m/1", "")).resolves.toEqual(preview);
    await expect(api.getCustomerPreview("m/1", "es", "print", "img/1+2")).resolves.toEqual(preview);
    await expect(api.getCustomerPreview("m/1", "", "print", null)).resolves.toEqual(preview);
    await expect(api.getCustomerStyles("m/1")).resolves.toEqual([style]);
    await expect(
      api.manageCustomerStyle("m/1", style.id, { action: "rename", name: "Paper menu" }),
    ).resolves.toEqual([{ ...style, name: "Paper menu" }]);
    await expect(api.saveCustomerStyle("m/1", style.id, style.appearance)).resolves.toEqual(style);
    await expect(
      api.saveCustomerStyle("m/1", style.id, style.appearance, copy.name),
    ).resolves.toEqual(copy);

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/m%2F1/customer-settings", "GET", undefined],
      ["/management-api/menus/m%2F1/customer-settings", "PUT", settings],
      ["/management-api/menus/m%2F1/customer-preview?language=es", "GET", undefined],
      ["/management-api/menus/m%2F1/customer-preview", "GET", undefined],
      [
        "/management-api/menus/m%2F1/customer-preview?language=es&mode=print&logo=img%2F1%2B2",
        "GET",
        undefined,
      ],
      ["/management-api/menus/m%2F1/customer-preview?mode=print", "GET", undefined],
      ["/management-api/menus/m%2F1/customer-style", "GET", undefined],
      [
        "/management-api/menus/m%2F1/customer-style",
        "PATCH",
        { styleId: "style", action: "rename", name: "Paper menu" },
      ],
      [
        "/management-api/menus/m%2F1/customer-style",
        "PUT",
        { styleId: "style", appearance: { pageColor: "#ffffff" } },
      ],
      [
        "/management-api/menus/m%2F1/customer-style",
        "POST",
        { styleId: "style", appearance: { pageColor: "#ffffff" }, name: "Terrace" },
      ],
    ]);
  });

  it("lists, schedules, moves and cancels a menu's queued publications", async () => {
    const queued = { versionId: "v4", number: 4, activatesAt: "2026-12-01T09:00:00.000Z" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ live: null, queued: [queued] }))
      .mockResolvedValueOnce(jsonResponse(queued))
      .mockResolvedValueOnce(jsonResponse(queued))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const at = { date: "2026-12-01", time: "10:00" };
    const twice = { date: "2026-10-25", time: "02:30", occurrence: "later" as const };

    await expect(api.getMenuPublications("c1")).resolves.toEqual({ live: null, queued: [queued] });
    await expect(
      api.scheduleMenuPublication("c1", { expectedHash: "h".repeat(64), activatesAt: at }),
    ).resolves.toEqual(queued);
    await expect(
      api.rescheduleMenuPublication("c1", "v4", { activatesAt: twice }),
    ).resolves.toEqual(queued);
    await expect(api.cancelMenuPublication("c1", "v4")).resolves.toBeUndefined();

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/c1/publications", "GET", undefined],
      [
        "/management-api/menus/c1/publications",
        "POST",
        { expectedHash: "h".repeat(64), activatesAt: at },
      ],
      ["/management-api/menus/c1/publications/v4", "PATCH", { activatesAt: twice }],
      ["/management-api/menus/c1/publications/v4/cancel", "POST", undefined],
    ]);
  });

  it("reads a menu's delete impact and structure, and deletes, renames and saves it", async () => {
    const impact = { defaultChoices: null };
    const structure = { rootSectionId: "root", nodes: [] };
    const body = { replacements: { zone: "m2" }, defaultMenuId: "m2" };
    const save = { expectedRevision: "r1", root: { members: [] } };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(impact))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse(structure))
      .mockResolvedValueOnce(jsonResponse({ revision: "r2" }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getMenuDeleteImpact("m/1")).resolves.toEqual(impact);
    await expect(api.deleteMenu("m/1", body)).resolves.toBeUndefined();
    await expect(api.renameMenu("c1", "Lunch")).resolves.toBeUndefined();
    await expect(api.getMenuStructure("c1")).resolves.toEqual(structure);
    await expect(
      api.saveMenuStructure(
        "m/1",
        save as unknown as Parameters<DashboardApi["saveMenuStructure"]>[1],
      ),
    ).resolves.toEqual({ revision: "r2" });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/m%2F1/delete-impact", "GET", undefined],
      ["/management-api/menus/m%2F1/delete", "POST", body],
      ["/management-api/menus/c1", "PATCH", { name: "Lunch" }],
      ["/management-api/menus/c1/structure", "GET", undefined],
      ["/management-api/menus/m%2F1/structure", "PUT", save],
    ]);
  });

  it("reads a menu's live version and patches it against the version it was read from", async () => {
    const live = { versionId: "v3", number: 3, since: "2026-10-27T09:00:00.000Z", document: {} };
    const declared = {
      baseVersionId: "v3",
      changes: [
        {
          target: { kind: "offer" as const, menuItemId: "mi1" },
          field: "declarations",
          value: "product",
        },
      ],
      queued: ["q1"],
      reviewed: "r1",
    };
    const changes = [
      { target: { kind: "offer" as const, menuItemId: "mi1" }, field: "price", value: "2.50" },
    ];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(live))
      .mockResolvedValueOnce(jsonResponse(null))
      .mockResolvedValueOnce(jsonResponse({ versionId: "v4", number: 4, requeued: [] }))
      .mockResolvedValueOnce(refusal("menu_patch.base_changed", 409))
      .mockResolvedValueOnce(refusal("menu_patch.declarations_changed", 409));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getLiveMenu("c1")).resolves.toEqual(live);
    await expect(api.getLiveMenu("c2")).resolves.toBeNull();
    await expect(api.patchLiveMenu("c1", { baseVersionId: "v3", changes })).resolves.toEqual({
      versionId: "v4",
      number: 4,
      requeued: [],
    });
    await expect(api.patchLiveMenu("c1", { baseVersionId: "v2", changes })).rejects.toMatchObject({
      code: "menu_patch.base_changed",
      status: 409,
    });
    await expect(api.patchLiveMenu("c1", declared)).rejects.toMatchObject({
      code: "menu_patch.declarations_changed",
      status: 409,
    });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/menus/c1/live", "GET", undefined],
      ["/management-api/menus/c2/live", "GET", undefined],
      ["/management-api/menus/c1/patch", "POST", { baseVersionId: "v3", changes }],
      ["/management-api/menus/c1/patch", "POST", { baseVersionId: "v2", changes }],
      ["/management-api/menus/c1/patch", "POST", declared],
    ]);
  });

  it("reads the venue's servers and removes one by its id, passing a refusal's code through", async () => {
    const listing = {
      term: 2,
      nodes: [
        {
          nodeId: "22222222-2222-4222-8222-222222222222",
          contactUrl: "https://standby.venue.example",
          standing: "serving-secondary",
          isSelf: false,
          removable: true,
          requiresRetirementConfirmation: true,
        },
      ],
    };
    const declarations = { spareSwitchedOff: true, noParallelRecovery: true } as const;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(listing))
      .mockResolvedValueOnce(jsonResponse({ removed: true, term: 3 }))
      .mockResolvedValueOnce(refusal("membership.standby_joined", 409))
      .mockResolvedValueOnce(jsonResponse({ removed: true, term: 4 }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.listServers()).resolves.toEqual(listing);
    await expect(api.removeServer("22222222-2222-4222-8222-222222222222")).resolves.toEqual({
      removed: true,
      term: 3,
    });
    await expect(api.removeServer("a/b")).rejects.toMatchObject({
      code: "membership.standby_joined",
      status: 409,
    });
    await expect(
      api.removeServer("22222222-2222-4222-8222-222222222222", declarations),
    ).resolves.toEqual({ removed: true, term: 4 });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/servers", "GET", undefined],
      ["/management-api/servers/22222222-2222-4222-8222-222222222222/remove", "POST", undefined],
      // An id is a path segment, so a slash in one cannot reach a different route.
      ["/management-api/servers/a%2Fb/remove", "POST", undefined],
      ["/management-api/servers/22222222-2222-4222-8222-222222222222/remove", "POST", declarations],
    ]);
  });

  it("removes a former main box with the reset statement, passing its refusal's code through", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(refusal("membership.reset_statement_required", 409))
      .mockResolvedValueOnce(jsonResponse({ removed: true, term: 6 }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.removeServer("55555555-5555-4555-8555-555555555555")).rejects.toMatchObject({
      code: "membership.reset_statement_required",
      status: 409,
    });
    await expect(
      api.removeServer("55555555-5555-4555-8555-555555555555", { resetStatement: true }),
    ).resolves.toEqual({ removed: true, term: 6 });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/servers/55555555-5555-4555-8555-555555555555/remove", "POST", undefined],
      [
        "/management-api/servers/55555555-5555-4555-8555-555555555555/remove",
        "POST",
        { resetStatement: true },
      ],
    ]);
  });

  it("confirms an old main box will not return, passing a refusal's code through", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          operationId: "66666666-6666-4666-8666-666666666666",
          state: "return_abandoned",
        }),
      )
      .mockResolvedValueOnce(refusal("handover.return_not_outstanding", 409));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.abandonServerReturn("55555555-5555-4555-8555-555555555555")).resolves.toEqual({
      operationId: "66666666-6666-4666-8666-666666666666",
      state: "return_abandoned",
    });
    await expect(api.abandonServerReturn("a/b")).rejects.toMatchObject({
      code: "handover.return_not_outstanding",
      status: 409,
    });

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/servers/55555555-5555-4555-8555-555555555555/return-abandoned",
        "POST",
        { confirmed: true },
      ],
      ["/management-api/servers/a%2Fb/return-abandoned", "POST", { confirmed: true }],
    ]);
  });

  it("orders an old main box to reset without accepting a loss, passing a refusal's code through", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ orderId: "order", acceptLoss: false }))
      .mockResolvedValueOnce(refusal("handover.reset_loss_unaccepted", 409));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.orderServerReset("55555555-5555-4555-8555-555555555555")).resolves.toEqual({
      orderId: "order",
      acceptLoss: false,
    });
    await expect(api.orderServerReset("a/b")).rejects.toMatchObject({
      code: "handover.reset_loss_unaccepted",
      status: 409,
    });

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/servers/55555555-5555-4555-8555-555555555555/reset",
        "POST",
        { acceptLoss: false },
      ],
      ["/management-api/servers/a%2Fb/reset", "POST", { acceptLoss: false }],
    ]);
  });

  it("orders a wipe accepting the loss", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ orderId: "order", acceptLoss: true }));
    const api = new DashboardApi("", fetchImpl);

    await expect(
      api.orderServerReset("55555555-5555-4555-8555-555555555555", true),
    ).resolves.toEqual({ orderId: "order", acceptLoss: true });

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/servers/55555555-5555-4555-8555-555555555555/reset",
        "POST",
        { acceptLoss: true },
      ],
    ]);
  });

  it("downloads the old main box's data by its id as a file, passing a refusal's code through", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: {
            "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content-disposition": 'attachment; filename="waitron-old-main-box-2026-11-20.xlsx"',
          },
        }),
      )
      .mockResolvedValueOnce(refusal("handover.old_box_unreachable", 502));
    const api = new DashboardApi("", fetchImpl);

    const out = await api.downloadOldBoxData("55555555-5555-4555-8555-555555555555");
    expect(out.fileName).toBe("waitron-old-main-box-2026-11-20.xlsx");
    expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    await expect(api.downloadOldBoxData("a/b")).rejects.toMatchObject({
      code: "handover.old_box_unreachable",
      status: 502,
    });

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/management-api/servers/55555555-5555-4555-8555-555555555555/old-box-data",
        "POST",
        undefined,
      ],
      ["/management-api/servers/a%2Fb/old-box-data", "POST", undefined],
    ]);
  });

  it("clears a removed server by its id, passing a refusal's code through", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ cleared: true, term: 5 }))
      .mockResolvedValueOnce(refusal("membership.node_not_removed", 409));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.clearServer("44444444-4444-4444-8444-444444444444")).resolves.toEqual({
      cleared: true,
      term: 5,
    });
    await expect(api.clearServer("a/b")).rejects.toMatchObject({
      code: "membership.node_not_removed",
      status: 409,
    });

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/servers/44444444-4444-4444-8444-444444444444/clear", "POST", undefined],
      ["/management-api/servers/a%2Fb/clear", "POST", undefined],
    ]);
  });

  it("checks, approves and dismisses a box's join by its request id", async () => {
    const checked = { code: "482913", newConfirmed: false };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(checked))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(refusal("mirror.join_not_confirmed", 409))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.checkBoxJoin("j-1")).resolves.toEqual(checked);
    await expect(api.approveBoxJoin("j-1")).resolves.toBeFalsy();
    await expect(api.approveBoxJoin("a/b")).rejects.toMatchObject({
      code: "mirror.join_not_confirmed",
      status: 409,
    });
    await expect(api.dismissBoxJoin("j-1")).resolves.toBeFalsy();

    expect(callsOf(fetchImpl)).toEqual([
      ["/management-api/box-joins/j-1/check", "POST", undefined],
      ["/management-api/box-joins/j-1/approve", "POST", undefined],
      ["/management-api/box-joins/a%2Fb/approve", "POST", undefined],
      ["/management-api/box-joins/j-1/dismiss", "POST", undefined],
    ]);
  });
});

it.each([
  [undefined, 1, 2],
  [{ askForSignIn: false }, 0, 1],
] as const)(
  "approving a join with %o opens the fresh sign-in prompt %i times",
  async (options, prompts, sends) => {
    const prompt = vi.fn(async () => true);
    const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(refusal("management_session.proof_required", 400))
      .mockResolvedValue(new Response(null, { status: 204 }));
    const api = new DashboardApi("", fetchImpl, undefined, undefined, false, { freshSignIn: gate });
    const sent = api.approveBoxJoin("j-1", options);
    if (prompts === 0)
      await expect(sent).rejects.toMatchObject({ code: "management_session.proof_required" });
    else await expect(sent).resolves.toBeFalsy();
    expect(prompt).toHaveBeenCalledTimes(prompts);
    expect(fetchImpl).toHaveBeenCalledTimes(sends);
  },
);

it("reads and presses the box's Go live routes", async () => {
  const fetchImpl = vi.fn(async () => jsonResponse({}));
  const api = new DashboardApi("", fetchImpl);
  const body = { shown: { legalName: "Casa Delgado S.L.", taxId: "B12345674" }, letters: "" };
  await api.getGoLivePage();
  await api.getGoLivePage(false, true);
  await api.goLiveClockChallenge();
  await api.confirmGoLiveClock("read", 123);
  await api.setGoLiveClock("new", 456);
  await api.goLive(body);
  expect(callsOf(fetchImpl)).toEqual([
    ["/api/box/go-live/page", "GET", undefined],
    ["/api/box/go-live/page?reread=1", "GET", undefined],
    ["/api/box/go-live/clock/challenge", "POST", {}],
    [
      "/api/box/go-live/clock/confirm",
      "POST",
      { challengeId: "read", instantMs: 123, confirmed: true },
    ],
    ["/api/box/go-live/clock/set", "POST", { challengeId: "new", instantMs: 456, confirmed: true }],
    ["/api/box/go-live", "POST", body],
  ]);
});

it("follows a Go live without counting as the person's own activity", async () => {
  const fetchImpl = vi.fn(async () => jsonResponse({}));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  await Promise.all([
    api.getGoLive(),
    api.getGoLivePage(true),
    api.getGoLiveMatches(),
    api.getRecoveryStatus(),
  ]);
  expect(callsOf(fetchImpl)).toEqual([
    ["/api/box/go-live", "GET", undefined],
    ["/api/box/go-live/page", "GET", undefined],
    ["/api/box/go-live/same-tax-id", "GET", undefined],
    ["/recovery-api/status", "GET", undefined],
  ]);
  expect(active).not.toHaveBeenCalled();
});

it("asks for a bill's full invoice on the chosen printer under the given request key", async () => {
  const attempt = { id: "delivery-1", medium: "a4", status: "queued", invoiceNumber: "A/12" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(attempt));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.requestOrderPrintDelivery("bill/1", "printer-1", "key-1")).toEqual(attempt);
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/orders/bill%2F1/invoice-deliveries",
      "POST",
      { medium: "print", printerId: "printer-1", requestKey: "key-1" },
    ],
  ]);
});

it("asks for a bill's full invoice by email to the given address under the given request key", async () => {
  const attempt = { id: "delivery-1", medium: "email", status: "queued" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(attempt));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.requestOrderEmailDelivery("bill/1", "ana@example.com", "key-1")).toEqual(
    attempt,
  );
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/orders/bill%2F1/invoice-deliveries",
      "POST",
      { medium: "email", recipient: "ana@example.com", requestKey: "key-1" },
    ],
  ]);
});

it("emails a bill's full invoice again through the ended attempt, under the given request key", async () => {
  const attempt = { id: "delivery-2", medium: "email", status: "queued" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(attempt));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.retryOrderEmailDelivery("bill/1", "delivery/1", "key-2")).toEqual(attempt);
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/orders/bill%2F1/invoice-deliveries/delivery%2F1/retry",
      "POST",
      { requestKey: "key-2" },
    ],
  ]);
});

it("downloads a bill's full invoice PDF as a POST, bytes untouched", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200 }));
  const api = new DashboardApi("", fetchImpl);

  const file = await api.downloadOrderInvoicePdf("bill/1");

  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/orders/bill%2F1/invoice-pdf", "POST", undefined],
  ]);
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0x25, 0x50, 0x44, 0x46]);
});

it("lists the tax office's invoices with only the filters given, and the keyset after a page", async () => {
  const page = { rows: [], next: null, timeZone: "Europe/Madrid" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(page));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.listTaxOfficeInvoices({ from: "2026-11-01", to: "2026-11-30" })).toEqual(page);
  await api.listTaxOfficeInvoices({
    from: "2026-11-01",
    to: "2026-11-30",
    q: "A/12",
    rate: "21",
    amount: "12.10",
    operationFrom: "2026-10-01",
    operationTo: "2026-10-31",
    kind: "R5",
    after: { at: "2026-11-02T10:00:00.000Z", id: "sale-1" },
  });

  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/tax-office/invoices?from=2026-11-01&to=2026-11-30", "GET", undefined],
    [
      "/management-api/tax-office/invoices?from=2026-11-01&to=2026-11-30&q=A%2F12&rate=21&amount=12.10&operationFrom=2026-10-01&operationTo=2026-10-31&kind=R5&afterAt=2026-11-02T10%3A00%3A00.000Z&afterId=sale-1",
      "GET",
      undefined,
    ],
  ]);
});

it("leaves out the tax office filters a person cleared or never set", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(jsonResponse({ rows: [], next: null, timeZone: "Europe/Madrid" }));
  const api = new DashboardApi("", fetchImpl);

  await api.listTaxOfficeInvoices({
    from: "2026-11-01",
    to: "2026-11-30",
    q: "",
    rate: undefined,
    kind: "F2",
  });

  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/tax-office/invoices?from=2026-11-01&to=2026-11-30&kind=F2", "GET", undefined],
  ]);
});

it("downloads one of the tax office's invoices as a POST, bytes untouched", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200 }));
  const api = new DashboardApi("", fetchImpl);

  const file = await api.downloadTaxOfficeInvoicePdf("sale/1");

  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/tax-office/invoices/sale%2F1/pdf", "POST", undefined],
  ]);
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0x25, 0x50, 0x44, 0x46]);
});

it("asks for a month of tax-office invoices as a POST, answering the person's view", async () => {
  const view = { status: "building", id: "b1", month: "2026-03" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(view, true, 202));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.requestTaxOfficeMonth("2026-03")).toEqual(view);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/tax-office/months/2026-03", "POST", undefined],
  ]);
});

it("reads the person's tax-office month file as a GET", async () => {
  const view = {
    status: "ready",
    id: "b1",
    month: "2026-03",
    bytes: 12,
    expiresAt: "2026-11-16T20:00:00.000Z",
  };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(view));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.getTaxOfficeMonthDownload()).toEqual(view);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/tax-office/month-download", "GET", undefined],
  ]);
});

it("names the tax-office month file's address by its build id under the client's base, without fetching it", () => {
  const fetchImpl = vi.fn();
  expect(new DashboardApi("", fetchImpl).taxOfficeMonthFileUrl("b1")).toBe(
    "/management-api/tax-office/month-download/b1/file",
  );
  expect(new DashboardApi("https://box.test", fetchImpl).taxOfficeMonthFileUrl("b/1 2")).toBe(
    "https://box.test/management-api/tax-office/month-download/b%2F1%202/file",
  );
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("downloads the accountant workbook for the chosen calendar dates as a POST, bytes untouched", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(new Uint8Array([0x50, 0x4b, 3, 4])));
  const api = new DashboardApi("", fetchImpl);
  const file = await api.downloadAccountantExport({ from: "2030-06-01", to: "2030-06-15" });
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/reports/accountant-export?from=2030-06-01&to=2030-06-15", "POST", undefined],
  ]);
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0x50, 0x4b, 3, 4]);
});

it("downloads the modelo 303 file for the chosen period as an ordinary GET, bytes untouched", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(new Response(new Uint8Array([0x4e, 0xd1, 0x0a]), { status: 200 }));
  const api = new DashboardApi("", fetchImpl);

  const file = await api.downloadVatReturnFile({
    year: 2026,
    period: "3T",
    declarationType: "I",
  });

  const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("/management-api/reports/modelo-303?year=2026&period=3T&declarationType=I");
  expect(init.method).toBe("GET");
  expect(init.credentials).toBe("include");
  expect(new Headers(init.headers).has("x-waitron-live")).toBe(false);
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0x4e, 0xd1, 0x0a]);
});

it("downloads the corrections workbook for the chosen period as an ordinary GET, bytes untouched", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(new Response(new Uint8Array([0x50, 0x4b, 3, 4]), { status: 200 }));
  const api = new DashboardApi("", fetchImpl);

  const file = await api.downloadVatCorrections({ year: 2026, period: "1T" });

  const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("/management-api/reports/corrections?year=2026&period=1T");
  expect(init.method).toBe("GET");
  expect(init.credentials).toBe("include");
  expect(new Headers(init.headers).has("x-waitron-live")).toBe(false);
  expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0x50, 0x4b, 3, 4]);
});

it("downloads a recorded wrong-VAT-rate report by its recording as a named file", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(new Uint8Array([0x50, 0x4b, 3, 4]), {
      status: 200,
      headers: { "content-disposition": 'attachment; filename="wrong-vat-rates-2026-11-29.xlsx"' },
    }),
  );
  const api = new DashboardApi("", fetchImpl);

  const file = await api.downloadWrongVatRates("8b1f0c2e-1d2a-4c3b-9e4f-5a6b7c8d9e0f");

  const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
  expect(url).toBe(
    "/management-api/reports/wrong-vat-rates?recording=8b1f0c2e-1d2a-4c3b-9e4f-5a6b7c8d9e0f",
  );
  expect(init.method).toBe("GET");
  expect(file.fileName).toBe("wrong-vat-rates-2026-11-29.xlsx");
  expect([...new Uint8Array(await file.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 3, 4]);
});

it("downloads the bills from before a switch or restore as a named file", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(new Uint8Array([0x50, 0x4b, 3, 4]), {
      status: 200,
      headers: { "content-disposition": 'attachment; filename="copied-bills-2026-12-05.xlsx"' },
    }),
  );
  const api = new DashboardApi("", fetchImpl);

  const file = await api.downloadCopiedBills();

  const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("/management-api/reports/copied-bills/download");
  expect(init.method).toBe("GET");
  expect(file.fileName).toBe("copied-bills-2026-12-05.xlsx");
  expect([...new Uint8Array(await file.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 3, 4]);
});

it("puts address search text in the POST body", async () => {
  const reply = { candidates: [{ text: "Main Street 2" }] };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(reply));
  const api = new DashboardApi("", fetchImpl);
  const operation = {
    kind: "suggest",
    query: "Main Street",
    language: "en",
    workflowId: "9c5408a7-656a-4e81-a888-1e586cca6964",
  } as const;
  await expect(api.addressLookup(operation)).resolves.toEqual(reply);
  expect(callsOf(fetchImpl)).toEqual([["/management-api/address-lookup", "POST", operation]]);
});

it("reads current venue details and submits only the changed fields with the original snapshot", async () => {
  const model = venueDetailsFixture();
  const saved = { changed: true, model: venueDetailsFixture({ name: "New venue" }) };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(model))
    .mockResolvedValueOnce(jsonResponse(saved));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.getVenueDetails()).toEqual(model);
  expect(
    await api.patchVenueDetails({ changes: { name: "New venue" }, expected: model.details }),
  ).toEqual(saved);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/venue-details", "GET", undefined],
    [
      "/management-api/venue-details",
      "PATCH",
      {
        changes: { name: "New venue" },
        expected: {
          name: "Venue",
          addressLine1: "Calle Mayor 1",
          addressLine2: null,
          postalCode: "28001",
          city: "Madrid",
          province: "Madrid",
          timeZone: "Europe/Madrid",
          dayCutover: "06:00",
        },
      },
    ],
  ]);
});

it("renames the taxpayer with the new legal name and the one the page showed", async () => {
  const answer = { model: venueDetailsFixture() };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
  const api = new DashboardApi("", fetchImpl);
  await expect(api.renameTaxpayer({ legalName: "New SL", expected: "Issuer SL" })).resolves.toEqual(
    answer,
  );
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/venue-details/legal-name",
      "PUT",
      { legalName: "New SL", expected: "Issuer SL" },
    ],
  ]);
});

it("changes the registered address with the new address and the one the page showed", async () => {
  const answer = { model: venueDetailsFixture() };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
  const api = new DashboardApi("", fetchImpl);
  await expect(
    api.changeTaxpayerDomicile({ taxpayerDomicile: "Calle Mayor 1", expected: "2º 1ª" }),
  ).resolves.toEqual(answer);
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/venue-details/registered-address",
      "PUT",
      { taxpayerDomicile: "Calle Mayor 1", expected: "2º 1ª" },
    ],
  ]);
});

it("saves the bank account with the new values and the ones the page showed", async () => {
  const answer = { model: venueDetailsFixture() };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
  const api = new DashboardApi("", fetchImpl);
  const body = {
    iban: "ES9121000418450200051332",
    bankName: "CaixaBank",
    expected: { iban: "", bankName: "" },
  };
  await expect(api.saveBankAccount(body)).resolves.toEqual(answer);
  expect(callsOf(fetchImpl)).toEqual([["/management-api/venue-details/bank-account", "PUT", body]]);
});

it("previews a dated business-day start passively and writes with the loaded revision", async () => {
  const input = {
    effectiveBusinessDay: "2026-11-05",
    dayCutover: "07:00",
    expectedClockRevision: 4,
  };
  const preview = {
    revision: 4,
    previousDay: {
      businessDay: "2026-11-04",
      dayCutover: "05:00",
      startAt: "2026-11-04T04:00:00.000Z",
      endAt: "2026-11-05T06:00:00.000Z",
    },
    effectiveDay: {
      businessDay: "2026-11-05",
      dayCutover: "07:00",
      startAt: "2026-11-05T06:00:00.000Z",
      endAt: "2026-11-06T06:00:00.000Z",
    },
    conflicts: [],
    conflictCount: 0,
    unlistedCount: 0,
    backupDeadlines: { archive: null, cloud: null },
  };
  const result = { changed: true, model: venueDetailsFixture() };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(preview))
    .mockResolvedValueOnce(jsonResponse(result));
  const api = new DashboardApi("", fetchImpl);
  expect(typeof api.previewBusinessDayStart).toBe("function");
  expect(
    await api.previewBusinessDayStart({ dayCutover: "07:00", expectedClockRevision: 4 }),
  ).toEqual(preview);
  expect(await api.putBusinessDayStart(input)).toEqual(result);
  expect(api).not.toHaveProperty("cancelBusinessDayStart");
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/venue-details/business-day-start/preview?dayCutover=07%3A00&expectedClockRevision=4",
      "GET",
      undefined,
    ],
    ["/management-api/venue-details/business-day-start", "PUT", input],
  ]);
  expect(
    fetchImpl.mock.calls.map(([, init]) => new Headers(init.headers).get("x-waitron-live")),
  ).toEqual(["1", null]);
});

it("reads /legal/about passively", async () => {
  const answer = { release: { version: "1.2.3", releasedOn: "2026-10-22" }, build: "b" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
  const api = new DashboardApi("", fetchImpl);
  await expect(api.getLegalAbout()).resolves.toEqual(answer);
  expect(callsOf(fetchImpl)).toEqual([["/legal/about", "GET", undefined]]);
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("x-waitron-live")).toBe("1");
});

it("reads the new-product default through the menu settings route", async () => {
  const config = { defaultColor: null };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(config));
  const api = new DashboardApi("", fetchImpl);
  expect(typeof api.getMenuSettings).toBe("function");
  expect(await api.getMenuSettings()).toEqual(config);
  expect(callsOf(fetchImpl)).toEqual([["/management-api/menu-settings", "GET", undefined]]);
});

it("saves the venue default colour through its own menu settings route", async () => {
  const config = { defaultColor: "red" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(config));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.saveMenuDefaultColor("red")).toEqual(config);
  expect(await api.saveMenuDefaultColor(null)).toEqual(config);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/menu-settings/default-color", "PUT", { color: "red" }],
    ["/management-api/menu-settings/default-color", "PUT", { color: null }],
  ]);
});

describe("department draft preview request", () => {
  it("posts both unsaved drafts and independent preview choices", async () => {
    const answer = { preview: { text: "Draft" }, marks: {} };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    const draft = {
      departmentId: "dept",
      receipt: { headerSubtitle: { "ca-ES": "Unsaved" } },
      policy: { printTradingName: true },
      language: "ca-ES",
      paperWidth: "58mm" as const,
    };
    await expect(api.previewReceiptDraft(draft)).resolves.toEqual(answer);
    expect(callsOf(fetchImpl)).toEqual([["/management-api/receipt-preview", "POST", draft]]);
  });
});

it("makes only explicitly passive draft previews passive, including on the background client", async () => {
  const answer = { preview: { text: "Draft" }, marks: {} };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
  const api = new DashboardApi("", fetchImpl);
  const draft = {
    departmentId: "dept",
    receipt: {},
    policy: { printTradingName: true },
  };
  await expect(api.previewReceiptDraft(draft, { passive: true })).resolves.toEqual(answer);
  await expect(api.background.previewReceiptDraft(draft)).resolves.toEqual(answer);
  await expect(api.previewReceiptDraft(draft, { passive: false })).resolves.toEqual(answer);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/receipt-preview", "POST", { ...draft, passive: true }],
    ["/management-api/receipt-preview", "POST", draft],
    ["/management-api/receipt-preview", "POST", draft],
  ]);
});

it("reads, registers and changes office printers on the page-printer routes, and chooses none", async () => {
  const row = {
    id: "pp1",
    name: "Office",
    host: "10.0.0.56",
    port: 631,
    resourcePath: "/ipp/print",
    documentFormat: "application/pdf",
    supportedFormats: ["application/pdf"],
    media: "iso_a4_210x297mm",
    resolutionDpi: 600,
    active: true,
    agentId: "a1",
    agentName: "Office agent",
  };
  const summary = {
    ...row,
    pendingJobs: 1,
    lastPrintAt: null,
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    printerHold: "paper_out",
  };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse([row]))
    .mockResolvedValueOnce(jsonResponse([summary]))
    .mockResolvedValueOnce(jsonResponse({ id: "pp1", outcome: "repointed" }))
    .mockResolvedValueOnce(emptyResponse())
    .mockResolvedValueOnce(
      jsonResponse({ target: { id: "pp1", name: "Office" }, refusals: [], ends: [], removes: [] }),
    )
    .mockResolvedValueOnce(
      jsonResponse({ target: { id: "pp1", name: "Office" }, refusals: [], ends: [], removes: [] }),
    );
  const api = new DashboardApi("", fetchImpl);
  expect("setInvoicePrinter" in api).toBe(false);
  expect(await api.listPagePrinters()).toEqual([row]);
  expect(await api.listPagePrinterSummaries()).toEqual([summary]);
  const entry = { agentId: "a2", host: "10.0.0.56", port: 631, path: "/ipp/print" };
  expect(await api.registerPagePrinter({ ...entry, name: "Office" })).toEqual({
    id: "pp1",
    outcome: "repointed",
  });
  await api.updatePagePrinter("pp1", { name: "Back office" });
  await api.getPagePrinterDeleteImpact("pp1");
  await api.deletePagePrinter("pp1");
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/page-printers", "GET", undefined],
    ["/management-api/page-printers?jobSummary=1", "GET", undefined],
    ["/management-api/page-printers", "POST", { ...entry, name: "Office" }],
    ["/management-api/page-printers/pp1", "PATCH", { name: "Back office" }],
    ["/management-api/page-printers/pp1/delete-impact", "GET", undefined],
    ["/management-api/page-printers/pp1", "DELETE", undefined],
  ]);
});

it("requests an office printer's test page and reads its outcome passively", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ id: "tp1", status: "waiting" }))
    .mockResolvedValueOnce(jsonResponse({ id: "tp1", status: "unknown", failureCode: "timeout" }))
    .mockResolvedValueOnce(jsonResponse(null));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.printPagePrinterTestPage("pp1")).toEqual({ id: "tp1", status: "waiting" });
  expect(await api.background.readPagePrinterTestPage("pp1")).toEqual({
    id: "tp1",
    status: "unknown",
    failureCode: "timeout",
  });
  expect(await api.background.readPagePrinterTestPage("pp1")).toBeNull();
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/page-printers/pp1/test-page", "POST", undefined],
    ["/management-api/page-printers/pp1/test-page", "GET", undefined],
    ["/management-api/page-printers/pp1/test-page", "GET", undefined],
  ]);
  const live = (fetchImpl.mock.calls as [string, RequestInit][]).map(([, init]) =>
    new Headers(init.headers).get("x-waitron-live"),
  );
  expect(live).toEqual([null, "1", "1"]);
});

it("A182 profile requests omit canvas selection and preserve the surviving argument order", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "p1" }));
  const api = new DashboardApi("", fetchImpl);
  const lists = { receiptPrinterIds: ["receipt"], paymentSlipPrinterIds: ["slip"] };
  const extras = { startingScreen: "show-station" as const };
  await api.createDeviceProfile("Counter", ["show-station"], "pos", 120, lists, extras);
  await api.copyDeviceProfile("p1", "Copy", ["show-station"], "pos", 240, lists, extras);
  await api.updateDeviceProfile("p1", "Renamed", ["show-station"], "pos", 360, lists, extras);
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/device-profiles",
      "POST",
      {
        name: "Counter",
        capabilities: ["show-station"],
        formFactor: "pos",
        inactivityTimeoutSeconds: 120,
        ...lists,
        ...extras,
      },
    ],
    [
      "/management-api/device-profiles/p1/copy",
      "POST",
      {
        name: "Copy",
        capabilities: ["show-station"],
        formFactor: "pos",
        inactivityTimeoutSeconds: 240,
        ...lists,
        ...extras,
      },
    ],
    [
      "/management-api/device-profiles/p1",
      "PUT",
      {
        name: "Renamed",
        capabilities: ["show-station"],
        formFactor: "pos",
        inactivityTimeoutSeconds: 360,
        ...lists,
        ...extras,
      },
    ],
  ]);
});

it("downloads a staff member's own personal data with the server's file name", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(new Uint8Array([0x50, 0x4b, 0x05, 0x06]), {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": 'attachment; filename="marta-lopez-2026-10-05.zip"',
      },
    }),
  );
  const api = new DashboardApi("", fetchImpl);

  const out = await api.downloadOwnPersonalData();

  expect(out.fileName).toBe("marta-lopez-2026-10-05.zip");
  expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  const [[url, init]] = fetchImpl.mock.calls as [string, RequestInit][];
  expect(url).toBe("/management-api/me/personal-data/export");
  expect(init.method).toBe("GET");
  expect(init.credentials).toBe("include");
  expect(new Headers(init.headers).has("x-waitron-live")).toBe(false);
});

it("downloads another person's personal data by id with the server's file name", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(new Uint8Array([0x50, 0x4b, 0x05, 0x06]), {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": 'attachment; filename="ana-ruiz-2026-10-25.zip"',
      },
    }),
  );
  const api = new DashboardApi("", fetchImpl);

  const out = await api.downloadPersonalData("p 1");

  expect(out.fileName).toBe("ana-ruiz-2026-10-25.zip");
  expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  const [[url, init]] = fetchImpl.mock.calls as [string, RequestInit][];
  expect(url).toBe("/management-api/staff/p%201/personal-data/export");
  expect(init.method).toBe("GET");
  expect(init.credentials).toBe("include");
  expect(new Headers(init.headers).has("x-waitron-live")).toBe(false);
});

it("downloads the ticked visits' copy with the box's file name, and no visit in the address", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(new Uint8Array([0x50, 0x4b, 0x05, 0x06]), {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": 'attachment; filename="bo-li-2026-12-24.zip"',
        "x-waitron-left-out": encodeURIComponent('{"details":["Zoë"],"count":1}'),
      },
    }),
  );
  const customer = { name: "Bo Li", detail: "4321" };
  const person = { name: "Bo Li", detail: "612 345 678" };
  const rows = [person, null].map((each, at) => ({ id: `o${at}`, customer, person: each }));
  const visits = [
    { id: "o0", ...person },
    { id: "o1", name: null, detail: null },
  ];

  const out = await new DashboardApi("", fetchImpl).downloadCustomerCopy(rows as FoundVisitDto[]);

  expect(out).toMatchObject({
    fileName: "bo-li-2026-12-24.zip",
    leftOut: { details: ["Zoë"], count: 1 },
  });
  expect([...new Uint8Array(await out.blob.arrayBuffer())]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  expect(callsOf(fetchImpl)).toEqual([["/management-api/customers/copy", "POST", { visits }]]);
});

it("reads the orders page's staff and printers lists", async () => {
  const staff = { staff: [{ id: "p1", name: null }] };
  const printers = [{ id: "pr1", name: "Bar" }];
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(staff))
    .mockResolvedValueOnce(jsonResponse(printers));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.listOrderStaff()).toEqual(staff);
  expect(await api.getOrderPrinters()).toEqual(printers);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/orders/staff", "GET", undefined],
    ["/management-api/orders/printers", "GET", undefined],
  ]);
});

it("resends a print job on its own printer, pages completed jobs and lists the demo printer's jobs", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ jobId: "j2" }))
    .mockResolvedValueOnce(jsonResponse({ jobs: [], moveOffers: [] }))
    .mockResolvedValueOnce(jsonResponse({ jobs: [], moveOffers: [] }))
    .mockResolvedValueOnce(jsonResponse([]))
    .mockResolvedValueOnce(jsonResponse({ id: "pr1", outcome: "created" }));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.resendPrintJob("j1")).toEqual({ jobId: "j2" });
  await api.listRecentJobs();
  await api.listRecentJobs(2);
  await api.listDemoPrinterJobs();
  const input = {
    name: "Counter printer",
    transport: "usb" as const,
    localKey: "serial",
    profileIds: ["bar"],
    stationIds: ["pass"],
  };
  await api.createPrinter(input);

  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/print-jobs/j1/resend", "POST", undefined],
    ["/management-api/print-jobs?moveOffers=1", "GET", undefined],
    ["/management-api/print-jobs?moveOffers=1&completedPage=2", "GET", undefined],
    ["/management-api/demo-printer/jobs", "GET", undefined],
    ["/management-api/printers", "POST", input],
  ]);
});

it("reads drawer closes for a period and prints one on the chosen printer", async () => {
  const closes = { closes: [] };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(closes))
    .mockResolvedValueOnce(jsonResponse({ jobId: "j9" }));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.getDrawerCloses("2026-11-01", "2026-11-30")).toEqual(closes);
  expect(await api.printDrawerClose("close/1", "pr1")).toEqual({ jobId: "j9" });
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/reports/drawer-closes?from=2026-11-01&to=2026-11-30", "GET", undefined],
    ["/management-api/reports/drawer-closes/close%2F1/print", "POST", { printerId: "pr1" }],
  ]);
});

describe("DashboardApi.getDiskStop", () => {
  it("reads whether the full-disk stop holds", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ stopped: true }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getDiskStop()).toEqual({ stopped: true });
    expect(callsOf(fetchImpl)).toEqual([["/management-api/disk-stop", "GET", undefined]]);
  });

  it("reads whether Go live is under way", async () => {
    const body = { stopped: false, goingLive: true };
    const api = new DashboardApi("", vi.fn().mockResolvedValue(jsonResponse(body)));
    expect(await api.getDiskStop()).toEqual(body);
  });

  it.each([[[]], [{}], [null], [{ stopped: "yes" }]])("treats %j as no stop", async (body) => {
    const api = new DashboardApi("", vi.fn().mockResolvedValue(jsonResponse(body)));
    expect(await api.getDiskStop()).toEqual({ stopped: false });
  });
});

describe("the recovery pack calls", () => {
  it("reads open tasks passively and saves a restaurant dismissal", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json(["email"]))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const active = vi.fn();
    const api = new DashboardApi("", send, undefined, active);
    expect(await api.getStillToDo()).toEqual(["email"]);
    expect(active).not.toHaveBeenCalled();
    await api.dismissTask("email", true);
    expect(callsOf(send)).toEqual([
      ["/management-api/still-to-do", "GET", undefined],
      ["/management-api/still-to-do", "PUT", { row: "email", dismissed: true }],
    ]);
  });

  function packResponse(body: BodyInit, headers: Record<string, string>): Response {
    return new Response(body, { status: 200, headers });
  }

  /** A tiny PDF: its header, one object, its trailer and end mark, with no cross-reference table. */
  const MINIMAL_PDF =
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n";

  /** The current master key, as typed for a copy of the pack. */
  const KEY = "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5";

  it("makes a pack, handing back the PDF, its number and its time", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      packResponse(MINIMAL_PDF, {
        "Content-Type": "application/pdf",
        "X-Waitron-Recovery-Pack": "4",
        "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
      }),
    );
    const api = new DashboardApi("", fetchImpl);

    const made = await api.makeRecoveryPack({ locale: "es", newMasterKey: true });

    expect(made.number).toBe(4);
    expect(made).not.toHaveProperty("key");
    expect(made.madeAt).toBe("2026-10-30T23:30:00.000Z");
    expect(await made.pdf.text()).toBe(MINIMAL_PDF);
    expect(callsOf(fetchImpl)).toEqual([
      ["/api/backup/recovery-pack", "POST", { locale: "es", newMasterKey: true }],
    ]);
  });

  it("hands back the new master key and its name when the box made one", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      packResponse(MINIMAL_PDF, {
        "Content-Type": "application/pdf",
        "X-Waitron-Recovery-Pack": "4",
        "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
        "X-Waitron-Master-Key": "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
        "X-Waitron-Master-Key-Name": encodeURIComponent("2026-11-23 · QZJV"),
      }),
    );
    const api = new DashboardApi("", fetchImpl);

    const made = await api.makeRecoveryPack({ locale: "en", newMasterKey: true });

    expect(made.masterKey).toEqual({
      key: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
      name: "2026-11-23 · QZJV",
    });
  });

  it("prints a copy with the typed master key, sending only the locale and the key", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      packResponse(MINIMAL_PDF, {
        "Content-Type": "application/pdf",
        "X-Waitron-Recovery-Pack": "5",
        "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
      }),
    );

    const made = await new DashboardApi("", fetchImpl).makeRecoveryPack({
      locale: "en",
      masterKey: KEY,
    });

    expect(made.number).toBe(5);
    expect(callsOf(fetchImpl)).toEqual([
      ["/api/backup/recovery-pack", "POST", { locale: "en", masterKey: KEY }],
    ]);
  });

  it("passes the box's wrong-key refusal through with the key's name", async () => {
    const api = new DashboardApi(
      "",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "promotion.break_glass_invalid",
              params: { keyName: "2026-11-23 · QZJV" },
            },
          },
          false,
          403,
        ),
      ),
    );

    await expect(api.makeRecoveryPack({ locale: "en", masterKey: KEY })).rejects.toMatchObject({
      code: "promotion.break_glass_invalid",
      params: { keyName: "2026-11-23 · QZJV" },
      status: 403,
    });
  });

  it("hands back no master key when the box made none", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      packResponse(MINIMAL_PDF, {
        "Content-Type": "application/pdf",
        "X-Waitron-Recovery-Pack": "4",
        "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
      }),
    );
    const made = await new DashboardApi("", fetchImpl).makeRecoveryPack({
      locale: "en",
      masterKey: KEY,
    });
    expect(made).not.toHaveProperty("masterKey");
  });

  it("counts a gateway's own answer as no answer from the box: connection.failed, with no status", async () => {
    const api = new DashboardApi(
      "",
      vi
        .fn()
        .mockResolvedValue(
          new Response("Bad Gateway", { status: 502, headers: { "Content-Type": "text/plain" } }),
        ),
    );

    await expect(api.makeRecoveryPack({ locale: "en", newMasterKey: true })).rejects.toEqual({
      code: "connection.failed",
    });
  });

  it("passes a refusal through with its code", async () => {
    const api = new DashboardApi("", vi.fn().mockResolvedValue(refusal("password.invalid", 401)));

    await expect(api.makeRecoveryPack({ locale: "en", masterKey: KEY })).rejects.toEqual({
      code: "password.invalid",
      status: 401,
    });
  });

  it("reads the status passively and asks for passkey options", async () => {
    const status = { latest: null, cloudMissing: false, keep: null };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(status))
      .mockResolvedValueOnce(
        jsonResponse({ challengeHandle: "h1", options: { challenge: "AQID" } }),
      );
    const api = new DashboardApi("", fetchImpl);

    expect(await api.getRecoveryPackStatus()).toEqual(status);
    expect(await api.freshSignInPasskeyOptions()).toEqual({
      challengeHandle: "h1",
      options: { challenge: "AQID" },
    });

    expect(callsOf(fetchImpl)).toEqual([
      ["/api/backup/recovery-pack", "GET", undefined],
      ["/management-api/session/me/fresh-sign-in/passkey-options", "POST", undefined],
    ]);
    expect(
      fetchImpl.mock.calls.map(([, init]) => new Headers(init.headers).get("x-waitron-live")),
    ).toEqual(["1", null]);
  });

  it("confirms a new master key's pack by sending back the key it showed", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);

    await api.markRecoveryPackReceived(8, "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5");

    expect(callsOf(fetchImpl)).toEqual([
      [
        "/api/backup/recovery-pack/8/received",
        "POST",
        { masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5" },
      ],
    ]);
    expect(new Headers(fetchImpl.mock.calls[0][1].headers).get("content-type")).toBe(
      "application/json",
    );
    expect(new Headers(fetchImpl.mock.calls[0][1].headers).get("x-waitron-live")).toBeNull();
  });

  it("drops a confirm's request when its signal aborts", async () => {
    let sent: AbortSignal | null | undefined;
    const fetchImpl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      sent = init?.signal;
      return new Promise<Response>(() => undefined);
    });
    const api = new DashboardApi("", fetchImpl as typeof fetch);
    const stop = new AbortController();

    const answer = api.markRecoveryPackReceived(
      8,
      "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
      stop.signal,
    );
    await expect.poll(() => fetchImpl.mock.calls.length).toBe(1);
    stop.abort();

    await expect(answer).rejects.toEqual({ code: "connection.cancelled" });
    expect(sent?.aborted).toBe(true);
  });
});

it("confirms fresh sign-in through the shared session endpoint", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
  const api = new DashboardApi("", fetchImpl);
  await api.confirmFreshSignIn({ method: "password", password: "correct password" });
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/session/me/fresh-sign-in",
      "POST",
      { method: "password", password: "correct password" },
    ],
  ]);
});

it.each(["bookings", "payments", "workforce-es"])(
  "sends %s saved-state revision without requesting a restart",
  async (id) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ enabled: false, applied: true, revision: 3 }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.setModuleState(id, false, 2)).toEqual({
      enabled: false,
      applied: true,
      revision: 3,
    });
    expect(callsOf(fetchImpl)).toEqual([
      [`/management-api/modules/${id}/state`, "PUT", { enabled: false, revision: 2 }],
    ]);
  },
);

it("retries only the outside Dashboard switch after fresh sign-in and distinguishes a lost Off reply", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ emailAvailable: true }))
    .mockResolvedValueOnce(refusal("management_session.proof_required", 400))
    .mockResolvedValueOnce(jsonResponse({ outsideDashboardEnabled: true, isRemote: false }))
    .mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }));
  const prompt = vi.fn(async () => true);
  const freshSignIn = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  const api = new DashboardApi("", fetchImpl, undefined, undefined, false, { freshSignIn });
  await expect(api.getOutsideDashboardMail()).resolves.toEqual({
    emailAvailable: true,
  });
  await expect(api.setOutsideDashboard(true)).resolves.toMatchObject({
    outsideDashboardEnabled: true,
  });
  await expect(api.setOutsideDashboard(false, true)).rejects.toMatchObject({
    code: "connection.failed",
  });
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(
    new Headers((fetchImpl.mock.calls[0]![1] as RequestInit).headers).get("x-waitron-live"),
  ).toBe("1");
  const route = "/management-api/cloud/outside-dashboard";
  expect(callsOf(fetchImpl)).toEqual([
    [route + "/mail", "GET", undefined],
    [route, "POST", { enabled: true }],
    [route, "POST", { enabled: true }],
    [route, "POST", { enabled: false }],
  ]);
});

it("sends recovery discovery and both decisions as explicit POSTs with only their selected request", async () => {
  const calls: { url: string; method: string | undefined; body: unknown }[] = [];
  const prompt = vi.fn(async () => true);
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  const api = new DashboardApi(
    "",
    async (url, init) => {
      calls.push({ url: String(url), method: init?.method, body: JSON.parse(String(init?.body)) });
      return calls.length === 1
        ? refusal("management_session.proof_required", 400)
        : jsonResponse({});
    },
    undefined,
    undefined,
    false,
    { freshSignIn: gate },
  );
  await api.readCloudOwnerRecovery();
  await api.decideCloudOwnerRecovery("approve", cloudOwnerRecoveryRequest);
  await api.decideCloudOwnerRecovery("refuse", cloudOwnerRecoveryRequest);
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(calls).toEqual([
    { url: "/management-api/cloud/owner-recovery/read", method: "POST", body: {} },
    { url: "/management-api/cloud/owner-recovery/read", method: "POST", body: {} },
    {
      url: "/management-api/cloud/owner-recovery/approve",
      method: "POST",
      body: { request: cloudOwnerRecoveryRequest },
    },
    {
      url: "/management-api/cloud/owner-recovery/refuse",
      method: "POST",
      body: { request: cloudOwnerRecoveryRequest },
    },
  ]);
});

it("asks for a fresh sign-in and resends Will not return once it is given", async () => {
  const calls: { url: string; method: string | undefined; body: unknown }[] = [];
  const prompt = vi.fn(async () => true);
  const gate = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  const api = new DashboardApi(
    "",
    async (url, init) => {
      calls.push({ url: String(url), method: init?.method, body: JSON.parse(String(init?.body)) });
      return calls.length === 1
        ? refusal("management_session.proof_required", 400)
        : jsonResponse({ operationId: "op", state: "return_abandoned" });
    },
    undefined,
    undefined,
    false,
    { freshSignIn: gate },
  );
  await expect(api.abandonServerReturn("old")).resolves.toEqual({
    operationId: "op",
    state: "return_abandoned",
  });
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(calls).toEqual([
    {
      url: "/management-api/servers/old/return-abandoned",
      method: "POST",
      body: { confirmed: true },
    },
    {
      url: "/management-api/servers/old/return-abandoned",
      method: "POST",
      body: { confirmed: true },
    },
  ]);
});

it("sends set-menu terms and editor commands on their management routes", async () => {
  type Creation = NonNullable<Parameters<DashboardApi["createMenu"]>[1]>;
  expectTypeOf<{ setPrice: string }>().not.toExtend<Creation>();

  const details = {
    id: "set",
    name: "Daily menu",
    names: {},
    price: "14.00",
    dishes: [],
    lines: [],
    courses: [],
    problems: [],
    heldBy: [],
  };
  const terms = {
    kind: "set_menu",
    setPrice: "14.00",
  } as const;
  const menu = {
    id: "set",
    name: "Daily menu",
    active: true,
    kind: "set_menu",
    setPrice: "14.00",
  };
  const line = { count: 1, courseIds: ["main"] };
  const addedLines = [{ id: "line", ...line }];
  const dishes = [{ productId: "dish", excludedVariantIds: ["variant"] }];
  const variants = [{ variantId: "variant", included: true, surcharge: "1.00" }];
  const ref = { kind: "set_menu", menuId: "set" };
  const member = { id: "member", ref, position: 0 };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(menu, true, 201))
    .mockResolvedValueOnce(emptyResponse())
    .mockResolvedValueOnce(jsonResponse(details))
    .mockResolvedValueOnce(jsonResponse({ lines: addedLines }))
    .mockResolvedValueOnce(jsonResponse(details))
    .mockResolvedValueOnce(jsonResponse({ details, addedLines }))
    .mockResolvedValueOnce(jsonResponse({ details, addedLines }))
    .mockResolvedValueOnce(jsonResponse(member, true, 201));
  const api = new DashboardApi("", fetchImpl);

  await expect(api.createMenu("Daily menu", terms)).resolves.toEqual(menu);
  await expect(api.updateMenuDetails("set", { setPrice: "15.00" })).resolves.toBeUndefined();
  await expect(api.readSetMenu("set")).resolves.toEqual(details);
  await expect(api.saveSetMenuLines("set", [line])).resolves.toEqual({ lines: addedLines });
  await expect(api.saveSetMenuVariantChoices("set", "item", variants)).resolves.toEqual(details);
  await expect(api.addSetMenuDishes("set", dishes)).resolves.toEqual({ details, addedLines });
  await expect(api.copySetMenuDishes("set", "other")).resolves.toEqual({ details, addedLines });
  await expect(api.placeSetMenu("root", "set")).resolves.toEqual(member);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/menus", "POST", { name: "Daily menu", ...terms }],
    ["/management-api/menus/set", "PATCH", { setPrice: "15.00" }],
    ["/management-api/menus/set/set-menu", "GET", undefined],
    ["/management-api/menus/set/set-menu/lines", "PUT", { lines: [line] }],
    ["/management-api/menus/set/set-menu/items/item/variants", "PUT", { variants }],
    ["/management-api/menus/set/set-menu/dishes", "POST", { dishes }],
    ["/management-api/menus/set/set-menu/copy-dishes", "POST", { fromMenuId: "other" }],
    ["/management-api/sections/root/members", "POST", { ref }],
  ]);
});

it("reads and saves the venue's printers at their own address", async () => {
  const saved = { receiptPrinterId: "p2", invoicePrinterId: null, revision: 4 };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ ...saved, revision: 3 }))
    .mockResolvedValueOnce(jsonResponse(saved));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.getVenuePrinters()).toEqual({ ...saved, revision: 3 });
  expect(await api.saveVenuePrinters({ ...saved, revision: 3 })).toEqual(saved);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/venue-printers", "GET", undefined],
    ["/management-api/venue-printers", "PUT", { ...saved, revision: 3 }],
  ]);
});

it("uses the tip for the edited amount against the displayed debt", async () => {
  const balance = { outstanding: "1.75" };
  const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(balance));
  const request = { submissionId: "key-1", amount: "1.25", outstanding: "3.00" };
  expect(await new DashboardApi("", fetchImpl).useTip("bill/1", request)).toEqual(balance);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/orders/bill%2F1/use-tip", "POST", request],
  ]);
});

it("reads the bill passively and keeps only the overpayment the person saw", async () => {
  const balance = { overpaid: "5.00" };
  const kept = { overpaid: "0.00", tips: "5.00" };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(balance))
    .mockResolvedValueOnce(jsonResponse(kept));
  const api = new DashboardApi("", fetchImpl);
  const seen = await api.getOrderMoney("bill/1");
  expect(seen).toEqual(balance);
  expect(await api.keepOrderOverpayment("bill/1", "key-1", seen.overpaid)).toEqual(kept);
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/orders/bill%2F1/money", "GET", undefined],
    [
      "/management-api/orders/bill%2F1/overpaid/keep-as-tip",
      "POST",
      { submissionId: "key-1", overpaid: "5.00" },
    ],
  ]);
  expect(
    fetchImpl.mock.calls.map(([, init]) =>
      new Headers((init as RequestInit).headers).get("x-waitron-live"),
    ),
  ).toEqual(["1", null]);
});

it("checks a pending card refund by refund id without submitting another payment refund", async () => {
  const pending = { refund: { id: "refund/3", state: "pending" }, balance: { overpaid: "5.00" } };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(pending))
    .mockResolvedValueOnce(jsonResponse({ outcome: "completed" }));
  const api = new DashboardApi("", fetchImpl);
  const result = await api.refundOrderOverpayment("bill/1", "pay/2", {
    submissionId: "key-2",
    appliedAmount: "3.00",
    reason: "Excess payment",
  });
  expect(result).toEqual(pending);
  expect(await api.resolveOrderRefund("bill/1", result.refund.id)).toEqual({
    outcome: "completed",
  });
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/orders/bill%2F1/payments/pay%2F2/refunds",
      "POST",
      {
        submissionId: "key-2",
        appliedAmount: "3.00",
        tipAmount: "0.00",
        reason: "Excess payment",
        overpaid: true,
      },
    ],
    ["/management-api/orders/bill%2F1/refunds/refund%2F3/resolve", "POST", undefined],
  ]);
});

it("returns a kept tip without requesting a refund of the meal", async () => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse({}));
  const api = new DashboardApi("", fetchImpl);
  await api.refundOrderOverpayment("bill", "card", {
    submissionId: "key",
    keptTip: true,
    tipAmount: "3.00",
    reason: "Tip",
  });
  expect(callsOf(fetchImpl)).toEqual([
    [
      "/management-api/orders/bill/payments/card/refunds",
      "POST",
      {
        submissionId: "key",
        keptTip: true,
        appliedAmount: "0.00",
        tipAmount: "3.00",
        reason: "Tip",
      },
    ],
  ]);
});

describe("Preparation tax ID", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const url = "/management-api/venue-details/tax-id";
  const input = { taxId: "B12345674", expected: "A12345674" };
  const collision = (code: string, reason: string) =>
    jsonResponse({ error: { code, params: { reason } } }, false, 409);

  it("reads availability and retries the same change only after each minute turns", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T09:00:57Z"));
    const state = { available: true };
    const answer = { model: venueDetailsFixture() };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(state))
      .mockResolvedValueOnce(collision("sif.allocation_invalid", "series_collision"))
      .mockResolvedValueOnce(collision("sif.identity_change_waiting", "minute_in_use"))
      .mockResolvedValueOnce(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.taxIdChangeState()).toEqual(state);
    const put = [url, "PUT", input];
    const saved = api.changeTaxId(input);
    await vi.advanceTimersByTimeAsync(2999);
    expect(callsOf(fetchImpl)).toEqual([[url, "GET", undefined], put]);
    await vi.advanceTimersByTimeAsync(2001);
    expect(callsOf(fetchImpl).slice(1)).toEqual([put, put]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await saved).toEqual(answer);
    expect(callsOf(fetchImpl).slice(3)).toEqual([put]);
  });

  it.each([
    ["series_collision", 3, true],
    ["series_collision", 1, false],
    ["history_invalid", 1, true],
  ] as const)(
    "stops after the allowed attempts for %s, %i calls, open %s",
    async (reason, count, open) => {
      vi.useFakeTimers();
      const fetchImpl = vi.fn().mockResolvedValue(collision("sif.allocation_invalid", reason));
      const result = new DashboardApi("", fetchImpl)
        .changeTaxId(input, () => open)
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(await result).toMatchObject(open ? { params: { reason } } : { name: "AbortError" });
      expect(fetchImpl).toHaveBeenCalledTimes(count);
    },
  );
});

it("sends each action, download and read for the item and values the person chose", async () => {
  const file = new Blob(["report"]);
  const fetchImpl = vi.fn().mockImplementation(async () => ({
    ...jsonResponse({ body: { state: "done" } }),
    blob: async () => file,
  }));
  const api = new DashboardApi("", fetchImpl);
  const { signal } = new AbortController();
  await api.terminalRefund("order/1", "12.50");
  await api.moveStuckPrintJobs("bar", "kitchen", ["j1", "j2"]);
  await api.retryEmailFailure("mail/1", "ana@example.com");
  await api.resumePaidMail("pause-1");
  await api.setBoxUpgradePermission({ version: "1.2.3", allow: false });
  await api.clockConfirm({ challengeId: "c1", asShown: true });
  await api.setEquipmentNotNeeded("readers", true);
  await api.checkBackup("secret key", signal);
  await api.startHandover({ operationId: "op/1", destinationNodeId: "spare" });
  expect(await api.handoverStatus("op/1")).toEqual({ state: "done" });
  expect(await api.downloadDailyReport("2026-12-30")).toBe(file);
  await api.getTaxOfficeInvoicePreview("sale/1", signal);
  await api.getContentSuggestions({}, true);
  const stuck = { sourcePrinterId: "bar", targetPrinterId: "kitchen", jobIds: ["j1", "j2"] };
  const reports = "/management-api/reports/daily-close";
  expect(callsOf(fetchImpl)).toEqual([
    ["/management-api/orders/order%2F1/terminal-refund", "POST", { amount: "12.50" }],
    ["/management-api/print-jobs/move-stuck", "POST", stuck],
    ["/management-api/email/failures/mail%2F1/retry", "POST", { recipient: "ana@example.com" }],
    ["/management-api/email/failures/resume", "POST", { pauseId: "pause-1" }],
    ["/api/box/upgrade-permission", "POST", { version: "1.2.3", allow: false }],
    ["/api/box/clock-confirm", "POST", { challengeId: "c1", asShown: true }],
    ["/api/box/equipment", "POST", { kind: "readers", notNeeded: true }],
    ["/api/backup/check", "POST", { masterKey: "secret key" }],
    ["/management-api/handover", "POST", { operationId: "op/1", destinationNodeId: "spare" }],
    ["/api/node/handover/op%2F1", "GET", undefined],
    [`${reports}?businessDay=2026-12-30&download=true`, "GET", undefined],
    ["/management-api/tax-office/invoices/sale%2F1/preview", "GET", undefined],
    ["/management-api/content-suggestions?preview=1", "GET", undefined],
  ]);
});
