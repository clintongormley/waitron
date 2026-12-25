import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtDataTable, WtInput } from "@waitron/ui";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto } from "../api/orders-api.js";
import { setLocale } from "../i18n/t.js";
import {
  found,
  LEFT,
  LI,
  mountFind,
  NOW,
  ONLINE,
  ROWS,
  TERRACE,
} from "../testing/find-customer-fixture.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";

beforeEach(async () => {
  await page.viewport(1280, 900);
  setLocale("en-GB");
  vi.setSystemTime(NOW);
  history.replaceState(null, "", "/find");
});
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setLocale("es-ES");
});

type Root = ShadowRoot;
const input = (root: Root) => root.querySelector<WtInput>('wt-input[name="q"]')!;
const type = (root: Root, value: string) =>
  userEvent.fill(input(root).shadowRoot!.querySelector("input")!, value);
const menu = (root: Root) => root.querySelector("h1 ~ wt-row-actions");
const bar = (root: Root) => root.querySelector("wt-selecting-header")!;
const count = (root: Root) =>
  bar(root).shadowRoot!.querySelector('[part="count"]')!.textContent!.trim();
const zip = (root: Root) =>
  bar(root).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=download]")!;
const cancel = (root: Root) => bar(root).shadowRoot!.querySelector<HTMLElement>('[part="cancel"]')!;
const table = (root: Root) => root.querySelector<WtDataTable<unknown>>("wt-data-table")!;
const ticks = (root: Root) => [
  ...(table(root)?.shadowRoot!.querySelectorAll<HTMLInputElement>('[part="row-checkbox"]') ?? []),
];
const ticked = (root: Root) => ticks(root).map(({ checked }) => checked);
const all = (root: Root) =>
  table(root).shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
const refusal = (root: Root) => root.querySelector<HTMLElement>("wt-selecting-header + .refusal");
const leftOut = (root: Root) => root.querySelector("wt-notice");
const told = (root: Root) => leftOut(root)?.textContent!.trim();
const said = (root: Root) => refusal(root)?.querySelector("[role=alert]")!.textContent!.trim();

async function choose(root: Root): Promise<void> {
  menu(root)!.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!.click();
  const item = menu(root)!.querySelector("wt-button")!;
  await slidIn(item);
  await userEvent.click(item);
  await expect.poll(() => bar(root).open).toBe(true);
}

/** The page with its bar open and `answer` found for "bo li". */
async function copying(answer: FoundVisitDto[] = ROWS, download = vi.fn()) {
  const find = vi.fn().mockResolvedValue(found(answer));
  const mounted = await mountFind(find, {
    canCopy: true,
    api: { downloadCustomerCopy: download },
  });
  await choose(mounted.root);
  await type(mounted.root, "bo li");
  await expect.poll(() => ticks(mounted.root).length).toBe(answer.length);
  return { ...mounted, find, download };
}

function savedFiles() {
  const saved: { blob: Blob; name: string }[] = [];
  let blob!: Blob;
  vi.spyOn(URL, "createObjectURL").mockImplementation((each) => {
    blob = each as Blob;
    return "blob:copy";
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ blob, name: this.download });
  });
  return saved;
}

it("offers the copy beside the title only to a person who may export personal data, and opens the bar before any search with the cursor in the field", async () => {
  expect(menu((await mountFind(vi.fn())).root)).toBeNull();
  cleanupWidgets();
  const { root } = await mountFind(vi.fn(), { canCopy: true });
  const items = [...menu(root)!.querySelectorAll("wt-button, a, button")];
  expect(items.map((item) => item.textContent!.trim())).toEqual(["Copy a customer's data…"]);
  expect(bar(root).open).toBe(false);
  await choose(root);
  expect(count(root)).toBe("0 selected");
  expect(zip(root).textContent!.trim()).toBe("Download ZIP");
  expect(zip(root).disabled).toBe(true);
  await expect.poll(() => root.activeElement).toBe(input(root));
});

it("shows ticks on the visits, not on the headings, only while the bar is open", async () => {
  const { root } = await copying();
  all(root).click();
  await expect.poll(() => count(root)).toBe("6 selected");
  expect(ticked(root)).toEqual(ROWS.map(() => true));
  expect(ticks(root)[2]!.getAttribute("aria-label")).toBe("Bo Li · Terrace 3 · 13 Dec 15:10");
  await userEvent.click(cancel(root));
  await expect.poll(() => bar(root).open).toBe(false);
  await expect.poll(() => ticks(root)).toEqual([]);
  await expect.poll(() => root.activeElement).toBe(menu(root));
  await choose(root);
  expect(count(root)).toBe("0 selected");
  expect(ticked(root)).toEqual(ROWS.map(() => false));
});

it.each([1280, 390])("stands ⋮ straight above the rows' own at %i px", async (width) => {
  await page.viewport(width, 900);
  const { root } = await copying([LI]);
  const middle = (at: ParentNode) => {
    const box = at.querySelector("wt-row-actions")!.getBoundingClientRect();
    return box.left + box.width / 2;
  };
  await expect
    .poll(() => Math.abs(middle(root) - middle(table(root).shadowRoot!)))
    .toBeLessThanOrEqual(1);
});

it("keeps every tick, by visit and person, through a new search and Show more, and sends them all", async () => {
  const { root, find, download } = await copying(
    [TERRACE, LEFT],
    vi.fn().mockRejectedValue({ code: "server.internal" }),
  );
  ticks(root)[0]!.click();
  await expect.poll(() => count(root)).toBe("1 selected");
  find.mockResolvedValue(found([LI], true));
  await type(root, "li bo");
  await expect.poll(() => ticks(root).length).toBe(1);
  ticks(root)[0]!.click();
  await expect.poll(() => count(root)).toBe("2 selected");
  find.mockResolvedValue(found([LI, ONLINE]));
  root.querySelector<HTMLElement>("[data-test=show-more]")!.click();
  await expect.poll(() => ticked(root)).toEqual([true, false]);
  expect(count(root)).toBe("2 selected");
  zip(root).click();
  await expect.poll(() => download.mock.calls).toEqual([[[TERRACE, LI]]]);

  const ana = { name: "Ana", detail: "ana@example.com" };
  const HERS = { ...TERRACE, customer: ana, person: ana };
  find.mockResolvedValue(found([HERS, LEFT]));
  await type(root, "ana");
  await expect.poll(() => ticked(root)).toEqual([false, false]);
  ticks(root)[0]!.click();
  await expect.poll(() => count(root)).toBe("3 selected");
  zip(root).click();
  await expect.poll(() => download.mock.calls[1]).toEqual([[TERRACE, LI, HERS]]);
});

async function copyFirst(root: Root): Promise<void> {
  ticks(root)[0]!.click();
  await expect.poll(() => zip(root).disabled).toBe(false);
  zip(root).click();
}

/** The page with one visit ticked, whose file the test answers with. */
async function waiting() {
  const saved = savedFiles();
  let answer!: (file: Awaited<ReturnType<DashboardApi["downloadCustomerCopy"]>>) => void;
  const download = vi.fn(() => new Promise((resolve) => (answer = resolve)));
  const page = await copying([TERRACE, LEFT], download);
  await copyFirst(page.root);
  await expect.poll(() => zip(page.root).loading).toBe(true);
  return { ...page, saved, answer: (file: Parameters<typeof answer>[0]) => answer(file) };
}

it("asks for the file once, saves it under the box's name and keeps the ticks", async () => {
  const { root, saved, download, answer } = await waiting();
  zip(root).click();
  const blob = new Blob(["zip"]);
  answer({ blob, fileName: "bo-li-2026-12-24.zip", leftOut: null });
  await expect.poll(() => zip(root).loading).toBe(false);
  expect(download).toHaveBeenCalledOnce();
  expect(saved).toEqual([{ blob, name: "bo-li-2026-12-24.zip" }]);
  expect(count(root)).toBe("1 selected");
  expect(refusal(root)).toBeNull();
  expect(told(root)).toBe("");
});

it.each(["Cancel", "leaving the page", "another tick"])(
  "drops a file that comes after %s",
  async (then) => {
    const { root, el, saved, answer } = await waiting();
    if (then === "Cancel") cancel(root).click();
    else if (then === "leaving the page") el.remove();
    else {
      ticks(root)[1]!.click();
      await expect.poll(() => zip(root).loading).toBe(false);
      expect(count(root)).toBe("2 selected");
    }
    answer({ blob: new Blob([]), fileName: "bo-li.zip", leftOut: null });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(saved).toEqual([]);
  },
);

it.each(["another copy starts", "Cancel"])(
  "names what was left out, as information, until %s",
  async (then) => {
    const { root, answer } = await waiting();
    const line = leftOut(root)!;
    expect(line.getAttribute("role")).toBe("status");
    expect(line.getBoundingClientRect().height).toBe(0);
    expect(getComputedStyle(line).marginBlockEnd).toBe("0px");
    const details = ["marta@example.com", "612 345 678"];
    answer({ blob: new Blob([]), fileName: "bo-li.zip", leftOut: { details, count: 2 } });
    const words = "Left out of the ZIP: marta@example.com, 612 345 678";
    await expect.poll(() => told(root)).toBe(`${words}.`);
    expect(leftOut(root)).toBe(line);
    expect(refusal(root)).toBeNull();
    ticks(root)[1]!.click();
    await expect.poll(() => count(root)).toBe("2 selected");
    expect(told(root)).toBe(`${words}.`);
    if (then === "Cancel") {
      cancel(root).click();
      return expect.poll(() => leftOut(root)).toBeNull();
    }
    zip(root).click();
    await expect.poll(() => told(root)).toBe("");
    const more = [...details, "Ana"];
    answer({ blob: new Blob([]), fileName: "bo-li.zip", leftOut: { details: more, count: 7 } });
    await expect.poll(() => told(root)).toBe(`${words}, Ana and 4 more.`);
  },
);

it.each([
  ["customer_copy.nobody_named", "No selected row shows a customer."],
  ["invoice_customer.not_found", "A selected visit has changed or can no longer be found."],
  [
    "node.read_only",
    "This is a read-only copy of the box, so a customer's data cannot be downloaded here.",
  ],
])("says %s in red under the bar until the ticks change", async (code, words) => {
  const { root } = await copying([TERRACE, LEFT], vi.fn().mockRejectedValue({ code }));
  await copyFirst(root);
  await expect.poll(() => said(root)).toBe(words);
  expect(refusal(root)!.querySelector("wt-button")).toBeNull();
  expect(ticked(root)).toEqual([true, false]);
  expect(zip(root).disabled).toBe(false);
  ticks(root)[1]!.click();
  await expect.poll(() => refusal(root)).toBeNull();
});

it("offers to sign in as an administrator, under the line, once the right is lost", async () => {
  const { root, host } = await copying(
    [TERRACE],
    vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
  );
  const asked = vi.fn();
  host.addEventListener("admin-sign-in", asked);
  await copyFirst(root);
  await expect
    .poll(() => said(root))
    .toBe(
      "Only an administrator can download a customer's data, and this account can no longer do it. Signing in as an administrator signs you out here first.",
    );
  const signIn = refusal(root)!.querySelector("wt-button")!;
  expect(signIn.textContent!.trim()).toBe("Sign in as an administrator");
  signIn.click();
  expect(asked).toHaveBeenCalledOnce();
  expect(count(root)).toBe("1 selected");
});

it("says that more than 500 cannot go in one file, and sends none until some are unticked", async () => {
  const many = Array.from({ length: 501 }, (_, at) => ({ ...TERRACE, id: `o${at}` }));
  const { root } = await copying(many);
  all(root).click();
  await expect.poll(() => count(root)).toBe("501 selected");
  expect(said(root)).toBe("At most 500 visits can be copied at once.");
  expect(zip(root).disabled).toBe(true);
  ticks(root)[7]!.click();
  await expect.poll(() => count(root)).toBe("500 selected");
  expect(refusal(root)).toBeNull();
  expect(zip(root).disabled).toBe(false);
});
