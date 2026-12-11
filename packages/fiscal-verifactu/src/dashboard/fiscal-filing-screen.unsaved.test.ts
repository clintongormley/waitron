import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController, applyTokens } from "@waitron/ui";
import {
  currentLocale,
  setLocale,
  type DashboardPermissionContinuation,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { VERIFACTU_DASHBOARD } from "./index.js";
import type { FiscalFilingScreen } from "./fiscal-filing-screen.js";
import { conflictCase, deviceToday, overview } from "../../test/fiscal-filing-browser-fixture.js";

const MESSAGE = "Valor o tipo incorrecto del campo: DescripcionOperacion";
const base = conflictCase("rec-1", "2026-11-03T11:02:00.000Z");
const found = {
  ...base,
  cause: "fiscal.registro_rechazado" as const,
  evidence: { codigo: 1100, mensaje: MESSAGE, csv: null },
  submission: { ...base.submission!, codigoError: "1100", mensajeError: MESSAGE },
  conflicts: [],
};
const FUTURE = "Fecha superior a la actual";
/** A simplified invoice AEAT refused for a future date, which the dialog replaces. */
const future = {
  ...found,
  evidence: { codigo: 1112, mensaje: FUTURE, csv: null },
  submission: { ...base.submission!, codigoError: "1112", mensajeError: FUTURE },
};
let shown = found;
const request = vi.fn(async () =>
  overview({ cases: [shown], totalCases: 1, today: deviceToday() }),
);
/** What the last sign-in carried to the next page, as the shell hands it over. */
let carried: unknown;
const signedIn: DashboardPermissionContinuation = {
  snapshot: () => ({
    accountGeneration: 1,
    authenticated: true,
    permissions: ["fiscal.view", "fiscal.remedy"],
  }),
  subscribe: () => () => {},
  signIn: async () => "stopped",
  takeHandOver: (key) => {
    const value = key === "fiscal-filing.case" ? carried : undefined;
    carried = undefined;
    return value;
  },
};
let permissionContinuation: DashboardPermissionContinuation | undefined;

class FilingLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly screen = VERIFACTU_DASHBOARD.moreScreens![0]!.create({
    request: request as unknown as DashboardRequest,
    permissionContinuation,
  });
  override render() {
    return html`${this.screen.render()}
    ${this.leave.render({
      heading: "Unsaved changes",
      message: "Discard unsaved changes?",
      keepLabel: "Keep editing",
      discardLabel: "Discard changes",
    })}`;
  }
}
customElements.define("fiscal-filing-leave-test", FilingLeaveApp);

let app: FilingLeaveApp;
let locale = "";
beforeEach(() => {
  request.mockClear();
  shown = found;
  carried = undefined;
  permissionContinuation = undefined;
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  app?.remove();
  setLocale(locale);
});

function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function question() {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

async function mountPage() {
  app = document.createElement("fiscal-filing-leave-test") as FilingLeaveApp;
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const screen = app.shadowRoot!.querySelector("vf-fiscal-filing-screen") as FiscalFilingScreen;
  await vi.waitFor(() =>
    expect(screen.shadowRoot?.querySelector("[data-state=read]")).not.toBeNull(),
  );
  return screen;
}

async function openCase() {
  const screen = await mountPage();
  const table = screen.shadowRoot!.querySelector("wt-data-table")!;
  const view = () =>
    table.shadowRoot?.querySelector<HTMLElement>('tr[data-row-key="rec-1"] .row-activate');
  await vi.waitFor(() => expect(view()).not.toBeNull());
  view()!.click();
  const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
  await vi.waitFor(() => expect(details).toHaveProperty("open", true));
  expect(unload()).toBe(false);
  return { screen, details, view: () => view()! };
}

async function openAndEdit() {
  const { screen, details } = await openCase();
  const area = details
    .querySelector("wt-textarea[name=operationDescription]")!
    .shadowRoot!.querySelector("textarea")!;
  await userEvent.click(area);
  await userEvent.fill(area, "Servicio de restauración");
  await screen.updateComplete;
  return { screen, details };
}

it("asks before Escape closes an edited description, Keep leaves it, and Stop discards it", async () => {
  const { screen, details } = await openAndEdit();
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  (await question()).shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(async () => expect((await question()).open).toBe(false));
  expect(details).toHaveProperty("open", true);
  expect(details.querySelector("wt-textarea")!.value).toBe("Servicio de restauración");

  await userEvent.click(details.querySelector("[data-test=stop]")!);
  await vi.waitFor(() => expect(details).toHaveProperty("open", false));
  await screen.updateComplete;
  expect(unload()).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
});

it("asks before the page is left with an edited description", async () => {
  await openAndEdit();
  const proceed = vi.fn();
  const left = app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed });
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  expect(proceed).not.toHaveBeenCalled();
  (await question()).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  expect(await left).toBe("proceeded");
  expect(proceed).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledTimes(1);
});

it("asks before Escape closes a chosen day, Keep leaves it, and Stop discards it", async () => {
  shown = future;
  const { screen, details, view } = await openCase();
  const field = () =>
    details.querySelector("wt-input[name=operationDate]") as HTMLElement & { value: string };
  const input = field().shadowRoot!.querySelector("input")!;
  input.value = "2026-11-02";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await screen.updateComplete;
  expect(unload()).toBe(true);

  input.focus();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  (await question()).shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(async () => expect((await question()).open).toBe(false));
  expect(details).toHaveProperty("open", true);
  expect(field().value).toBe("2026-11-02");

  const closed = new Promise((resolve) =>
    details.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(details.querySelector("[data-test=stop]")!);
  await closed;
  expect(details).toHaveProperty("open", false);
  await screen.updateComplete;
  expect(unload()).toBe(false);
  view().click();
  await vi.waitFor(() => expect(details).toHaveProperty("open", true));
  await screen.updateComplete;
  expect(field().value).toBe("");
  expect(request).toHaveBeenCalledTimes(1);
});

it("asks before Escape closes a description carried over a sign-in, Keep leaves it, and Stop puts back the record's", async () => {
  carried = {
    registroId: "rec-1",
    page: 0,
    kind: "record-correction",
    text: "Servicio de restauración",
  };
  permissionContinuation = signedIn;
  const screen = await mountPage();
  const details = screen.shadowRoot!.querySelector("wt-modal[data-test=case-details]")!;
  await vi.waitFor(() => expect(details).toHaveProperty("open", true));
  const description = () => details.querySelector("wt-textarea")!.value;
  expect(description()).toBe("Servicio de restauración");
  expect(unload()).toBe(true);

  await userEvent.click(
    details
      .querySelector("wt-textarea[name=operationDescription]")!
      .shadowRoot!.querySelector("textarea")!,
  );
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(async () => expect((await question()).open).toBe(true));
  (await question()).shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(async () => expect((await question()).open).toBe(false));
  expect(details).toHaveProperty("open", true);
  expect(description()).toBe("Servicio de restauración");

  const closed = new Promise((resolve) =>
    details.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(details.querySelector("[data-test=stop]")!);
  await closed;
  expect(details).toHaveProperty("open", false);
  await screen.updateComplete;
  expect(unload()).toBe(false);
  const table = screen.shadowRoot!.querySelector("wt-data-table")!;
  table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="rec-1"] .row-activate')!.click();
  await vi.waitFor(() => expect(details).toHaveProperty("open", true));
  await screen.updateComplete;
  expect(description()).toBe("Venta en establecimiento");
  expect(request).toHaveBeenCalledTimes(1);
});
