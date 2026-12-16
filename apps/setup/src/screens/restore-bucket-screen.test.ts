import { afterEach, describe, expect, it, vi } from "vitest";
import { localTime, setLocale } from "../i18n/t.js";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  CONFIRMATION_ORDER,
  cleanupWidgets,
  confirmationOrder,
  reviewRefusalOf,
  enterBucket,
  expectRestoreReveals,
  REVIEWED_BUCKET,
  mountWidget,
  mountWithLeave,
  phoneScreen,
  REVIEWED_CREDENTIALS,
  reviewBackup,
  timesShown,
} from "../widgets/test-helpers.js";
import type { BucketRestoreRequestDetail, KeptBucketRestoreRequest } from "../events.js";
import { SetupRestoreBucketScreen } from "./restore-bucket-screen.js";
import { recoveryPackPdf } from "../../test/recovery-pack-pdf.js";

afterEach(cleanupWidgets);
const q = <T extends HTMLElement>(el: SetupRestoreBucketScreen, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector);
function fillBucket(el: SetupRestoreBucketScreen, name = REVIEWED_BUCKET.bucket.bucket): void {
  enterBucket(el, { ...REVIEWED_BUCKET.bucket, bucket: name });
}
function tick(el: SetupRestoreBucketScreen, selector: string): void {
  const box = q<HTMLInputElement>(el, selector)!;
  box.checked = true;
  box.dispatchEvent(new Event("change"));
}
function requested(host: HTMLElement): Promise<BucketRestoreRequestDetail> {
  return new Promise((resolve) =>
    host.addEventListener("bucket-restore-requested", (event: Event) =>
      resolve((event as CustomEvent<{ request: BucketRestoreRequestDetail }>).detail.request),
    ),
  );
}
/** Presses Review backup, enters its recovery details and confirms the business it names. */
async function reviewed(el: SetupRestoreBucketScreen): Promise<void> {
  await reviewBackup(el);
  tick(el, "[data-test=venue-confirmed]");
  await el.updateComplete;
}
/** The one message `wt-form-actions` shows above Restore; "" when there is none. */
async function bottomOf(el: SetupRestoreBucketScreen): Promise<string> {
  const actions = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}
/** The red line directly above Review backup; "" when there is none. */
async function reviewLineOf(el: SetupRestoreBucketScreen): Promise<string> {
  const copy = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "setup-recovery-copy")!;
  await copy.updateComplete;
  return reviewRefusalOf(copy);
}
/** What the box found, drawn under the old-box question's heading; null when it asks nothing. */
const reasonOf = (el: SetupRestoreBucketScreen): string | null =>
  q(el, "[data-test=old-box-reason]")?.textContent?.replace(/\s+/g, " ").trim() ?? null;
/** Presses Review backup with the box refusing it with `error`; returns once the question shows. */
async function reviewRefusedWith(el: SetupRestoreBucketScreen, error: object): Promise<void> {
  const copy = q<HTMLElement & { api: object; updateComplete: Promise<unknown> }>(
    el,
    "setup-recovery-copy",
  )!;
  Object.assign(copy.api, {
    previewBucketRestore: async () => {
      throw error;
    },
  });
  await copy.updateComplete;
  copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=old-box-heading]")).not.toBeNull());
  await el.updateComplete;
}
/** The messages shown under the fields, in page order: the screen's own paragraphs, and each
 * shared field's `error`. */
function fieldMessages(el: SetupRestoreBucketScreen): string[] {
  return [
    ...el.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>(
      ".error[id$='-error'], wt-input, wt-combobox",
    ),
  ]
    .map((node) => (node.matches(".error") ? node.textContent! : node.error!).trim())
    .filter((message) => message !== "");
}
/** The shared field's own control, which carries its invalid state. */
function controlOf(el: SetupRestoreBucketScreen, field: "bucket"): HTMLElement {
  return q(el, `[data-test=${field}]`)!.shadowRoot!.querySelector<HTMLElement>("input")!;
}
const FIELD_COUNT = /[1-9]\d* fields? (?:is|are) not valid\./;

async function expectSharedFieldsUnmarked(el: SetupRestoreBucketScreen): Promise<void> {
  for (const field of ["bucket"] as const) {
    const box = q<
      HTMLElement & { error: string; invalid: boolean; updateComplete: Promise<unknown> }
    >(el, `[data-test=${field}]`)!;
    await box.updateComplete;
    expect({ field, error: box.error, invalid: box.invalid }).toEqual({
      field,
      error: "",
      invalid: false,
    });
    expect(controlOf(el, field).getAttribute("aria-invalid")).toBe("false");
  }
}

const VENUE = { legalName: "Waitron SL", taxId: "89890001K", venueName: "Local" };

describe("SetupRestoreBucketScreen", () => {
  it("marks the bucket and the confirmation required and sends nothing when blank", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    const listener = vi.fn();
    host.addEventListener("bucket-restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    expect(el.shadowRoot!.querySelectorAll("[required]")).toHaveLength(6);
    expect(fieldMessages(el)).toEqual([
      ...Array<string>(4).fill("The backup location details are incomplete or invalid."),
      "Confirm that no other running box has newer data.",
    ]);
    expect((q(el, "[data-test=bucket]") as unknown as { error: string }).error).toBe(
      "The backup location details are incomplete or invalid.",
    );
    expect(q(el, "#acknowledge-error")!.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
  });

  it("reads the I confirm sentence once: no group title repeats it", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    const words = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
    const sentence = words(ack.closest("label")!.querySelector(".name")!).replace(/\*$/, "");
    expect(sentence).toMatch(/^I confirm/);
    const legends = [...el.shadowRoot!.querySelectorAll("legend")].map(words);
    expect(legends).not.toContain(sentence);
  });

  it("draws the I confirm tick as a required tick-list row", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    expect(ack.closest(".tick-list.tick-list-full-size")).not.toBeNull();
    const star = ack.closest("label")!.querySelector(".required")!;
    expect(star.textContent).toBe("*");
    expect(star.getAttribute("aria-hidden")).toBe("true");
    expect(ack.getAttribute("aria-describedby")).toBe("acknowledge-description");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(ack.getAttribute("aria-invalid")).toBe("true");
    expect(ack.getAttribute("aria-describedby")).toBe("acknowledge-description acknowledge-error");
    expect(q(el, "#acknowledge-error")!.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
  });

  it("sends nothing and reports an incomplete backup review", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    const listener = vi.fn();
    host.addEventListener("bucket-restore-requested", listener);
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe("The backup review is incomplete.");
  });

  it("drops the Review backup line, and gives Restore back, when the bucket it was for is discarded", async () => {
    const { el, discard } = await mountWithLeave<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    const restore = q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!;
    expect(await bottomOf(el)).toBe("The backup review is incomplete.");
    expect(restore.disabled).toBe(true);
    await discard();
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));
    expect(restore.disabled).toBe(false);
  });

  it("has no environment field and sends none", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    expect(q(el, "[name=environment]")).toBeNull();
    expect(q(el, "[data-test=environment]")).toBeNull();
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    const outcome = requested(host);
    await reviewed(el);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toEqual({
      ...REVIEWED_BUCKET,
      oldBoxGone: false,
      venueConfirmed: "89890001K",
      ...REVIEWED_CREDENTIALS,
    });
  });

  it("draws the This is my business tick as a required tick-list row under the venue", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      venue: VENUE,
    });
    const box = q<HTMLInputElement>(el, "[data-test=venue-confirmed]")!;
    expect(box.id).toBe("venue-confirmed");
    expect(box.closest(".tick-list.tick-list-full-size")).not.toBeNull();
    expect(box.closest("label.field")).toBeNull();
    expect(el.shadowRoot!.querySelector("label.field input[type=checkbox]")).toBeNull();
    const group = box.closest(".tick-list")!;
    expect(group.previousElementSibling!.matches("[data-test=venue]")).toBe(true);
    expect(box.closest("label")!.querySelector(".required")!.textContent).toBe("*");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    const error = box.closest("li")!.querySelector("small.error")!;
    expect(error.id).toBe("venue-confirmed-error");
    expect(error.textContent).toBe("Confirm that this is your business.");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(box.getAttribute("aria-describedby")).toBe("venue-confirmed-error");
  });

  // #646: the restored copy's names, and nothing is sent until the owner confirms them.
  it("shows whose copy the bucket holds and sends its tax id only once the owner confirms it", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      { venue: VENUE },
    );
    const shown = q(el, "[data-test=venue]")!.textContent!;
    for (const part of ["Waitron SL", "89890001K", "Local"]) expect(shown).toContain(part);
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    const listener = vi.fn();
    host.addEventListener("bucket-restore-requested", listener);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(fieldMessages(el)).toEqual(["Confirm that this is your business."]);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    expect(q(el, "#venue-confirmed-error")!.textContent).toBe(
      "Confirm that this is your business.",
    );
    tick(el, "[data-test=venue-confirmed]");
    await el.updateComplete;
    const outcome = requested(host);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toMatchObject({ venueConfirmed: "89890001K" });
  });

  it("asks the old-box question when whether it is still writing could not be checked", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      liveUnknown: true,
    });
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "[data-test=old-box-gone]")).not.toBeNull();
  });

  it("puts Review backup above Before you restore and its tick, and the old-box question last", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      liveUnknown: true,
    });
    expect(confirmationOrder(el.shadowRoot!)).toEqual(CONFIRMATION_ORDER);
    expect(q(el, "[data-test=before-restore]")!.textContent!.trim()).toBe("Before you restore");
  });

  it("gives the I confirm tick its reason on the grey line", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    expect(q(el, "#acknowledge-description")!.textContent!.trim()).toBe(
      "A backup may be older than a box that is still running.",
    );
    expect(q(el, "[data-test=acknowledge]")!.getAttribute("aria-describedby")).toBe(
      "acknowledge-description",
    );
  });

  it("makes Restore the only filled button among the page's own buttons and Review backup", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    fillBucket(el);
    await el.updateComplete;
    const copy = q(el, "setup-recovery-copy")!;
    const filled = [
      ...el.shadowRoot!.querySelectorAll("wt-button"),
      ...copy.shadowRoot!.querySelectorAll("wt-button"),
    ].filter((button) => button.getAttribute("variant") === "primary");
    expect(filled.map((button) => button.getAttribute("data-test"))).toEqual(["restore"]);
  });

  it("moves focus to the old-box question when it appears", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    el.liveUnknown = true;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=old-box-heading]"));
  });

  it("when the question appears at Review the red line is empty, the reason sits under the heading and the tick shows no error", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    const liveSince = new Date(2026, 11, 12, 20, 14).toISOString();
    const copy = q<HTMLElement & { api: object; updateComplete: Promise<unknown> }>(
      el,
      "setup-recovery-copy",
    )!;
    Object.assign(copy.api, {
      previewBucketRestore: async () => {
        throw { code: "restore.stream_source_live", params: { lastChangeAt: liveSince } };
      },
    });
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=old-box-heading]")).not.toBeNull());
    const sentence = `The old box wrote to its backup location at ${localTime(liveSince, "absolute")}.`;
    expect(await bottomOf(el)).toBe("");
    expect(reasonOf(el)).toBe(sentence);
    expect(q(el, "#old-box-gone-error")).toBeNull();
    expect(q(el, "[data-test=old-box-gone]")!.hasAttribute("aria-invalid")).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=old-box-heading]"));
    const restore = q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!;
    expect(restore.disabled).toBe(false);
    restore.click();
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(reasonOf(el)).toBe(sentence);
  });

  it("when the question appears at Review an earlier press's field errors stay", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    fillBucket(el);
    await el.updateComplete;
    expect(q(el, "#acknowledge-error")!.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
    await reviewRefusedWith(el, {
      code: "restore.stream_source_live",
      params: { lastChangeAt: new Date(2026, 11, 12, 20, 14).toISOString() },
    });
    expect(q(el, "#acknowledge-error")?.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
    expect(q(el, "[data-test=acknowledge]")!.getAttribute("aria-invalid")).toBe("true");
    expect(q(el, "#old-box-gone-error")).toBeNull();
  });

  it.each([
    [
      { code: "restore.stream_source_live", params: { lastChangeAt: "2026-12-12T19:14:00.000Z" } },
      `The old box wrote to its backup location at ${localTime("2026-12-12T19:14:00.000Z", "absolute")}.`,
    ],
    [
      { code: "restore.stream_source_unchecked", params: { reason: "bucket" } },
      "The box could not check whether the old box still writes to its backup location.",
    ],
    [
      { code: "restore.stream_source_live", params: {} },
      "The box could not check whether the old box still writes to its backup location.",
    ],
  ])("a Review refused with %o says only what the box found", async (error, sentence) => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    fillBucket(el);
    await el.updateComplete;
    await reviewRefusedWith(el, error);
    expect(reasonOf(el)).toBe(sentence);
    expect(await bottomOf(el)).toBe("");
    expect(await reviewLineOf(el)).toBe("");
  });

  it("any other Review refusal keeps the review's own line", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    fillBucket(el);
    await el.updateComplete;
    const copy = q<HTMLElement & { api: object; updateComplete: Promise<unknown> }>(
      el,
      "setup-recovery-copy",
    )!;
    Object.assign(copy.api, {
      previewBucketRestore: async () => {
        throw { code: "restore.something_else" };
      },
    });
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(async () =>
      expect(await reviewLineOf(el)).toBe("Request unsuccessful, please try again."),
    );
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
  });

  it("a master key refused at Review says so once, under the field", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    fillBucket(el);
    await el.updateComplete;
    const copy = q<HTMLElement & { api: object; updateComplete: Promise<unknown> }>(
      el,
      "setup-recovery-copy",
    )!;
    Object.assign(copy.api, {
      previewBucketRestore: async () => {
        throw { code: "promotion.break_glass_invalid" };
      },
    });
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    const sentence = "The master key was not accepted.";
    await vi.waitFor(() =>
      expect(q<HTMLElement & { error: string }>(el, "wt-master-key-input")!.error).toBe(sentence),
    );
    expect(await reviewLineOf(el)).toBe("");
    expect(timesShown(el, sentence)).toBe(1);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it("a press with the tick unticked shows the tick's error and '1 field is not valid.'", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      liveUnknown: true,
    });
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it("opens the bucket with the master key from a pack without a bucket code", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    fillBucket(el);
    const key = el.shadowRoot!.querySelector("wt-master-key-input")!;
    await key.updateComplete;
    const picker = key.shadowRoot!.querySelector<HTMLInputElement>("input[type=file]")!;
    const selected = new DataTransfer();
    selected.items.add(await recoveryPackPdf(null));
    picker.files = selected.files;
    picker.dispatchEvent(new Event("change"));
    const packKey = encodeMasterKeyCode(new Uint8Array(16).fill(1));
    const input = key.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    await vi.waitFor(() =>
      expect(input.value.replaceAll(" ", "")).toBe(packKey.replaceAll(" ", "")),
    );
    tick(el, "[data-test=acknowledge]");
    const outcome = requested(host);
    await reviewed(el);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toMatchObject({
      masterKey: packKey,
      nodeRecoverySecret: packKey,
    });
  });

  it("when the old box looks alive, says when it last wrote and requires confirming it is gone", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      { liveSince: "2026-09-23T11:58:00.000Z" },
    );
    const sentence = `The old box wrote to its backup location at ${localTime("2026-09-23T11:58:00.000Z", "absolute")}.`;
    expect(reasonOf(el)).toBe(sentence);
    expect(await bottomOf(el)).toBe("");
    fillBucket(el);
    tick(el, "[data-test=acknowledge]");
    await el.updateComplete;
    const listener = vi.fn();
    host.addEventListener("bucket-restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(fieldMessages(el)).toEqual(["Confirm that the old box is switched off for good."]);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    expect(reasonOf(el)).toBe(sentence);
    expect(q(el, "[data-test=old-box-gone]")!.getAttribute("aria-invalid")).toBe("true");
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    tick(el, "[data-test=old-box-gone]");
    await el.updateComplete;
    const outcome = requested(host);
    await reviewed(el);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toMatchObject({ oldBoxGone: true });
  });

  it("sends nothing when everything but the I confirm tick is answered", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      { liveSince: "2026-09-23T11:58:00.000Z" },
    );
    fillBucket(el);
    q(el, "[data-test=old-box-gone]")!.click();
    await el.updateComplete;
    await reviewed(el);
    const listener = vi.fn();
    host.addEventListener("bucket-restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, "#acknowledge-error")!.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
  });

  it("sends nothing once the I confirm tick is ticked and then unticked", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      { liveSince: "2026-09-23T11:58:00.000Z" },
    );
    fillBucket(el);
    q(el, "[data-test=old-box-gone]")!.click();
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    ack.click();
    await el.updateComplete;
    expect(ack.checked).toBe(true);
    ack.click();
    await el.updateComplete;
    await reviewed(el);
    const listener = vi.fn();
    host.addEventListener("bucket-restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q<HTMLInputElement>(el, "[data-test=acknowledge]")!.checked).toBe(false);
    expect(q(el, "#acknowledge-error")!.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
  });

  it("shows a time it cannot read as the server gave it", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      liveSince: "not a time",
    });
    expect(reasonOf(el)).toBe("The old box wrote to its backup location at not a time.");
    expect(await bottomOf(el)).toBe("");
  });

  it("shows a readable time without the exact one beside it", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    const line = reasonOf(el)!;
    expect(line).toContain(localTime("2026-09-23T11:58:00.000Z", "absolute")!);
    expect(line).toContain("2026");
    expect(line).not.toContain("2026-09-23T11:58:00.000Z");
    const time = q<HTMLTimeElement>(el, "[data-test=old-box-reason] time")!;
    expect(time.dateTime).toBe("2026-09-23T11:58:00.000Z");
    expect(time.textContent).toBe(localTime("2026-09-23T11:58:00.000Z", "absolute"));
  });

  it("comes back from a refusal with the owner's entries kept", async () => {
    const request: KeptBucketRestoreRequest = {
      ...REVIEWED_BUCKET,
      oldBoxGone: true,
      venueConfirmed: null,
    };
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      { request, liveSince: "2026-09-23T11:58:00.000Z", venue: VENUE },
    );
    expect(q<HTMLInputElement>(el, "[data-test=bucket]")!.value).toBe(request.bucket.bucket);
    expect(q<HTMLInputElement>(el, "[data-test=acknowledge]")!.checked).toBe(true);
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(true);
    expect(q<HTMLInputElement>(el, "[data-test=venue-confirmed]")!.checked).toBe(false);
    tick(el, "[data-test=venue-confirmed]");
    await el.updateComplete;
    const outcome = requested(host);
    await reviewed(el);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toEqual({
      ...request,
      ...REVIEWED_CREDENTIALS,
      venueConfirmed: "89890001K",
    });
  });

  it("drops the old-server and venue answers when the bucket changes", async () => {
    const request: KeptBucketRestoreRequest = {
      ...REVIEWED_BUCKET,
      oldBoxGone: true,
      venueConfirmed: null,
    };
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      { request, liveSince: "2026-09-23T11:58:00.000Z", venue: VENUE },
    );
    tick(el, "[data-test=venue-confirmed]");
    await el.updateComplete;
    fillBucket(el, "other-bucket");
    await vi.waitFor(() =>
      expect(q<HTMLInputElement>(el, "[data-test=bucket]")!.value).toBe("other-bucket"),
    );
    await el.updateComplete;
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
    expect(q(el, "[data-test=venue]")).toBeNull();
    const outcome = requested(host);
    await reviewed(el);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toEqual({
      ...REVIEWED_BUCKET,
      bucket: { ...REVIEWED_BUCKET.bucket, bucket: "other-bucket" },
      oldBoxGone: false,
      venueConfirmed: "89890001K",
      ...REVIEWED_CREDENTIALS,
    });
  });

  it("asks again when the bucket is changed and then changed back", async () => {
    const request: KeptBucketRestoreRequest = {
      ...REVIEWED_BUCKET,
      oldBoxGone: true,
      venueConfirmed: "89890001K",
    };
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      request,
      liveUnknown: true,
      venue: VENUE,
    });
    fillBucket(el, "second");
    await el.updateComplete;
    fillBucket(el, request.bucket.bucket);
    await el.updateComplete;
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(false);
    expect(q<HTMLInputElement>(el, "[data-test=venue-confirmed]")!.checked).toBe(false);
  });

  it("steps back to the role screen", async () => {
    const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    q(el, "[data-test=back]")!.click();
    expect(goto.mock.calls.map(([event]) => (event as CustomEvent).detail.screen)).toEqual([
      "role",
    ]);
  });

  it("shows the server's refusal above Restore and leaves Restore working", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      errorMessage: "No copy was found here.",
    });
    expect(await bottomOf(el)).toBe("No copy was found here.");
    expect(q(el, "[data-test=server-error]")).toBeNull();
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
  });

  describe("a refusal about one field", () => {
    const REQUEST: KeptBucketRestoreRequest = {
      ...REVIEWED_BUCKET,
      oldBoxGone: false,
      venueConfirmed: null,
    };
    const REFUSAL = "The backup location details are incomplete or invalid.";

    it("shows it under that field and focuses it, leaving Restore working", async () => {
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
        request: REQUEST,
        errorMessage: REFUSAL,
        invalidField: "bucket",
      });
      await vi.waitFor(() =>
        expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=bucket]")),
      );
      expect(fieldMessages(el)).toEqual([REFUSAL]);
      expect(controlOf(el, "bucket").getAttribute("aria-invalid")).toBe("true");
      expect(await bottomOf(el)).toMatch(FIELD_COUNT);
      expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!.disabled).toBe(
        false,
      );

      fillBucket(el, "def");
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
    });

    it("keeps a field's refusal away once the owner edits the field, through a new message about it", async () => {
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
        request: REQUEST,
        errorMessage: REFUSAL,
        invalidField: "bucket",
      });
      expect(fieldMessages(el)).toEqual([REFUSAL]);
      fillBucket(el, "def");
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([]);
      el.errorMessage = "Still the wrong bucket.";
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([]);
    });

    it("keeps a pressed-away refusal away when the server then names a field for it", async () => {
      const refusal = "No copy was found here.";
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
        errorMessage: refusal,
      });
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      const pressed = fieldMessages(el);
      expect(await bottomOf(el)).toMatch(FIELD_COUNT);
      el.invalidField = "bucket";
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual(pressed);
      expect(fieldMessages(el)).not.toContain(refusal);
    });

    it("drops it on the next press and sends the request again", async () => {
      const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
        "setup-restore-bucket-screen",
        { request: REQUEST, errorMessage: REFUSAL, invalidField: "bucket" },
      );
      const sent = requested(host);
      await reviewed(el);
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect((await sent).bucket.bucket).toBe(REQUEST.bucket.bucket);
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
    });

    const TICK_BOXES = [
      [
        "oldBoxGone",
        { liveSince: "2026-09-23T11:58:00.000Z" },
        "old-box-gone",
        "Your answer about the old box was not accepted.",
      ],
      [
        "venueConfirmed",
        { venue: VENUE },
        "venue-confirmed",
        "The confirmation that this is your business was not accepted.",
      ],
    ] as const;

    it.each(TICK_BOXES)(
      "keeps the %s tick box's dismissed refusal away from Restore once another bucket hides the box",
      async (field, question, box, message) => {
        const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
          request: REQUEST,
          errorMessage: message,
          invalidField: field,
          ...question,
        });
        tick(el, `[data-test=${box}]`);
        await el.updateComplete;
        expect(fieldMessages(el)).toEqual([]);
        fillBucket(el, "def");
        await el.updateComplete;
        expect(q(el, `[data-test=${box}]`)).toBeNull();
        expect(await bottomOf(el)).toBe("");
        expect(q(el, "[aria-invalid=true]")).toBeNull();
        await expectSharedFieldsUnmarked(el);
      },
    );

    it.each(TICK_BOXES)(
      "drops the %s tick box's refusal when another bucket hides the box",
      async (field, question, box, message) => {
        const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
          request: REQUEST,
          errorMessage: message,
          invalidField: field,
          ...question,
        });
        expect(q(el, `[data-test=${box}]`)!.getAttribute("aria-invalid")).toBe("true");
        expect(fieldMessages(el)).toEqual([message]);
        fillBucket(el, "def");
        await el.updateComplete;
        expect(q(el, `[data-test=${box}]`)).toBeNull();
        expect(fieldMessages(el)).toEqual([]);
        expect(await bottomOf(el)).toBe("");
        expect(q(el, "[aria-invalid=true]")).toBeNull();
        await expectSharedFieldsUnmarked(el);
      },
    );

    it.each(TICK_BOXES)(
      "shows the %s refusal above Restore while its tick box is not on screen, and drops it when another bucket is entered",
      async (field, _question, box, message) => {
        const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
          request: REQUEST,
          errorMessage: message,
          invalidField: field,
        });
        expect(q(el, `[data-test=${box}]`)).toBeNull();
        expect(await bottomOf(el)).toBe(message);
        fillBucket(el, "def");
        await el.updateComplete;
        expect(await bottomOf(el)).toBe("");
        expect(q(el, "[aria-invalid=true]")).toBeNull();
        await expectSharedFieldsUnmarked(el);
      },
    );
  });

  describe("messages above Restore (design-system.md, Forms)", () => {
    it("says nothing above Restore, the reason under its heading, and leaves Restore working before the first press", async () => {
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
        venue: VENUE,
        liveUnknown: true,
      });
      expect(await bottomOf(el)).toBe("");
      expect(reasonOf(el)).toBe(
        "The box could not check whether the old box still writes to its backup location.",
      );
      expect(fieldMessages(el)).toEqual([]);
      expect(q(el, "wt-form-error-summary")).toBeNull();
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
    });

    it("focuses the first marked field and holds Restore after a press with fields missing", async () => {
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(true);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=bucket]")),
      );
    });

    it("clears each message as it is answered, marks one undone again, and gives Restore back at the end", async () => {
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      fillBucket(el);
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual(["Confirm that no other running box has newer data."]);
      fillBucket(el, " ");
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([
        "The backup location details are incomplete or invalid.",
        "Confirm that no other running box has newer data.",
      ]);
      fillBucket(el);
      tick(el, "[data-test=acknowledge]");
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
    });

    it("drops the server's refusal on the next press", async () => {
      const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
        errorMessage: "No copy was found here.",
      });
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    });
  });
});

describe("SetupRestoreBucketScreen in Spanish", () => {
  afterEach(() => setLocale("en-GB"));

  it("explains the bucket with a Spanish hint", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    expect(q(el, "[data-test=endpoint]")!.getAttribute("hint")).toBe(
      "Para proveedores distintos de Amazon S3",
    );
  });

  it("asks for the bucket and the confirmations in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      venue: VENUE,
    });
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde mi ubicación de la copia de seguridad");
    const field = q(el, "[data-test=secretAccessKey]")!.shadowRoot!;
    const native = field.querySelector("input")!;
    expect(native.type).toBe("password");
    const reveal = field.querySelector<HTMLElement>("wt-button[aria-label]");
    expect(reveal?.getAttribute("aria-label")).toBe("Mostrar clave secreta");
    reveal!.click();
    await vi.waitFor(() => expect(native.type).toBe("text"));
    expect(q(el, "[data-test=venue]")!.textContent).toContain("(NIF 89890001K), local Local.");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([
      ...Array<string>(4).fill(
        "Los datos de la ubicación de la copia de seguridad están incompletos o no son válidos.",
      ),
      "Confirma que este es tu negocio.",
      "Confirma que ningún otro servidor en funcionamiento tiene datos más recientes.",
    ]);
    const key = el.shadowRoot!.querySelector("wt-master-key-input")!;
    expect(key.attempted).toBe(true);
    expect(await bottomOf(el)).toBe("7 campos no son válidos.");
  });

  it("switches language live, keeping the bucket already entered", async () => {
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {});
    fillBucket(el);
    await el.updateComplete;
    setLocale("es-ES");
    await el.updateComplete;
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde mi ubicación de la copia de seguridad");
    expect(q<HTMLInputElement>(el, "[data-test=bucket]")!.value).toBe(
      REVIEWED_BUCKET.bucket.bucket,
    );
  });
});

it.each([
  ["acknowledge", "venue-confirmed"],
  ["venue-confirmed", "acknowledge"],
])(
  "pressing Restore with only the %s tick missing brings its row and error above the held buttons",
  async (missing, ticked) => {
    await phoneScreen(600);
    const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
      venue: VENUE,
    });
    fillBucket(el);
    await el.updateComplete;
    await reviewBackup(el);
    tick(el, `[data-test=${ticked}]`);
    await el.updateComplete;
    const box = q(el, `[data-test=${missing}]`)!;
    box.scrollIntoView({ block: "end" });
    await expectRestoreReveals(el, box);
  },
);
