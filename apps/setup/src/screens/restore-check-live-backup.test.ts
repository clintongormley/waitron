import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { WtButton } from "@waitron/ui";
import type { RecoveryBackupPreview } from "../api/client.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import {
  REVIEWED_BUCKET,
  checkPreview,
  cleanupWidgets,
  fakeRecoveryBox,
  mountWidget,
  phoneScreen,
} from "../widgets/test-helpers.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import "./restore-check.js";

const WRITTEN = new Date(2026, 11, 12, 20, 14).toISOString();
const NEWER = "The continuous copy was updated after this file was made.";
const LIVE: RecoveryBackupPreview["liveLocation"] = {
  writtenAt: WRITTEN,
  bucket: REVIEWED_BUCKET.bucket,
};
const TICKS = ["newer", "alone"];

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function mount(props: Partial<SetupRestoreCheck> = {}) {
  const { el } = await mountWidget<SetupRestoreCheck>("setup-restore-check", {
    mainFor: null,
    preview: checkPreview({ liveLocation: LIVE }),
    source: "file",
    masterKey: REVIEWED_BUCKET.masterKey,
    checkSource: async () => {},
    prepare: fakeRecoveryBox([60_000]),
    ...props,
  });
  return el;
}
const q = <T extends HTMLElement>(el: SetupRestoreCheck, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const button = (el: SetupRestoreCheck, name: string) => q<WtButton>(el, `[data-test=${name}]`);
const labels = (el: SetupRestoreCheck) =>
  [...el.shadowRoot!.querySelectorAll("dt")].map((dt) => dt.textContent!.trim());
async function press(el: SetupRestoreCheck, selector: string) {
  await userEvent.click(q(el, selector)!);
  await el.updateComplete;
}
async function redLines(el: SetupRestoreCheck): Promise<string[]> {
  const actions = q<LitElement>(el, "wt-form-actions")!;
  await actions.updateComplete;
  return [...actions.shadowRoot!.querySelectorAll("[data-error]")].map((line) =>
    line.textContent!.trim(),
  );
}

it("a file older than its live backup shows the date under Backup made, the red line and the button", async () => {
  const el = await mount();
  expect(labels(el).slice(2, 5)).toEqual(["Backup made", "Continuous copy", "Mode"]);
  const time = q(el, `dd > time[datetime="${WRITTEN}"]`)!;
  expect(time.textContent).toBe(localTime(WRITTEN, "absolute"));
  expect(getComputedStyle(time).whiteSpace).toBe("nowrap");
  expect(await redLines(el)).toEqual([NEWER]);
  expect(button(el, "use-live")!.textContent!.trim()).toBe("Use the continuous copy instead");
  expect(button(el, "use-live")!.variant).toBe("primary");
  expect(button(el, "restore")!.variant).toBe("secondary");
  expect(button(el, "restore")!.disabled).toBe(false);
});

it("puts Back at the left, Restore backup above the live backup's button on a phone, and that one at the right edge", async () => {
  await phoneScreen(900);
  const el = await mount();
  const box = (name: string) => button(el, name)!.getBoundingClientRect();
  const row = q(el, "wt-form-actions")!.getBoundingClientRect();
  expect(box("back").left).toBeCloseTo(row.left, 0);
  expect(box("use-live").right).toBeCloseTo(row.right, 0);
  expect(box("restore").right).toBeCloseTo(row.right, 0);
  expect(box("restore").bottom).toBeLessThanOrEqual(box("use-live").top);
  expect(box("back").right).toBeLessThanOrEqual(box("use-live").left);
});

it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])("says it in %s", async (locale) => {
  const words = (
    ["restore.facts.live_backup", "restore.review.live_newer", "restore.review.use_live"] as const
  ).map((key) => {
    expect(t(key, locale), key).not.toBe(t(key, "en-GB"));
    return t(key, locale);
  });
  setLocale(locale);
  const el = await mount();
  expect([
    labels(el)[3],
    ...(await redLines(el)),
    button(el, "use-live")!.textContent!.trim(),
  ]).toEqual(words);
});

it("without a newer live backup there is no row, line or button, and Restore backup stays primary", async () => {
  const el = await mount({ preview: checkPreview() });
  expect(labels(el)).not.toContain("Continuous copy");
  expect(await redLines(el)).toEqual([]);
  expect(button(el, "use-live")).toBeNull();
  expect(button(el, "restore")!.variant).toBe("primary");
});

it("without the location's settings it warns, offers no button, and Restore backup stays primary", async () => {
  const el = await mount({ preview: checkPreview({ liveLocation: { writtenAt: WRITTEN } }) });
  expect(labels(el)).toContain("Continuous copy");
  expect(await redLines(el)).toEqual([NEWER]);
  expect(button(el, "use-live")).toBeNull();
  expect(button(el, "restore")!.variant).toBe("primary");
});

it.each(["location", "cloud"] as const)(
  "says nothing of it on a %s copy's page",
  async (source) => {
    const el = await mount({ source });
    expect(labels(el)).not.toContain("Continuous copy");
    expect(await redLines(el)).toEqual([]);
    expect(button(el, "use-live")).toBeNull();
  },
);

it("the count of unticked statements replaces the line until the next change", async () => {
  const el = await mount();
  await press(el, "[data-test=restore]");
  expect(await redLines(el)).toEqual(["2 fields are not valid."]);
  expect(button(el, "use-live")!.disabled).toBe(false);
  await press(el, "#restore-before-newer");
  expect(await redLines(el)).toEqual([NEWER]);
  expect(button(el, "restore")!.disabled).toBe(true);
  await press(el, "#restore-before-alone");
  expect(await redLines(el)).toEqual([NEWER]);
  expect(button(el, "restore")!.disabled).toBe(false);
});

it("a refusal replaces the line until the next change", async () => {
  const el = await mount({ kept: true, errorMessage: "The box refused it.", refusal: {} });
  expect(await redLines(el)).toEqual(["The box refused it."]);
  await press(el, "#restore-before-newer");
  expect(await redLines(el)).toEqual([NEWER]);
  // A language change rewords the refusal without its being a new one.
  el.errorMessage = "El servidor lo ha rechazado.";
  await el.updateComplete;
  expect(await redLines(el)).toEqual([NEWER]);
  el.errorMessage = "The box refused it.";
  el.refusal = {};
  await el.updateComplete;
  expect(await redLines(el)).toEqual(["The box refused it."]);
});

it("a refused old-box check replaces the line until the next change", async () => {
  const el = await mount({
    checkSource: vi.fn().mockRejectedValue({ code: "restore.unheard_of" }),
  });
  for (const id of TICKS) await press(el, `#restore-before-${id}`);
  await press(el, "[data-test=restore]");
  await expect.poll(async () => (await redLines(el))[0]).not.toBe(NEWER);
  expect(await redLines(el)).toHaveLength(1);
  await press(el, "#restore-before-newer");
  expect(await redLines(el)).toEqual([NEWER]);
});

it("the count of a master key the box asked for replaces the line", async () => {
  const el = await mount({
    prepare: vi.fn().mockRejectedValue({
      code: "promotion.break_glass_invalid",
      params: { keyName: "2026-12-01 · QF7M" },
    }),
  });
  for (const id of TICKS) await press(el, `#restore-before-${id}`);
  await press(el, "[data-test=restore]");
  await expect.poll(() => q(el, "[data-test=other-key]")).not.toBeNull();
  expect(await redLines(el)).toEqual(["1 field is not valid."]);
});

it("Main returns to the live backup offer after a write", async () => {
  const el = await mount({
    checkSource: vi.fn().mockRejectedValue({
      code: "restore.stream_source_live",
      params: { lastChangeAt: WRITTEN },
    }),
  });
  for (const id of TICKS) await press(el, `#restore-before-${id}`);
  await press(el, "[data-test=restore]");
  await expect.poll(() => q(el, "[data-test=old-box-reason]")).not.toBeNull();
  expect(await redLines(el)).toEqual([]);
  expect(q(el, "[data-test=restore]")).toBeNull();
  await press(el, "[data-test=main]");
  expect(await redLines(el)).toEqual([NEWER]);
  expect(labels(el)).toContain("Continuous copy");
  expect(button(el, "use-live")!.variant).toBe("primary");
  expect(button(el, "restore")!.variant).toBe("secondary");
  expect(q(el, "[data-test=old-box-reason]")).toBeNull();
});

it("Main restores the newer backup warning after a replacement question", async () => {
  const el = await mount({
    mainFor: undefined,
    preview: checkPreview({ liveLocation: LIVE, successorNodeId: null }),
  });
  expect(button(el, "restore")).toBeNull();
  await press(el, "[data-test=main]");
  expect(await redLines(el)).toEqual([NEWER]);
  expect(labels(el)).toContain("Continuous copy");
  expect(button(el, "use-live")!.variant).toBe("primary");
  await press(el, "#restore-before-newer");
  expect(await redLines(el)).toEqual([NEWER]);
});

it("leaves the row and the button off the waiting page and the page of a backup it cannot restore", async () => {
  const el = await mount();
  for (const id of TICKS) await press(el, `#restore-before-${id}`);
  await press(el, "[data-test=restore]");
  await expect.poll(() => button(el, "cancel")).not.toBeNull();
  expect(labels(el)).not.toContain("Continuous copy");
  expect(button(el, "use-live")).toBeNull();
  await press(el, "[data-test=cancel]");
  expect(labels(el)).toContain("Continuous copy");
  expect(await redLines(el)).toEqual([NEWER]);
  el.preview = checkPreview({ nodeRecoveryKeyName: null, liveLocation: LIVE });
  await el.updateComplete;
  expect(button(el, "another")).not.toBeNull();
  expect(labels(el)).not.toContain("Continuous copy");
  expect(button(el, "use-live")).toBeNull();
});
