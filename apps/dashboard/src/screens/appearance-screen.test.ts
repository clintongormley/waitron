import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { captureAppLinks, type WtButton, type WtDialog, type WtRowActions } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { WAITRON_CHOICES, type ThemeChoices } from "@waitron/ui-core/theme";
import { deriveTheme } from "@waitron/ui-core/theme/waitron";
import { DashboardApi } from "../api/client.js";
import { type ThemeList, type ThemeView } from "../api/email-theme-api.js";
import type { ThemesChanged } from "./themes-card.js";
import { codeMessage } from "../i18n/codes.js";
import { galicianAppearance } from "../i18n/strings/appearance-gl.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import "./appearance-screen.js";

type Screen = HTMLElementTagNameMap["dashboard-appearance-screen"];
type Card = HTMLElementTagNameMap["dashboard-look-card"];
type ThemesCard = HTMLElementTagNameMap["dashboard-themes-card"];

const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const q = (el: Screen, selector: string) => el.shadowRoot!.querySelector(selector);
const linkRefusal = (el: Screen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    'wt-banner[variant="floating-dismissible"]',
  );
const card = (el: Screen) => q(el, "dashboard-look-card") as Card | null;
const themesCard = (el: Screen) => q(el, "dashboard-themes-card") as ThemesCard | null;
const brand = (el: Screen) => text(card(el)?.shadowRoot?.querySelector("[data-test=saved-brand]"));
const flush = async (el: Screen) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await card(el)?.updateComplete;
  await themesCard(el)?.updateComplete;
};

function theme(choices: ThemeChoices): ThemeView {
  const derived = deriveTheme(choices);
  return {
    id: "t-lucia",
    name: "Bar Lucy",
    updatedAt: "2026-10-21T10:00:00.000Z",
    choices,
    light: derived.light,
    dark: derived.dark,
    warnings: derived.warnings,
  };
}
const GREEN = theme({ ...WAITRON_CHOICES, brandColor: "#1e5b3a" });
const BLUE = theme({ ...WAITRON_CHOICES, brandColor: "#2a4b8d" });
const listOf = (view: ThemeView): ThemeList => ({ themes: [view], inUse: view.id });

function stubApi(answers: Array<() => Promise<Response>>) {
  let next = 0;
  const fetchImpl = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(() =>
    answers[Math.min(next++, answers.length - 1)]!(),
  );
  const active = vi.fn();
  return { api: new DashboardApi("", fetchImpl, undefined, active), fetchImpl, active };
}
const json =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

async function mount(api: DashboardApi, canEdit = true): Promise<Screen> {
  const { el } = await mountWidget<Screen>("dashboard-appearance-screen", { api, canEdit });
  await flush(el);
  return el;
}

afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", "/appearance");
  vi.restoreAllMocks();
  vi.useRealTimers();
  setLocale("en-GB");
});

it("heads the page and hands the card the list and the editing right", async () => {
  setLocale("en-GB");
  const { api } = stubApi([json(listOf(GREEN))]);
  const el = await mount(api, false);
  expect(text(q(el, "h1"))).toBe(t("appearance.title"));
  await expect.poll(() => card(el)?.list).toEqual(listOf(GREEN));
  expect(card(el)!.canEdit).toBe(false);
  expect(card(el)!.api).toBe(api);
});

it.each([
  ["ca-ES", "Aspecte", "Color de marca"],
  ["ca-ES-valencia", "Aspecte", "Color de marca"],
  ["gl-ES", galicianAppearance["appearance.title"], galicianAppearance["appearance.brand"]],
])("opens the Appearance editor in %s", async (locale, title, colour) => {
  setLocale(locale);
  const { api } = stubApi([json(listOf(GREEN))]);
  const el = await mount(api);
  expect(text(q(el, "h1"))).toBe(title);
  await expect.poll(() => brand(el)).toBe("#1e5b3a");
  const edit = card(el)!.shadowRoot!.querySelector<WtButton>("[data-test=edit]")!;
  await userEvent.click(edit);
  await expect
    .poll(() =>
      card(el)?.shadowRoot?.querySelector('wt-input[name="brandColor"]')?.getAttribute("label"),
    )
    .toBe(colour);
});

it("distinguishes the Appearance page from its Look card in Galician", async () => {
  setLocale("gl-ES");
  const { api } = stubApi([json(listOf(GREEN))]);
  const el = await mount(api);
  expect(text(q(el, "h1"))).toBe(galicianAppearance["appearance.title"]);
  await expect
    .poll(() => text(card(el)?.shadowRoot?.querySelector("h2")))
    .toBe(galicianAppearance["appearance.look"]);
});

it("hands the Look card the taxpayer's legal name, and a new one", async () => {
  const { api } = stubApi([json(listOf(GREEN))]);
  const { el } = await mountWidget<Screen>("dashboard-appearance-screen", {
    api,
    canEdit: true,
    legalName: "BAR LUCY LTD.",
  });
  await flush(el);
  await expect.poll(() => card(el)?.legalName).toBe("BAR LUCY LTD.");
  el.legalName = "LUCY'S RESTAURANT LTD";
  await flush(el);
  expect(card(el)!.legalName).toBe("LUCY'S RESTAURANT LTD");
});

it("sends its first read as activity and a live re-read passively", async () => {
  setLocale("en-GB");
  const { api, fetchImpl, active } = stubApi([json(listOf(GREEN)), json(listOf(BLUE))]);
  const el = await mount(api);
  await expect.poll(() => brand(el)).toBe("#1e5b3a");
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl.mock.calls[0]![0]).toBe("/management-api/themes");
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("x-waitron-live")).toBe(false);

  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => brand(el)).toBe("#2a4b8d");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(fetchImpl.mock.calls[1]![0]).toBe("/management-api/themes");
  expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();
});

it("shows a failed read's message, and Retry reads again", async () => {
  setLocale("en-GB");
  const { api, fetchImpl } = stubApi([
    json({ error: { code: "permission.denied" } }, 403),
    json(listOf(GREEN)),
  ]);
  const el = await mount(api);
  await expect
    .poll(() => text(q(el, "[data-first-read-failed] [role=alert]")))
    .toBe(codeMessage("permission.denied"));
  expect(card(el)).toBeNull();
  (q(el, "[data-first-read-retry]") as HTMLElement).click();
  await expect.poll(() => brand(el)).toBe("#1e5b3a");
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("takes a saved theme into the card at once, and a read sent before the save does not undo it", async () => {
  setLocale("en-GB");
  let answerFresh!: (response: Response) => void;
  let answerStale: (response: Response) => void = () => {};
  const { api, fetchImpl } = stubApi([
    json(listOf(GREEN)),
    () =>
      new Promise<Response>((resolve) => {
        answerStale = resolve;
      }),
    () =>
      new Promise<Response>((resolve) => {
        answerFresh = resolve;
      }),
  ]);
  const el = await mount(api);
  await expect.poll(() => brand(el)).toBe("#1e5b3a");

  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await flush(el);
  expect(brand(el)).toBe("#2a4b8d");

  let consumed = false;
  const old = new Response();
  vi.spyOn(old, "text").mockImplementation(async () => {
    consumed = true;
    return JSON.stringify(listOf(GREEN));
  });
  answerStale(old);
  await expect.poll(() => consumed).toBe(true);
  await flush(el);
  await flush(el);
  expect(brand(el)).toBe("#2a4b8d");
  answerFresh(new Response(JSON.stringify(listOf(BLUE))));
  await expect.poll(() => card(el)!.list).toEqual(listOf(BLUE));
});

it("renders the Themes card under the Look card with the same list and editing right", async () => {
  const { api } = stubApi([json(listOf(GREEN))]);
  const el = await mount(api, false);
  await expect.poll(() => themesCard(el)?.list).toEqual(listOf(GREEN));
  expect(themesCard(el)!.canEdit).toBe(false);
  expect(themesCard(el)!.api).toBe(api);
  expect(card(el)!.nextElementSibling).toBe(themesCard(el));
});

const named = (view: ThemeView, id: string, name: string): ThemeView => ({ ...view, id, name });
const XMAS = named(GREEN, "t-xmas", "Christmas");
const START: ThemeList = { themes: [GREEN, XMAS], inUse: GREEN.id };
const changes: Array<{ name: string; change: ThemesChanged; after: ThemeList }> = [
  {
    name: "saved",
    change: { kind: "saved", theme: BLUE },
    after: { themes: [BLUE, XMAS], inUse: GREEN.id },
  },
  {
    name: "created in use",
    change: { kind: "created", theme: named(BLUE, "t-aard", "Aardvark"), inUse: true },
    after: { themes: [named(BLUE, "t-aard", "Aardvark"), GREEN, XMAS], inUse: "t-aard" },
  },
  {
    name: "created not in use",
    change: { kind: "created", theme: named(BLUE, "t-don", "Dahlia"), inUse: false },
    after: { themes: [GREEN, XMAS, named(BLUE, "t-don", "Dahlia")], inUse: GREEN.id },
  },
  {
    name: "renamed",
    change: { kind: "renamed", theme: named(GREEN, GREEN.id, "Zebra") },
    after: { themes: [XMAS, named(GREEN, GREEN.id, "Zebra")], inUse: GREEN.id },
  },
  {
    name: "deleted",
    change: { kind: "deleted", id: GREEN.id, inUse: null },
    after: { themes: [XMAS], inUse: null },
  },
  {
    name: "switched",
    change: { kind: "switched", inUse: "t-xmas" },
    after: { themes: [GREEN, XMAS], inUse: "t-xmas" },
  },
];

it.each(changes)(
  "applies a $name change to both cards at once, and a read sent before it does not undo it",
  async ({ change, after }) => {
    let answerStale: (response: Response) => void = () => {};
    const { api, fetchImpl } = stubApi([
      json(START),
      () =>
        new Promise<Response>((resolve) => {
          answerStale = resolve;
        }),
      json(after),
    ]);
    const el = await mount(api);
    await expect.poll(() => themesCard(el)?.list).toEqual(START);

    api.liveData.invalidate([{ type: "custom_themes" }]);
    await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
    themesCard(el)!.dispatchEvent(
      new CustomEvent("themes-changed", { detail: change, bubbles: true, composed: true }),
    );
    await flush(el);
    expect(themesCard(el)!.list).toEqual(after);
    expect(card(el)!.list).toEqual(after);

    answerStale(new Response(JSON.stringify(START), { status: 200 }));
    await flush(el);
    await flush(el);
    expect(themesCard(el)!.list).toEqual(after);
    expect(card(el)!.list).toEqual(after);
  },
);

it("reads again after a theme save so a crossing read cannot hide another manager's newer theme", async () => {
  let answerCrossing!: (response: Response) => void;
  const latest: ThemeList = { themes: [BLUE, XMAS], inUse: BLUE.id };
  const { api, fetchImpl } = stubApi([
    json(listOf(GREEN)),
    () =>
      new Promise<Response>((resolve) => {
        answerCrossing = resolve;
      }),
    json(latest),
  ]);
  const el = await mount(api);
  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await flush(el);
  answerCrossing(new Response(JSON.stringify(latest), { status: 200 }));
  await expect.poll(() => themesCard(el)?.list).toEqual(latest);
  expect(card(el)!.list).toEqual(latest);
});

it("a failed follow-up keeps the saved theme, ignores an older refusal and recovers passively", async () => {
  let answerOld!: (response: Response) => void;
  const { api, fetchImpl, active } = stubApi([
    json(listOf(GREEN)),
    () =>
      new Promise<Response>((resolve) => {
        answerOld = resolve;
      }),
    json({ error: { code: "permission.denied" } }, 403),
    json({ themes: [BLUE, XMAS], inUse: BLUE.id }),
  ]);
  const el = await mount(api);
  await expect.poll(() => card(el)?.list).toEqual(listOf(GREEN));
  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await expect
    .poll(() => text(q(el, "[data-first-read-failed] [role=alert]")))
    .toBe(codeMessage("permission.denied"));
  expect(card(el)!.list).toEqual(listOf(BLUE));
  let consumed = false;
  const old = new Response(null, { status: 404 });
  vi.spyOn(old, "json").mockImplementation(async () => {
    consumed = true;
    return { error: { code: "theme.not_found" } };
  });
  answerOld(old);
  await expect.poll(() => consumed).toBe(true);
  await flush(el);
  expect(text(q(el, "[data-first-read-failed] [role=alert]"))).toBe(
    codeMessage("permission.denied"),
  );
  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => card(el)!.list!.themes).toEqual([BLUE, XMAS]);
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(new Headers(fetchImpl.mock.calls[2]![1].headers).get("x-waitron-live")).toBe("1");
  expect(active).toHaveBeenCalledOnce();
});
it("a second change holds back the first follow-up's answer", async () => {
  let answerFirst!: (response: Response) => void;
  const latest: ThemeList = { themes: [BLUE, XMAS], inUse: XMAS.id };
  const { api, fetchImpl } = stubApi([
    json(listOf(GREEN)),
    () =>
      new Promise<Response>((resolve) => {
        answerFirst = resolve;
      }),
    json(latest),
  ]);
  const el = await mount(api);
  await expect.poll(() => card(el)?.list).toEqual(listOf(GREEN));
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
  themesCard(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "switched", inUse: XMAS.id },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => card(el)!.list).toEqual(latest);
  let consumed = false;
  const old = new Response();
  vi.spyOn(old, "text").mockImplementation(async () => {
    consumed = true;
    return JSON.stringify(listOf(BLUE));
  });
  answerFirst(old);
  await expect.poll(() => consumed).toBe(true);
  await flush(el);
  expect(card(el)!.list).toEqual(latest);
});
it("disconnecting stops failed follow-up retries and discards a pending answer", async () => {
  let answer!: (response: Response) => void;
  const { api, fetchImpl } = stubApi([
    json(listOf(GREEN)),
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    json(listOf(BLUE)),
  ]);
  const el = await mount(api);
  await expect.poll(() => card(el)?.list).toEqual(listOf(GREEN));
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
  el.remove();
  vi.useFakeTimers();
  answer(new Response(JSON.stringify({ error: { code: "permission.denied" } }), { status: 403 }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
});

it("a later live list stays when an older follow-up answers last", async () => {
  let answerFollowup!: (response: Response) => void;
  const latest: ThemeList = { themes: [BLUE, XMAS], inUse: BLUE.id };
  const { api, fetchImpl } = stubApi([
    json(listOf(GREEN)),
    () =>
      new Promise<Response>((resolve) => {
        answerFollowup = resolve;
      }),
    json(latest),
  ]);
  const el = await mount(api);
  await expect.poll(() => card(el)?.list).toEqual(listOf(GREEN));
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(2);
  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => card(el)?.list).toEqual(latest);
  let consumed = false;
  const old = new Response();
  vi.spyOn(old, "text").mockImplementation(async () => {
    consumed = true;
    return JSON.stringify(listOf(BLUE));
  });
  answerFollowup(old);
  await expect.poll(() => consumed).toBe(true);
  await flush(el);
  expect(card(el)!.list).toEqual(latest);
  expect(themesCard(el)!.list).toEqual(latest);
});
it("an ignored recovery read cannot clear a newer follow-up failure", async () => {
  let answerRecovery!: (response: Response) => void;
  const { api, fetchImpl } = stubApi([
    json(listOf(GREEN)),
    json({ error: { code: "permission.denied" } }, 403),
    () =>
      new Promise<Response>((resolve) => {
        answerRecovery = resolve;
      }),
    json({ error: { code: "theme.not_found" } }, 404),
  ]);
  const el = await mount(api);
  await expect.poll(() => card(el)?.list).toEqual(listOf(GREEN));
  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect
    .poll(() => text(q(el, "[data-first-read-failed] [role=alert]")))
    .toBe(codeMessage("permission.denied"));
  api.liveData.invalidate([{ type: "custom_themes" }]);
  await expect.poll(() => fetchImpl.mock.calls.length).toBe(3);
  card(el)!.dispatchEvent(
    new CustomEvent("themes-changed", {
      detail: { kind: "saved", theme: BLUE },
      bubbles: true,
      composed: true,
    }),
  );
  await expect
    .poll(() => text(q(el, "[data-first-read-failed] [role=alert]")))
    .toBe(codeMessage("theme.not_found"));
  let consumed = false;
  const old = new Response();
  vi.spyOn(old, "text").mockImplementation(async () => {
    consumed = true;
    return JSON.stringify(listOf(GREEN));
  });
  answerRecovery(old);
  await expect.poll(() => consumed).toBe(true);
  await flush(el);
  expect(text(q(el, "[data-first-read-failed] [role=alert]"))).toBe(codeMessage("theme.not_found"));
  expect(card(el)!.list).toEqual(listOf(BLUE));
});

it("leaves the venue settings page's space between the Look card and the Themes card", async () => {
  const { api } = stubApi([json(listOf(GREEN))]);
  const el = await mount(api);
  await expect.poll(() => themesCard(el)?.list).toEqual(listOf(GREEN));
  const look = card(el)!.shadowRoot!.querySelector("section")!.getBoundingClientRect();
  const themes = themesCard(el)!.shadowRoot!.querySelector("section")!.getBoundingClientRect();
  const space = parseFloat(
    getComputedStyle(el).getPropertyValue("--wt-space-5") ||
      getComputedStyle(document.documentElement).getPropertyValue("--wt-space-5"),
  );
  expect(space).toBeGreaterThan(0);
  expect(themes.top - look.bottom).toBeCloseTo(space, 0);
});

describe("the page opens the Look card's editor from the Themes card", () => {
  const LUCIA = theme({ ...WAITRON_CHOICES, brandColor: "#1e5b3a", corners: "round" });
  const CHRISTMAS = named(
    theme({
      ...WAITRON_CHOICES,
      brandColor: "#7a1f2b",
      brandFix: { dark: true },
      corners: "round",
      logo: null,
    }),
    "t-xmas",
    "Christmas",
  );
  const BOTH: ThemeList = { themes: [LUCIA, CHRISTMAS], inUse: LUCIA.id };

  /** Answers by method and path; `lists` are the successive answers to the list read. */
  function routedApi(lists: ThemeList[]) {
    let reads = 0;
    let stored = structuredClone(lists[0]!);
    const fetchImpl = vi.fn(async (path: string, init: RequestInit) => {
      const method = init.method ?? "GET";
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const id = path.split("/").at(-1)!;
      const answer = (value: unknown, status = 200) =>
        new Response(JSON.stringify(value), { status });
      if (path === "/management-api/themes" && method === "GET") {
        stored = structuredClone(lists[reads++] ?? stored);
        return answer(stored);
      }
      if (method === "PATCH") {
        const renamed = { ...CHRISTMAS, id, name: body.name as string };
        stored = {
          ...stored,
          themes: stored.themes.map((theme) => (theme.id === id ? renamed : theme)),
        };
        return answer(renamed);
      }
      if (method === "PUT" && path.endsWith("/theme-in-use")) {
        stored = { ...stored, inUse: body.customThemeId as string | null };
        return answer({ inUse: body.customThemeId });
      }
      if (method === "PUT") return answer({ error: { code: "theme.not_found" } }, 404);
      return answer({ hash: "h2", css: "", logo: null });
    });
    return { api: new DashboardApi("", fetchImpl, undefined, vi.fn()), fetchImpl };
  }

  const lookQ = (el: Screen, selector: string) =>
    card(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  const heading = (el: Screen) => text(lookQ(el, "section.settings-card header > h2"));
  const editingLine = (el: Screen) => text(lookQ(el, "[data-test=editing-line]"));
  const cornersValue = (el: Screen) =>
    (
      lookQ(
        el,
        "wt-segmented-control[name=corners]",
      ) as HTMLElementTagNameMap["wt-segmented-control"]
    ).value;
  const table = (el: Screen) =>
    themesCard(el)!.shadowRoot!.querySelector(
      "wt-data-table",
    ) as HTMLElementTagNameMap["wt-data-table"];
  const menu = (el: Screen, key: string) =>
    table(el).shadowRoot!.querySelector(`tr[data-row-key="${key}"] wt-row-actions`) as HTMLElement;

  async function settle(el: Screen): Promise<void> {
    await flush(el);
    await table(el).updateComplete;
  }

  async function openMenu(el: Screen, key: string): Promise<HTMLElement> {
    await table(el).updateComplete;
    for (const open of table(el).shadowRoot!.querySelectorAll<WtRowActions>("wt-row-actions")) {
      open.hide();
    }
    const actions = menu(el, key);
    await userEvent.click(actions.shadowRoot!.querySelector("button")!);
    return actions;
  }

  async function choose(el: Screen, key: string, item: string): Promise<void> {
    const actions = await openMenu(el, key);
    await userEvent.click(actions.querySelector<HTMLElement>(`[data-test="${item}-${key}"]`)!);
    await settle(el);
  }

  async function squareCorners(el: Screen): Promise<void> {
    const control = lookQ(el, "wt-segmented-control[name=corners]")!;
    const choice = [...control.shadowRoot!.querySelectorAll("button")].find(
      (b) => text(b) === t("appearance.corners.square"),
    )!;
    await userEvent.click(choice);
    await settle(el);
  }

  it("Look Edit links only the saved theme in use and Back closes it", async () => {
    history.replaceState(null, "", "/appearance");
    const { el } = await mountBoth();
    const edit = lookQ(el, "[data-test=edit]")!;
    expect(edit.shadowRoot!.querySelector("a")?.pathname).toBe("/appearance/theme/t-lucia");
    expect(edit.dispatchEvent(new MouseEvent("click", { metaKey: true, cancelable: true }))).toBe(
      true,
    );
    await settle(el);
    expect(lookQ(el, "form")).toBeNull();
    expect(location.pathname).toBe("/appearance");
    onTestFinished(captureAppLinks(el, () => true, vi.fn()));
    await userEvent.click(edit.shadowRoot!.querySelector("a")!);
    await expect.poll(() => location.pathname).toBe("/appearance/theme/t-lucia");
    expect(themesCard(el)!.editingId).toBe("t-lucia");
    expect(lookQ(el, "form")).not.toBeNull();
    history.back();
    await expect.poll(() => location.pathname).toBe("/appearance");
    await expect.poll(() => lookQ(el, "form")).toBeNull();
  });

  it("keeps the built-in Look editor local", async () => {
    history.replaceState(null, "", "/appearance");
    const { el } = await mountBoth([{ ...BOTH, inUse: null }]);
    const edit = lookQ(el, "[data-test=edit]")!;
    expect(edit.shadowRoot!.querySelector("button")).not.toBeNull();
    await userEvent.click(edit);
    await settle(el);
    expect(lookQ(el, "form")).not.toBeNull();
    expect(location.pathname).toBe("/appearance");
  });

  it("opens a copied theme address, then clears it in place on Cancel", async () => {
    history.replaceState(null, "", "/appearance/theme/t-xmas");
    const { el } = await mountBoth();
    await expect.poll(() => heading(el)).toBe("Edit theme: Christmas");
    expect(table(el).shadowRoot!.querySelector('[data-test="theme-row-t-xmas"]')).not.toBeNull();

    const back = vi.spyOn(history, "back");
    await userEvent.click(lookQ(el, "[data-test=cancel]")!);
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(lookQ(el, "form")).toBeNull();
    expect(back).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "theme", id: "gone", canEdit: true },
    { kind: "theme", id: "t-xmas", canEdit: false },
    { kind: "rename", id: "gone", canEdit: true },
    { kind: "rename", id: "t-xmas", canEdit: false },
  ])(
    "returns an unavailable theme link to the list ($kind $id, can edit $canEdit)",
    async ({ kind, id, canEdit }) => {
      history.replaceState(null, "", `/appearance/${kind}/${id}`);
      const { api } = stubApi([json(BOTH)]);
      const el = await mount(api, canEdit);
      await expect.poll(() => location.pathname).toBe("/appearance");
      expect(heading(el)).toBe("Look");
      const refusal = linkRefusal(el);
      expect(refusal?.message).toBe(
        canEdit
          ? "This theme is no longer available."
          : "You don’t have permission to edit this theme.",
      );
      expect(table(el).shadowRoot!.querySelector('[data-test="theme-row-t-xmas"]')).not.toBeNull();
      await userEvent.click(refusal!.shadowRoot!.querySelector("wt-icon-button")!);
      await expect.poll(() => linkRefusal(el)).toBeNull();
      expect(focused()).toBe(q(el, "h1"));
    },
  );

  it.each(
    [1280, 390].flatMap((width) =>
      ["theme", "rename"].map((kind) => ({ width, kind, address: `/appearance/${kind}/gone` })),
    ),
  )("a theme that has gone takes its own row at $width px ($kind)", async ({ width, address }) => {
    const before = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(width, 900);
    history.replaceState(null, "", address);
    const { el } = await mountBoth();
    await expect.poll(() => linkRefusal(el)).not.toBeNull();
    const box = linkRefusal(el)!.getBoundingClientRect();
    expect(box.height).toBeGreaterThan(0);
    expect(box.top).toBeGreaterThanOrEqual(q(el, "h1")!.getBoundingClientRect().bottom);
    const controls = [card(el)!, themesCard(el)!].flatMap((part) => [
      ...part.shadowRoot!.querySelectorAll("wt-button"),
    ]);
    expect(controls).toContain(lookQ(el, "[data-test=edit]"));
    for (const at of [card(el)!, ...controls].map((part) => part.getBoundingClientRect()))
      expect(at.top).toBeGreaterThanOrEqual(box.bottom);
  });

  it("editing the built-in look clears a missing theme's notice", async () => {
    history.replaceState(null, "", "/appearance/rename/gone");
    const { el } = await mountBoth([{ ...BOTH, inUse: null }]);
    await expect.poll(() => linkRefusal(el)).not.toBeNull();
    await userEvent.click(lookQ(el, "[data-test=edit]")!);
    await expect.poll(() => lookQ(el, "form")).not.toBeNull();
    expect(linkRefusal(el)).toBeNull();
  });

  const RENAME = "/appearance/rename/t-xmas";
  const nameHost = (el: Screen) =>
    themesCard(el)!.shadowRoot!.querySelector("dashboard-theme-name-dialog")!;
  const nameDialog = (el: Screen) => nameHost(el).shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  const typedName = (el: Screen) =>
    nameDialog(el).querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")?.value;
  const nameInput = (el: Screen) =>
    nameDialog(el).querySelector("wt-input[name=name]")!.shadowRoot!.querySelector("input")!;
  async function clickRename(list = BOTH): Promise<Screen> {
    history.replaceState(null, "", "/appearance");
    const { el } = await mountBoth([list]);
    await choose(el, "t-xmas", "rename");
    await expect.poll(() => location.pathname).toBe(RENAME);
    return el;
  }
  async function pressName(el: Screen, button: "save" | "back"): Promise<void> {
    const closed = dialogClosed(nameDialog(el));
    await userEvent.click(
      nameDialog(el).querySelector<WtButton>(`wt-button[data-test=name-${button}]`)!,
    );
    await closed;
  }
  async function typeName(el: Screen, name: string): Promise<void> {
    await expect.poll(() => nameDialog(el).open).toBe(true);
    const field = nameDialog(el).querySelector("wt-input[name=name]")!;
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, name);
  }
  function focused(): Element | null {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  }

  it("a fresh rename address opens the name window, and closing it leaves the Appearance page", async () => {
    history.replaceState(null, "", RENAME);
    const { el } = await mountBoth();
    await expect.poll(() => nameDialog(el).open).toBe(true);
    expect(typedName(el)).toBe("Christmas");
    await expect.poll(focused).toBe(nameInput(el));
    const back = vi.spyOn(history, "back");
    await pressName(el, "back");
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(back).not.toHaveBeenCalled();
    expect(linkRefusal(el)).toBeNull();
  });

  it("a click adds one step, Back closes the window and returns focus to ⋮, and Forward opens it again", async () => {
    const push = vi.spyOn(history, "pushState");
    const el = await clickRename();
    expect(push).toHaveBeenCalledOnce();
    await expect.poll(() => nameDialog(el).open).toBe(true);
    await expect.poll(focused).toBe(nameInput(el));
    history.back();
    await expect.poll(() => nameDialog(el).open).toBe(false);
    await expect.poll(focused).toBe(menu(el, "t-xmas").shadowRoot!.querySelector("button"));
    history.forward();
    await expect.poll(() => nameDialog(el).open).toBe(true);
    expect(location.pathname).toBe(RENAME);
    expect(typedName(el)).toBe("Christmas");
  });

  it("saving returns to the list once and does not open the window again", async () => {
    const el = await clickRename();
    await typeName(el, "Holiday");
    const show = vi.spyOn(nameHost(el), "show");
    const back = vi.spyOn(history, "back").mockImplementationOnce(() => {});
    void pressName(el, "save");
    await expect.poll(() => back.mock.calls.length).toBe(1);
    // A new list can arrive while the browser has still to step back.
    const detail: ThemesChanged = { kind: "switched", inUse: null };
    themesCard(el)!.dispatchEvent(new CustomEvent("themes-changed", { detail }));
    await settle(el);
    history.back();
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(show).not.toHaveBeenCalled();
  });

  it("a live list refresh keeps the typed name; losing the right to edit closes its window", async () => {
    history.replaceState(null, "", RENAME);
    const { el, api } = await mountBoth([BOTH, { ...BOTH, inUse: CHRISTMAS.id }]);
    await typeName(el, "Holiday");
    api.liveData.invalidate([{ type: "custom_themes" }]);
    await expect.poll(() => themesCard(el)!.list!.inUse).toBe(CHRISTMAS.id);
    await settle(el);
    expect(nameDialog(el).open).toBe(true);
    expect(typedName(el)).toBe("Holiday");
    expect(location.pathname).toBe(RENAME);
    el.canEdit = false;
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(linkRefusal(el)?.message).toBe("You don’t have permission to edit this theme.");
  });

  it("taking the page away leaves the rename address", async () => {
    const el = await clickRename();
    const back = vi.spyOn(history, "back");
    el.remove();
    await flush(el);
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe(RENAME);
  });

  const logoRoot = (el: Screen) =>
    lookQ(el, "dashboard-theme-logo-field")?.shadowRoot?.querySelector("dashboard-image-upload")
      ?.shadowRoot;
  async function openLibrary(el: Screen): Promise<void> {
    await userEvent.click(lookQ(el, "[data-test=edit]")!);
    await expect.poll(() => logoRoot(el)?.querySelector("[data-test=choose-image]")).toBeTruthy();
    await userEvent.click(logoRoot(el)!.querySelector("[data-test=choose-image]")!);
    await expect.poll(() => logoRoot(el)!.querySelector("wt-modal")?.open).toBe(true);
  }

  it.each(["copy", "use", "delete", "first save", "image library"])(
    "Forward to a rename leaves an open %s window alone and drops the address",
    async (kind) => {
      const el = await clickRename({ ...BOTH, inUse: null });
      await pressName(el, "back");
      await expect.poll(() => location.pathname).toBe("/appearance");
      if (kind === "first save") {
        await userEvent.click(lookQ(el, "[data-test=edit]")!);
        await squareCorners(el);
        await userEvent.click(lookQ(el, "[data-test=save]")!);
      } else if (kind === "image library") await openLibrary(el);
      else await choose(el, "t-xmas", kind);
      const open = () =>
        [card(el)!.shadowRoot!, themesCard(el)!.shadowRoot!, logoRoot(el)]
          .flatMap((root) => [...(root?.querySelectorAll<WtDialog>("*") ?? [])])
          .filter((window) => /-dialog$|^wt-modal$/.test(window.localName) && window.open);
      await expect.poll(() => open().length).toBe(1);
      const before = open();
      history.forward();
      await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
      await expect.poll(() => location.pathname).toBe("/appearance");
      await settle(el);
      expect(open()).toEqual(before);
      if (kind === "copy") expect(typedName(el)).toBe("Christmas (copy)");
    },
  );

  it("Forward opens a rename after the editor closed with its image library open", async () => {
    const el = await clickRename({ ...BOTH, inUse: null });
    await pressName(el, "back");
    await expect.poll(() => location.pathname).toBe("/appearance");
    await openLibrary(el);
    card(el)!.closeFromAddress();
    await expect.poll(() => lookQ(el, "form")).toBeNull();
    history.forward();
    await expect.poll(() => nameDialog(el).open).toBe(true);
    expect(location.pathname).toBe(RENAME);
  });

  it("a rename opened from the address keeps the missing theme's notice; a click clears it", async () => {
    history.replaceState(null, "", "/appearance/theme/gone/rename/t-xmas");
    const { el } = await mountBoth();
    await expect.poll(() => nameDialog(el).open).toBe(true);
    await expect.poll(() => location.pathname).toBe(RENAME);
    expect(linkRefusal(el)?.message).toBe("This theme is no longer available.");
    await pressName(el, "back");
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(linkRefusal(el)).not.toBeNull();
    await choose(el, "t-xmas", "rename");
    await expect.poll(() => location.pathname).toBe(RENAME);
    expect(linkRefusal(el)).toBeNull();
  });

  it("choosing Rename clears a notice that arrived while the row's menu was open", async () => {
    history.replaceState(null, "", "/appearance");
    const { el } = await mountBoth();
    const actions = await openMenu(el, "t-xmas");
    history.pushState(history.state, "", "/appearance/theme/gone");
    window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    await expect.poll(() => linkRefusal(el)).not.toBeNull();
    await userEvent.click(actions.querySelector<HTMLElement>('[data-test="rename-t-xmas"]')!);
    await expect.poll(() => nameDialog(el).open).toBe(true);
    expect(linkRefusal(el)).toBeNull();
  });

  it("clears the linked editor when the right to edit is removed", async () => {
    history.replaceState(null, "", "/appearance/theme/t-xmas");
    const { el } = await mountBoth();
    await expect.poll(() => heading(el)).toBe("Edit theme: Christmas");
    el.canEdit = false;
    await expect.poll(() => location.pathname).toBe("/appearance");
    expect(lookQ(el, "form")).toBeNull();
    expect(linkRefusal(el)?.message).toBe("You don’t have permission to edit this theme.");
  });

  it("keeps a copied theme address on a read failure and opens it after Retry", async () => {
    history.replaceState(null, "", "/appearance/theme/t-xmas");
    const { api } = stubApi([json({ error: { code: "permission.denied" } }, 403), json(BOTH)]);
    const el = await mount(api);
    await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).not.toBeNull();
    expect(location.pathname).toBe("/appearance/theme/t-xmas");
    await userEvent.click(q(el, "[data-first-read-retry]") as WtButton);
    await expect.poll(() => heading(el)).toBe("Edit theme: Christmas");
  });

  async function mountBoth(lists: ThemeList[] = [BOTH]) {
    setLocale("en-GB");
    const stub = routedApi(lists);
    const el = await mount(stub.api);
    await expect.poll(() => themesCard(el)?.list).toEqual(lists[0]);
    const scroll = vi.spyOn(card(el)!, "scrollIntoView").mockImplementation(() => {});
    await settle(el);
    return { el, scroll, ...stub };
  }

  it("adding a theme clears the missing theme notice and opens the Look card's editor", async () => {
    history.replaceState(null, "", "/appearance/theme/gone");
    const { el } = await mountBoth();
    await expect.poll(() => linkRefusal(el)?.message).toBe("This theme is no longer available.");
    await userEvent.click(
      themesCard(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=new-theme]")!,
    );
    await expect.poll(() => heading(el)).toBe("Add theme");
    expect(linkRefusal(el)).toBeNull();
  });

  it("a row's Edit and Add theme open the Look card's editor", async () => {
    const { el, scroll } = await mountBoth();
    await choose(el, "t-xmas", "edit");
    expect(heading(el)).toBe("Edit theme: Christmas");
    expect(location.pathname).toBe("/appearance/theme/t-xmas");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenLastCalledWith({ block: "start" });
    expect(themesCard(el)!.editingId).toBe("t-xmas");
    await userEvent.click(
      themesCard(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=new-theme]")!,
    );
    await settle(el);
    expect(heading(el)).toBe("Add theme");
    expect(location.pathname).toBe("/appearance");
    expect(themesCard(el)!.editingId).toBeNull();
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("the theme being edited has no Delete on its row", async () => {
    const { el } = await mountBoth();
    await choose(el, "t-xmas", "edit");
    let actions = await openMenu(el, "t-xmas");
    expect(actions.querySelector("[data-test=delete-t-xmas]")).toBeNull();
    expect(actions.querySelector("[data-test=edit-t-xmas]")).not.toBeNull();
    (actions as WtRowActions).hide();
    await userEvent.click(lookQ(el, "[data-test=cancel]")!);
    await settle(el);
    expect(themesCard(el)!.editingId).toBeNull();
    actions = await openMenu(el, "t-xmas");
    expect(actions.querySelector("[data-test=delete-t-xmas]")).not.toBeNull();
  });

  it("renaming the edited theme from its row renames the editor's heading", async () => {
    const { el } = await mountBoth();
    await choose(el, "t-xmas", "edit");
    await squareCorners(el);
    await choose(el, "t-xmas", "rename");
    const host = themesCard(el)!.shadowRoot!.querySelector("dashboard-theme-name-dialog")!;
    await host.updateComplete;
    const dialog = host.shadowRoot!.querySelector<WtDialog>("wt-dialog[data-test=name-dialog]")!;
    await expect.poll(() => dialog.open).toBe(true);
    dialog.querySelector("wt-input[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Holiday" },
        bubbles: true,
        composed: true,
      }),
    );
    await settle(el);
    const closed = dialogClosed(dialog);
    await userEvent.click(dialog.querySelector<WtButton>("wt-button[data-test=name-save]")!);
    await closed;
    await settle(el);
    expect(heading(el)).toBe("Edit theme: Holiday");
    expect(cornersValue(el)).toBe("square");
  });

  it("a rename from another dashboard does the same", async () => {
    const { el, api } = await mountBoth([
      BOTH,
      { ...BOTH, themes: [LUCIA, named(CHRISTMAS, "t-xmas", "Holiday")] },
    ]);
    await choose(el, "t-xmas", "edit");
    await squareCorners(el);
    api.liveData.invalidate([{ type: "custom_themes" }]);
    await expect.poll(() => heading(el)).toBe("Edit theme: Holiday");
    expect(cornersValue(el)).toBe("square");
  });

  it("a switch leaves the draft and the editor as they are", async () => {
    const { el } = await mountBoth();
    await choose(el, "t-xmas", "edit");
    await squareCorners(el);
    const useRow = async (key: string) => {
      await choose(el, key, "use");
      const host = themesCard(el)!.shadowRoot!.querySelector("dashboard-theme-switch-dialog")!;
      await host.updateComplete;
      const dialog = host.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
      await expect.poll(() => dialog.open).toBe(true);
      const closed = dialogClosed(dialog);
      await userEvent.click(dialog.querySelector<WtButton>("wt-button[data-test=switch-use]")!);
      await closed;
      await settle(el);
    };
    await useRow("t-xmas");
    expect(heading(el)).toBe("Look");
    expect(editingLine(el)).toBe(
      "Theme in use: Christmas. Saving changes every screen and updates the logo on the next receipt unless the department uses its own.",
    );
    expect(cornersValue(el)).toBe("square");
    await useRow("t-lucia");
    expect(heading(el)).toBe("Edit theme: Christmas");
    expect(cornersValue(el)).toBe("square");
  });

  it("a delete from another dashboard keeps slice 5's behaviour", async () => {
    const { el, api, fetchImpl } = await mountBoth([BOTH, { themes: [LUCIA], inUse: LUCIA.id }]);
    expect(CHRISTMAS.warnings).toEqual([]);
    await choose(el, "t-xmas", "edit");
    await squareCorners(el);
    api.liveData.invalidate([{ type: "custom_themes" }]);
    await expect.poll(() => card(el)!.list?.themes.length).toBe(1);
    await settle(el);
    expect(editingLine(el)).toBe(t("appearance.editing_not_in_use"));
    expect(heading(el)).toBe("Edit theme: Christmas");
    expect(cornersValue(el)).toBe("square");
    await userEvent.click(lookQ(el, "[data-test=save]")!);
    const actions = lookQ(el, "wt-form-actions") as HTMLElementTagNameMap["wt-form-actions"];
    await expect
      .poll(async () => (await formMessageOf(actions))?.textContent?.trim())
      .toBe(codeMessage("theme.not_found"));
    expect((lookQ(el, "[data-test=save]") as WtButton).disabled).toBe(false);
    expect(fetchImpl.mock.calls.filter(([, init]) => init.method === "PUT")).toHaveLength(1);
  });
});
