import { line } from "../test/bill-pay-app.js";
import { codeMessage } from "./i18n/codes.js";
import { pushedPaths, settledAt } from "../test/window-back.js";
import { spanishDiscardQuestion, coffeeName } from "../test/i18n/till-app-text.js";
import { billRow } from "../test/find-bill-fixtures.js";
import { leaveCoordinatorFor, navigationGuardFor } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { type WtInput, type WtCombobox } from "@waitron/ui";
import { chooseOption, slidIn, actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { describe, expect, it, vi } from "vitest";
import { counterTicketMenu, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";
import type { TillDeadEndsSection } from "./widgets/dead-ends-section.js";
import { TillApp } from "./till-app.js";
import { ServerRouter } from "./api/server-router.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { HeldOrderSummary } from "./api/orders-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import {
  coffee,
  counter,
  currentApi,
  emit,
  fakeSessionActivity,
  flush,
  lock,
  mountApp,
  saleResult,
  schedule,
  shell,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import {
  ham,
  parkedAtCounter,
  freeTable,
  counterOrderAfterCard,
  ticket,
  closeTicket,
  selectTab,
  parkedList,
  alertShown,
  openParkedMove,
  BOX,
  CLOUD,
  probeFetch,
  memoryStorage,
  answerCounterMoveIfAsked,
  counterMovePreview,
  discardBasketChanges,
} from "../test/till-app-shared.js";

describe("application unsaved changes renderer", () => {
  for (const locale of ["en-GB", "es-ES"] as const) {
    for (const decision of ["keep", "discard"] as const) {
      it(`${locale}: ${decision} uses the shell's single localized confirmation`, async () => {
        const { el } = await mountApp();
        await flush(el);
        setLocale(locale);
        await el.updateComplete;
        const child = el.shadowRoot!.querySelector<HTMLElement>("div, main")!;
        const coordinator = leaveCoordinatorFor(child);
        expect(coordinator, "descendant resolves the application registry").toBeDefined();
        let draft = "Original";
        const scope = coordinator!.register({
          id: child,
          current: () => draft,
          snapshot: (value) => value,
          equal: (a, b) => a === b,
          restore: (value) => {
            draft = value;
          },
        });
        draft = "Edited";
        scope.changed();
        let left = 0;
        const pending = coordinator!.request({
          scopes: [scope.id],
          reason: "navigation",
          proceed() {
            left++;
          },
        });
        await el.updateComplete;
        const questions = el.shadowRoot!.querySelectorAll("wt-unsaved-changes");
        expect(questions).toHaveLength(1);
        const question = questions[0]!;
        await question.updateComplete;
        const modal = question.shadowRoot!.querySelector("wt-modal")!;
        await modal.updateComplete;
        expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
        expect(question.heading).toBe(
          locale === "en-GB" ? "Discard unsaved changes?" : spanishDiscardQuestion,
        );
        expect(question.message).toBe(
          locale === "en-GB"
            ? "Your changes have not been saved."
            : "Tus cambios no se han guardado.",
        );
        expect(question.keepLabel).toBe(locale === "en-GB" ? "Keep editing" : "Seguir editando");
        expect(question.discardLabel).toBe(
          locale === "en-GB" ? "Discard changes" : "Descartar cambios",
        );
        question.shadowRoot!.querySelector<HTMLElement>(`[data-choice="${decision}"]`)!.click();
        expect(await pending).toBe(decision === "keep" ? "kept" : "proceeded");
        expect(left).toBe(decision === "keep" ? 0 : 1);
        expect(draft).toBe(decision === "keep" ? "Edited" : "Original");
        scope.dispose();
      });
    }
  }
});

it("forced session exit aborts an open unsaved question and clears its registry immediately", async () => {
  const router = new ServerRouter({
    origin: BOX,
    fetchImpl: probeFetch(),
    storage: memoryStorage(),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api: stubApi(), router });
  await toCounter(el);
  const child = el.shadowRoot!.querySelector<HTMLElement>("div")!;
  const coordinator = leaveCoordinatorFor(child)!;
  let value = "Original";
  const scope = coordinator.register({
    id: child,
    current: () => value,
    snapshot: (v) => v,
    equal: (a, b) => a === b,
    restore: (v) => {
      value = v;
    },
  });
  value = "Typed secret";
  scope.changed();
  let left = 0;
  const pending = coordinator.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {
      left++;
    },
  });
  await el.updateComplete;
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await question.updateComplete;
  expect(question.open).toBe(true);
  router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }));
  await flush(el);
  expect(lock(el)).not.toBeNull();
  expect(coordinator.isDirty()).toBe(false);
  expect(await pending).toBe("stale");
  const activeQuestion = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await activeQuestion.updateComplete;
  expect(activeQuestion.open).toBe(false);
  question.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "discard" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(left).toBe(0);
  expect(value).toBe("Typed secret");
});

describe("dead-end unsaved choices in the till shell", () => {
  it.each(["destination", "removal"])(
    "Keep and Discard retain the counter basket after a staged %s",
    async (edit) => {
      const askSaleDeadEnds = vi.fn().mockResolvedValue({
        sends: true,
        deadEnds: [
          {
            key: "0",
            name: coffeeName,
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      });
      const recordSale = vi.fn().mockResolvedValue(saleResult);
      const { el } = await mountApp({ askSaleDeadEnds, recordSale });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1");
      await flush(el);
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
      await flush(el);
      const dialog = el.shadowRoot!.querySelector("till-dead-ends-dialog")!;
      const section =
        dialog.shadowRoot!.querySelector<TillDeadEndsSection>("till-dead-ends-section")!;
      await section.updateComplete;
      if (edit === "destination") {
        await chooseOption(
          section.shadowRoot!.querySelector<WtCombobox>("wt-combobox")!,
          "kitchen",
        );
      } else {
        section.shadowRoot!.querySelector<HTMLElement>(".remove")!.click();
      }
      await dialog.updateComplete;
      await userEvent.keyboard("{Escape}");
      await flush(el);
      const q = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      expect(q.open).toBe(true);
      expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).toBe(dialog);
      expect(
        c.store.lines.map((line) => ({
          id: line.product.id,
          quantity: line.quantity,
          makeAt: line.makeAt ?? null,
        })),
      ).toEqual([{ id: "cafe", quantity: "1", makeAt: null }]);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await flush(el);
      expect(q.open).toBe(false);
      if (edit === "destination") expect(section.choices.get("0")).toBe("kitchen");
      else expect(section.answer.deadEnds).toEqual([]);
      expect(recordSale).not.toHaveBeenCalled();
      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(q.open).toBe(true);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await flush(el);
      await expect.poll(() => el.shadowRoot!.querySelector("till-dead-ends-dialog")).toBeNull();
      expect(
        c.store.lines.map((line) => ({
          id: line.product.id,
          quantity: line.quantity,
          makeAt: line.makeAt ?? null,
        })),
      ).toEqual([{ id: "cafe", quantity: "1", makeAt: null }]);
      expect(recordSale).not.toHaveBeenCalled();
    },
  );
});

describe("W69 till shell leave routes", () => {
  async function editedSchedule(
    options: Record<string, unknown> = {},
    activity?: ReturnType<typeof fakeSessionActivity>,
    theme?: "light" | "dark",
    fromFloor = false,
  ) {
    const { el } = await mountApp(
      {
        listMyShifts: vi.fn().mockResolvedValue([]),
        listMySwaps: vi.fn().mockResolvedValue([]),
        listMyAbsences: vi.fn().mockResolvedValue([]),
        requestAbsence: vi.fn().mockResolvedValue(undefined),
        ...options,
      },
      theme,
    );
    if (activity) el.sessionActivity = activity as never;
    await toCounter(el, false);
    if (fromFloor) {
      selectTab(el, "floor");
      await expect.poll(() => shell(el)!.activeScreen).toBe("floor");
    }
    emit(shell(el)!, "show-schedule");
    await flush(el);
    const owner = schedule(el)!;
    const input = owner.shadowRoot!.querySelector<WtInput>(".abs-note")!;
    await input.updateComplete;
    await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Family visit");
    return { el, owner, input, href: location.href };
  }
  function question(el: TillApp) {
    return el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  }
  async function answer(el: TillApp, decision: "keep" | "discard") {
    const q = question(el);
    await q.updateComplete;
    q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
    await expect.poll(() => q.open).toBe(false);
  }
  const routes = ["tab", "station", "expo", "locale", "logout"] as const;
  function leave(el: TillApp, route: (typeof routes)[number]) {
    if (route === "tab") selectTab(el, "floor");
    else if (route === "locale") emit(shell(el)!, "wt-locale-selected", { code: "en-GB" });
    else
      emit(
        shell(el)!,
        route === "station" ? "show-station" : route === "expo" ? "show-expo" : "logout",
      );
  }
  it.each(routes)(
    "holds %s and its side effects through Keep, then Discard leaves once",
    async (route) => {
      const { el, owner, input, href } = await editedSchedule(
        route === "station"
          ? {
              getDeviceIdentity: vi.fn().mockResolvedValue({
                deviceId: "till-dev",
                name: "Till 1",
                formFactor: "pos",
                kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
              }),
            }
          : {},
      );
      const index = navigationGuardFor(window)!.position.index;
      const warning = new URL(href);
      warning.pathname += "/window/1";
      const pushes = vi.spyOn(history, "pushState");
      leave(el, route);
      await flush(el);
      expect(question(el).open).toBe(true);
      expect(schedule(el)).toBe(owner);
      await settledAt(index + 1, warning.pathname);
      expect(location.href).toBe(warning.href);
      expect(currentApi.logout).not.toHaveBeenCalled();
      expect(currentApi.putLocale).not.toHaveBeenCalled();
      await answer(el, "keep");
      expect(input.value).toBe("Family visit");
      expect(schedule(el)).toBe(owner);
      await settledAt(index, new URL(href).pathname);
      expect(location.href).toBe(href);
      expect(currentApi.logout).not.toHaveBeenCalled();
      expect(currentApi.putLocale).not.toHaveBeenCalled();
      expect(pushedPaths(pushes)).toEqual([warning.pathname]);
      leave(el, route);
      await expect.poll(() => question(el).open).toBe(true);
      await settledAt(index + 1, warning.pathname);
      expect(location.href).toBe(warning.href);
      await answer(el, "discard");
      if (route === "locale") await expect.poll(() => schedule(el)).not.toBe(owner);
      else await expect.poll(() => schedule(el)).toBeNull();
      if (route === "logout") {
        expect(lock(el)).not.toBeNull();
        await expect.poll(() => vi.mocked(currentApi.logout).mock.calls.length).toBe(1);
      } else if (route === "locale") {
        await expect.poll(() => currentLocale()).toBe("en-GB");
        expect(currentApi.putLocale).toHaveBeenCalledExactlyOnceWith("en-GB");
        expect(input.value).toBe("");
      } else {
        const path = route === "tab" ? "/app/tabs/floor" : "/app/tabs/counter/view/" + route;
        await settledAt(index + (route === "tab" ? 2 : 1), path);
        expect(pushedPaths(pushes)).toEqual([warning.pathname, warning.pathname, path]);
        if (route === "tab") expect(shell(el)!.activeScreen).toBe("floor");
        else
          expect(
            el.shadowRoot!.querySelector(`till-${route === "expo" ? "pass" : route}-screen`),
          ).not.toBeNull();
      }
      if (route === "locale" || route === "logout") {
        if (route === "locale") await settledAt(index, new URL(href).pathname);
        else await settledAt(index - 1, "/app/tabs/counter");
        expect(pushedPaths(pushes)).toEqual([warning.pathname, warning.pathname]);
      }
      const unload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(false);
    },
  );
  it("restores browser Back before asking and keeps the mounted request on Keep", async () => {
    const { el, owner, input, href } = await editedSchedule();
    history.back();
    await expect.poll(() => question(el).open).toBe(true);
    expect(location.href).toBe(href);
    expect(schedule(el)).toBe(owner);
    await answer(el, "keep");
    expect(input.value).toBe("Family visit");
    expect(location.href).toBe(href);
    history.back();
    await expect.poll(() => question(el).open).toBe(true);
    await answer(el, "discard");
    await expect.poll(() => schedule(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    expect(location.href).not.toBe(href);
  });
  it("a reverted request leaves by tab without asking", async () => {
    const { el, input } = await editedSchedule();
    await userEvent.fill(input.shadowRoot!.querySelector("input")!, "");
    selectTab(el, "floor");
    await flush(el);
    expect(schedule(el)).toBeNull();
    expect(shell(el)!.activeScreen).toBe("floor");
    expect(question(el).open).toBe(false);
  });

  for (const direction of ["back", "forward"] as const)
    for (const decision of ["keep", "discard"] as const)
      it(`unindexed ${direction} ${decision} protects the mounted schedule without adding history`, async () => {
        const { el, owner, input, href } = await editedSchedule();
        await userEvent.fill(input.shadowRoot!.querySelector("input")!, "");
        const acceptedState: unknown = history.state;
        const destination = new URL("/app/tabs/floor?source=legacy#table", location.origin).href;
        history.pushState({ external: "legacy", unrelated: 7 }, "", destination);
        if (direction === "back") history.pushState(acceptedState, "", href);
        else {
          const arrived = new Promise<void>((resolve) =>
            window.addEventListener("popstate", () => resolve(), { once: true }),
          );
          history.back();
          await arrived;
          await flush(el);
        }
        expect(schedule(el)).toBe(owner);
        await userEvent.fill(input.shadowRoot!.querySelector("input")!, "Legacy request");
        const pushes = vi.spyOn(history, "pushState");
        const go = vi.spyOn(history, "go");
        try {
          history[direction]();
          await expect.poll(() => question(el).open).toBe(true);
          expect(location.href).toBe(href);
          expect(schedule(el)).toBe(owner);
          expect(input.value).toBe("Legacy request");
          await answer(el, decision);
          if (decision === "keep") {
            expect(location.href).toBe(href);
            expect(schedule(el)).toBe(owner);
            expect(input.value).toBe("Legacy request");
            const unload = new Event("beforeunload", { cancelable: true });
            window.dispatchEvent(unload);
            expect(unload.defaultPrevented).toBe(true);
          } else {
            await expect.poll(() => shell(el)!.activeScreen).toBe("floor");
            expect(schedule(el)).toBeNull();
            expect(location.href).toBe(destination);
            expect(history.state).toMatchObject({ external: "legacy", unrelated: 7 });
            const unload = new Event("beforeunload", { cancelable: true });
            window.dispatchEvent(unload);
            expect(unload.defaultPrevented).toBe(false);
          }
          expect(history.state.__wtNavigation.index).toBe(0);
          expect(pushes).not.toHaveBeenCalled();
          expect(go).not.toHaveBeenCalled();
          expect(currentApi.requestAbsence).not.toHaveBeenCalled();
          expect(currentApi.logout).not.toHaveBeenCalled();
        } finally {
          go.mockRestore();
        }
      });

  it.each(["idle", "server"])(
    "%s security exit cancels a pending signout decision without asking again",
    async (boundary) => {
      const activity = fakeSessionActivity();
      const router = new ServerRouter({
        origin: location.origin,
        fetchImpl: vi.fn().mockRejectedValue(new Error("offline")),
      });
      const { el, owner } = await editedSchedule({}, activity);
      el.router = router;
      await flush(el);
      emit(shell(el)!, "logout");
      await expect.poll(() => question(el).open).toBe(true);
      const stale = question(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
      expect(schedule(el)).toBe(owner);
      if (boundary === "idle") {
        const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
        config.onIdle();
      } else {
        router.dispatchEvent(
          new CustomEvent("server-changed", { detail: { from: "old", to: "new" } }),
        );
      }
      await expect.poll(() => lock(el)).not.toBeNull();
      await expect.poll(() => question(el).open).toBe(false);
      stale.click();
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(schedule(el)).toBeNull();
      expect(currentApi.logout).toHaveBeenCalledTimes(boundary === "idle" ? 1 : 0);
      const unload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(false);
    },
  );
  it("holds the first requested destination while another tab request arrives", async () => {
    const { el, owner } = await editedSchedule();
    const parent = location.pathname;
    const index = navigationGuardFor(window)!.position.index;
    const pushes = vi.spyOn(history, "pushState");
    emit(shell(el)!, "show-expo");
    await expect.poll(() => question(el).open).toBe(true);
    await settledAt(index + 1, parent + "/window/1");
    selectTab(el, "floor");
    await flush(el);
    expect(schedule(el)).toBe(owner);
    await answer(el, "discard");
    await expect.poll(() => el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
    expect(shell(el)!.activeScreen).toBe("counter");
    const pass = "/app/tabs/counter/view/expo";
    await settledAt(index + 1, pass);
    expect(pushedPaths(pushes)).toEqual([parent + "/window/1", pass]);
  });
  it("a refused park at logout retains the Counter basket without a form warning", async () => {
    const { el } = await mountApp({
      parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    c.store.label = "Lunch";
    const lines = c.store.lines;
    selectTab(el, "floor");
    await flush(el);
    expect(question(el).open).toBe(false);
    selectTab(el, "counter");
    await flush(el);
    expect(counter(el)!.store.lines).toEqual(lines);
    expect(counter(el)!.store.label).toBe("Lunch");
    expect(currentApi.parkOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ label: "Lunch" }),
    );
    vi.mocked(currentApi.parkOrder).mockClear();
    emit(shell(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(question(el).open).toBe(false);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(counter(el)!.store.lines).toEqual(lines);
    expect(counter(el)!.store.label).toBe("Lunch");
    expect(currentApi.recordSale).not.toHaveBeenCalled();
    expect(currentApi.parkOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ label: "Lunch" }),
    );
  });

  it("browser Forward retains the request on Keep and replays the destination once on Discard", async () => {
    const { el, input } = await editedSchedule();
    await userEvent.fill(input.shadowRoot!.querySelector("input")!, "");
    emit(shell(el)!, "show-expo");
    await expect.poll(() => schedule(el)).toBeNull();
    history.back();
    await expect.poll(() => schedule(el)).not.toBeNull();
    const owner = schedule(el)!;
    const note = owner.shadowRoot!.querySelector<WtInput>(".abs-note")!;
    await note.updateComplete;
    await userEvent.fill(note.shadowRoot!.querySelector("input")!, "Forward draft");
    const href = location.href;
    const pushes = vi.spyOn(history, "pushState");
    history.forward();
    await expect.poll(() => question(el).open).toBe(true);
    expect(schedule(el)).toBe(owner);
    expect(location.href).toBe(href);
    await answer(el, "keep");
    expect(note.value).toBe("Forward draft");
    history.forward();
    await expect.poll(() => question(el).open).toBe(true);
    await answer(el, "discard");
    await expect.poll(() => el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
    expect(pushes).not.toHaveBeenCalled();
  });
  it("an explicit floor tab loads its data only once when the accepted URL is published", async () => {
    const { el } = await mountApp();
    await toCounter(el);
    const reads = vi.mocked(currentApi.getTablesState).mock.calls.length;
    selectTab(el, "floor");
    await flush(el);
    expect(shell(el)!.activeScreen).toBe("floor");
    expect(currentApi.getTablesState).toHaveBeenCalledTimes(reads + 1);
    expect(question(el).open).toBe(false);
  });
  it("an unsupported primary screen does not discard or ask about the current request", async () => {
    const { el, owner, href } = await editedSchedule();
    selectTab(el, "missing-tab");
    await flush(el);
    expect(question(el).open).toBe(false);
    expect(schedule(el)).toBe(owner);
    expect(location.href).toBe(href);
  });

  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`Schedule Back to Floor keeps or discards the request, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el, owner, input, href } = await editedSchedule(
              {
                getTill: vi.fn().mockResolvedValue({ ...till, locale }),
              },
              undefined,
              theme,
              true,
            );
            expect(currentLocale()).toBe(locale);
            const back = owner
              .shadowRoot!.querySelector("wt-top-bar")!
              .shadowRoot!.querySelector("wt-button")!
              .shadowRoot!.querySelector("button")!;
            expect(back.checkVisibility()).toBe(true);
            await userEvent.click(back);
            await expect.poll(() => question(el).open).toBe(true);
            const q = question(el);
            const keep = q
              .shadowRoot!.querySelector("[data-choice=keep]")!
              .shadowRoot!.querySelector("button")!;
            await expect.poll(() => keep.matches(":focus")).toBe(true);
            await expectNoA11yViolations(q);
            await page.screenshot({
              path: `__screenshots__/w69-till-shell-look/${locale}-${theme}-${width}-warning.png`,
            });
            await userEvent.keyboard("{Escape}");
            await expect.poll(() => q.open).toBe(false);
            expect(schedule(el)).toBe(owner);
            expect(input.value).toBe("Family visit");
            await expect.poll(() => location.href).toBe(href);
            await expect.poll(() => back.matches(":focus")).toBe(true);
            await page.screenshot({
              path: `__screenshots__/w69-till-shell-look/${locale}-${theme}-${width}-kept.png`,
            });
            await userEvent.click(back);
            await answer(el, "keep");
            expect(input.value).toBe("Family visit");
            await userEvent.click(back);
            await answer(el, "discard");
            await expect.poll(() => schedule(el)).toBeNull();
            expect(shell(el)!.activeScreen).toBe("floor");
            expect(currentApi.requestAbsence).not.toHaveBeenCalled();
          } finally {
            await page.viewport(size.width, size.height);
          }
        });

  it("opening the same Schedule destination retains its request without asking", async () => {
    const { el, owner, input, href } = await editedSchedule();
    emit(shell(el)!, "show-schedule");
    await flush(el);
    expect(question(el).open).toBe(false);
    expect(schedule(el)).toBe(owner);
    expect(input.value).toBe("Family visit");
    expect(location.href).toBe(href);
  });
});

describe("W69 held move basket protection", () => {
  async function loaded(
    overrides: Record<string, unknown> = {},
    theme?: "light" | "dark",
    retrieve = true,
  ) {
    const { el } = await mountApp(
      {
        getTablesState: vi
          .fn()
          .mockResolvedValue([{ ...freeTable, id: "t9", label: "Table 9", shortName: "Table 9" }]),
        askOrderDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [] }),
        previewBillMoveAllergy: counterMovePreview(),
        moveBill: vi.fn().mockResolvedValue({ partyId: "party-new", billId: "wo-1" }),
        getFindBill: vi.fn(async (id: string) => ({
          ...billRow({ workingOrderId: id, partyId: null }),
          edit: {
            billId: id,
            editorId: null,
            editorName: null,
            editorVersion: 0,
            draftId: null,
            draftRevision: null,
          },
        })),
        ...overrides,
      },
      theme,
    );
    const c = await toCounter(el, retrieve);
    if (retrieve) {
      emit(c, "retrieve-order", { id: "wo-1" });
      await expect.poll(() => c.store.id).toBe("wo-1");
    }
    return { el, c };
  }
  function move(c: TillCounterScreen, orderId = "wo-1") {
    emit(c, "move-held-order", { orderId, tableId: "t9", seated: null });
  }
  function warning(el: TillApp) {
    return el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  }
  async function choose(el: TillApp, choice: "keep" | "discard") {
    const q = warning(el);
    await q.updateComplete;
    q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
    await expect.poll(() => q.open).toBe(false);
    await flush(el);
    await answerCounterMoveIfAsked(el);
  }
  function unloadCancelled() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  async function billChoice(c: TillCounterScreen, action: string) {
    await c.updateComplete;
    const menu = counterTicketMenu(c);
    await menu.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const choice = menu.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
    expect(choice).not.toBeNull();
    await userEvent.click(choice!);
  }
  it.each(["new", "edited"])(
    "saves the displayed quantity before moving the %s order",
    async (kind) => {
      const { el, c } = await loaded({}, undefined, kind === "edited");
      if (kind === "new") c.store.addProduct(coffee, "2");
      else {
        c.store.label = "Alex";
        c.store.setLineQuantity(0, "3");
      }
      const id = c.store.id;
      await billChoice(c, "move");
      await expect
        .poll(() =>
          c
            .shadowRoot!.querySelector("till-held-orders")
            ?.shadowRoot?.querySelector('[data-target="t9"]'),
        )
        .toBeTruthy();
      if (kind === "new")
        expect(currentApi.parkOrder).toHaveBeenCalledWith(
          expect.objectContaining({ id, lines: [expect.objectContaining({ quantity: "2" })] }),
        );
      else
        expect(currentApi.updateWorkingOrder).toHaveBeenCalledWith(
          "wo-1",
          expect.objectContaining({
            label: "Alex",
            lines: [expect.objectContaining({ quantity: "3" })],
          }),
        );
      await userEvent.click(
        c
          .shadowRoot!.querySelector("till-held-orders")!
          .shadowRoot!.querySelector('[data-target="t9"]')!,
      );
      await flush(el);
      await answerCounterMoveIfAsked(el);
      await expect.poll(() => c.store.lineCount).toBe(0);
      await expect.poll(() => c.shadowRoot!.querySelector("till-counter-floor")).toBeTruthy();
      expect(vi.mocked(currentApi.moveBill).mock.calls[0]?.[0]).toBe(id);
      expect(currentApi.moveBill).toHaveBeenCalledOnce();
      expect(currentApi.setWorkingOrderLabel).not.toHaveBeenCalled();
    },
  );
  it.each(["new", "edited"])(
    "keeps the %s order saved and open after cancelling Move",
    async (kind) => {
      const { c } = await loaded(
        {
          getTabLines: vi.fn().mockResolvedValue({
            revision: 0,
            lines: [line({ sentAt: null, firedAt: null, state: null })],
          }),
        },
        undefined,
        kind === "edited",
      );
      if (kind === "new") c.store.addProduct(coffee, "2");
      else c.store.setLineQuantity(0, "2");
      const id = c.store.id;
      await billChoice(c, "move");
      await page.getByRole("button", { name: t("action.cancel"), exact: true }).click();
      if (kind === "new") expect(currentApi.parkOrder).toHaveBeenCalledOnce();
      else expect(currentApi.updateWorkingOrder).toHaveBeenCalledOnce();
      expect(c.store.id).toBe(id);
      expect(c.store.persisted).toBe(true);
      expect(c.store.lines[0]!.quantity).toBe("2");
      expect(currentApi.moveBill).not.toHaveBeenCalled();
      expect(
        counterTicketMenu(c).querySelector('[data-action="discard"]')?.querySelector("wt-menu-row")
          ?.label,
      ).toBe(t("counter.cancel_order"));
    },
  );
  it.each(["storage.disk_full", "working_order.not_open"])(
    "keeps edits and the picker closed when saving for Move fails with %s",
    async (code) => {
      const { el, c } = await loaded({
        updateWorkingOrder: vi.fn().mockRejectedValue({ code }),
      });
      c.store.setLineQuantity(0, "3");
      await billChoice(c, "move");
      await expect
        .poll(() => alertShown(el)?.textContent)
        .toContain(
          code === "working_order.not_open" ? t("held.stale") : codeMessage("storage.disk_full"),
        );
      expect(c.store.lines[0]!.quantity).toBe("3");
      expect(
        c
          .shadowRoot!.querySelector("till-held-orders")
          ?.shadowRoot?.querySelector("[data-table-picker]"),
      ).toBeFalsy();
      expect(currentApi.moveBill).not.toHaveBeenCalled();
    },
  );
  it("cancels a new order locally", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await billChoice(c, "discard");
    await expect.poll(() => c.store.lineCount).toBe(0);
    expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
  });
  it("cancels the open parked order from its bill menu", async () => {
    const { c } = await loaded({
      getTabLines: vi.fn().mockResolvedValue({
        revision: 0,
        lines: [line({ sentAt: null, firedAt: null, state: null })],
      }),
    });
    await expect.poll(() => c.storedLines?.orderId).toBe("wo-1");
    await billChoice(c, "discard");
    await expect.poll(() => c.store.lineCount).toBe(0);
    expect(currentApi.abandonWorkingOrder).toHaveBeenCalledWith("wo-1", null);
  });
  it("asks before moving the edited basket; Keep retains values and Discard moves once", async () => {
    const { el, c } = await loaded();
    c.store.setLineQuantity(0, "3");
    c.store.label = "Local lunch";
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await flush(el);
    expect(warning(el).open).toBe(true);
    expect(currentApi.askOrderDeadEnds).not.toHaveBeenCalled();
    expect(currentApi.moveBill).not.toHaveBeenCalled();
    await choose(el, "keep");
    expect(c.store.id).toBe("wo-1");
    expect(c.store.label).toBe("Local lunch");
    expect(c.store.lines[0]!.quantity).toBe("3");
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => c.store.lines.length).toBe(0);
    expect(currentApi.moveBill).toHaveBeenCalledExactlyOnceWith(
      "wo-1",
      { tableId: "t9" },
      {
        partyId: null,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-1", editorVersion: 0, draftId: null, draftRevision: null }],
      },
      {
        submissionId: expect.any(String),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });
  it("moving another held order retains the dirty basket without asking", async () => {
    const { el, c } = await loaded();
    c.store.setLineQuantity(0, "3");
    move(c, "other-held");
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => currentApi.moveBill).toHaveBeenCalledOnce();
    expect(warning(el).open).toBe(false);
    expect(c.store.id).toBe("wo-1");
    expect(c.store.lines[0]!.quantity).toBe("3");
    expect(unloadCancelled()).toBe(true);
  });
  it("a reverted retrieved basket moves directly and clears unload protection", async () => {
    const { el, c } = await loaded();
    c.store.setLineQuantity(0, "3");
    c.store.setLineQuantity(0, "2");
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => c.store.lines.length).toBe(0);
    expect(warning(el).open).toBe(false);
    expect(currentApi.moveBill).toHaveBeenCalledOnce();
    expect(unloadCancelled()).toBe(false);
  });
  it("a move refusal after Discard keeps the edited basket and unload warning", async () => {
    const { el, c } = await loaded({
      moveBill: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    c.store.label = "Local lunch";
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => currentApi.moveBill).toHaveBeenCalledOnce();
    await flush(el);
    expect(c.store.id).toBe("wo-1");
    expect(c.store.label).toBe("Local lunch");
    expect(c.store.lines[0]!.quantity).toBe("2");
    expect(unloadCancelled()).toBe(true);
  });
  it("a pending move cannot clear a later local basket edit", async () => {
    let release!: (value: { partyId: string; billId: string }) => void;
    const { el, c } = await loaded({
      moveBill: vi.fn(() => new Promise((resolve) => (release = resolve))),
    });
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => currentApi.moveBill).toHaveBeenCalledOnce();
    c.store.label = "Typed during move";
    release({ partyId: "party-new", billId: "wo-1" });
    await flush(el);
    expect(c.store.id).toBe("wo-1");
    expect(c.store.label).toBe("Typed during move");
    expect(c.store.lines[0]!.quantity).toBe("2");
    expect(unloadCancelled()).toBe(true);
  });
  it("a pending move cannot clear a newly loaded copy with the same id and values", async () => {
    let release!: (value: { partyId: string; billId: string }) => void;
    const { el, c } = await loaded({
      moveBill: vi.fn(() => new Promise((resolve) => (release = resolve))),
    });
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => currentApi.moveBill).toHaveBeenCalledOnce();
    c.store.loadFrom("wo-1", [...c.store.lines], "Table 4", 3);
    release({ partyId: "party-new", billId: "wo-1" });
    await flush(el);
    expect(c.store.id).toBe("wo-1");
    expect(c.store.label).toBe("Table 4");
    expect(c.store.lines[0]!.quantity).toBe("2");
  });
  it("a replaced basket makes its pending move decision inert", async () => {
    const { el, c } = await loaded();
    c.store.label = "Local lunch";
    move(c);
    await flush(el);
    await answerCounterMoveIfAsked(el);
    await expect.poll(() => warning(el).open).toBe(true);
    const stale = warning(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
    c.store.loadFrom("other", [{ product: ham, quantity: "1" }], "Other", 1);
    await expect.poll(() => warning(el).open).toBe(false);
    stale.click();
    await flush(el);
    expect(currentApi.moveBill).not.toHaveBeenCalled();
    expect(c.store.id).toBe("other");
    expect(c.store.lines[0]!.product.id).toBe("jamon");
  });

  it("protects the edited current order when a native held Move click outlives its row's order switch", async () => {
    const { el, c } = await loaded(
      { listWorkingOrders: vi.fn().mockResolvedValue([parkedAtCounter]) },
      undefined,
      false,
    );
    const lines = [{ product: coffee, quantity: "2" }];
    const held = parkedList(el)!;
    await openParkedMove(held);
    await expect.poll(() => held.shadowRoot!.querySelector('[data-target="t9"]')).not.toBeNull();
    const target = held
      .shadowRoot!.querySelector('[data-target="t9"]')!
      .shadowRoot!.querySelector("button")!;
    el.addEventListener(
      "move-held-order",
      () => {
        c.store.loadFrom("wo-1", lines, "Table 4", 3);
        c.store.label = "Local lunch";
      },
      { once: true, capture: true },
    );
    await userEvent.click(target);
    await expect.poll(() => warning(el).open).toBe(true);
    expect(currentApi.moveBill).not.toHaveBeenCalled();
    await choose(el, "keep");
    expect(c.store.id).toBe("wo-1");
    expect(c.store.label).toBe("Local lunch");
    expect(c.store.lines[0]!.quantity).toBe("2");
  });
  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`Counter hides its current basket and a Move for another order leaves it intact ${locale} ${theme} ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el, c } = await loaded(
              {
                getTill: vi.fn().mockResolvedValue({ ...till, locale }),
                listWorkingOrders: vi
                  .fn()
                  .mockResolvedValue([
                    parkedAtCounter,
                    { ...parkedAtCounter, id: "other-held", orderNumber: 42 },
                  ]),
              },
              theme,
              false,
            );
            Object.assign(el, {
              heldOrders: [
                { ...parkedAtCounter, id: c.store.id },
                { ...parkedAtCounter, id: "other-held" },
              ],
            });
            await flush(el);
            const held = parkedList(el)!;
            expect(held.orders.map((order) => order.id)).toEqual(["other-held"]);
            await expectNoA11yViolations(held);
            await page.screenshot({
              path: `__screenshots__/a767/${locale}-${theme}-${width}-held.png`,
            });
            await openParkedMove(held);
            await expect
              .poll(() => held.shadowRoot!.querySelector('[data-target="t9"]'))
              .not.toBeNull();
            await userEvent.click(
              held.shadowRoot!.querySelector<HTMLElement>("[data-picker-cancel]")!,
            );
            c.store.loadFrom("wo-1", [{ product: coffee, quantity: "2" }]);
            c.store.label = "Local lunch";
            move(c, "other-held");
            await flush(el);
            const form = el.shadowRoot!.querySelector("till-party-allergy-dialog")!;
            await slidIn(actionSheetPart(form.shadowRoot));
            await answerCounterMoveIfAsked(el);
            await expect.poll(() => currentApi.moveBill).toHaveBeenCalledOnce();
            expect(currentApi.moveBill).toHaveBeenCalledWith(
              "other-held",
              { tableId: "t9" },
              {
                partyId: null,
                otherPartyId: null,
                expectedEdits: [
                  { billId: "other-held", editorVersion: 0, draftId: null, draftRevision: null },
                ],
              },
              {
                submissionId: expect.any(String),
                allergy: { party: { answer: "none", guests: [] }, ticks: [] },
              },
              { signal: expect.any(AbortSignal) },
            );
            expect(warning(el).open).toBe(false);
            expect(c.store.id).toBe("wo-1");
            expect(c.store.label).toBe("Local lunch");
            expect(c.store.lines[0]!.quantity).toBe("2");
            expect(unloadCancelled()).toBe(true);
            expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
            expect(currentApi.pay).not.toHaveBeenCalled();
          } finally {
            await page.viewport(size.width, size.height);
          }
        });
});

describe("basket unsaved replacement", () => {
  function unloadCancelled() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  function question(el: TillApp) {
    return el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  }
  async function answer(el: TillApp, decision: "keep" | "discard") {
    const q = question(el);
    await q.updateComplete;
    q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
    await expect.poll(() => q.open).toBe(false);
  }
  it("protects a note-only counter basket from unload and replacement, including a revert", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    expect(unloadCancelled()).toBe(false);
    c.store.kitchenNote = "Train at 14:30";
    expect(c.store.lines).toHaveLength(0);
    expect(unloadCancelled()).toBe(true);
    c.store.kitchenNote = null;
    expect(unloadCancelled()).toBe(false);
    c.store.kitchenNote = "Serve together";
    emit(c, "retrieve-order", { id: "wo-1" });
    await expect.poll(() => question(el).open).toBe(true);
    await answer(el, "keep");
    expect(c.store.kitchenNote).toBe("Serve together");
    expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
  });
  it("registers memory-only lines and label for unload, including reverts", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    expect(unloadCancelled()).toBe(false);
    c.store.label = "Lunch";
    expect(unloadCancelled()).toBe(true);
    c.store.label = undefined;
    expect(unloadCancelled()).toBe(false);
    c.store.addProduct(coffee, "2");
    expect(unloadCancelled()).toBe(true);
    c.store.removeLine(0);
    expect(unloadCancelled()).toBe(false);
  });
  it("Keep retains the basket; Discard retrieves once without abandoning or paying it", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(ham, "1");
    c.store.label = "Lunch";
    const id = c.store.id;
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(question(el).open).toBe(true);
    expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
    await answer(el, "keep");
    expect(c.store.id).toBe(id);
    expect(c.store.lines[0]!.product.id).toBe("jamon");
    expect(c.store.label).toBe("Lunch");
    emit(c, "retrieve-order", { id: "wo-1" });
    await expect.poll(() => question(el).open).toBe(true);
    await answer(el, "discard");
    await expect.poll(() => c.store.id).toBe("wo-1");
    expect(c.store.lines[0]!.quantity).toBe("2");
    expect(currentApi.retrieveWorkingOrder).toHaveBeenCalledExactlyOnceWith("wo-1");
    expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
    expect(currentApi.recordSale).not.toHaveBeenCalled();
    expect(currentApi.parkOrder).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });
  it("retrieved label and line edits warn, and reverting to the loaded values clears unload", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await expect.poll(() => c.store.id).toBe("wo-1");
    expect(unloadCancelled()).toBe(false);
    c.store.label = "New label";
    expect(c.store.dirty).toBe(false);
    expect(unloadCancelled()).toBe(true);
    c.store.label = "Table 4";
    expect(unloadCancelled()).toBe(false);
    c.store.setLineQuantity(0, "3");
    expect(unloadCancelled()).toBe(true);
    c.store.setLineQuantity(0, "2");
    expect(unloadCancelled()).toBe(false);
  });
  it("an approved failed retrieval preserves the local basket and unload warning", async () => {
    const { el } = await mountApp({
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(ham, "1");
    const id = c.store.id;
    emit(c, "retrieve-order", { id: "gone" });
    await expect.poll(() => question(el).open).toBe(true);
    await answer(el, "discard");
    await expect.poll(() => currentApi.retrieveWorkingOrder).toHaveBeenCalledOnce();
    expect(c.store.id).toBe(id);
    expect(c.store.lines[0]!.product.id).toBe("jamon");
    expect(unloadCancelled()).toBe(true);
    expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
  });
  it("retained basket remains unload-protected through tabs and logout without asking", async () => {
    const { el } = await mountApp({
      parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    selectTab(el, "floor");
    await flush(el);
    expect(question(el).open).toBe(false);
    expect(unloadCancelled()).toBe(true);
    emit(shell(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(question(el).open).toBe(false);
    expect(unloadCancelled()).toBe(true);
    expect(c.store.lines[0]!.quantity).toBe("2");
  });
  it("a successful sale clears basket unload protection without asking before payment", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    expect(unloadCancelled()).toBe(true);
    emit(c, "confirm-payment", { method: "cash", amount: "3" });
    await expect.poll(() => ticket(el)).not.toBeNull();
    expect(question(el).open).toBe(false);
    expect(currentApi.recordSale).toHaveBeenCalledOnce();
    expect(unloadCancelled()).toBe(false);
    closeTicket(el);
    await flush(el);
    expect(counter(el)!.store.lines).toEqual([]);
    expect(unloadCancelled()).toBe(false);
  });
  it("a clean retrieval answered after another local edit cannot overwrite that edit", async () => {
    const saved = await stubApi().retrieveWorkingOrder("wo-1");
    let resolve!: (value: typeof saved) => void;
    const pending = new Promise<typeof saved>((answer) => {
      resolve = answer;
    });
    const { el } = await mountApp({ retrieveWorkingOrder: vi.fn().mockReturnValue(pending) });
    const c = await toCounter(el);
    const id = c.store.id;
    emit(c, "retrieve-order", { id: "wo-1" });
    await expect.poll(() => currentApi.retrieveWorkingOrder).toHaveBeenCalledOnce();
    c.store.addProduct(ham, "1");
    c.store.label = "Newer basket";
    resolve(saved);
    await flush(el);
    expect(c.store.id).toBe(id);
    expect(c.store.lines[0]!.product.id).toBe("jamon");
    expect(c.store.label).toBe("Newer basket");
    expect(unloadCancelled()).toBe(true);
  });
  it("opening Pay from the waiting list asks before replacing a memory-only basket", async () => {
    const saved = await stubApi().retrieveWorkingOrder("wo-1");
    const { el } = await mountApp({ retrievePlacedOrder: vi.fn().mockResolvedValue(saved) });
    const c = await toCounter(el);
    c.store.addProduct(ham, "1");
    const id = c.store.id;
    emit(c, "pay-waiting-order", { id: "wo-1" });
    await flush(el);
    expect(question(el).open).toBe(true);
    expect(currentApi.retrievePlacedOrder).not.toHaveBeenCalled();
    await answer(el, "keep");
    expect(c.store.id).toBe(id);
    emit(c, "pay-waiting-order", { id: "wo-1" });
    await expect.poll(() => question(el).open).toBe(true);
    await answer(el, "discard");
    await expect.poll(() => c.store.id).toBe("wo-1");
    expect(currentApi.retrievePlacedOrder).toHaveBeenCalledOnce();
    expect(currentApi.collectOrder).not.toHaveBeenCalled();
    expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
    expect(unloadCancelled()).toBe(false);
  });
});

describe("basket protection lifetimes", () => {
  function unloadCancelled() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }
  it("display-only basket notifications leave a pending replacement decision open", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "retrieve-order", { id: "wo-1" });
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    c.store.setBlocked(["removed"]);
    await flush(el);
    expect(question.open).toBe(true);
    expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
    await discardBasketChanges(el);
    await expect.poll(() => c.store.id).toBe("wo-1");
  });
  it("a captured card payment clears basket unload protection without another confirmation", async () => {
    const { el } = await mountApp({
      pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "collect-card", {});
    await expect.poll(() => ticket(el)).not.toBeNull();
    expect(currentApi.pay).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(unloadCancelled()).toBe(false);
  });
  it("keeps an edited €3 basket unsaved on the till when €2 cash is refused", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockRejectedValue({ code: "sale.tender_shortfall" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    c.store.markPersisted();
    c.store.setLineQuantity(0, "2");
    expect(unloadCancelled()).toBe(true);
    emit(c, "confirm-payment", { method: "cash", amount: "2.00" });
    await expect.poll(() => currentApi.recordSale).toHaveBeenCalledOnce();
    await flush(el);
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(ticket(el)).toBeNull();
    expect(c.store.total).toBe("3.00");
    expect(c.store.lines.map((line) => line.quantity)).toEqual(["2"]);
    expect(unloadCancelled()).toBe(true);
  });
  it("compares modifier membership without offered order while retaining line positions", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    const extras = [
      { listId: "x1", productId: "e1", quantity: 1, name: "First", price: "1.00" },
      { listId: "x2", productId: "e2", quantity: 2, name: "Second", price: "2.00" },
    ];
    const options = [
      { listId: "o1", labelId: "l1" },
      { listId: "o2", labelId: "l2" },
    ];
    c.store.loadFrom(
      "stored",
      [{ product: coffee, quantity: "2.000", extras, options }],
      "Stored",
      2,
    );
    expect(unloadCancelled()).toBe(false);
    c.store.setLineDetails(0, {
      quantity: "2.000",
      note: "",
      selection: { extras: [...extras].reverse(), options: [...options].reverse() },
    });
    expect(unloadCancelled()).toBe(false);
    c.store.setLineDetails(0, {
      quantity: "2.000",
      note: "",
      selection: { extras: [{ ...extras[0]!, listId: "another-list" }, extras[1]!], options },
    });
    expect(unloadCancelled()).toBe(true);
    c.store.setLineDetails(0, { quantity: "2.000", note: "", selection: { extras, options } });
    expect(unloadCancelled()).toBe(false);
    c.store.setLineExtras(0, { note: "No sugar" });
    expect(unloadCancelled()).toBe(true);
    c.store.setLineExtras(0, { note: "" });
    expect(unloadCancelled()).toBe(false);
    c.store.setLineMakeAt(0, "kitchen");
    expect(unloadCancelled()).toBe(true);
    c.store.setLineMakeAt(0, undefined);
    expect(unloadCancelled()).toBe(false);
    c.store.addProduct(ham, "1");
    expect(unloadCancelled()).toBe(true);
    c.store.removeLine(1);
    expect(unloadCancelled()).toBe(false);
    el.remove();
    expect(unloadCancelled()).toBe(false);
  });
});

describe("basket native replacement warning", () => {
  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`Retrieve / Keep / Escape / Discard, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el } = await mountApp(
              {
                getTill: vi.fn().mockResolvedValue({ ...till, locale }),
                listWorkingOrders: vi.fn().mockResolvedValue([parkedAtCounter]),
              },
              theme,
            );
            const c = await toCounter(el);
            c.store.addProduct(ham, "1");
            c.store.label = "Lunch";
            const id = c.store.id;
            await c.updateComplete;
            const back = page.getByRole("button", {
              name: t("tab.floor"),
              exact: true,
            });
            await expect.poll(() => back.query()).not.toBeNull();
            (back.element() as HTMLElement).focus();
            emit(c, "retrieve-order", { id: "wo-1" });
            const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
            await expect.poll(() => question.open).toBe(true);
            expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
            const keep = question
              .shadowRoot!.querySelector("[data-choice=keep]")!
              .shadowRoot!.querySelector("button")!;
            await expect.poll(() => keep.matches(":focus")).toBe(true);
            expect(question.heading).toBe(
              locale === "en-GB" ? "Discard unsaved changes?" : spanishDiscardQuestion,
            );
            await expectNoA11yViolations(question);
            await page.screenshot({
              path: `__screenshots__/w69-basket-look/${locale}-${theme}-${width}-warning.png`,
            });
            await userEvent.keyboard("{Escape}");
            await expect.poll(() => question.open).toBe(false);
            expect(c.store.id).toBe(id);
            expect(c.store.label).toBe("Lunch");
            await expect.poll(() => back.element().matches(":focus")).toBe(true);
            emit(c, "retrieve-order", { id: "wo-1" });
            await expect.poll(() => question.open).toBe(true);
            await userEvent.click(
              question
                .shadowRoot!.querySelector("[data-choice=keep]")!
                .shadowRoot!.querySelector("button")!,
            );
            await expect.poll(() => question.open).toBe(false);
            expect(c.store.lines[0]!.product.id).toBe("jamon");
            expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
            await page.screenshot({
              path: `__screenshots__/w69-basket-look/${locale}-${theme}-${width}-kept.png`,
            });
            emit(c, "retrieve-order", { id: "wo-1" });
            await discardBasketChanges(el);
            await expect.poll(() => c.store.id).toBe("wo-1");
            expect(currentApi.retrieveWorkingOrder).toHaveBeenCalledExactlyOnceWith("wo-1");
            expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
            expect(currentApi.recordSale).not.toHaveBeenCalled();
          } finally {
            await page.viewport(size.width, size.height);
          }
        });
});

it("parked basket traverses indexed and unindexed history without a discard warning", async () => {
  async function traverse(direction: "back" | "forward"): Promise<void> {
    const arrived = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history[direction]();
    await arrived;
    await flush(el);
  }
  const { el } = await mountApp({
    retrieveWorkingOrder: vi.fn(async (id: string) => ({
      ...counterOrderAfterCard(id),
      label: "History basket",
    })),
  });
  const c = await toCounter(el);
  c.store.addProduct(coffee, "2");
  c.store.label = "History basket";
  const id = c.store.id;
  selectTab(el, "floor");
  await flush(el);
  await traverse("back");
  await expect.poll(() => counter(el)).not.toBeNull();
  expect(currentApi.parkOrder).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id, label: "History basket" }),
  );
  expect(counter(el)!.store.lines).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await traverse("forward");
  await expect.poll(() => shell(el)!.activeScreen).toBe("floor");
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  const accepted = location.href;
  history.pushState({ external: "retained" }, "", accepted);
  await traverse("back");
  expect(history.state.external).toBeUndefined();
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await traverse("forward");
  expect(history.state.external).toBe("retained");
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  selectTab(el, "counter");
  await flush(el);
  emit(counter(el)!, "retrieve-order", { id });
  await expect.poll(() => counter(el)!.store.id).toBe(id);
  expect(counter(el)!.store.label).toBe("History basket");
  const saved = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(saved);
  expect(saved.defaultPrevented).toBe(false);
  counter(el)!.store.addProduct(coffee, "1");
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
});

it("New sale keeps edits made during payment until you explicitly discard them", async () => {
  let answer!: (value: TillSaleResult) => void;
  const paid = new Promise<TillSaleResult>((resolve) => (answer = resolve));
  const { el } = await mountApp({ recordSale: vi.fn().mockReturnValue(paid) });
  const c = await toCounter(el);
  c.store.addProduct(coffee, "2");
  const id = c.store.id;
  emit(c, "confirm-payment", { method: "cash", amount: "3" });
  await expect.poll(() => currentApi.recordSale).toHaveBeenCalledOnce();
  c.store.label = "Later label";
  answer(saleResult);
  await expect.poll(() => ticket(el)).not.toBeNull();
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  closeTicket(el);
  await flush(el);
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  expect(question.open).toBe(true);
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => question.open).toBe(false);
  expect(ticket(el)).not.toBeNull();
  expect(c.store.id).toBe(id);
  expect(c.store.label).toBe("Later label");
  closeTicket(el);
  await discardBasketChanges(el);
  await expect.poll(() => counter(el)).not.toBeNull();
  expect(counter(el)!.store.id).not.toBe(id);
  expect(counter(el)!.store.lines).toEqual([]);
  expect(currentApi.recordSale).toHaveBeenCalledOnce();
  expect(currentApi.abandonWorkingOrder).not.toHaveBeenCalled();
});

it("a completed sale can start the next basket while its held-list refresh is still pending", async () => {
  let release!: (rows: HeldOrderSummary[]) => void;
  const pending = new Promise<HeldOrderSummary[]>((resolve) => (release = resolve));
  const { el } = await mountApp({
    listWorkingOrders: vi.fn().mockResolvedValueOnce([]).mockReturnValue(pending),
  });
  const c = await toCounter(el);
  c.store.addProduct(coffee, "2");
  const id = c.store.id;
  emit(c, "confirm-payment", { method: "cash", amount: "3" });
  await expect.poll(() => ticket(el)).not.toBeNull();
  closeTicket(el);
  await flush(el);
  const next = counter(el);
  expect(next).not.toBeNull();
  expect(next!.store.id).not.toBe(id);
  expect(next!.store.lines).toEqual([]);
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  release([]);
  await flush(el);
  expect(counter(el)!.store.id).toBe(next!.store.id);
  expect(currentApi.recordSale).toHaveBeenCalledOnce();
});
