import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, pageAt, resetPage, tokenColour } from "./test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import "./main-server-strip.js";
import type { TillMainServerStrip } from "./main-server-strip.js";

let originalLocale = currentLocale();

beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en");
});

afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  await resetPage();
});

const button = (el: TillMainServerStrip) =>
  el.shadowRoot!.querySelector<HTMLElement & LitElement>("wt-button[data-switch-to-spare]");

it("says the main server is silent and offers the switch only with showSwitch", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: false,
  });
  expect(el.shadowRoot!.textContent).toContain(t("server.main_silent"));
  expect(button(el)).toBeNull();
  el.showSwitch = true;
  await el.updateComplete;
  expect(button(el)!.textContent).toContain(t("server.switch_to_spare"));
});

it("dispatches switch-to-spare, bubbling and composed, when its button is pressed", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: true,
  });
  const pressed = vi.fn<(event: Event) => void>();
  document.addEventListener("switch-to-spare", pressed);
  try {
    await button(el)!.updateComplete;
    button(el)!.shadowRoot!.querySelector("button")!.click();
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(pressed.mock.calls[0]![0].composed).toBe(true);
  } finally {
    document.removeEventListener("switch-to-spare", pressed);
  }
});

it("says the main server still answers once refused", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: true,
    refused: true,
  });
  expect(el.shadowRoot!.textContent).toContain(t("server.main_still_answering"));
  expect(el.shadowRoot!.textContent).not.toContain(t("server.main_silent"));
  expect(button(el)).not.toBeNull();
});

it("says only that it can't reach the box, with no switch, when no server answers", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    noBoxAnswering: true,
    spareAnswering: false,
    showSwitch: true,
  });
  expect(el.shadowRoot!.querySelector(".heading")!.textContent!.trim()).toBe(
    "Can't reach the box.",
  );
  expect(el.shadowRoot!.textContent).not.toContain("WiFi");
  expect(el.shadowRoot!.textContent).not.toContain(t("server.main_silent"));
  expect(button(el)).toBeNull();
});

it("offers Try again, dispatching try-now, only while no box answers and it is asked to", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    noBoxAnswering: true,
    showTryNow: false,
  });
  const tryNow = () =>
    el.shadowRoot!.querySelector<HTMLElement & LitElement>("wt-button[data-try-now]");
  expect(tryNow()).toBeNull();
  await pageAt(390, 844);
  setLocale("es");
  el.showTryNow = true;
  await el.updateComplete;
  expect(tryNow()!.textContent!.trim()).toBe(t("server.try_again"));
  const pressed = vi.fn<(event: Event) => void>();
  document.addEventListener("try-now", pressed);
  try {
    await tryNow()!.updateComplete;
    const title = el.shadowRoot!.querySelector("#outage-heading")!.getBoundingClientRect();
    expect(tryNow()!.getBoundingClientRect().top).toBeLessThan(title.bottom);
    tryNow()!.shadowRoot!.querySelector("button")!.click();
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(pressed.mock.calls[0]![0].composed).toBe(true);
  } finally {
    document.removeEventListener("try-now", pressed);
  }
  tryNow()!.focus();
  el.showCloud = true;
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(tryNow());
  const cloud = el.shadowRoot!.querySelector<HTMLElement>("[data-start-in-cloud]")!;
  cloud.focus();
  await userEvent.keyboard("{Enter}");
  el.cloudRefused = true;
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(cloud);
  el.showTryNow = false;
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(cloud);
  el.showTryNow = true;
  el.noBoxAnswering = false;
  el.spareAnswering = true;
  await el.updateComplete;
  expect(tryNow()).toBeNull();
});

it.each([
  ["another box replies but the spare is silent", false],
  ["the spare replies before the round finishes", true],
] as const)("names the silent main box when %s", async (_case, spareAnswering) => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    noBoxAnswering: spareAnswering,
    spareAnswering,
    showSwitch: true,
  });
  expect(el.shadowRoot!.textContent).toContain(t("server.main_silent"));
  expect(button(el) !== null).toBe(spareAnswering);
});

it("paints with the danger colour", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
  });
  const probe = document.createElement("div");
  probe.style.color = "var(--wt-color-danger)";
  el.parentElement!.append(probe);
  const danger = getComputedStyle(probe).color;
  probe.remove();
  const strip = el.shadowRoot!.querySelector<HTMLElement>("[data-main-server-strip]")!;
  expect(getComputedStyle(strip).backgroundColor).toBe(danger);
  expect(danger).not.toBe("rgba(0, 0, 0, 0)");
});

it("keeps the spare first and offers Cloud independently of the spare permission", async () => {
  const { el, host } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: true,
    showCloud: true,
  });
  expect(
    [...el.shadowRoot!.querySelectorAll("wt-button")].map((b) =>
      b.getAttribute("data-start-in-cloud") !== null ? "cloud" : "spare",
    ),
  ).toEqual(["spare", "cloud"]);
  el.showSwitch = false;
  await el.updateComplete;
  const cloud = el.shadowRoot!.querySelector<HTMLElement & LitElement>("[data-start-in-cloud]")!;
  expect(cloud).not.toBeNull();
  const started = vi.fn();
  host.addEventListener("start-in-cloud", started);
  await cloud.updateComplete;
  cloud.shadowRoot!.querySelector("button")!.click();
  expect(started).toHaveBeenCalledOnce();
});

it("shows the Cloud check's busy state and neutral refusal even without a spare", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    showCloud: true,
    cloudBusy: true,
    cloudRefused: true,
  });
  const cloud = el.shadowRoot!.querySelector<HTMLElement & { loading: boolean }>(
    "[data-start-in-cloud]",
  )!;
  expect(cloud).not.toBeNull();
  expect(cloud.loading).toBe(true);
  expect(el.shadowRoot!.textContent).toContain("The main box is answering again.");
  expect(el.shadowRoot!.textContent).not.toContain(t("server.main_still_answering"));
});

it("words the silence as the owner asked: the main box, the switch and carrying on by itself", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: true,
    silentSince: Date.now() - 22_000,
  });
  const text = el.shadowRoot!.textContent!.replace(/\s+/g, " ");
  expect(text).toContain("The main box is not answering.");
  expect(text).toContain("Last contact: 0 min ago.");
  expect(button(el)!.textContent).toContain("Switch to the spare box");
  expect(text).toContain("If the main box answers again, the till carries on by itself.");
});

it("updates the last contact at the minute boundary", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  try {
    const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
      spareAnswering: true,
      silentSince: Date.now() - 22_000,
    });
    const line = () =>
      el.shadowRoot!.querySelector("[data-last-contact]")!.textContent!.replace(/\s+/g, " ").trim();
    expect(line()).toBe("Last contact: 0 min ago.");
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(line()).toBe("Last contact: 0 min ago.");
    vi.advanceTimersByTime(37_000);
    await el.updateComplete;
    expect(line()).toBe("Last contact: 1 min ago.");
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(line()).toBe("Last contact: 2 min ago.");
    setLocale("es");
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(line()).toBe(fill(t("server.last_contact_ago", "es"), { ago: "hace 2 min" }));
    expect(line()).not.toBe("Last contact: 2 min ago.");
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("counts the last contact from the main box's last answer, not from when its silence began", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  try {
    const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
      spareAnswering: true,
      silentSince: Date.now() - 20_000,
      lastAnsweredAt: Date.now() - 119_000,
    });
    const line = () =>
      el.shadowRoot!.querySelector("[data-last-contact]")!.textContent!.replace(/\s+/g, " ").trim();
    expect(line()).toBe("Last contact: 1 min ago.");
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(line()).toBe("Last contact: 2 min ago.");
    el.lastAnsweredAt = null;
    await el.updateComplete;
    expect(line()).toBe("Last contact: 0 min ago.");
  } finally {
    vi.useRealTimers();
  }
});

it("draws no last contact or carrying-on line once the main box answered a check", async () => {
  for (const props of [
    { spareAnswering: true, showSwitch: true, refused: true },
    { showCloud: true, cloudRefused: true },
  ]) {
    const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
      ...props,
      silentSince: Date.now() - 30_000,
    });
    expect(el.shadowRoot!.querySelector("[data-last-contact]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-carries-on]")).toBeNull();
    cleanupWidgets();
  }
});

it("as a panel fills the screen in the danger colour, its button the other way round", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: true,
    panel: true,
    silentSince: Date.now() - 22_000,
  });
  const probe = document.createElement("div");
  probe.style.color = "var(--wt-color-danger)";
  probe.style.backgroundColor = "var(--wt-color-on-danger)";
  el.parentElement!.append(probe);
  const { color: danger, backgroundColor: onDanger } = getComputedStyle(probe);
  probe.remove();
  const panel = el.shadowRoot!.querySelector<HTMLElement>("[data-main-server-strip]")!;
  const box = panel.getBoundingClientRect();
  expect([box.left, box.top, box.width, box.height]).toEqual([
    0,
    0,
    document.documentElement.clientWidth,
    document.documentElement.clientHeight,
  ]);
  expect(getComputedStyle(panel).backgroundColor).toBe(danger);
  await button(el)!.updateComplete;
  const inner = button(el)!.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(inner).backgroundColor).toBe(onDanger);
  expect(getComputedStyle(inner).color).toBe(danger);
});

it("as a panel gives each of its buttons a hover cue that keeps the label's colours", async () => {
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    spareAnswering: true,
    showSwitch: true,
    showCloud: true,
    panel: true,
  });
  const danger = tokenColour(el.shadowRoot!, "--wt-color-danger");
  for (const host of el.shadowRoot!.querySelectorAll<HTMLElement & LitElement>("wt-button")) {
    await host.updateComplete;
    const inner = host.shadowRoot!.querySelector("button")!;
    const resting = getComputedStyle(inner);
    const before = [resting.borderTopColor, resting.backgroundColor, resting.color];
    await userEvent.hover(inner);
    await expect.poll(() => inner.matches(":hover")).toBe(true);
    const hovered = getComputedStyle(inner);
    expect(hovered.borderTopColor).not.toBe(before[0]);
    expect(hovered.borderTopColor).toBe(danger);
    expect([hovered.backgroundColor, hovered.color]).toEqual(before.slice(1));
  }
});

it.each([
  [1180, "end the words' line"],
  [300, "wrap under the words"],
] as const)(
  "draws Can't reach the box as the danger panel %i px wide, where its buttons %s",
  async (width, place) => {
    await pageAt(width, 844);
    const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
      noBoxAnswering: true,
      showTryNow: true,
      showCloud: true,
      silentSince: Date.now() - 22_000,
    });
    const strip = el.shadowRoot!.querySelector<HTMLElement>("[data-main-server-strip]")!;
    const look = getComputedStyle(strip);
    expect(look.backgroundColor).toBe(tokenColour(el.shadowRoot!, "--wt-color-notice-danger-tint"));
    expect(look.color).toBe(tokenColour(el.shadowRoot!, "--wt-color-text"));
    expect(look.boxShadow).not.toBe("none");
    expect(look.borderTopLeftRadius).toBe("10px");
    expect(strip.getAttribute("role")).toBe("alert");

    const icon = strip.querySelector<SVGElement>(":scope > svg[data-danger-icon]")!;
    expect(icon.querySelector("path")!.getAttribute("d")).toContain("M3 3l18 18");
    expect(getComputedStyle(icon).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-danger"));
    expect(icon.getBoundingClientRect().width).toBe(22);

    const heading = strip.querySelector<HTMLElement>("#outage-heading")!;
    expect(heading.textContent!.trim()).toBe("Can't reach the box.");
    const group = heading.parentElement!.parentElement!;
    expect(group.parentElement).toBe(strip);
    expect(group.hasAttribute("data-danger-words")).toBe(true);
    expect(group.querySelector(".button-row [data-try-now]")).not.toBeNull();
    expect(getComputedStyle(heading).fontWeight).toBe("600");
    const title = heading.getBoundingClientRect();
    expect(icon.getBoundingClientRect().right).toBeLessThan(title.left);

    const lastContact = strip.querySelector<HTMLElement>("[data-last-contact]")!;
    const carriesOn = strip.querySelector<HTMLElement>("[data-carries-on]")!;
    for (const line of [heading, lastContact]) expect(getComputedStyle(line).margin).toBe("0px");
    expect([
      getComputedStyle(carriesOn).marginTop,
      getComputedStyle(carriesOn).marginBottom,
    ]).toEqual(["0px", "0px"]);
    for (const line of [lastContact, carriesOn]) {
      expect(getComputedStyle(line).fontWeight).toBe("400");
      expect(getComputedStyle(line).fontSize).toBe("14px");
    }
    const buttons = [...strip.querySelectorAll<HTMLElement & LitElement>("wt-button")];
    expect(buttons.map((host) => host.textContent!.trim())).toEqual([
      t("server.try_again"),
      t("cloud_emergency.start"),
    ]);
    await Promise.all(buttons.map((host) => host.updateComplete));
    const contact = lastContact.getBoundingClientRect();
    expect(contact.top).toBeGreaterThanOrEqual(title.bottom);
    expect(contact.left).toBeCloseTo(title.left, 0);
    const [tryAgain, cloud] = buttons.map((host) => host.getBoundingClientRect());
    const panel = strip.getBoundingClientRect();
    if (place === "end the words' line") {
      expect(tryAgain!.left).toBeGreaterThan(Math.max(title.right, contact.right));
      expect(cloud!.left).toBeGreaterThan(tryAgain!.right);
      expect(panel.right - cloud!.right).toBeCloseTo(14, 0);
      for (const box of [tryAgain!, cloud!])
        expect(box.top + box.height / 2).toBeCloseTo((title.top + contact.bottom) / 2, 0);
    } else {
      expect(tryAgain!.top).toBeGreaterThanOrEqual(contact.bottom);
      expect(tryAgain!.left).toBeCloseTo(title.left, 0);
      expect(panel.right - cloud!.right).toBeCloseTo(14, 0);
      expect(cloud!.top).toBeGreaterThanOrEqual(contact.bottom);
    }
    for (const host of buttons)
      expect(host.shadowRoot!.querySelector("button")!.getBoundingClientRect().height).toBe(44);
    const note = carriesOn.getBoundingClientRect();
    expect(note.top).toBeGreaterThanOrEqual(Math.max(tryAgain!.bottom, cloud!.bottom));
    expect(note.left).toBeCloseTo(title.left, 0);
  },
);

it.each([
  ["the main box is silent and the spare answers", { spareAnswering: true, showSwitch: true }],
  [
    "the main box still answered a switch",
    { spareAnswering: true, showSwitch: true, refused: true },
  ],
  ["the main box answered the Cloud check", { showCloud: true, cloudRefused: true }],
  ["no box answers on the full-screen form", { noBoxAnswering: true, panel: true }],
] as const)("keeps the red strip with no icon while %s", async (_case, props) => {
  await pageAt(1280, 844);
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", props);
  const strip = el.shadowRoot!.querySelector<HTMLElement>("[data-main-server-strip]")!;
  expect(getComputedStyle(strip).backgroundColor).toBe(
    tokenColour(el.shadowRoot!, "--wt-color-danger"),
  );
  expect(strip.querySelector("[data-danger-icon]")).toBeNull();
  if (el.showCloud) {
    const cloud = strip.querySelector("[data-start-in-cloud]")!.getBoundingClientRect();
    expect(strip.getBoundingClientRect().right - cloud.right).toBeCloseTo(12, 0);
  }
});

it("keeps the lone cloud action below the outage words on the phone", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillMainServerStrip>("till-main-server-strip", {
    noBoxAnswering: true,
    showCloud: true,
    silentSince: Date.now() - 22_000,
  });
  const words = el.shadowRoot!.querySelector("[data-danger-words] .words")!.getBoundingClientRect();
  const cloud = el.shadowRoot!.querySelector("[data-start-in-cloud]")!.getBoundingClientRect();
  expect(cloud.top).toBeGreaterThanOrEqual(words.bottom);
  expect(cloud.left).toBeCloseTo(words.left, 0);
});
