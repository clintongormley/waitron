import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, closeReportsDelivered, mountWidget } from "../widgets/test-helpers.js";
import { expectRowMenusOnScreen, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import "./servers-screen.js";
import type { ServersScreen } from "./servers-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { ServerListing } from "../api/servers-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";

const SELF = "11111111-1111-4111-8111-111111111111";
const STANDBY = "22222222-2222-4222-8222-222222222222";
const FORMER = "33333333-3333-4333-8333-333333333333";
const REMOVED = "44444444-4444-4444-8444-444444444444";
const BLANK = "55555555-5555-4555-8555-555555555555";

const listing: ServerListing = {
  term: 3,
  nodes: [
    {
      nodeId: SELF,
      contactUrl: "https://till.venue.example",
      standing: "serving-primary",
      isSelf: true,
      removable: false,
      canClear: false,
      requiresRetirementConfirmation: false,
      returnOutstanding: false,
      needsResetStatement: false,
      reset: null,
      canReset: false,
      canWipeWithLoss: false,
      returnScenario: null,
      recoveredRecordsBackup: null,
    },
    {
      nodeId: STANDBY,
      contactUrl: "https://standby.venue.example:8443",
      standing: "serving-secondary",
      isSelf: false,
      removable: true,
      canClear: false,
      requiresRetirementConfirmation: false,
      returnOutstanding: false,
      needsResetStatement: false,
      reset: null,
      canReset: false,
      canWipeWithLoss: false,
      returnScenario: null,
      recoveredRecordsBackup: null,
    },
    {
      nodeId: FORMER,
      contactUrl: "https://old.venue.example",
      standing: "sell-only",
      isSelf: false,
      removable: false,
      canClear: false,
      requiresRetirementConfirmation: false,
      returnOutstanding: false,
      needsResetStatement: false,
      reset: null,
      canReset: false,
      canWipeWithLoss: false,
      returnScenario: null,
      recoveredRecordsBackup: null,
    },
    {
      nodeId: REMOVED,
      contactUrl: "",
      standing: "evicted",
      isSelf: false,
      removable: false,
      canClear: true,
      requiresRetirementConfirmation: false,
      returnOutstanding: false,
      needsResetStatement: false,
      reset: null,
      canReset: false,
      canWipeWithLoss: false,
      returnScenario: null,
      recoveredRecordsBackup: null,
    },
  ],
};

const afterRemoval: ServerListing = {
  term: 4,
  nodes: listing.nodes.map((n) =>
    n.nodeId === STANDBY ? { ...n, standing: "evicted", removable: false, canClear: true } : n,
  ),
};

function stubApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}): DashboardApi {
  return {
    listServers: vi.fn().mockResolvedValue(listing),
    removeServer: vi.fn().mockResolvedValue({ removed: true, term: 4 }),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: ServersScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  const table = el.shadowRoot!.querySelector("wt-data-table");
  if (table) await table.updateComplete;
}

async function mount(api = stubApi()): Promise<ServersScreen> {
  const { el } = await mountWidget<ServersScreen>("dashboard-servers-screen", { api });
  await flush(el);
  return el;
}

function tableRoot(el: ServersScreen): ShadowRoot {
  return el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
}

function inTable(el: ServersScreen, testId: string): HTMLElement | null {
  return tableRoot(el).querySelector<HTMLElement>(`[data-test="${testId}"]`);
}

type DeleteDialog = HTMLElementTagNameMap["wt-delete-dialog"];

function deletion(el: ServersScreen, action: "remove" | "clear"): DeleteDialog {
  return el.shadowRoot!.querySelector<DeleteDialog>(
    `wt-delete-dialog[data-test=${action}-dialog]`,
  )!;
}

const dialog = (el: ServersScreen) => deletion(el, "remove");
const modalOf = (question: DeleteDialog) => question.shadowRoot!.querySelector("wt-modal")!;
const deleteButton = (question: DeleteDialog, kind: "confirm" | "cancel") =>
  question.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test=delete-${kind}]`,
  )!;

function rowMenu(
  el: ServersScreen,
  nodeId: string,
): HTMLElementTagNameMap["wt-row-actions"] | null {
  return tableRoot(el).querySelector(`tr[data-row-key="${nodeId}"] wt-row-actions`);
}

function menuTrigger(el: ServersScreen, nodeId: string): HTMLButtonElement {
  return rowMenu(el, nodeId)!.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
}

/** A confirmation's one message about a refused action, from the action row in its footer. */
async function messageIn(confirmation: DeleteDialog): Promise<string | null> {
  return (
    (await formMessageOf(modalOf(confirmation).querySelector("wt-form-actions")!))?.textContent ??
    null
  );
}

async function openRemove(el: ServersScreen, nodeId = STANDBY): Promise<void> {
  menuTrigger(el, nodeId).click();
  const remove = rowMenu(el, nodeId)!.querySelector<HTMLElement>(`[data-test="remove-${nodeId}"]`)!;
  remove.click();
  await flush(el);
}

async function confirmRemove(el: ServersScreen): Promise<void> {
  deleteButton(dialog(el), "confirm").click();
  await flush(el);
  await flush(el);
}

beforeEach(async () => {
  await page.viewport(1280, 900);
  setLocale("en");
  sessionStorage.clear();
});
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

describe("resetting this box", () => {
  it.each([
    ["demo", true, "available", false],
    ["prepare", true, "available", false],
    ["live", true, "available", null],
    ["demo", false, "available", null],
    ["demo", true, undefined, null],
    ["demo", true, "remove_other_boxes", true],
    ["prepare", true, "joined_another_box", true],
    ["prepare", true, "local_address_required", true],
  ] as const)(
    "shows the correct row action in %s with Manage boxes %s and status %s",
    async (onboardingIntent, canPromote, resetThisBox, disabled) => {
      const api = stubApi({ listServers: async () => ({ ...listing, resetThisBox }) });
      const { el } = await mountWidget<ServersScreen>("dashboard-servers-screen", {
        api,
        canPromote,
        onboardingIntent,
      });
      await flush(el);
      const action = rowMenu(el, SELF)?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "wt-button[data-test=reset-this-box]",
      );
      expect(action?.disabled ?? null).toBe(disabled);
      expect(rowMenu(el, STANDBY)?.querySelector("[data-test=reset-this-box]")).toBeNull();
    },
  );
});

describe("servers screen list", () => {
  it.each([
    ["ca-ES", "Treu del local", "Treu de la llista"],
    ["ca-ES-valencia", "Trau del local", "Trau de la llista"],
  ] as const)(
    "names the server row actions from the setup instructions in %s",
    async (locale, remove, clear) => {
      setLocale(locale);
      const el = await mount();
      expect(el.shadowRoot?.querySelector("h1")?.textContent?.trim()).toBe("Servidors");
      expect(inTable(el, `role-${REMOVED}`)?.textContent?.trim()).toBe("Retirat");
      expect(
        rowMenu(el, STANDBY)?.querySelector(`[data-test="remove-${STANDBY}"]`)?.textContent?.trim(),
      ).toBe(remove);
      expect(
        rowMenu(el, REMOVED)?.querySelector(`[data-test="clear-${REMOVED}"]`)?.textContent?.trim(),
      ).toBe(clear);
    },
  );

  it.each([
    ["en-GB", "Main box", "Spare box"],
    ["es-ES", "Servidor principal", "Servidor de reserva"],
  ] as const)(
    "names the main and spare boxes on their Servers rows in %s",
    async (locale, main, spare) => {
      setLocale(locale);
      const el = await mount();
      expect(inTable(el, `role-${SELF}`)!.textContent!.trim()).toBe(main);
      expect(inTable(el, `role-${STANDBY}`)!.textContent!.trim()).toBe(spare);
    },
  );

  it("names each machine's role in words and marks which one is this box", async () => {
    const el = await mount();
    expect(inTable(el, `role-${SELF}`)!.textContent!.trim()).toBe(t("servers.standing.primary"));
    expect(inTable(el, `role-${STANDBY}`)!.textContent!.trim()).toBe(t("servers.standing.standby"));
    expect(inTable(el, `role-${FORMER}`)!.textContent!.trim()).toBe(
      t("servers.standing.sell_only"),
    );
    expect(inTable(el, `role-${REMOVED}`)!.textContent!.trim()).toBe(t("servers.standing.removed"));
    // Four different words, so a screen that printed one word for every row fails above.
    expect(
      new Set(
        ["primary", "standby", "sell_only", "removed"].map((s) =>
          t(`servers.standing.${s}` as Parameters<typeof t>[0]),
        ),
      ).size,
    ).toBe(4);

    expect(inTable(el, `self-${SELF}`)!.textContent!.trim()).toBe(t("servers.this_server"));
    for (const other of [STANDBY, FORMER, REMOVED]) expect(inTable(el, `self-${other}`)).toBeNull();
  });

  it("shows each address, and a translated placeholder where a machine gave none", async () => {
    const el = await mount();
    expect(inTable(el, `address-${STANDBY}`)!.textContent!.trim()).toBe(
      "https://standby.venue.example:8443",
    );
    expect(inTable(el, `address-${REMOVED}`)!.textContent!.trim()).toBe(t("servers.no_address"));
  });

  it("offers Remove, in a row menu, only on the rows the server says can be removed", async () => {
    const el = await mount();
    expect(rowMenu(el, STANDBY)!.querySelector(`[data-test="remove-${STANDBY}"]`)).not.toBeNull();
    expect(rowMenu(el, FORMER)).toBeNull();
    // The removed row keeps a menu, because the server marks it clearable.
    for (const other of [SELF, FORMER, REMOVED]) expect(inTable(el, `remove-${other}`)).toBeNull();
  });

  it("offers a QR code for the main box and the spare, and opens the row's QR code", async () => {
    const el = await mount();
    for (const other of [FORMER, REMOVED]) expect(inTable(el, `switch-label-${other}`)).toBeNull();
    const order = [...rowMenu(el, STANDBY)!.querySelectorAll("wt-button")].map((button) =>
      button.getAttribute("data-test"),
    );
    expect(order.indexOf(`switch-label-${STANDBY}`)).toBeLessThan(
      order.indexOf(`remove-${STANDBY}`),
    );
    for (const [nodeId, address] of [
      [SELF, "https://till.venue.example"],
      [STANDBY, "https://standby.venue.example:8443"],
    ] as const) {
      menuTrigger(el, nodeId).click();
      const item = rowMenu(el, nodeId)!.querySelector<HTMLElement>(
        `[data-test="switch-label-${nodeId}"]`,
      )!;
      expect(item.textContent!.trim()).toBe(t("servers.switch_label"));
      item.click();
      await flush(el);
      const label = el.shadowRoot!.querySelector("dashboard-switch-label")!;
      expect(label.address).toBe(address);
      expect(label.opener).toBe(menuTrigger(el, nodeId));
      label.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
      await flush(el);
      expect(el.shadowRoot!.querySelector("dashboard-switch-label")).toBeNull();
    }
  });

  it.each([
    ["ca-ES", "Imprimeix"],
    ["ca-ES-valencia", "Imprimix"],
  ])("names a till in the printed QR instructions in %s", async (locale, print) => {
    setLocale(locale);
    const el = await mount();
    menuTrigger(el, STANDBY).click();
    rowMenu(el, STANDBY)
      ?.querySelector<HTMLElement>(`[data-test="switch-label-${STANDBY}"]`)
      ?.click();
    await flush(el);
    const label = el.shadowRoot?.querySelector("dashboard-switch-label");
    await label?.updateComplete;
    const printButton = label?.shadowRoot?.querySelector("[data-test=print-switch-label]");
    expect([
      label?.shadowRoot?.textContent?.includes("amb qualsevol caixa o mòbil"),
      printButton?.textContent?.trim(),
    ]).toEqual([true, print]);
  });

  it("names the address in the row menu's accessible name", async () => {
    const el = await mount();
    const menu = rowMenu(el, STANDBY)!;
    expect(menu.getAttribute("label")).toBe(
      `${t("servers.actions")}: https://standby.venue.example:8443`,
    );
    expect(menuTrigger(el, STANDBY).getAttribute("aria-label")).toBe(menu.getAttribute("label"));
    const item = menu.querySelector("wt-button")!;
    await item.updateComplete;
    expect(getComputedStyle(item.shadowRoot!.querySelector("button")!).justifyContent).toBe(
      "start",
    );
  });

  it.each(["en", "es-ES"] as const)(
    "words the menu item and the confirm button with the same verb, in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mount();
      const item = rowMenu(el, STANDBY)!.querySelector(`[data-test="remove-${STANDBY}"]`)!;
      await openRemove(el);
      expect(dialog(el).open).toBe(true);
      const confirm = deleteButton(dialog(el), "confirm");
      expect(item.textContent!.trim()).toBe(t("servers.remove"));
      expect(confirm.textContent!.trim()).toBe(t("servers.remove"));
    },
  );

  it("words Remove from venue as Retirar del local in Spanish, matching the rest of the screen", () => {
    expect(es["servers.remove"]).toBe("Retirar del local");
    expect(es["servers.remove"]).not.toBe(es["action.remove"]);
  });

  it("marks this box with the shared neutral badge on the wide table", async () => {
    const el = await mount();
    const tag = inTable(el, `self-${SELF}`)!;
    expect(tag.matches('wt-lozenge[tone="neutral"]')).toBe(true);
    expect(tag.textContent?.trim()).toBe("This box");
    const spare = inTable(el, `address-${STANDBY}`)!;
    const ownHeight = tag.closest("tr")!.getBoundingClientRect().height;
    const spareHeight = spare.closest("tr")!.getBoundingClientRect().height;
    expect(Math.abs(ownHeight - spareHeight)).toBeLessThanOrEqual(1);
  });

  it("shows the empty message when this box holds no list", async () => {
    const el = await mount(
      stubApi({
        listServers: vi.fn().mockResolvedValue({ term: null, nodes: [] }),
      }),
    );
    expect(tableRoot(el).textContent).toContain(t("servers.empty"));
  });

  it("shows a manager the not-permitted message rather than a list", async () => {
    const el = await mount(
      stubApi({
        listServers: vi
          .fn()
          .mockRejectedValue({ code: "authorization.not_permitted", status: 403 }),
      }),
    );
    const alert = tableRoot(el).querySelector("[role=alert]");
    expect(alert!.textContent).toContain(codeMessage("authorization.not_permitted"));
  });

  it("refreshes the list when the membership chart changes elsewhere", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    expect(inTable(el, `remove-${STANDBY}`)).not.toBeNull();
    vi.mocked(api.listServers).mockResolvedValue(afterRemoval);
    liveData.invalidate([{ type: "node_membership", id: "changed-elsewhere" }]);
    await vi.waitFor(async () => {
      await flush(el);
      expect(inTable(el, `role-${STANDBY}`)!.textContent!.trim()).toBe(
        t("servers.standing.removed"),
      );
    });
    expect(api.listServers).toHaveBeenCalledTimes(2);
  });
  it("omits the list description and shows no machine number on any row", async () => {
    const el = await mount();
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("servers.title"));
    expect(el.shadowRoot!.querySelector(".intro")).toBeNull();
    for (const id of [SELF, STANDBY, FORMER, REMOVED]) {
      const row = tableRoot(el).querySelector(`tr[data-row-key="${id}"]`)!;
      expect(row.textContent).not.toContain("Machine");
      expect(row.textContent).not.toContain(id.slice(0, 8));
    }
  });

  it("keeps the Spanish heading without the description", async () => {
    setLocale("es-ES");
    const el = await mount();
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("servers.title"));
    expect(el.shadowRoot!.querySelector(".intro")).toBeNull();
  });

  it("names a removable box with no address as having none, on the row menu and in the confirmation", async () => {
    const withBlank: ServerListing = {
      term: 3,
      nodes: [
        ...listing.nodes,
        {
          nodeId: BLANK,
          contactUrl: "",
          standing: "serving-secondary",
          isSelf: false,
          removable: true,
          canClear: false,
          requiresRetirementConfirmation: false,
          returnOutstanding: false,
          needsResetStatement: false,
          reset: null,
          canReset: false,
          canWipeWithLoss: false,
          returnScenario: null,
          recoveredRecordsBackup: null,
        },
      ],
    };
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(withBlank) }));
    expect(rowMenu(el, BLANK)!.getAttribute("label")).toBe(
      `${t("servers.actions")}: ${t("servers.no_address")}`,
    );
    expect(inTable(el, `switch-label-${BLANK}`)).toBeNull();
    await openRemove(el, BLANK);
    const body = dialog(el).textContent!.replace(/\s+/g, " ");
    expect(body).toContain(t("servers.no_address"));
    expect(body).not.toContain("55555555");
  });

  it("says only the main box can remove or clear boxes", async () => {
    const onStandby: ServerListing = {
      term: 3,
      nodes: listing.nodes.map((n) => ({
        ...n,
        isSelf: n.nodeId === STANDBY,
        removable: false,
        canClear: false,
        requiresRetirementConfirmation: false,
      })),
    };
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(onStandby) }));
    expect(el.shadowRoot!.querySelector("[data-test=not-primary]")!.textContent!.trim()).toBe(
      "Only the main box can remove boxes or clear them from the list.",
    );
  });

  it("says the same when no listed machine is this box", async () => {
    const notListed: ServerListing = {
      term: 3,
      nodes: listing.nodes.map((n) => ({ ...n, isSelf: false, removable: false, canClear: false })),
    };
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(notListed) }));
    expect(el.shadowRoot!.querySelector("[data-test=not-primary]")).not.toBeNull();
  });

  it("gives no not-primary note on the primary, on an empty list, or after a load failure", async () => {
    const onPrimary = await mount();
    expect(onPrimary.shadowRoot!.querySelector("[data-test=not-primary]")).toBeNull();
    cleanupWidgets();
    // `listServers` answers an empty list whenever no chart is held, primary or not.
    const empty = await mount(
      stubApi({
        listServers: vi.fn().mockResolvedValue({ term: null, nodes: [] }),
      }),
    );
    expect(empty.shadowRoot!.querySelector("[data-test=not-primary]")).toBeNull();
    cleanupWidgets();
    const failed = await mount(
      stubApi({ listServers: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    );
    expect(failed.shadowRoot!.querySelector("[data-test=not-primary]")).toBeNull();
  });
});

it("retries a failed server list read once and shows the recovered boxes", async () => {
  let finish!: (value: ServerListing) => void;
  const api = stubApi({
    listServers: vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockImplementationOnce(
        () =>
          new Promise<ServerListing>((resolve) => {
            finish = resolve;
          }),
      ),
  });
  const el = await mount(api);
  const alert = tableRoot(el).querySelector('[role="alert"]');
  expect(alert?.textContent?.trim()).toBe("Can't reach the box.");
  const retry = tableRoot(el).querySelector<HTMLElement>("[data-first-read-retry]");
  expect(retry?.textContent?.trim()).toBe("Try again");
  retry!.click();
  retry!.click();
  await flush(el);
  expect(api.listServers).toHaveBeenCalledTimes(2);

  finish(listing);
  await flush(el);
  expect(tableRoot(el).querySelector('[role="alert"]')).toBeNull();
  expect(inTable(el, `address-${STANDBY}`)?.textContent?.trim()).toBe(
    "https://standby.venue.example:8443",
  );
});

it("keeps the previous boxes when a live refresh fails and redraws after Try again", async () => {
  const liveData = new LiveData();
  const listServers = vi.fn().mockResolvedValue(listing);
  const el = await mount(Object.assign(stubApi({ listServers }), { liveData }));
  listServers.mockRejectedValueOnce({ code: "connection.timed_out" });
  liveData.refresh();
  const retry = () =>
    tableRoot(el).querySelector<HTMLElement>('[data-stage="unreachable"] [data-first-read-retry]');
  await expect.poll(retry).not.toBeNull();
  expect(inTable(el, `address-${STANDBY}`)).not.toBeNull();
  listServers.mockResolvedValueOnce({ ...listing, nodes: listing.nodes.slice(0, 1) });
  retry()!.click();
  await expect.poll(() => inTable(el, `address-${STANDBY}`)).toBeNull();
  expect(retry()).toBeNull();
});

describe("servers screen removal", () => {
  it("opens a confirmation naming the address, and Remove posts that machine's id then refreshes", async () => {
    const api = stubApi({
      listServers: vi.fn().mockResolvedValue({
        ...listing,
        spare: {
          peerNodeId: STANDBY,
          generation: null,
          state: "unknown",
          appliedTXID: null,
          uploadedTXID: null,
          lagMs: null,
          lastAppliedAt: null,
          clockAt: null,
        },
      }),
    });
    const el = await mount(api);
    expect(inTable(el, `follow-${STANDBY}`)).not.toBeNull();
    await openRemove(el);
    expect(dialog(el).open).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-test=remove-address]")!.textContent!.trim()).toBe(
      "https://standby.venue.example:8443",
    );
    expect(dialog(el).textContent).toContain("Nothing on the box itself changes.");
    expect(dialog(el).textContent).not.toContain(t("servers.wipe_stands"));
    expect(api.removeServer).not.toHaveBeenCalled();

    vi.mocked(api.listServers).mockResolvedValue({ ...afterRemoval, spare: null });
    await confirmRemove(el);
    expect(inTable(el, `follow-${STANDBY}`)).toBeNull();
    expect(api.removeServer).toHaveBeenCalledExactlyOnceWith(STANDBY);
    expect(api.listServers).toHaveBeenCalledTimes(2);
    expect(dialog(el).open).toBe(false);
    expect(inTable(el, `role-${STANDBY}`)!.textContent!.trim()).toBe(t("servers.standing.removed"));
    expect(inTable(el, `remove-${STANDBY}`)).toBeNull();
    expect(rowMenu(el, STANDBY)!.querySelector(`[data-test="clear-${STANDBY}"]`)).not.toBeNull();
  });

  it("returns focus to the row's menu when the confirmation is cancelled or dismissed", async () => {
    const el = await mount();
    for (const close of [
      () => deleteButton(dialog(el), "cancel").click(),
      () =>
        dialog(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true })),
    ]) {
      // Real clicks, because a click is what moves focus onto the Remove item the popover then hides.
      await userEvent.click(menuTrigger(el, STANDBY));
      await userEvent.click(inTable(el, `remove-${STANDBY}`)!);
      await flush(el);
      expect(dialog(el).open).toBe(true);
      close();
      await flush(el);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(dialog(el).open).toBe(false);
      expect(rowMenu(el, STANDBY)!.shadowRoot!.activeElement).toBe(menuTrigger(el, STANDBY));
      menuTrigger(el, STANDBY).blur();
      expect(rowMenu(el, STANDBY)!.shadowRoot!.activeElement).toBeNull();
    }
  });

  it("moves focus to the screen's heading after a removal, even when the refresh lands after the dialog closes", async () => {
    const api = stubApi();
    const el = await mount(api);
    // Real clicks, because a click is what moves focus onto the Remove item the popover then hides.
    await userEvent.click(menuTrigger(el, STANDBY));
    await userEvent.click(inTable(el, `remove-${STANDBY}`)!);
    await flush(el);
    // A refresh slower than the dialog's close, as a real network's can be.
    vi.mocked(api.listServers).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(afterRemoval), 200)),
    );
    await userEvent.click(deleteButton(dialog(el), "confirm"));
    await vi.waitFor(async () => {
      await flush(el);
      expect(dialog(el).open).toBe(false);
      expect(inTable(el, `remove-${STANDBY}`)).toBeNull();
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
    });
  });

  it("Cancel closes the confirmation without posting anything", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openRemove(el);
    deleteButton(dialog(el), "cancel").click();
    await flush(el);
    await closeReportsDelivered();
    await flush(el);
    expect(dialog(el).open).toBe(false);
    expect(api.removeServer).not.toHaveBeenCalled();
  });

  it("dismissing the confirmation with Escape posts nothing", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openRemove(el);
    dialog(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(dialog(el).open).toBe(false);
    expect(api.removeServer).not.toHaveBeenCalled();
  });

  it.each([
    "membership.node_not_found",
    "membership.not_primary",
    "membership.node_is_primary",
    "membership.reset_statement_required",
    "membership.standby_joined",
    "membership.write_contended",
    "handover.return_outstanding",
  ])("shows the refusal %s in its own words inside the confirmation", async (code) => {
    const api = stubApi({ removeServer: vi.fn().mockRejectedValue({ code, status: 409 }) });
    const el = await mount(api);
    await openRemove(el);
    await confirmRemove(el);
    expect(dialog(el).open).toBe(true);
    const actions = modalOf(dialog(el)).querySelector("wt-form-actions")!;
    const message = await formMessageOf(actions);
    expect(message?.textContent).toBe(codeMessage(code));
    expect(modalOf(dialog(el)).shadowRoot!.querySelector(".footer")!.contains(message)).toBe(true);
    expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(dialog(el).textContent).not.toContain(codeMessage(code));
    expect(codeMessage(code)).not.toBe(codeMessage("server.internal"));
    // A refused write is not a load failure: the list stays as it was.
    expect(tableRoot(el).querySelector("[role=alert]")).toBeNull();
    expect(api.listServers).toHaveBeenCalledTimes(1);
  });

  it("a removal that succeeded but whose refresh failed closes the confirmation and reports a load failure", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openRemove(el);
    vi.mocked(api.listServers).mockRejectedValue({ code: "connection.failed" });
    await confirmRemove(el);
    expect(api.removeServer).toHaveBeenCalledOnce();
    expect(dialog(el).open).toBe(false);
    expect(await messageIn(dialog(el))).toBeNull();
    const alert = tableRoot(el).querySelector('[data-stage="unreachable"] [role=alert]');
    expect(alert?.textContent?.trim()).toBe("Can't reach the box.");
    expect(inTable(el, `address-${STANDBY}`)).not.toBeNull();
    expect(inTable(el, `remove-${STANDBY}`)).toBeNull();
  });

  it("a second press while the removal is in flight posts once", async () => {
    let finish!: (value: { removed: boolean; term: number }) => void;
    const api = stubApi({
      removeServer: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const el = await mount(api);
    await openRemove(el);
    const confirm = deleteButton(dialog(el), "confirm");
    confirm.click();
    confirm.click();
    await flush(el);
    expect(api.removeServer).toHaveBeenCalledOnce();
    finish({ removed: true, term: 4 });
    await flush(el);
  });

  it("Escape pressed while the removal is in flight keeps the confirmation open, so its refusal is still shown", async () => {
    let refuse!: (error: unknown) => void;
    const api = stubApi({
      removeServer: vi.fn(
        () =>
          new Promise((_, reject) => {
            refuse = reject;
          }),
      ),
    });
    const el = await mount(api);
    await openRemove(el);
    deleteButton(dialog(el), "confirm").click();
    await flush(el);
    await userEvent.keyboard("{Escape}");
    await closeReportsDelivered();
    await flush(el);
    const native = modalOf(dialog(el)).shadowRoot!.querySelector("dialog")!;
    expect(native.open).toBe(true);
    refuse({ code: "membership.standby_joined" });
    await flush(el);
    expect(native.open).toBe(true);
    expect(dialog(el).open).toBe(true);
    expect(await messageIn(dialog(el))).toBe(codeMessage("membership.standby_joined"));
  });

  it("clears an earlier refusal when the confirmation is opened again", async () => {
    const api = stubApi({
      removeServer: vi.fn().mockRejectedValue({ code: "membership.standby_joined" }),
    });
    const el = await mount(api);
    await openRemove(el);
    await confirmRemove(el);
    expect(await messageIn(dialog(el))).not.toBeNull();
    deleteButton(dialog(el), "cancel").click();
    await flush(el);
    await openRemove(el);
    expect(await messageIn(dialog(el))).toBeNull();
  });
});

describe("servers screen retiring a joined spare", () => {
  const joined: ServerListing = {
    ...listing,
    nodes: listing.nodes.map((n) =>
      n.nodeId === STANDBY ? { ...n, requiresRetirementConfirmation: true } : n,
    ),
  };
  const DECLARED = { spareSwitchedOff: true, noParallelRecovery: true };
  const DECLARATIONS = ["declare-switched-off", "declare-no-recovery"] as const;

  function declaration(el: ServersScreen, name: string): HTMLElementTagNameMap["wt-switch"] | null {
    return dialog(el).querySelector(`wt-switch[data-test=${name}]`);
  }

  async function declare(el: ServersScreen, name: string): Promise<void> {
    declaration(el, name)!.shadowRoot!.querySelector("input")!.click();
    await flush(el);
  }

  function confirmButton(el: ServersScreen): HTMLElementTagNameMap["wt-button"] {
    return deleteButton(dialog(el), "confirm");
  }

  it.each([
    [listing, []],
    [
      joined,
      [
        "This spare is switched off",
        "Nobody is restoring this venue from a backup or switching it to another box right now",
      ],
    ],
  ])("asks for the declarations only on a row the server flags", async (rows, labels) => {
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(rows) }));
    await openRemove(el);
    expect(DECLARATIONS.map((name) => declaration(el, name)?.label).filter(Boolean)).toEqual(
      labels,
    );
    expect(dialog(el).querySelector("[data-test=declare-explanation]")?.textContent?.trim()).toBe(
      labels.length > 0
        ? "Confirm that this spare is switched off, and that nobody is restoring this venue from a backup or switching it to another box right now."
        : undefined,
    );
  });

  it("marks missing declarations on Remove and sends only after both are ticked", async () => {
    const api = stubApi({ listServers: vi.fn().mockResolvedValue(joined) });
    const el = await mount(api);
    await openRemove(el);
    expect(confirmButton(el).disabled).toBe(false);
    await confirmRemove(el);
    expect(api.removeServer).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(declaration(el, DECLARATIONS[0]));
    for (const name of DECLARATIONS) {
      expect(declaration(el, name)!.required).toBe(true);
      expect(declaration(el, name)!.invalid).toBe(true);
      expect(confirmButton(el).disabled).toBe(true);
      expect(confirmButton(el).variant).toBe("secondary");
      await declare(el, name);
      expect(declaration(el, name)!.invalid).toBe(false);
    }
    expect(confirmButton(el).disabled).toBe(false);
    expect(confirmButton(el).variant).toBe("danger");
    vi.mocked(api.listServers).mockResolvedValue(afterRemoval);
    await confirmRemove(el);
    expect(api.removeServer).toHaveBeenCalledExactlyOnceWith(STANDBY, DECLARED);
    expect(dialog(el).open).toBe(false);
  });

  it("asks for them when the spare finished joining after the list was read", async () => {
    const api = stubApi({
      removeServer: vi
        .fn()
        .mockRejectedValueOnce({ code: "membership.standby_joined", status: 409 })
        .mockResolvedValueOnce({ removed: true, term: 4 }),
    });
    const el = await mount(api);
    await openRemove(el);
    await confirmRemove(el);
    expect(await messageIn(dialog(el))).toBe(codeMessage("membership.standby_joined"));
    expect(DECLARATIONS.map((name) => declaration(el, name)?.checked)).toEqual([false, false]);
    expect(DECLARATIONS.map((name) => declaration(el, name)?.invalid)).toEqual([false, false]);
    expect(confirmButton(el).disabled).toBe(false);
    await confirmRemove(el);
    expect(api.removeServer).toHaveBeenCalledOnce();
    expect(confirmButton(el).disabled).toBe(true);
    for (const name of DECLARATIONS) await declare(el, name);
    await confirmRemove(el);
    expect(vi.mocked(api.removeServer).mock.calls).toEqual([[STANDBY], [STANDBY, DECLARED]]);
    expect(dialog(el).open).toBe(false);
  });

  it("Cancel forgets the ticks, so the next confirmation starts unticked", async () => {
    const api = stubApi({ listServers: vi.fn().mockResolvedValue(joined) });
    const el = await mount(api);
    await openRemove(el);
    await confirmRemove(el);
    for (const name of DECLARATIONS) await declare(el, name);
    deleteButton(dialog(el), "cancel").click();
    await flush(el);
    await openRemove(el);
    expect(DECLARATIONS.map((name) => declaration(el, name)?.checked)).toEqual([false, false]);
    expect(confirmButton(el).disabled).toBe(false);
    expect(api.removeServer).not.toHaveBeenCalled();
  });

  it("words the declarations in Spanish", () => {
    expect(
      [
        "servers.declare_switched_off",
        "servers.declare_no_recovery",
        "servers.declare_explanation",
      ].map((key) => es[key as keyof typeof es]),
    ).toEqual([
      "Este servidor de reserva está apagado",
      "Nadie está restaurando este local desde una copia de seguridad ni pasándolo a otro servidor en este momento",
      "Confirma que este servidor de reserva está apagado y que nadie está restaurando este local desde una copia de seguridad ni pasándolo a otro servidor en este momento.",
    ]);
    expect(codeMessage("membership.standby_joined", "es")).toBe(
      "No se ha retirado el servidor de reserva. No se ha confirmado que esté apagado y que no haya una restauración o un cambio a otro servidor en curso.",
    );
    expect(codeMessage("membership.standby_joined", "en")).toBe(
      "The spare was not removed. There is no confirmation that it is off and that no restore or switch to another box is in progress.",
    );
  });
});

describe("servers screen clearing", () => {
  // The server marks `canClear` only on a removed row, and only while this server is the primary.
  const clearable: ServerListing = {
    term: 4,
    nodes: listing.nodes.map((n) => ({ ...n, canClear: n.nodeId === REMOVED })),
  };
  const afterClearing: ServerListing = {
    term: 5,
    nodes: clearable.nodes.filter((n) => n.nodeId !== REMOVED),
  };

  function clearApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}): DashboardApi {
    return stubApi({
      listServers: vi.fn().mockResolvedValue(clearable),
      clearServer: vi.fn().mockResolvedValue({ cleared: true, term: 5 }),
      ...overrides,
    });
  }

  const clearDialog = (el: ServersScreen) => deletion(el, "clear");

  async function openClear(el: ServersScreen, nodeId = REMOVED): Promise<void> {
    menuTrigger(el, nodeId).click();
    rowMenu(el, nodeId)!.querySelector<HTMLElement>(`[data-test="clear-${nodeId}"]`)!.click();
    await flush(el);
  }

  async function confirmClear(el: ServersScreen): Promise<void> {
    expect(clearDialog(el).open).toBe(true);
    deleteButton(clearDialog(el), "confirm").click();
    await flush(el);
    await flush(el);
  }

  it.each(["remove", "clear"] as const)(
    "warns that %s does not cancel an ordered wipe",
    async (action) => {
      const id = action === "remove" ? FORMER : REMOVED;
      const nodes = listing.nodes.map((row) =>
        row.nodeId === id
          ? { ...row, removable: action === "remove", reset: "ordered" as const }
          : row,
      );
      const el = await mount(
        stubApi({ listServers: vi.fn().mockResolvedValue({ ...listing, nodes }) }),
      );
      if (action === "remove") await openRemove(el, id);
      else await openClear(el, id);
      const warning = deletion(el, action).querySelector(
        `[data-test=${action}-warning]`,
      )!.textContent!;
      expect(warning).toContain("This does not cancel the wipe you requested.");
      expect(warning).not.toContain("Nothing on the box itself changes.");
      if (action === "clear") expect(warning).toContain(t("servers.clear_explanation"));
    },
  );

  it("keeps the reset statement without promising what an ordered wipe will do", async () => {
    const nodes = listing.nodes.map((row) =>
      row.nodeId === FORMER
        ? { ...row, removable: true, needsResetStatement: true, reset: "ordered" as const }
        : row,
    );
    const el = await mount(
      stubApi({ listServers: vi.fn().mockResolvedValue({ ...listing, nodes }) }),
    );
    await openRemove(el, FORMER);
    const dialog = deletion(el, "remove");
    const body = dialog.textContent!;
    expect(dialog.querySelector("[data-test=reset-statement]")?.getAttribute("label")).toBe(
      t("servers.reset_statement"),
    );
    expect(body).not.toContain(t("servers.wipe_stands"));
    expect(body).not.toContain(t("servers.remove_unchanged"));
  });

  it("offers Clear, in a row menu, only on the rows the server marks clearable", async () => {
    const el = await mount(clearApi());
    expect(rowMenu(el, REMOVED)!.querySelector(`[data-test="clear-${REMOVED}"]`)).not.toBeNull();
    expect(rowMenu(el, REMOVED)!.querySelector(`[data-test="remove-${REMOVED}"]`)).toBeNull();
    for (const other of [SELF, STANDBY, FORMER]) expect(inTable(el, `clear-${other}`)).toBeNull();
    expect(rowMenu(el, STANDBY)!.querySelector(`[data-test="remove-${STANDBY}"]`)).not.toBeNull();
  });

  it("offers no Clear on a removed row the server does not mark clearable", async () => {
    const notClearable: ServerListing = {
      term: 4,
      nodes: clearable.nodes.map((n) => ({ ...n, canClear: false })),
    };
    const el = await mount(clearApi({ listServers: vi.fn().mockResolvedValue(notClearable) }));
    expect(inTable(el, `role-${REMOVED}`)!.textContent!.trim()).toBe(t("servers.standing.removed"));
    expect(rowMenu(el, REMOVED)).toBeNull();
    expect(inTable(el, `clear-${REMOVED}`)).toBeNull();
  });

  it("opens a confirmation naming the machine, and Clear posts that machine's id then refreshes", async () => {
    const api = clearApi({
      listServers: vi.fn().mockResolvedValue({
        ...clearable,
        spare: {
          peerNodeId: STANDBY,
          generation: null,
          state: "unknown",
          appliedTXID: null,
          uploadedTXID: null,
          lagMs: null,
          lastAppliedAt: null,
          clockAt: null,
        },
      }),
    });
    const el = await mount(api);
    expect(inTable(el, `follow-${STANDBY}`)).not.toBeNull();
    await openClear(el);
    expect(clearDialog(el).open).toBe(true);
    expect(dialog(el).open).toBe(false);
    expect(modalOf(clearDialog(el)).heading).toBe(t("servers.clear_title"));
    const body = clearDialog(el).textContent!.replace(/\s+/g, " ");
    expect(body).toContain(t("servers.no_address"));
    expect(body).not.toContain("44444444");
    expect(body).toContain(t("servers.clear_explanation"));
    expect(body).not.toContain(t("servers.wipe_stands"));
    expect(api.clearServer).not.toHaveBeenCalled();

    vi.mocked(api.listServers).mockResolvedValue({ ...afterClearing, spare: null });
    await confirmClear(el);
    expect(inTable(el, `follow-${STANDBY}`)).toBeNull();
    expect(api.clearServer).toHaveBeenCalledExactlyOnceWith(REMOVED);
    expect(api.removeServer).not.toHaveBeenCalled();
    expect(api.listServers).toHaveBeenCalledTimes(2);
    expect(clearDialog(el).open).toBe(false);
    expect(inTable(el, `role-${REMOVED}`)).toBeNull();
  });

  it("says in both languages that clearing frees the place and the main box refuses the old identity", () => {
    expect(en["servers.clear_title"]).toBe("Clear this removed box from the list?");
    expect(es["servers.clear_title"]).toBe("¿Quitar este servidor retirado de la lista?");
    expect(en["servers.clear_explanation"]).toContain("frees the place");
    expect(en["servers.clear_explanation"]).toContain(
      "If it tries to come back under its old identity, this main box refuses it",
    );
    for (const key of ["servers.clear_explanation"] as const) {
      expect(en[key]).toContain("To use that box again, reset it and add it as a new spare.");
      expect(es[key]).toContain(
        "Para volver a usar ese servidor, restablécelo y añádelo como un nuevo servidor de reserva.",
      );
      expect(en[key]).not.toContain("join from scratch");
      expect(es[key]).not.toContain("unirse de nuevo desde el principio");
    }
    expect(es["servers.clear_explanation"]).toContain("libera el sitio");
    expect(es["servers.clear_explanation"]).toContain(
      "Si intenta volver con su identidad anterior, este servidor principal lo rechaza",
    );
  });

  it.each(["en", "es-ES"] as const)(
    "words the menu item and the confirm button with the same verb, unlike Remove's, in %s",
    async (locale) => {
      setLocale(locale);
      const el = await mount(clearApi());
      const item = rowMenu(el, REMOVED)!.querySelector(`[data-test="clear-${REMOVED}"]`)!;
      await openClear(el);
      const confirm = deleteButton(clearDialog(el), "confirm");
      expect(item.textContent!.trim()).toBe(t("servers.clear"));
      expect(confirm.textContent!.trim()).toBe(t("servers.clear"));
      expect(t("servers.clear")).not.toBe(t("servers.remove"));
      const warning = clearDialog(el).shadowRoot!.querySelector("[data-irreversible]");
      expect(warning?.textContent).toBe(
        locale === "en" ? "This can't be undone." : "Esta acción no se puede deshacer.",
      );
    },
  );

  it.each([
    "membership.node_not_found",
    "membership.not_primary",
    "membership.node_is_primary",
    "membership.node_not_removed",
    "membership.chart_too_large",
    "membership.cleared_list_full",
    "membership.revoked_duplicate",
    "membership.revoked_node_listed",
    "membership.write_contended",
  ])("shows the refusal %s in its own words inside the confirmation", async (code) => {
    const api = clearApi({ clearServer: vi.fn().mockRejectedValue({ code, status: 409 }) });
    const el = await mount(api);
    await openClear(el);
    await confirmClear(el);
    expect(clearDialog(el).open).toBe(true);
    const actions = modalOf(clearDialog(el)).querySelector("wt-form-actions")!;
    const message = await formMessageOf(actions);
    expect(message?.textContent).toBe(codeMessage(code));
    expect(modalOf(clearDialog(el)).shadowRoot!.querySelector(".footer")!.contains(message)).toBe(
      true,
    );
    expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(clearDialog(el).textContent).not.toContain(codeMessage(code));
    expect(codeMessage(code)).not.toBe(codeMessage("server.internal"));
    expect(await messageIn(dialog(el))).toBeNull();
    // A refused write is not a load failure: the list stays as it was.
    expect(tableRoot(el).querySelector("[role=alert]")).toBeNull();
    expect(api.listServers).toHaveBeenCalledTimes(1);
  });

  it("a clearing that succeeded but whose refresh failed closes the confirmation and reports a load failure", async () => {
    const api = clearApi();
    const el = await mount(api);
    await openClear(el);
    vi.mocked(api.listServers).mockRejectedValue({ code: "connection.failed" });
    await confirmClear(el);
    expect(api.clearServer).toHaveBeenCalledOnce();
    expect(clearDialog(el).open).toBe(false);
    expect(await messageIn(clearDialog(el))).toBeNull();
    const alert = tableRoot(el).querySelector('[data-stage="unreachable"] [role=alert]');
    expect(alert?.textContent?.trim()).toBe("Can't reach the box.");
  });

  it("Cancel closes the confirmation without posting anything, and focus returns to the row's menu", async () => {
    const api = clearApi();
    const el = await mount(api);
    await userEvent.click(menuTrigger(el, REMOVED));
    await userEvent.click(inTable(el, `clear-${REMOVED}`)!);
    await flush(el);
    expect(clearDialog(el).open).toBe(true);
    deleteButton(clearDialog(el), "cancel").click();
    await flush(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(clearDialog(el).open).toBe(false);
    expect(api.clearServer).not.toHaveBeenCalled();
    expect(rowMenu(el, REMOVED)!.shadowRoot!.activeElement).toBe(menuTrigger(el, REMOVED));
  });

  it("moves focus to the screen's heading after clearing, because the row is gone", async () => {
    const api = clearApi();
    const el = await mount(api);
    await userEvent.click(menuTrigger(el, REMOVED));
    await userEvent.click(inTable(el, `clear-${REMOVED}`)!);
    await flush(el);
    vi.mocked(api.listServers).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(afterClearing), 200)),
    );
    await userEvent.click(deleteButton(clearDialog(el), "confirm"));
    await vi.waitFor(async () => {
      await flush(el);
      expect(clearDialog(el).open).toBe(false);
      expect(inTable(el, `role-${REMOVED}`)).toBeNull();
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
    });
  });

  it("a second press while the clearing is in flight posts once", async () => {
    let finish!: (value: { cleared: boolean; term: number }) => void;
    const api = clearApi({
      clearServer: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const el = await mount(api);
    await openClear(el);
    const confirm = deleteButton(clearDialog(el), "confirm");
    confirm.click();
    confirm.click();
    await flush(el);
    expect(api.clearServer).toHaveBeenCalledOnce();
    finish({ cleared: true, term: 5 });
    await flush(el);
  });

  it("does not carry a refused removal's message into the clear confirmation", async () => {
    const api = clearApi({
      removeServer: vi.fn().mockRejectedValue({ code: "membership.standby_joined" }),
    });
    const el = await mount(api);
    await openRemove(el);
    await confirmRemove(el);
    expect(await messageIn(dialog(el))).not.toBeNull();
    deleteButton(dialog(el), "cancel").click();
    await flush(el);
    await openClear(el);
    expect(clearDialog(el).open).toBe(true);
    expect(await messageIn(clearDialog(el))).toBeNull();
  });

  it("a Remove confirmation's close, reported after Clear has opened, leaves the Clear confirmation open", async () => {
    const el = await mount(clearApi());
    await openRemove(el);
    const removeReported = new Promise((resolve) =>
      modalOf(dialog(el)).addEventListener("wt-close", resolve, { once: true }),
    );
    deleteButton(dialog(el), "cancel").click();
    await el.updateComplete;
    await openClear(el);
    await removeReported;
    modalOf(dialog(el)).dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true }),
    );
    await flush(el);
    expect(clearDialog(el).open).toBe(true);
  });
});

describe("servers screen at phone width", () => {
  const phoneListing: ServerListing = {
    term: 3,
    nodes: [
      listing.nodes[0]!,
      {
        ...listing.nodes[1]!,
        contactUrl:
          "https://standby-server-in-the-back-office-of-the-restaurant.venue.example:8443",
      },
    ],
  };
  it.each([
    ["en-GB", 1],
    ["es-ES", 2],
  ])(
    "keeps the spare box port together and fits the standing at 390 px (%s)",
    async (locale, maxLines) => {
      await page.viewport(390, 844);
      setLocale(locale);
      const contactUrl = "https://back-office.waitron.local:8443";
      const { el, host } = await mountWidget<ServersScreen>("dashboard-servers-screen", {
        api: stubApi({
          listServers: vi.fn().mockResolvedValue({
            ...phoneListing,
            nodes: [phoneListing.nodes[0]!, { ...phoneListing.nodes[1]!, contactUrl }],
          }),
        }),
      });
      host.style.width = "356px";
      await flush(el);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
      const address = inTable(el, `address-${STANDBY}`)!;
      const portText = [...address.childNodes].find((node) => node.textContent?.endsWith("8443"))!;
      const port = document.createRange();
      port.selectNodeContents(portText);
      port.setStart(portText, port.endOffset - 4);
      expect(port.getClientRects()).toHaveLength(1);
      const role = document.createRange();
      role.selectNodeContents(inTable(el, `role-${STANDBY}`)!);
      expect(role.getClientRects().length).toBeLessThanOrEqual(maxLines);
      expect(inTable(el, `self-${SELF}`)?.matches('wt-lozenge[tone="neutral"]')).toBe(true);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "keeps addresses, standing and menus on screen at 300 px with larger text (%s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        await page.viewport(300, 844);
        expect(window.innerWidth).toBe(300);
        const { el, host } = await mountWidget<ServersScreen>("dashboard-servers-screen", {
          api: stubApi({ listServers: vi.fn().mockResolvedValue(phoneListing) }),
        });
        host.style.setProperty("--wt-font-size-sm", "var(--wt-font-size-lg)");
        host.style.setProperty("--wt-font-size-md", "var(--wt-font-size-xl)");
        const family = getComputedStyle(host).getPropertyValue("--wt-font-family");
        expect(family).not.toBe("");
        host.style.setProperty("--wt-font-family", `Verdana, ${family}`);
        await flush(el);
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
        const rows = table.shadowRoot!.querySelectorAll('[part="phone-row"]');
        expect(rows[1]!.querySelector('[part="phone-row-title"] a')?.getAttribute("href")).toBe(
          phoneListing.nodes[1]!.contactUrl,
        );
        expect(rows[1]!.querySelector('[part="phone-row-end"]')?.textContent?.trim()).toBe(
          t("servers.standing.standby"),
        );
        const scroll = table.shadowRoot!.querySelector(".scroll")!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        expectRowMenusOnScreen(table, 2, "wt-row-actions", false);
      } finally {
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );
});

it("shows cached spare delay, last copy without switch instructions through passive refresh", async () => {
  const liveData = new LiveData();
  const spare = {
    peerNodeId: STANDBY,
    generation: "gen-1-main-20261114T120000Z",
    state: "following" as const,
    appliedTXID: "0000000000000001",
    uploadedTXID: "0000000000000002",
    lagMs: 61000,
    lastAppliedAt: "2026-11-14T12:00:00.000Z",
    clockAt: null,
  };
  const api = Object.assign(
    stubApi({ listServers: vi.fn().mockResolvedValue({ ...listing, spare }) }),
    { liveData },
  );
  const el = await mount(api);
  const copy = () => inTable(el, `follow-${STANDBY}`);
  expect(copy()!.textContent).toContain("61\u00a0s behind");
  expect(copy()!.textContent).toContain("Last copy received");
  expect(copy()!.textContent).not.toContain("A switch first brings this spare's copy up to date.");
  expect(copy()!.getAttribute("data-state")).toBe("attention");
  expect(inTable(el, `follow-${SELF}`)).toBeNull();
  vi.mocked(api.listServers).mockResolvedValue({ ...listing, spare: { ...spare, lagMs: 3000 } });
  liveData.refresh();
  await vi.waitFor(async () => {
    await flush(el);
    expect(copy()!.textContent).toContain("3\u00a0s behind");
  });
  expect(copy()!.getAttribute("data-state")).toBe("ok");
  for (const state of ["rebuilding", "unknown"] as const) {
    vi.mocked(api.listServers).mockResolvedValue({
      ...listing,
      spare: { ...spare, state, lagMs: null },
    });
    liveData.refresh();
    await vi.waitFor(async () => {
      await flush(el);
      expect(copy()!.textContent).toContain(
        state === "rebuilding"
          ? "Rebuilding the copy"
          : "The box cannot tell how recent the copy is",
      );
    });
  }
  vi.mocked(api.listServers).mockResolvedValue({ ...listing, spare: null });
  liveData.refresh();
  await vi.waitFor(async () => {
    await flush(el);
    expect(copy()).toBeNull();
  });
});

describe("servers screen order, addresses and the replaced box", () => {
  const SECOND_SPARE = "66666666-6666-4666-8666-666666666666";
  const SCRIPTED = "77777777-7777-4777-8777-777777777777";
  const NO_SLASHES = "88888888-8888-4888-8888-888888888888";
  const byId = (id: string) => listing.nodes.find((n) => n.nodeId === id)!;

  function rowOrder(el: ServersScreen): string[] {
    return [...tableRoot(el).querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].map(
      (row) => row.dataset.rowKey!,
    );
  }

  it("lists the main box first, then spares in the order sent, then replaced, then removed", async () => {
    const sent: ServerListing = {
      ...listing,
      nodes: [
        byId(REMOVED),
        byId(FORMER),
        byId(STANDBY),
        { ...byId(STANDBY), nodeId: SECOND_SPARE, contactUrl: "https://second.venue.example" },
        byId(SELF),
      ],
    };
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(sent) }));
    expect(rowOrder(el)).toEqual([SELF, STANDBY, SECOND_SPARE, FORMER, REMOVED]);
  });

  it("makes an http or https address a link that opens in a new tab", async () => {
    const el = await mount(
      stubApi({
        listServers: vi.fn().mockResolvedValue({
          ...listing,
          nodes: [
            ...listing.nodes,
            { ...byId(STANDBY), nodeId: SECOND_SPARE, contactUrl: "http://192.168.1.20:8080" },
          ],
        }),
      }),
    );
    for (const [id, href] of [
      [SELF, "https://till.venue.example"],
      [SECOND_SPARE, "http://192.168.1.20:8080"],
    ] as const) {
      const address = inTable(el, `address-${id}`)!;
      expect(address.textContent!.trim()).toBe(href);
      const link = address.closest("a")!;
      expect(link.getAttribute("href")).toBe(href);
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
    }
  });

  it("paints a linked address in the brand text colour, unlike a plain address", async () => {
    const el = await mount(
      stubApi({
        listServers: vi.fn().mockResolvedValue({
          ...listing,
          nodes: [
            ...listing.nodes,
            { ...byId(STANDBY), nodeId: SCRIPTED, contactUrl: "javascript:alert(1)" },
          ],
        }),
      }),
    );
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-primary-text)";
    el.shadowRoot!.append(probe);
    const brand = getComputedStyle(probe).color;
    probe.remove();
    expect(getComputedStyle(inTable(el, `address-${SELF}`)!).color).toBe(brand);
    expect(getComputedStyle(inTable(el, `address-${SCRIPTED}`)!).color).not.toBe(brand);
  });

  it("leaves a missing address and a non-web address as plain text", async () => {
    const el = await mount(
      stubApi({
        listServers: vi.fn().mockResolvedValue({
          ...listing,
          nodes: [
            ...listing.nodes,
            { ...byId(STANDBY), nodeId: SCRIPTED, contactUrl: "javascript:alert(1)" },
            { ...byId(STANDBY), nodeId: NO_SLASHES, contactUrl: "https:spare.example" },
          ],
        }),
      }),
    );
    expect(inTable(el, `address-${REMOVED}`)!.textContent!.trim()).toBe(t("servers.no_address"));
    expect(inTable(el, `address-${SCRIPTED}`)!.textContent!.trim()).toBe("javascript:alert(1)");
    expect(inTable(el, `address-${NO_SLASHES}`)!.textContent!.trim()).toBe("https:spare.example");
    for (const id of [REMOVED, SCRIPTED, NO_SLASHES]) {
      expect(inTable(el, `address-${id}`)!.closest("a")).toBeNull();
      expect(tableRoot(el).querySelector(`tr[data-row-key="${id}"] a`)).toBeNull();
    }
  });

  const returning: ServerListing = {
    ...listing,
    nodes: listing.nodes.map((n) => (n.nodeId === FORMER ? { ...n, returnOutstanding: true } : n)),
  };

  it("names a replaced box as not selling and, while it still owes its records, says to keep it on, with the guide link", async () => {
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(returning) }));
    expect(inTable(el, `role-${FORMER}`)!.textContent!.trim()).toBe("Replaced; not selling");
    const note = inTable(el, `replaced-note-${FORMER}`)!;
    expect(note.textContent).toContain(
      "Keep it switched on while it returns its invoice records and working hours.",
    );
    const link = note.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/help/en/servers#handed-over");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(link.textContent!.trim()).toBe(t("help.guide_link"));
    for (const id of [SELF, STANDBY, REMOVED])
      expect(inTable(el, `replaced-note-${id}`)).toBeNull();
  });

  it("drops the keep-it-on line when the listing says the replaced box owes no return", async () => {
    const el = await mount();
    expect(inTable(el, `role-${FORMER}`)!.textContent!.trim()).toBe("Replaced; not selling");
    expect(inTable(el, `replaced-note-${FORMER}`)).toBeNull();
  });

  it("words the replaced box in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(returning) }));
    expect(inTable(el, `role-${FORMER}`)!.textContent!.trim()).toBe("Sustituido; no vende");
    const note = inTable(el, `replaced-note-${FORMER}`)!;
    expect(note.textContent).toContain(
      "Mantenlo encendido mientras devuelve sus registros de facturación y horas trabajadas.",
    );
    expect(note.querySelector("a")!.getAttribute("href")).toBe("/help/es/servers#handed-over");
  });
});

it("Cancel pressed while the removal is in flight keeps the confirmation open for its answer", async () => {
  let refuse!: (error: unknown) => void;
  const api = stubApi({
    removeServer: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
  });
  const el = await mount(api);
  await openRemove(el);
  deleteButton(dialog(el), "confirm").click();
  await flush(el);
  deleteButton(dialog(el), "cancel").click();
  await flush(el);
  expect(dialog(el).open).toBe(true);
  refuse({ code: "membership.standby_joined" });
  await flush(el);
  expect(await messageIn(dialog(el))).toBe(codeMessage("membership.standby_joined"));
});
