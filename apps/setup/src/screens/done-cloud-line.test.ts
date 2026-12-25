import { afterEach, expect, it, vi } from "vitest";
import type { SetupApi } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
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

async function mount(first: () => Promise<Answer>, theme?: Theme) {
  let answer = first;
  const cloudResult = vi.fn(() => answer());
  const { el, host } = await mountWidget<SetupDoneCloudLine>(
    "setup-done-cloud-line",
    { api: { cloudResult } as unknown as SetupApi, pollIntervalMs: 3 },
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

it.each([
  ["en-GB", "Connected to Waitron Cloud.", "Couldn’t connect to Waitron Cloud."],
  ["es-ES", "Conectado a Waitron Cloud.", "No se ha podido conectar con Waitron Cloud."],
  ["ca-ES", "Connectat a Waitron Cloud.", "No s’ha pogut connectar amb Waitron Cloud."],
  ["ca-ES-valencia", "Connectat a Waitron Cloud.", "No s’ha pogut connectar amb Waitron Cloud."],
  ["gl-ES", "Conectado a Waitron Cloud.", "Non se puido conectar con Waitron Cloud."],
])(
  "says nothing until it is known, then that it could not, then a later connection in %s",
  async (locale, connected, failed) => {
    setLocale(locale);
    const { line, next, cloudResult } = await mount(says("not_yet"));
    await asked(cloudResult);
    expect(line()).toBe("");
    next(says("no"));
    await expect.poll(line).toBe(failed);
    next(says("yes"));
    await expect.poll(line).toBe(connected);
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
  expect(line()).toBe("");
  next(says("no"));
  await expect.poll(line).toBe("Couldn’t connect to Waitron Cloud.");
  next(() => Promise.reject({ code: "server.internal", status: 404 }));
  await asked(cloudResult);
  expect(line()).toBe("Couldn’t connect to Waitron Cloud.");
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
  await expect.poll(line).not.toBe("");
  await expectNoA11yViolations(host);
});
