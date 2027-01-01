import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import "./servers-screen.js";
import type { ServersScreen } from "./servers-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { BoxJoinCheck, ServerListing } from "../api/servers-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { formatRecentMinute } from "../date-utils.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { es, regionalDashboardCatalogues, type StringKey } from "../i18n/strings.js";
import { LiveData } from "@waitron/dashboard-kit";

const REQUEST = "66666666-6666-4666-8666-666666666666";

const primaryRow = {
  nodeId: "11111111-1111-4111-8111-111111111111",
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
} as const;

const asking = {
  id: REQUEST,
  address: "192.168.1.23",
  askedAt: "2026-11-21T10:00:00.000Z",
  startedAgain: false,
  newConfirmed: false,
};

const listing = (joinRequests = [asking]): ServerListing => ({
  term: 3,
  nodes: [primaryRow],
  joinRequests,
});

const checked: BoxJoinCheck = { code: "482913", newConfirmed: true };
const unconfirmed: BoxJoinCheck = { code: "482913", newConfirmed: false };

function stubApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}): DashboardApi {
  return {
    listServers: vi.fn().mockResolvedValue(listing()),
    checkBoxJoin: vi.fn().mockResolvedValue(checked),
    approveBoxJoin: vi.fn().mockResolvedValue(undefined),
    dismissBoxJoin: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: ServersScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function mount(api = stubApi()): Promise<ServersScreen> {
  const { el } = await mountWidget<ServersScreen>("dashboard-servers-screen", { api });
  await flush(el);
  return el;
}

const find = (el: ServersScreen, test: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);

const joinDialog = (el: ServersScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
    "wt-dialog[data-test=join-dialog]",
  )!;

const dialogButton = (el: ServersScreen, test: string) =>
  joinDialog(el).querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test="${test}"]`);

async function add(el: ServersScreen): Promise<void> {
  dialogButton(el, "join-add")!.click();
  await flush(el);
  await flush(el);
}

async function message(el: ServersScreen): Promise<string | null> {
  const actions = joinDialog(el).querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? null;
}

async function check(el: ServersScreen): Promise<void> {
  find(el, `join-check-${REQUEST}`)!.click();
  await flush(el);
  await flush(el);
}

afterEach(cleanupWidgets);

describe("a box asking to join, on the Servers screen", () => {
  it("lists the request with its address, and the started-again line only when set", async () => {
    const el = await mount();
    expect(find(el, `join-row-${REQUEST}`)!.textContent).toContain(
      "A box at 192.168.1.23 is asking to join",
    );
    expect(find(el, `join-started-again-${REQUEST}`)).toBeNull();
    expect(find(el, `join-check-${REQUEST}`)!.textContent).toContain("Check");
    expect(find(el, `join-dismiss-${REQUEST}`)!.textContent).toContain("Dismiss");
    expect(find(el, `join-dismiss-${REQUEST}`)!.nextElementSibling).toBe(
      find(el, `join-check-${REQUEST}`),
    );

    const again = await mount(
      stubApi({
        listServers: vi.fn().mockResolvedValue(listing([{ ...asking, startedAgain: true }])),
      }),
    );
    expect(find(again, `join-started-again-${REQUEST}`)!.textContent!.trim()).toBe(
      "This box started again. Compare only the code it shows now.",
    );
  });

  it("shows no requests section when nobody is asking", async () => {
    const el = await mount(stubApi({ listServers: vi.fn().mockResolvedValue(listing([])) }));
    expect(find(el, "join-requests")).toBeNull();
  });

  it("Check reads the request, then shows its one code and asks whether the new box shows it", async () => {
    const api = stubApi();
    const el = await mount(api);
    await check(el);
    expect(api.checkBoxJoin).toHaveBeenCalledWith(REQUEST);
    expect(joinDialog(el).open).toBe(true);
    expect(find(el, "join-code")!.textContent!.trim()).toBe("482\u00a0913");
    expect(find(el, "join-question")!.textContent!.trim()).toBe("Does the new box show this code?");
    expect(find(el, "join-dialog-address")!.textContent).toContain("192.168.1.23");
    expect(dialogButton(el, "join-no")!.textContent!.trim()).toBe("No");
    expect(dialogButton(el, "join-no")!.slot).toBe("secondary");
    expect(dialogButton(el, "join-add")!.textContent!.trim()).toBe("Add as spare");
    expect(dialogButton(el, "join-add")!.variant).toBe("primary");
    expect(dialogButton(el, "join-close")).toBeNull();
    expect(joinDialog(el).querySelector('[role="group"]')).toBeNull();
    expect(joinDialog(el).textContent).not.toMatch(/wrong tap|ends the request/);
  });

  it.each(["gl-ES", "eu-ES"] as const)(
    "shows the request address and code confirmation in %s",
    async (locale) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const words: Partial<Record<StringKey, string>> = regionalDashboardCatalogues[locale];
        const el = await mount();
        expect(el.shadowRoot?.querySelector("h1")?.textContent?.trim()).toBe(words["nav.servers"]);
        expect(find(el, `join-row-${REQUEST}`)?.textContent).toContain(
          words["servers.join_asking"]?.replace("{address}", "192.168.1.23"),
        );
        await check(el);
        const prompt = find(el, "join-question")?.textContent?.trim();
        expect(prompt).toBe(words["servers.join_match_prompt"]);
        expect(find(el, "join-code")?.textContent?.trim()).toBe("482\u00a0913");
      } finally {
        setLocale(previous);
      }
    },
  );

  it("No in the dialog ends the request, closes the dialog and reads the list again", async () => {
    const listServers = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValue(listing([]));
    const api = stubApi({ listServers });
    const el = await mount(api);
    await check(el);
    dialogButton(el, "join-no")!.click();
    await flush(el);
    await flush(el);
    expect(api.dismissBoxJoin).toHaveBeenCalledWith(REQUEST);
    expect(joinDialog(el).open).toBe(false);
    expect(listServers).toHaveBeenCalledTimes(2);
  });

  it("a refused No says why inside the dialog, which stays open", async () => {
    const api = stubApi({
      dismissBoxJoin: vi.fn().mockRejectedValue({ code: "mirror.join_in_progress", status: 409 }),
    });
    const el = await mount(api);
    await check(el);
    dialogButton(el, "join-no")!.click();
    await flush(el);
    await flush(el);
    expect(joinDialog(el).open).toBe(true);
    expect(await message(el)).toBe("This box's copy is already being prepared.");
  });

  it("Add as spare on a request the new box has confirmed approves at once, with no code", async () => {
    const api = stubApi();
    const el = await mount(api);
    await check(el);
    await add(el);
    expect(api.approveBoxJoin).toHaveBeenCalledTimes(1);
    expect(api.approveBoxJoin).toHaveBeenCalledWith(REQUEST);
    expect(find(el, "join-approved")!.textContent!.trim()).toBe(
      "Added. The new box finishes joining while its join page is open.",
    );
    expect(find(el, "join-code")).toBeNull();
    expect(dialogButton(el, "join-add")).toBeNull();
    expect(dialogButton(el, "join-close")).not.toBeNull();
    expect(api.listServers).toHaveBeenCalledTimes(2);
  });

  it("Add as spare on a request the live list shows confirmed approves at once", async () => {
    const liveData = new LiveData();
    const background = {
      listServers: vi.fn().mockResolvedValue(listing([{ ...asking, newConfirmed: true }])),
    };
    const api = stubApi({
      liveData,
      background,
      checkBoxJoin: vi.fn().mockResolvedValue(unconfirmed),
    });
    const el = await mount(api);
    await check(el);
    liveData.invalidate([{ type: "box_joins" }]);
    await vi.waitFor(() => expect(background.listServers).toHaveBeenCalled());
    await flush(el);
    expect(api.approveBoxJoin).not.toHaveBeenCalled();
    await add(el);
    expect(api.approveBoxJoin).toHaveBeenCalledWith(REQUEST);
    expect(find(el, "join-waiting")).toBeNull();
  });

  describe("Add as spare before the new box chose Join", () => {
    async function waiting(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}) {
      const liveData = new LiveData();
      const background = { listServers: vi.fn().mockResolvedValue(listing()) };
      const api = stubApi({
        liveData,
        background,
        checkBoxJoin: vi.fn().mockResolvedValue(unconfirmed),
        ...overrides,
      });
      const el = await mount(api);
      await check(el);
      await add(el);
      const update = async (rows = [{ ...asking, newConfirmed: true }]) => {
        const before = background.listServers.mock.calls.length;
        background.listServers.mockResolvedValue(listing(rows));
        liveData.invalidate([{ type: "box_joins" }]);
        await vi.waitFor(() =>
          expect(background.listServers.mock.calls.length).toBeGreaterThan(before),
        );
        await flush(el);
        await flush(el);
      };
      return { api, el, update };
    }

    it("sends nothing, says to choose Join on the new box, and keeps No and Close usable", async () => {
      const { api, el } = await waiting();
      expect(api.approveBoxJoin).not.toHaveBeenCalled();
      const line = find(el, "join-waiting")!;
      expect(line.textContent!.trim()).toBe("Now choose Join on the new box.");
      expect(line.getAttribute("role")).toBe("status");
      expect(find(el, "join-question")).toBeNull();
      expect(find(el, "join-code")!.textContent!.trim()).toBe("482\u00a0913");
      expect(dialogButton(el, "join-add")).toBeNull();
      expect(dialogButton(el, "join-no")!.disabled).toBe(false);
      expect(dialogButton(el, "join-close")!.disabled).toBe(false);
      expect(joinDialog(el).dismissible).toBe(true);
    });

    it("adds the box once, opening no sign-in prompt, when a live update shows it confirmed", async () => {
      const { api, el, update } = await waiting();
      await update([asking]);
      expect(api.approveBoxJoin).not.toHaveBeenCalled();
      await update();
      expect(api.approveBoxJoin).toHaveBeenCalledTimes(1);
      expect(api.approveBoxJoin).toHaveBeenCalledWith(REQUEST, { askForSignIn: false });
      expect(find(el, "join-approved")!.textContent!.trim()).toBe(
        "Added. The new box finishes joining while its join page is open.",
      );
      await update();
      expect(api.approveBoxJoin).toHaveBeenCalledTimes(1);
    });

    it("No while waiting ends the request and adds nothing afterwards", async () => {
      const { api, el, update } = await waiting();
      dialogButton(el, "join-no")!.click();
      await flush(el);
      await flush(el);
      expect(api.dismissBoxJoin).toHaveBeenCalledWith(REQUEST);
      expect(joinDialog(el).open).toBe(false);
      await update();
      expect(api.approveBoxJoin).not.toHaveBeenCalled();
    });

    it("a failed No drops the pending add, so a later Yes adds nothing and Add as spare is offered again", async () => {
      const { api, el, update } = await waiting({
        dismissBoxJoin: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      });
      dialogButton(el, "join-no")!.click();
      await flush(el);
      await flush(el);
      expect(api.dismissBoxJoin).toHaveBeenCalledWith(REQUEST);
      expect(joinDialog(el).open).toBe(true);
      expect(await message(el)).not.toBeNull();
      await update();
      expect(api.approveBoxJoin).not.toHaveBeenCalled();
      expect(find(el, "join-waiting")).toBeNull();
      expect(dialogButton(el, "join-add")).not.toBeNull();
    });

    it("leaving the screen while a poll is out sends no add when that poll shows the Yes", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        let release!: (value: ServerListing) => void;
        const background = {
          listServers: vi.fn(() => new Promise<ServerListing>((resolve) => (release = resolve))),
        };
        const api = stubApi({ background, checkBoxJoin: vi.fn().mockResolvedValue(unconfirmed) });
        const el = await mount(api);
        await check(el);
        await add(el);
        expect(find(el, "join-waiting")).not.toBeNull();
        vi.advanceTimersByTime(5000);
        await flush(el);
        expect(background.listServers).toHaveBeenCalledTimes(1);
        el.remove();
        release(listing([{ ...asking, newConfirmed: true }]));
        await flush(el);
        await flush(el);
        expect(api.approveBoxJoin).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("says the request ended, and adds nothing, when the live list no longer holds it", async () => {
      const { api, el, update } = await waiting();
      await update([]);
      expect(find(el, "join-waiting")).toBeNull();
      expect(find(el, "join-code")).toBeNull();
      expect(dialogButton(el, "join-add")).toBeNull();
      expect(await message(el)).toBe(
        "This box is no longer asking to join: it was added from another page, it ran out of time, or someone chose No or Start again.",
      );
      await update();
      expect(api.approveBoxJoin).not.toHaveBeenCalled();
      expect(await message(el)).toBe(
        "This box is no longer asking to join: it was added from another page, it ran out of time, or someone chose No or Start again.",
      );
    });

    it("closing the dialog before the update means nothing is added after it, even if reopened", async () => {
      const { api, el, update } = await waiting();
      dialogButton(el, "join-close")!.click();
      await flush(el);
      expect(joinDialog(el).open).toBe(false);
      await update([asking]);
      await check(el);
      expect(find(el, "join-question")).not.toBeNull();
      await update();
      expect(api.approveBoxJoin).not.toHaveBeenCalled();
      expect(find(el, "join-question")).not.toBeNull();
    });

    it("an automatic add refused for a stale sign-in shows the refusal and Add as spare again", async () => {
      const { api, el, update } = await waiting();
      vi.mocked(api.approveBoxJoin)
        .mockRejectedValueOnce({ code: "management_session.proof_required", status: 400 })
        .mockResolvedValueOnce(undefined);
      await update();
      expect(api.approveBoxJoin).toHaveBeenCalledWith(REQUEST, { askForSignIn: false });
      expect(await message(el)).toBe(
        "Confirm it is you to continue. The action has not been carried out.",
      );
      expect(find(el, "join-waiting")).toBeNull();
      expect(dialogButton(el, "join-add")!.disabled).toBe(false);
      await add(el);
      expect(api.approveBoxJoin).toHaveBeenCalledTimes(2);
      expect(vi.mocked(api.approveBoxJoin).mock.calls[1]).toEqual([REQUEST]);
      expect(find(el, "join-approved")).not.toBeNull();
    });
  });

  it("keeps the dialog open while Add as spare is being sent, so its answer is shown", async () => {
    let answer!: () => void;
    const api = stubApi({
      approveBoxJoin: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
    });
    const el = await mount(api);
    await check(el);
    dialogButton(el, "join-add")!.click();
    await flush(el);
    expect(dialogButton(el, "join-add")!.loading, "add while sending").toBe(true);
    expect(dialogButton(el, "join-no")!.disabled, "no while sending").toBe(true);
    expect(joinDialog(el).dismissible, "dismissible while sending").toBe(false);
    expect(await joinDialog(el).requestClose("cancel")).toBe(false);
    await flush(el);
    expect(joinDialog(el).open, "open after close attempts").toBe(true);
    answer();
    await flush(el);
    await flush(el);
    expect(find(el, "join-approved")).not.toBeNull();
    expect(dialogButton(el, "join-close")!.disabled).toBe(false);
    expect(joinDialog(el).dismissible).toBe(true);
  });

  it("a refusal while building offers Add as spare again", async () => {
    const api = stubApi({
      approveBoxJoin: vi
        .fn()
        .mockRejectedValueOnce({ code: "membership.write_contended", status: 503 })
        .mockResolvedValueOnce(undefined),
    });
    const el = await mount(api);
    await check(el);
    await add(el);
    expect(await message(el)).toBe(
      "This change was not saved because the list of boxes changed at the same time.",
    );
    expect(dialogButton(el, "join-add")!.disabled).toBe(false);
    await add(el);
    expect(api.approveBoxJoin).toHaveBeenCalledTimes(2);
    expect(find(el, "join-approved")).not.toBeNull();
  });

  it("a refused Check shows its words and offers Check again, which reads again", async () => {
    const api = stubApi({
      checkBoxJoin: vi
        .fn()
        .mockRejectedValueOnce({ code: "management_session.proof_required", status: 400 })
        .mockResolvedValueOnce(checked),
    });
    const el = await mount(api);
    await check(el);
    expect(await message(el)).toBe(
      "Confirm it is you to continue. The action has not been carried out.",
    );
    expect(find(el, "join-code")).toBeNull();
    find(el, "join-check-again")!.click();
    await flush(el);
    await flush(el);
    expect(api.checkBoxJoin).toHaveBeenCalledTimes(2);
    expect(find(el, "join-code")).not.toBeNull();
    expect(await message(el)).toBeNull();
  });

  it("Dismiss ends the request and reads the list again", async () => {
    const listServers = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValueOnce(listing([]));
    const api = stubApi({ listServers });
    const el = await mount(api);
    find(el, `join-dismiss-${REQUEST}`)!.click();
    await flush(el);
    await flush(el);
    expect(api.dismissBoxJoin).toHaveBeenCalledWith(REQUEST);
    expect(listServers).toHaveBeenCalledTimes(2);
    expect(find(el, `join-row-${REQUEST}`)).toBeNull();
  });

  it("a refused Dismiss says why beside the requests", async () => {
    const api = stubApi({
      dismissBoxJoin: vi
        .fn()
        .mockRejectedValue({ code: "node.operation_page_required", status: 403 }),
    });
    const el = await mount(api);
    find(el, `join-dismiss-${REQUEST}`)!.click();
    await flush(el);
    el.style.width = "1400px";
    const requests = find(el, "join-requests")!;
    expect(requests.getBoundingClientRect().width).toBe(
      requests.querySelector(".joins")!.getBoundingClientRect().width,
    );
    expect(find(el, "join-requests")!.querySelector("wt-banner")?.message).toBe(
      "This operation needs an encrypted connection (HTTPS) from this box's own page.",
    );
  });

  it("reads the list again every 5 seconds while it shows a request", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const background = { listServers: vi.fn().mockResolvedValue(listing([])) };
      const api = stubApi({ background });
      const el = await mount(api);
      vi.advanceTimersByTime(5000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(1);
      expect(find(el, `join-row-${REQUEST}`)).toBeNull();
      vi.advanceTimersByTime(10000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a request a new box makes while the page is open, without a reload", async () => {
    const liveData = new LiveData();
    const background = { listServers: vi.fn().mockResolvedValue(listing()) };
    const el = await mount(
      stubApi({ liveData, background, listServers: vi.fn().mockResolvedValue(listing([])) }),
    );
    expect(find(el, `join-row-${REQUEST}`)).toBeNull();
    liveData.invalidate([{ type: "box_joins" }]);
    await vi.waitFor(() => expect(find(el, `join-row-${REQUEST}`)).not.toBeNull());
  });

  it("starts no timer while nothing is listed, and stops when the screen is removed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const background = { listServers: vi.fn().mockResolvedValue(listing()) };
      const empty = await mount(
        stubApi({ background, listServers: vi.fn().mockResolvedValue(listing([])) }),
      );
      vi.advanceTimersByTime(15000);
      await flush(empty);
      expect(background.listServers).not.toHaveBeenCalled();

      const el = await mount(stubApi({ background }));
      vi.advanceTimersByTime(5000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(1);
      el.remove();
      vi.advanceTimersByTime(15000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends no second poll while one is still out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let releasePoll!: (value: ServerListing) => void;
      const background = {
        listServers: vi.fn(
          () =>
            new Promise<ServerListing>((resolve) => {
              releasePoll = resolve;
            }),
        ),
      };
      const el = await mount(stubApi({ background }));
      vi.advanceTimersByTime(10000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(1);
      releasePoll(listing());
      await flush(el);
      vi.advanceTimersByTime(5000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a slow poll finishing after the approval's own read does not bring the request back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let releasePoll!: (value: ServerListing) => void;
      const background = {
        listServers: vi.fn(
          () =>
            new Promise<ServerListing>((resolve) => {
              releasePoll = resolve;
            }),
        ),
      };
      const listServers = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValue(listing([]));
      const el = await mount(stubApi({ background, listServers }));
      vi.advanceTimersByTime(5000);
      await flush(el);
      expect(background.listServers).toHaveBeenCalledTimes(1);

      await check(el);
      await add(el);
      expect(listServers).toHaveBeenCalledTimes(2);
      expect(find(el, `join-row-${REQUEST}`)).toBeNull();

      releasePoll(listing());
      await flush(el);
      expect(find(el, `join-row-${REQUEST}`)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a poll begun before an approval is not applied, even when it lands before the approval's read", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let releasePoll!: (value: ServerListing) => void;
      let releaseReread!: (value: ServerListing) => void;
      const background = {
        listServers: vi.fn(
          () =>
            new Promise<ServerListing>((resolve) => {
              releasePoll = resolve;
            }),
        ),
      };
      const listServers = vi
        .fn()
        .mockResolvedValueOnce(listing())
        .mockImplementationOnce(
          () =>
            new Promise<ServerListing>((resolve) => {
              releaseReread = resolve;
            }),
        );
      const el = await mount(stubApi({ background, listServers }));
      vi.advanceTimersByTime(5000);
      await flush(el);

      await check(el);
      dialogButton(el, "join-add")!.click();
      await flush(el);
      expect(listServers).toHaveBeenCalledTimes(2);
      releasePoll(listing([{ ...asking, startedAgain: true }]));
      await flush(el);
      expect(find(el, `join-started-again-${REQUEST}`)).toBeNull();

      releaseReread(listing([]));
      await flush(el);
      expect(find(el, `join-row-${REQUEST}`)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Check refused because the request has gone reads the list again and offers no Check again", async () => {
    const listServers = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValue(listing([]));
    const api = stubApi({
      listServers,
      checkBoxJoin: vi.fn().mockRejectedValue({ code: "mirror.join_not_found", status: 404 }),
    });
    const el = await mount(api);
    await check(el);
    expect(listServers).toHaveBeenCalledTimes(2);
    expect(find(el, `join-row-${REQUEST}`)).toBeNull();
    expect(find(el, "join-check-again")).toBeNull();
  });

  it("Dismiss waits while another join action is out, and closes the dialog for that request", async () => {
    let releaseCheck!: (value: BoxJoinCheck) => void;
    const checkBoxJoin = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<BoxJoinCheck>((resolve) => {
            releaseCheck = resolve;
          }),
      )
      .mockResolvedValue(checked);
    const listServers = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValue(listing([]));
    const api = stubApi({ checkBoxJoin, listServers });
    const el = await mount(api);
    find(el, `join-check-${REQUEST}`)!.click();
    await flush(el);
    const dismiss = find(el, `join-dismiss-${REQUEST}`) as HTMLElementTagNameMap["wt-button"];
    expect(dismiss.disabled).toBe(true);
    dismiss.click();
    await flush(el);
    expect(api.dismissBoxJoin).not.toHaveBeenCalled();
    releaseCheck(checked);
    await flush(el);
    expect(find(el, "join-code")).not.toBeNull();

    find(el, `join-dismiss-${REQUEST}`)!.click();
    await flush(el);
    await flush(el);
    expect(api.dismissBoxJoin).toHaveBeenCalledWith(REQUEST);
    expect(joinDialog(el).open).toBe(false);
    expect(find(el, "join-code")).toBeNull();
  });

  it("words a module's unreadable settings for the join here, while the shared words stay general", async () => {
    const api = stubApi({
      approveBoxJoin: vi
        .fn()
        .mockRejectedValue({ code: "module.config_invalid", status: 500, params: { reason: "x" } }),
    });
    const el = await mount(api);
    await check(el);
    await add(el);
    expect(await message(el)).toBe(
      "A module's settings on this box could not be read, so the new box's copy was not prepared and nothing was sent.",
    );
    expect(codeMessage("module.config_invalid", "en")).not.toContain("new box");
    expect(codeMessage("module.config_invalid", "es")).not.toContain("servidor nuevo");
  });

  it("a rejection with no value still shows words rather than throwing", async () => {
    const api = stubApi({ checkBoxJoin: vi.fn().mockRejectedValue(undefined) });
    const el = await mount(api);
    await check(el);
    expect(await message(el)).toBe(codeMessage(codeOf(undefined)));
  });

  it("speaks Spanish on a Spanish dashboard", async () => {
    const before = currentLocale();
    setLocale("es");
    try {
      const el = await mount(
        stubApi({
          listServers: vi.fn().mockResolvedValue(listing([{ ...asking, startedAgain: true }])),
        }),
      );
      expect(find(el, `join-row-${REQUEST}`)!.textContent).toContain(
        es["servers.join_asking"].replace("{address}", "192.168.1.23"),
      );
      expect(find(el, `join-started-again-${REQUEST}`)!.textContent!.trim()).toBe(
        es["servers.join_started_again"],
      );
      const api = stubApi({ checkBoxJoin: vi.fn().mockResolvedValue(unconfirmed) });
      const asked = await mount(api);
      await check(asked);
      expect(find(asked, "join-question")!.textContent!.trim()).toBe(
        es["servers.join_match_prompt"],
      );
      expect(dialogButton(asked, "join-add")!.textContent!.trim()).toBe(es["servers.join_add"]);
      await add(asked);
      expect(find(asked, "join-waiting")!.textContent!.trim()).toBe(es["servers.join_waiting"]);
    } finally {
      setLocale(before);
    }
  });
});

// Words the plan gives are pinned verbatim; the rest were written for this screen.
const REFUSALS: [route: "check" | "approve", error: object, words: string][] = [
  [
    "check",
    { code: "mirror.join_not_found" },
    "This box is no longer asking to join: it was added from another page, it ran out of time, or someone chose No or Start again.",
  ],
  ["check", { code: "mirror.spare_already_joined" }, "This venue already has a spare box."],
  [
    "check",
    { code: "mirror.bucket_stream_active" },
    "A spare cannot be added while the live backup to your backup location is on.",
  ],
  [
    "check",
    { code: "backup.recovery_key_missing" },
    "This box has no backup key, which a spare needs.",
  ],
  [
    "check",
    {
      code: "mirror.clocks_apart",
      params: { primaryAt: "2026-11-21T10:00:00.000Z", standbyAt: "2026-11-21T10:30:00.000Z" },
    },
    "The two boxes' clocks are at least 10 minutes apart (this box {primaryAt}, the new box {standbyAt}).",
  ],
  [
    "check",
    { code: "mirror.standby_name_taken" },
    "Another box here has the same short name as the new box.",
  ],
  [
    "check",
    { code: "mirror.membership_full", params: { limit: 8 } },
    "This venue's list of boxes is full (8 boxes).",
  ],
  [
    "check",
    { code: "mirror.standby_removed" },
    "The new box asked under the name of a box removed from this venue.",
  ],
  [
    "check",
    { code: "membership.held_untrusted", params: { reason: "untrusted" } },
    "This box cannot check its own list of boxes, so it cannot add a box. Nothing was changed.",
  ],
  [
    "check",
    { code: "mirror.not_provisioned" },
    "This box does not record whether this venue is a preparation venue or the real one, so it cannot be copied to a spare. Nothing was changed. This is a fault in Waitron.",
  ],
  ["approve", { code: "mirror.join_not_confirmed" }, "The new box has not chosen Join yet."],
  ["approve", { code: "mirror.join_in_progress" }, "This box's copy is already being prepared."],
  [
    "approve",
    { code: "mirror.join_other_approved" },
    "Another box is being added as a spare, or was added a moment ago.",
  ],
  [
    "approve",
    { code: "mirror.membership_full", params: { limit: 8 } },
    "This venue's list of boxes is full (8 boxes).",
  ],
  [
    "approve",
    { code: "mirror.join_stopped_after_listing" },
    "This join stopped while the new box's copy was being prepared. Nothing was sent, but the new box is on the list.",
  ],
  [
    "approve",
    { code: "mirror.standby_invalid" },
    "The new box's request could not be read, so nothing was sent.",
  ],
  [
    "approve",
    { code: "module.config_invalid", params: { reason: "x" } },
    "A module's settings on this box could not be read, so the new box's copy was not prepared and nothing was sent.",
  ],
];

describe("each refusal's words", () => {
  it.each(REFUSALS)("%s refused with %o", async (route, error, words) => {
    const api =
      route === "check"
        ? stubApi({ checkBoxJoin: vi.fn().mockRejectedValue({ status: 409, ...error }) })
        : stubApi({ approveBoxJoin: vi.fn().mockRejectedValue({ status: 409, ...error }) });
    const code = (error as { code: string }).code;
    if (code === "mirror.membership_full")
      vi.mocked(api.listServers)
        .mockResolvedValueOnce(listing([asking]))
        .mockResolvedValue(listing([]));
    const el = await mount(api);
    await check(el);
    if (route === "approve") await add(el);
    const params = (error as { params?: Record<string, string> }).params ?? {};
    const expected = words
      .replace("{primaryAt}", params.primaryAt ? formatRecentMinute(params.primaryAt) : "")
      .replace("{standbyAt}", params.standbyAt ? formatRecentMinute(params.standbyAt) : "");
    expect(await message(el)).toBe(expected);
    if (code === "mirror.membership_full") {
      expect(find(el, `join-row-${REQUEST}`)).toBeNull();
      if (route === "approve")
        expect(joinDialog(el).querySelector('[data-test="join-code"]')).toBeNull();
    }
    if (route === "check") {
      const ended = code === "mirror.join_not_found" || code === "mirror.membership_full";
      expect(find(el, "join-check-again") === null, code).toBe(ended);
    }
  });
});

describe("a join request's codes dialog, while a read is out", () => {
  it("reads the request once when Check is pressed twice before the list redraws", async () => {
    const api = stubApi({ checkBoxJoin: vi.fn(() => new Promise(() => {})) });
    const el = await mount(api);
    const button = find(el, `join-check-${REQUEST}`)!;
    button.click();
    button.click();
    expect(api.checkBoxJoin).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["answer", (value: BoxJoinCheck) => Promise.resolve(value)],
    ["refusal", () => Promise.reject({ code: "mirror.join_not_found" })],
  ] as const)(
    "stays closed when a check's %s arrives after the dialog was closed",
    async (_label, settle) => {
      let finish!: () => void;
      const late = new Promise<void>((resolve) => (finish = resolve));
      const api = stubApi({ checkBoxJoin: vi.fn(() => late.then(() => settle(checked))) });
      const el = await mount(api);
      find(el, `join-check-${REQUEST}`)!.click();
      await flush(el);
      expect(joinDialog(el).open).toBe(true);
      joinDialog(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
      await flush(el);
      expect(joinDialog(el).open).toBe(false);
      finish();
      await flush(el);
      await flush(el);
      expect(joinDialog(el).open).toBe(false);
      expect(api.listServers).toHaveBeenCalledTimes(1);
    },
  );

  it("sends one approval when Add as spare is pressed twice before the dialog redraws", async () => {
    const api = stubApi({ approveBoxJoin: vi.fn(() => new Promise(() => {})) });
    const el = await mount(api);
    await check(el);
    const addButton = dialogButton(el, "join-add")!;
    addButton.click();
    addButton.click();
    expect(api.approveBoxJoin).toHaveBeenCalledTimes(1);
  });

  it("keeps asking the box for new requests through the main client when it has no background one", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi();
      const { el } = await mountWidget<ServersScreen>("dashboard-servers-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      const before = vi.mocked(api.listServers).mock.calls.length;
      await vi.advanceTimersByTimeAsync(5000);
      expect(vi.mocked(api.listServers).mock.calls.length).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});
