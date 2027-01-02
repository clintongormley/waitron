import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { SetupApi } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  type Theme,
} from "../widgets/test-helpers.js";
import "./done-cloud-line.js";
import type { SetupDoneCloudLine } from "./done-cloud-line.js";

type Answer = Awaited<ReturnType<SetupApi["cloudResult"]>>;

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function mount(
  first: () => Promise<Answer>,
  theme?: Theme,
  props: Partial<SetupDoneCloudLine> = {},
) {
  let answer = first;
  const cloudResult = vi.fn(() => answer());
  const { el, host } = await mountWidget<SetupDoneCloudLine>(
    "setup-done-cloud-line",
    { api: { cloudResult } as unknown as SetupApi, pollIntervalMs: 3, ...props },
    theme,
  );
  return {
    el,
    host,
    cloudResult,
    line: () => el.shadowRoot!.querySelector("[role=status]")!.textContent!.trim(),
    next: (value: () => Promise<Answer>) => (answer = value),
  };
}

const says = (connected: Answer["connected"]) => async () => ({ connected });
const asked = (mock: { mock: { calls: unknown[] } }) => {
  const before = mock.mock.calls.length;
  return expect.poll(() => mock.mock.calls.length).toBeGreaterThan(before + 1);
};

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "says it is connecting until it is known, then that it could not, then a later connection in %s",
  async (locale) => {
    setLocale(locale);
    const english = {
      connecting: "Connecting to Waitron Cloud…",
      no: "This box couldn't connect to Waitron Cloud. This page checks again automatically.",
      yes: "Connected to Waitron Cloud.",
    };
    const { line, next, cloudResult } = await mount(says("not_yet"));
    const connecting = t("done.cloud_connected.connecting");
    if (locale === "en-GB") expect(connecting).toBe(english.connecting);
    else expect(connecting).not.toBe(english.connecting);
    expect(line()).toBe(connecting);
    await asked(cloudResult);
    expect(line()).toBe(connecting);
    for (const known of ["no", "yes"] as const) {
      next(says(known));
      await expect.poll(line).toBe(t(`done.cloud_connected.${known}`));
      if (locale === "en-GB") expect(line()).toBe(english[known]);
      else expect(line()).not.toBe(english[known]);
    }
  },
);

it("stops asking once the box is connected", async () => {
  const { line, cloudResult } = await mount(says("yes"));
  await expect.poll(line).toBe("Connected to Waitron Cloud.");
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(cloudResult).toHaveBeenCalledOnce();
});

it("keeps what it knew while the box does not answer, and goes on asking", async () => {
  const { line, next, cloudResult } = await mount(() => Promise.reject(new TypeError("restart")));
  await asked(cloudResult);
  expect(line()).toBe("Connecting to Waitron Cloud…");
  next(says("no"));
  await expect
    .poll(line)
    .toBe("This box couldn't connect to Waitron Cloud. This page checks again automatically.");
  next(() => Promise.reject({ code: "server.internal", status: 404 }));
  await asked(cloudResult);
  expect(line()).toBe(
    "This box couldn't connect to Waitron Cloud. This page checks again automatically.",
  );
});

it("says nothing when the box stays silent, never that it could not connect, and goes on asking", async () => {
  const { el, line, next } = await mount(() => Promise.reject(new TypeError("no box")), undefined, {
    silentAfterMs: 60,
  });
  const said = [line()];
  const observer = new MutationObserver(() => said.push(line()));
  observer.observe(el.shadowRoot!, { characterData: true, childList: true, subtree: true });
  try {
    await expect.poll(line).toBe("");
    next(says("not_yet"));
    await expect.poll(line).toBe("Connecting to Waitron Cloud…");
    next(says("yes"));
    await expect.poll(line).toBe("Connected to Waitron Cloud.");
    expect(said).toEqual([
      "Connecting to Waitron Cloud…",
      "",
      "Connecting to Waitron Cloud…",
      "Connected to Waitron Cloud.",
    ]);
  } finally {
    observer.disconnect();
  }
});

it("asks at once when it is put on the page, and again when it is put back", async () => {
  const { el, host, line, next, cloudResult } = await mount(says("no"), undefined, {
    pollIntervalMs: 100_000,
  });
  expect(cloudResult).toHaveBeenCalledOnce();
  await expect
    .poll(line)
    .toBe("This box couldn't connect to Waitron Cloud. This page checks again automatically.");
  el.remove();
  next(says("yes"));
  host.append(el);
  await expect.poll(line).toBe("Connected to Waitron Cloud.");
  expect(cloudResult).toHaveBeenCalledTimes(2);
});

it("leaves the wait to a box that answers, even when it misses one question", async () => {
  const { line, next } = await mount(says("not_yet"), undefined, { silentAfterMs: 500 });
  await new Promise((resolve) => setTimeout(resolve, 600));
  const missed = vi.fn(() => Promise.reject(new TypeError("restart")));
  next(missed);
  await expect.poll(() => missed.mock.calls.length).toBeGreaterThan(1);
  expect(line()).toBe("Connecting to Waitron Cloud…");
});

it.each(
  ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"].flatMap((locale) =>
    [320, 390].map((width) => [locale, width] as const),
  ),
)("keeps its height whatever it says, in %s on a phone %i wide", async (locale, width) => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, 844);
  try {
    setLocale(locale);
    const { el, host, line, next } = await mount(says("not_yet"), undefined, { silentAfterMs: 0 });
    host.style.width = `${width - 64}px`;
    el.style.display = "flow-root";
    const height = () => el.getBoundingClientRect().height;
    const connecting = height();
    expect(connecting).toBeGreaterThan(0);
    next(() => Promise.reject(new TypeError("no box")));
    await expect.poll(line).toBe("");
    expect(height()).toBe(connecting);
    for (const known of ["no", "yes"] as const) {
      next(says(known));
      await expect.poll(line).toBe(t(`done.cloud_connected.${known}`));
      expect(height()).toBe(connecting);
    }
  } finally {
    await page.viewport(original.width, original.height);
  }
});

it("stops asking when the page goes", async () => {
  const { el, cloudResult } = await mount(says("not_yet"));
  await asked(cloudResult);
  el.remove();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const calls = cloudResult.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(cloudResult).toHaveBeenCalledTimes(calls);
});

it.each(["light", "dark"] as const)("has no accessibility violations (%s)", async (theme) => {
  const { host, line } = await mount(says("no"), theme);
  await expect
    .poll(line)
    .toBe("This box couldn't connect to Waitron Cloud. This page checks again automatically.");
  await expectNoA11yViolations(host);
});
