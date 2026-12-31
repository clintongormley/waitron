import { expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { createRequest, currentLocale, LiveData, setLocale } from "@waitron/dashboard-kit";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import "./index.js";

const today = "2026-12-30";
const person = { personId: "ana", name: "Ana" };
function mount(address = "/contracts") {
  const previous = location.href,
    locale = currentLocale();
  const el = document.createElement("dashboard-contracts-screen");
  onTestFinished(() => {
    el.remove();
    history.replaceState(null, "", previous);
    setLocale(locale);
  });
  setLocale("en");
  history.replaceState(null, "", address);
  const liveData = new LiveData();
  const fetchImpl = vi.fn<typeof fetch>(async (url) => {
    switch (String(url)) {
      case "/management-api/contracts":
        return Response.json({
          today,
          people: [{ ...person, limits: [], contracts: [] }],
          profiles: [],
        });
      case "/management-api/contracts/ana":
        return Response.json({
          today,
          person,
          revision: 1,
          limits: [],
          contracts: [],
          profiles: [],
        });
      case "/management-api/rule-profiles":
        return Response.json({
          today,
          profiles: [
            {
              id: "floor",
              name: "Floor",
              revision: 1,
              uses: [],
              versions: [{ id: "one", startsOn: today, figures: NEUTRAL_WORK_RULES.profileStart }],
            },
          ],
          start: NEUTRAL_WORK_RULES.profileStart,
          venue: { revision: 1, break: NEUTRAL_WORK_RULES.breakRule },
        });
      default:
        throw new Error(String(url));
    }
  });
  Object.assign(el, { request: createRequest({ fetchImpl }), liveData });
  applyTokens(el);
  return {
    el,
    liveData,
    fetchImpl,
    show() {
      document.body.append(el);
    },
  };
}

it("refreshes the visible list after a person changes and releases it on leaving", async () => {
  const { el, show, liveData, fetchImpl } = mount();
  show();
  await expect.element(page.getByText("Ana", { exact: true }).first()).toBeVisible();
  expect(new Headers(fetchImpl.mock.calls[0]![1]?.headers).get("x-waitron-live")).toBe("1");
  fetchImpl.mockResolvedValueOnce(
    Response.json({
      today,
      profiles: [],
      people: [{ ...person, limits: [], name: "Anna", contracts: [] }],
    }),
  );
  liveData.invalidate([{ type: "persons" }]);
  await expect.element(page.getByText("Anna", { exact: true }).first()).toBeVisible();
  el.remove();
  expect(liveData.interests).toEqual([]);
});

it("retries a failed first read and keeps the list if the box goes away", async () => {
  const { show, liveData, fetchImpl, el } = mount();
  fetchImpl.mockResolvedValueOnce(
    Response.json({ error: { code: "server.internal" } }, { status: 500 }),
  );
  show();
  await expect.element(page.getByText("The contracts could not be loaded.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByText("Ana", { exact: true }).first()).toBeVisible();
  fetchImpl.mockRejectedValueOnce(new TypeError("offline"));
  liveData.invalidate([{ type: "employments" }]);
  await expect.element(page.getByText("Can't reach the box.")).toBeVisible();
  const alert = page.getByText("Can't reach the box.").element();
  const panel = el.shadowRoot!.querySelector(".first-read-notice")!;
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  expect(table.getBoundingClientRect().top - panel.getBoundingClientRect().bottom).toBeCloseTo(12);
  const name = page.getByText("Ana", { exact: true }).first().element();
  expect(alert.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    name.getBoundingClientRect().top,
  );
  await expect.element(page.getByText("Ana", { exact: true }).first()).toBeVisible();
});

it("opens the profiles address directly and gives each tab its own address", async () => {
  const { show, el } = mount("/contracts/view/profiles");
  show();
  await expect.element(page.getByText("For the whole venue")).toBeVisible();
  const card = el.shadowRoot!.querySelector(".settings-card")!;
  const table = el.shadowRoot!.querySelector('[slot="profiles"] wt-data-table')!;
  expect(table.getBoundingClientRect().top - card.getBoundingClientRect().bottom).toBeCloseTo(24);
  await page.getByRole("tab", { name: "Contracts" }).click();
  expect(location.pathname).toBe("/contracts");
  await expect.element(page.getByText("Ana", { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Rule profiles" }).click();
  expect(location.pathname).toBe("/contracts/view/profiles");
});

it("opens Ana's contract from a fresh address and Close leaves the list", async () => {
  const { show, el } = mount("/contracts/person/ana");
  show();
  await expect.element(page.getByText("Contract for Ana")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await vi.waitFor(() => expect(location.pathname).toBe("/contracts"));
  expect(el.shadowRoot!.querySelector("wt-contract-window")).toBeNull();
  await expect.element(page.getByText("Ana", { exact: true }).first()).toBeVisible();
});

it("opens a linked rule profile and returns to profiles on Cancel", async () => {
  const { show } = mount("/contracts/view/profiles/profile/floor");
  show();
  await expect.element(page.getByText("Edit profile"), { timeout: 1500 }).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await vi.waitFor(() => expect(location.pathname).toBe("/contracts/view/profiles"));
  await expect.element(page.getByText("Floor", { exact: true }).first()).toBeVisible();
});

it("offers Add profile and venue break editing only in Rule profiles", async () => {
  const { show, el } = mount("/contracts/view/profiles");
  show();
  await expect
    .element(page.getByRole("button", { name: "Add profile" }), { timeout: 1500 })
    .toBeVisible();
  await page.getByRole("button", { name: "Add profile" }).click();
  expect(el.shadowRoot!.querySelector("wt-rule-profile-window")).toBeTruthy();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  expect(el.shadowRoot!.querySelector("wt-venue-rules-window")).toBeTruthy();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: "Contracts" }).click();
  expect(el.shadowRoot!.querySelector('[slot="actions"]')).toBeNull();
});

it("closes a missing person's address with a notice on the list", async () => {
  const { show, fetchImpl } = mount("/contracts/person/gone");
  fetchImpl.mockImplementation(async (url) =>
    String(url).endsWith("/gone")
      ? Response.json({ error: { code: "person.not_found" } }, { status: 404 })
      : Response.json({ today, people: [], profiles: [] }),
  );
  show();
  await expect
    .element(page.getByText("This contract could not be opened."), { timeout: 1500 })
    .toBeVisible();
  expect(location.pathname).toBe("/contracts");
});

it("links help to the contracts section of the staff guide", async () => {
  const { el, show } = mount();
  show();
  await expect
    .poll(() => el.shadowRoot?.querySelector("wt-help-tooltip")?.getAttribute("guide-href"))
    .toBe("/help/en/staff#contracts");
});

it("puts the end date on a muted line below the weekly hours", async () => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(1280, 800);
  const { original } = await import("../../test/contract-window.js");
  const { el, show, fetchImpl } = mount();
  fetchImpl.mockResolvedValueOnce(
    Response.json({
      today,
      profiles: [],
      people: [{ ...person, limits: [], contracts: [{ ...original, endDate: "2026-12-20" }] }],
    }),
  );
  show();
  await expect.element(page.getByText("Ended 20 Dec 2026", { exact: true }).first()).toBeVisible();
  const note = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelector("small")!;
  expect(getComputedStyle(note).display).toBe("block");
  expect(getComputedStyle(note).color).not.toBe(getComputedStyle(note.parentElement!).color);
});

it("keeps the typed name when a refresh drops the open profile", async () => {
  const { el, show, liveData, fetchImpl } = mount("/contracts/view/profiles/profile/floor");
  show();
  await expect.element(page.getByText("Edit profile")).toBeVisible();
  const name = () =>
    el.shadowRoot
      ?.querySelector("wt-rule-profile-window")
      ?.shadowRoot?.querySelector("wt-input")
      ?.shadowRoot?.querySelector("input");
  name()!.value = "Terrace";
  name()!.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await dropProfile(fetchImpl, liveData);
  expect(name()?.value).toBe("Terrace");
});

it("returns a missing profile address to the list with a notice", async () => {
  const { show, el } = mount("/contracts/view/profiles/profile/gone");
  show();
  await expect.poll(() => location.pathname).toBe("/contracts/view/profiles");
  await expect.element(page.getByText("This rule profile could not be opened.")).toBeVisible();
  await page.getByRole("link", { name: "Floor", exact: true }).first().click({ timeout: 1800 });
  await expect.element(page.getByText("Edit profile")).toBeVisible();
  expect(el.shadowRoot!.querySelector(".list-refusal")).toBeNull();
});

async function dropProfile(fetchImpl: ReturnType<typeof mount>["fetchImpl"], liveData: LiveData) {
  fetchImpl.mockResolvedValueOnce(
    Response.json({
      today,
      profiles: [],
      start: NEUTRAL_WORK_RULES.profileStart,
      venue: { revision: 1, break: NEUTRAL_WORK_RULES.breakRule },
    }),
  );
  liveData.refresh();
  await expect.element(page.getByText("No rule profiles yet.")).toBeVisible();
}

it("replaces a deleted profile on Forward without a second Back", async () => {
  const { show, fetchImpl, liveData } = mount("/contracts/view/profiles");
  show();
  await page.getByRole("link", { name: "Floor", exact: true }).first().click({ timeout: 1800 });
  await page.getByRole("button", { name: "Cancel" }).click({ timeout: 1800 });
  await expect.poll(() => location.pathname).toBe("/contracts/view/profiles");
  await dropProfile(fetchImpl, liveData);
  // A synchronous fallback stops a repeated Back from starving the browser's history event.
  const back = vi
    .spyOn(history, "back")
    .mockImplementation(() => history.replaceState(null, "", "/contracts/view/profiles"));
  onTestFinished(() => {
    back.mockRestore();
  });
  history.forward();
  await expect.element(page.getByText("This rule profile could not be opened.")).toBeVisible();
  expect(back).not.toHaveBeenCalled();
  expect(location.pathname).toBe("/contracts/view/profiles");
});

it.each([
  ["/contracts", "/contracts", "The contracts could not be loaded."],
  ["/contracts/view/profiles", "/rule-profiles", "The rule profiles could not be loaded."],
  ["/contracts/person/ana", "/ana", "This contract could not be opened."],
])("shows loading in place before naming a failed read at %s", async (address, suffix, message) => {
  const { show, fetchImpl, el } = mount(address);
  let finish!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const read = fetchImpl.getMockImplementation()!;
  fetchImpl.mockImplementation((url, options) =>
    String(url).endsWith(suffix) ? pending : read(url, options),
  );
  if (suffix === "/ana") {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      show();
      await vi.advanceTimersByTimeAsync(400);
      expect(el.shadowRoot!.querySelector("wt-placeholder")).toBeNull();
      expect(el.shadowRoot!.textContent).not.toContain("Still waiting");
      await vi.advanceTimersByTimeAsync(4600);
      expect(el.shadowRoot!.textContent).toContain("Still waiting for the box…");
    } finally {
      vi.useRealTimers();
    }
  } else {
    show();
    await expect
      .poll(
        () =>
          (suffix === "/contracts"
            ? el.shadowRoot!.querySelector("wt-data-table")?.shadowRoot
            : el.shadowRoot
          )?.querySelector("wt-placeholder"),
        { timeout: 1400 },
      )
      .toBeTruthy();
  }
  finish(Response.json({ error: { code: "server.internal" } }, { status: 500 }));
  await expect.element(page.getByText(message)).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Rule profiles" })).toBeVisible();
});

it("returns focus to Ana on Back", async () => {
  const { show, el } = mount();
  show();
  await page.getByRole("link", { name: "Ana", exact: true }).first().click({ timeout: 1800 });
  await expect.element(page.getByText("Contract for Ana")).toBeVisible();
  history.back();
  await expect.poll(() => location.pathname).toBe("/contracts");
  await expect
    .poll(() =>
      el
        .shadowRoot!.querySelector("wt-data-table")!
        .shadowRoot!.activeElement?.getAttribute("href"),
    )
    .toBe("/contracts/person/ana");
});

it.each([390, 1280])("keeps the warning inline only in the phone row at %i", async (width) => {
  await page.viewport(width, 800);
  const { el, show, fetchImpl } = mount();
  const pay = { unit: "month", amountCents: 150000, toCheck: true };
  const terms = [{ startsOn: today, minutesPerWeek: 2400, pay }];
  const contracts = [{ startDate: today, endDate: null, terms }];
  fetchImpl.mockResolvedValueOnce(
    Response.json({
      today,
      profiles: [],
      socialSecurityBasisPoints: 0,
      people: [{ ...person, limits: [], contracts }],
    }),
  );
  show();
  await expect.element(page.getByText("Hours changed, check the pay").first()).toBeVisible();
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const warning = table.shadowRoot!.querySelector('[part~="pay-warning"]')!;
  if (width === 390)
    expect(getComputedStyle(warning).fontSize).toBe(
      getComputedStyle(warning.parentElement!).fontSize,
    );
  expect(getComputedStyle(warning).display).toBe(width === 390 ? "inline" : "block");
});
