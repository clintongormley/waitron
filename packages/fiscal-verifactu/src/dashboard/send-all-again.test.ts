import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page as browser } from "vitest/browser";
import { render } from "lit";
import {
  currentLocale,
  setLocale,
  type DashboardPermissionContinuation,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { overview, refusedCase } from "../../test/fiscal-filing-browser-fixture.js";
import type { FilingCaseView } from "../filing-overview-types.js";
import type { FiscalFilingScreen } from "./fiscal-filing-screen.js";
import { VERIFACTU_DASHBOARD } from "./index.js";
import { refusalSentence } from "./put-right-words.js";
import { t } from "./strings.js";

const REMEDY = "/management-api/fiscal-records/remedy";
const WORDS = "El NIF del titular no está identificado.";
const hosts: HTMLElement[] = [];
let locale = "";

beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale(locale);
});

/** `n` refusals with one code, newest first as the box lists them: `code`-n down to `code`-1. */
const refusals = (n: number, code = 1179, words = WORDS): FilingCaseView[] =>
  Array.from({ length: n }, (_, at) => {
    const [row, registroId] = [refusedCase(code, words), `${code}-${n - at}`];
    const record = { ...row.record, descripcionOperacion: `Sale ${registroId}` };
    return { ...row, registroId, record };
  });
const refusal = (code: string) => Object.assign(new Error(code), { code });

/** A box holding `cases`, which lists the newest 200 and saves one answer per action key, as the
 * server does. `arrives` may throw the box's refusal, or say that the answer is lost. */
function box(cases: FilingCaseView[], arrives: (id: string) => unknown = () => {}) {
  const keys = new Map<string, string>();
  const unread: (path: string) => boolean = () => false;
  const state = { cases, keys, sent: [] as string[], unread };
  const request = vi.fn(async (...[path, , body]: [string, string, unknown?, unknown?]) => {
    if (path === REMEDY) {
      const { registroId, actionKey } = body as { registroId: string; actionKey: string };
      const how = await arrives(registroId);
      if (keys.get(actionKey) === registroId) return {};
      const left = state.cases.filter((row) => row.registroId !== registroId);
      if (left.length === state.cases.length) throw refusal("fiscal.record_already_corrected");
      keys.set(actionKey, registroId);
      state.sent.push(registroId);
      state.cases = left;
      if (how === "answer lost") throw new TypeError("Failed to fetch");
      return {};
    }
    if (state.unread(path)) throw refusal("server.internal");
    const answer = overview({ totalCases: state.cases.length });
    answer.cases = path.endsWith("?cases=all") ? state.cases : state.cases.slice(0, 200);
    const figures = { pendiente: state.sent.length, rechazado: state.cases.length };
    Object.assign(answer.progress.counts, figures);
    return answer;
  });
  return Object.assign(state, { request });
}

type Part = HTMLElement & { loading: boolean; open: boolean; error: string; heading: string };

async function open(
  { request }: { request: unknown },
  permissionContinuation?: DashboardPermissionContinuation,
) {
  const entry = VERIFACTU_DASHBOARD.moreScreens!.find((s) => s.screen.id === "fiscal-filing")!;
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const context = { request: request as DashboardRequest, permissionContinuation };
  render(entry.create(context).render(), host);
  const screen = host.querySelector("vf-fiscal-filing-screen") as FiscalFilingScreen;
  const root = screen.shadowRoot!;
  const find = (test: string) => root.querySelector<Part>(`[data-test=${test}]`)!;
  const flat = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const idle = async (button: string) => {
    await screen.updateComplete;
    await vi.waitFor(() => expect(find(button).loading).toBe(false));
    await screen.updateComplete;
  };
  let closed: Promise<unknown>;
  const page = {
    screen,
    find,
    /** Each line's words and button. */
    lines: () => [...root.querySelectorAll(".same-code > li")].map(flat),
    line: (code = 1179) => root.querySelector<HTMLElement>(`[data-code="${code}"]`)!,
    read: () => idle("refresh"),
    refresh: async () => {
      find("refresh").click();
      await idle("refresh");
    },
    ask: async (code?: number) => {
      page.line(code).click();
      await idle("again-send");
      closed = new Promise((resolve) =>
        find("send-again").addEventListener("wt-close", resolve, { once: true }),
      );
    },
    /** Presses Send and waits for the run to end. */
    send: async () => {
      find("again-send").click();
      await idle("again-send");
      await idle("refresh");
    },
    /** The window's title, Send button and red line; null once it has closed. */
    window: () => {
      const { open, heading } = find("send-again");
      const { error } = root.querySelector<Part>("[data-test=send-again] wt-form-actions")!;
      return open ? [heading, flat(find("again-send")), error] : null;
    },
    said: () => flat(root.querySelector(".again")),
    /** The words of what has the focus once the window has closed. */
    focused: async () => (await closed, flat(root.activeElement)),
    /** Sending progress: Waiting, then Refused. */
    figures: () =>
      ["pendiente", "rechazado"].map((state) => flat(root.querySelector(`[data-count=${state}]`))),
  };
  await page.read();
  return page;
}

const line = (n: number, code = 1179) =>
  `${n} invoices refused with AEAT code ${code} ${WORDS} Send ${n} again`;
const done = (n: number) => `${n} invoices will be sent to AEAT again.`;

describe("sending every invoice refused with one code again", () => {
  it("counts the cases beyond the 200 listed, and sends each once, oldest first", async () => {
    const venue = box([...refusals(1, 1161), ...refusals(200), ...refusals(3, 3000)]);
    const page = await open(venue);
    expect(page.lines()).toEqual([line(200)]);
    expect(page.line().getAttribute("aria-label")).toBe("Send 200 again, AEAT code 1179");
    expect(venue.request.mock.calls.map(([path, , , how]) => [path.split("?")[1], how])).toEqual([
      [undefined, { passive: true }],
      ["cases=all", { passive: true }],
    ]);
    expect(page.figures()).toEqual(["0", "204"]);

    await page.ask();
    expect(venue.request.mock.lastCall).toHaveLength(2);
    expect(page.window()).toEqual(["Send 200 invoices again?", "Send 200 again", ""]);
    expect(page.said()).toContain(`AEAT refused them with code 1179:${WORDS}`);
    page.find("again-send").click();
    await page.send();
    const ids = Array.from({ length: 200 }, (_, at) => `1179-${at + 1}`);
    const asked = venue.request.mock.calls.filter(([path]) => path === REMEDY);
    expect(asked.map(([, , body]) => body)).toEqual(
      ids.map((registroId) => ({
        kind: "record-correction",
        registroId,
        actionKey: expect.any(String),
        reason: "AEAT refused the record with code 1179; Waitron sends it again unchanged.",
        facts: { description: `Sale ${registroId}` },
      })),
    );
    expect(venue.keys.size).toBe(200);
    expect(page.lines()).toEqual([done(200)]);
    expect(page.figures()).toEqual(["200", "4"]);
    expect(await page.focused()).toBe("Filing cases");
    await page.refresh();
    expect(page.lines()).toEqual([]);
  });

  it("stops at a refusal at 120, and a later press sends the other 80", async () => {
    let stops = "venue.time_zone_not_ready";
    const venue = box(refusals(200), (id) => {
      if (stops && id === "1179-121") throw refusal(stops);
    });
    const page = await open(venue);
    await page.ask();
    await page.send();
    const left = ["Send 80 invoices again?", "Send 80 again"];
    expect(page.window()).toEqual([...left, "80 of the 200 invoices were not sent again."]);
    expect(page.lines()).toEqual([line(80)]);
    expect(page.figures()).toEqual(["120", "80"]);
    await page.send();
    expect(page.window()).toEqual([...left, refusalSentence(stops, undefined)]);
    stops = "";
    await page.send();
    expect(new Set(venue.sent).size).toBe(200);
    expect(page.lines()).toEqual([done(200)]);
  });

  it("sends nothing twice after a lost answer, and uses one invoice's words for the one left", async () => {
    const venue = box(refusals(2, 1179, ""), (id) => (id === "1179-2" ? "answer lost" : undefined));
    const page = await open(venue);
    await page.ask();
    expect(page.said()).toContain("AEAT refused them with code 1179.");
    await page.send();
    const error = "1 of the 2 invoices was not sent again.";
    expect(page.window()).toEqual(["Send 1 invoice again?", "Send again", error]);
    expect(page.said()).toContain("It keeps the same number, date and amounts.");
    expect(page.lines()).toEqual([]);
    await page.send();
    expect(venue.sent).toEqual(["1179-1", "1179-2"]);
    const asked = venue.request.mock.calls.map(([, , body]) => body as Record<string, string>);
    const keys = asked.filter((body) => body?.registroId === "1179-2").map((b) => b.actionKey);
    expect(keys).toEqual([keys[0], keys[0]]);
    expect(page.lines()).toEqual([done(2)]);
  });

  it.each([
    ["fiscal.record_already_corrected", done(2)],
    ["filing_case.already_resolved", done(2)],
    ["filing_case.action_mismatch", done(2)],
    ["fiscal.remedy_invalid", "1 invoice will be sent to AEAT again."],
    ["filing_case.not_found", "1 invoice will be sent to AEAT again."],
  ])("goes on past %s, and says: %s", async (code, said) => {
    const venue = box(refusals(2), (id) => {
      if (id !== "1179-1") return;
      venue.cases = venue.cases.filter((row) => row.registroId !== id);
      throw refusal(code);
    });
    const page = await open(venue);
    await page.ask();
    await page.send();
    expect(venue.sent).toEqual(["1179-2"]);
    expect(page.lines()).toEqual([said]);
    expect(page.find("case-changed")).toBeNull();
  });

  it("says nothing more was sent when somebody else sent them all, before the window or during it", async () => {
    const venue = box(refusals(2), () => (venue.cases = []));
    const [during, before] = [await open(venue), await open(venue)];
    await during.ask();
    await during.send();
    await before.ask();
    await before.read();
    for (const page of [during, before]) {
      expect(page.window()).toBeNull();
      expect(page.find("case-changed").textContent).toContain(t("fiscal_filing.again.gone"));
      expect(page.lines()).toEqual([]);
    }
    expect(venue.sent).toEqual([]);
    venue.cases = refusals(2);
    await during.refresh();
    await during.ask();
    expect(during.find("case-changed")).toBeNull();
  });

  it("draws no line for one case of a code, nor for cases that cannot be sent again", async () => {
    const description = refusals(2, 1100, "Valor incorrecto del campo: DescripcionOperacion");
    const others = [...refusals(2, 3000), ...refusals(2, 1112), ...description];
    const page = await open(box([...refusals(1), ...others]));
    expect(page.find("same-code")).toBeNull();
  });

  it("puts the largest group first, then the lowest code, and brings a line back when its code is refused again", async () => {
    const venue = box([...refusals(3, 1200), ...refusals(3), ...refusals(4, 1161)], async (id) => {
      if (id !== "1161-4") return;
      venue.cases = [...venue.cases, ...refusals(6, 1161).slice(0, 2)];
      await page.refresh();
    });
    const page = await open(venue);
    expect(page.lines()).toEqual([line(4, 1161), line(3), line(3, 1200)]);
    await page.ask(1161);
    await page.send();
    expect(page.lines()).toEqual([line(3), line(3, 1200), line(2, 1161)]);
    expect(await page.focused()).toBe("Filing cases");
  });
});

describe("the lines on the page", () => {
  afterEach(() => browser.viewport(1280, 720));

  it.each([1280, 820])(
    "keeps the button on one line beside a long message from AEAT, %i wide",
    async (width) => {
      await browser.viewport(width, 900);
      const long =
        "Si el TipoImpositivo es 5% sólo se admite TipoRecargoEquivalencia 0,62 si Fecha Operacion (Fecha Expedicion Factura si no se informa FechaOperacion) es mayor o igual que el 1 de enero de 2023 y el 30 de septiembre de 2024.";
      const page = await open(box([...refusals(200, 1168, long), ...refusals(200)]));
      const [beside, short] = [page.line(1168), page.line()].map((b) => b.getBoundingClientRect());
      const words = page.line(1168).parentElement!.querySelector("p")!.getBoundingClientRect();
      const oneLine = page.line().parentElement!.querySelector("p")!.getBoundingClientRect();
      expect(words.height).toBeGreaterThan(oneLine.height);
      expect([beside!.width, beside!.height]).toEqual([short!.width, short!.height]);
    },
  );

  it("tells a screen reader how many will go once the window has closed, and Refresh clears it", async () => {
    const page = await open(box(refusals(2)));
    const spoken = page.screen.shadowRoot!.querySelector("[data-test=cases] [role=status]")!;
    expect(spoken.textContent).toBe("");
    await page.ask();
    let behindWindow: unknown;
    const closing = () => (behindWindow = [page.lines(), spoken.textContent]);
    page.find("send-again").addEventListener("wt-close", closing, { capture: true });
    await page.send();
    expect(await page.focused()).toBe("Filing cases");
    expect(behindWindow).toEqual([[done(2)], ""]);
    await page.screen.updateComplete;
    expect(spoken.textContent).toBe(done(2));
    expect(spoken.isConnected).toBe(true);
    await page.refresh();
    expect(spoken.textContent).toBe("");
  });
});

describe("while reads fail or a run is under way", () => {
  it("keeps the list and the figures when reading every case fails, and draws no line", async () => {
    const venue = box(refusals(204));
    const page = await open(venue);
    expect(page.lines()).toEqual([line(204)]);
    venue.unread = (path) => path.endsWith("?cases=all");
    await page.refresh();
    expect(page.lines()).toEqual([]);
    for (const shown of [page, await open(venue)]) {
      expect(shown.figures()).toEqual(["0", "204"]);
      expect(shown.find("case-table")).not.toBeNull();
    }
    venue.unread = () => false;
    page.screen.shadowRoot!.querySelector<Part>("[data-first-read-failed] wt-button")!.click();
    await vi.waitFor(() => expect(page.lines()).toEqual([line(204)]));
  });

  it("only reads again when the window's own count failed, then shows the new count", async () => {
    const venue = box(refusals(3));
    const page = await open(venue);
    await page.ask();
    page.find("again-stop").click();
    expect(await page.focused()).toBe("Send 3 again");
    venue.unread = () => true;
    await page.ask();
    expect(page.window()![2]).toBe(t("fiscal_filing.load_error"));
    venue.unread = () => false;
    venue.cases = venue.cases.slice(1);
    await page.send();
    expect(page.window()).toEqual(["Send 2 invoices again?", "Send 2 again", ""]);
    expect(venue.sent).toEqual([]);
    venue.unread = () => true;
    await page.send();
    expect(page.lines()).toEqual([done(2)]);
  });

  it("says how many have gone, keeps the page while they go, and stops when it is taken away", async () => {
    let next = () => {};
    const venue = box(refusals(3), () => new Promise<void>((resolve) => (next = resolve)));
    const page = await open(venue);
    await page.ask();
    page.find("again-send").click();
    expect(page.screen.blocksNavigation()).toBe(true);
    next();
    await vi.waitFor(() => expect(page.find("preparing").textContent).toBe("Preparing 1 of 3…"));
    const announced = page.screen.shadowRoot!.querySelector(".again [role=status]")!;
    expect(announced.textContent).toBe("Preparing 0 of 3…");
    expect(page.find("again-stop")).toHaveProperty("disabled", true);
    expect(page.find("send-again")).toHaveProperty("dismissible", false);
    page.screen.remove();
    expect(page.screen.blocksNavigation()).toBe(false);
    next();
    await vi.waitFor(() => expect(venue.sent).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(venue.request.mock.calls.filter(([path]) => path === REMEDY)).toHaveLength(2);
  });

  it.each([true, false])(
    "asks for an administrator part-way, and carries what went (page drawn anew: %s)",
    async (anew) => {
      let handed: { key: string; value: unknown } | undefined;
      const venue = box(refusals(5), (id) => {
        if (!signIn.mock.calls.length && id === "1179-4")
          throw refusal("authorization.not_permitted");
      });
      const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async ({ handOver }) => {
        handed = handOver;
        if (anew) hosts[0]!.remove();
        return "signed-in";
      });
      const permissions = ["fiscal.remedy"];
      const continuation: DashboardPermissionContinuation = {
        snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions }),
        subscribe: () => () => {},
        signIn,
        takeHandOver: (key) =>
          handed?.key === key ? [handed.value, (handed = undefined)][0] : undefined,
      };
      const first = await open(venue, continuation);
      await first.ask();
      await first.send();
      const words = t("fiscal_filing.put_right.sign_in");
      const asking = [words, "2 of the 5 invoices were not sent again."];
      expect(first.window()!.slice(1)).toEqual(asking);
      signIn.mockResolvedValueOnce("stopped");
      await first.send();
      expect(signIn).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          permission: "fiscal.remedy",
          title: "permission_sign_in.filing",
        }),
      );
      expect(first.window()!.slice(1)).toEqual(asking);
      first.find("again-send").click();
      await vi.waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
      const page = anew ? await open(venue, continuation) : first;
      const waiting = ["Send 2 invoices again?", "Send 2 again", ""];
      await vi.waitFor(() => expect(page.window()).toEqual(waiting));
      expect(venue.sent).toHaveLength(3);
      await page.send();
      expect(venue.sent).toHaveLength(5);
      expect(page.lines()).toEqual([done(5)]);
    },
  );
});
