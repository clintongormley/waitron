import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { localTime, setLocale } from "../i18n/t.js";
import {
  CONFIRMATION_ORDER,
  cleanupWidgets,
  confirmationOrder,
  expectRestoreReveals,
  mountWidget,
  phoneScreen,
  REVIEWED_CREDENTIALS,
  REVIEWED_PREVIEW,
  reviewBackup,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import type { SetupCloudRestoreScreen } from "./cloud-restore-screen.js";
import "./cloud-restore-screen.js";
import { oldBoxProblem } from "./old-box-question.js";

afterEach(cleanupWidgets);
afterEach(() => vi.useRealTimers());
afterEach(() => setLocale("en-GB"));
const q = (el: SetupCloudRestoreScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);
const approvedView = (pointId = "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8") => ({
  requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
  code: "12345678",
  openCloudUrl: "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
  expiresAt: "2026-09-24T12:00:00.000Z",
  state: "approved" as const,
  point: {
    id: pointId,
    venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
    capturedAt: "2026-09-24T10:00:00.000Z",
    modules: { core: 1 },
  },
});
const tick = async (el: SetupCloudRestoreScreen, selector: string, checked = true) => {
  const box = q(el, selector) as HTMLInputElement;
  box.checked = checked;
  box.dispatchEvent(new Event("change"));
  await el.updateComplete;
};
/** The message element `wt-form-actions` shows above Restore, or null when there is none. */
async function bottomElement(el: SetupCloudRestoreScreen): Promise<HTMLElement | null> {
  const actions = q(el, "wt-form-actions") as HTMLElement & { updateComplete: Promise<unknown> };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector<HTMLElement>("[data-error]");
}
async function bottomOf(el: SetupCloudRestoreScreen): Promise<string> {
  return (await bottomElement(el))?.textContent?.trim() ?? "";
}
/** What the box found, drawn under the old-box question's heading; null when it asks nothing. */
const reasonOf = (el: SetupCloudRestoreScreen): string | null =>
  q(el, "[data-test=old-box-reason]")?.textContent?.replace(/\s+/g, " ").trim() ?? null;
/** The messages shown under the fields, in page order. */
function fieldMessages(el: SetupCloudRestoreScreen): string[] {
  return [...el.shadowRoot!.querySelectorAll(".error[id$='-error']")].map((p) =>
    p.textContent!.trim(),
  );
}
const FIELD_COUNT = /[1-9]\d* fields? (?:is|are) not valid\./;
const ACKNOWLEDGE_PROBLEM =
  "Confirm that the old box and surviving peers are stopped, and that you accept losing changes after this snapshot.";

describe("Cloud restore screen", () => {
  it.each([
    ["en-GB", "Master key"],
    ["es-ES", "Clave maestra"],
  ] as const)("uses the selected copy's master key for review in %s", async (locale, label) => {
    setLocale(locale);
    const view = approvedView();
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view,
    });
    const copy = el.shadowRoot!.querySelector("setup-recovery-copy")!;
    await copy.updateComplete;
    const review = vi.spyOn(el.api, "previewCloudRestore").mockResolvedValue(REVIEWED_PREVIEW);
    const field = el.shadowRoot!.querySelector("wt-master-key-input");
    expect(field?.copy?.label).toBe(label);
    const preview = copy.shadowRoot!.querySelector("wt-button[data-test=preview]")!;
    expect(preview).toHaveProperty("disabled", true);
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    await copy.review();
    expect(review).toHaveBeenCalledWith(view.point.id, REVIEWED_CREDENTIALS.nodeRecoverySecret);
  });
  it("returns keyboard focus to the radio after a choice is confirmed", async () => {
    const view = approvedView();
    const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: { ...view, points: [view.point, older] },
    });
    host.addEventListener("cloud-restore-action", () => {
      el.busy = true;
    });
    const [first, second] =
      el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    first!.focus();
    await userEvent.keyboard("{ArrowDown}");
    await el.updateComplete;
    expect(el.busy).toBe(true);
    el.view = { ...el.view!, point: older };
    el.busy = false;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(second);
  });
  it("moves keyboard focus to the Cloud link when Cloud fixes the choice and leaves it locked", async () => {
    const view = approvedView();
    const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: { ...view, points: [view.point, older] },
    });
    let answered!: Promise<boolean>;
    // The answer comes back before Chromium moves focus off the disabled radio to <body>.
    host.addEventListener("cloud-restore-action", () => {
      el.busy = true;
      answered = el.updateComplete.then(() => {
        el.view = { ...el.view!, point: older, selectionNotice: "fixed" };
        el.busy = false;
        return el.updateComplete;
      });
    });
    const [first, second] =
      el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    first!.focus();
    await userEvent.keyboard("{ArrowDown}");
    await answered;
    expect(el.busy).toBe(false);
    expect(second!.matches(":disabled")).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=open-cloud]"));
  });
  it("offers Check approval when Cloud has no checked copy", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: { ...approvedView(), point: undefined, points: [] },
    });
    expect(el.shadowRoot!.textContent).toContain(
      "Waitron Cloud has no checked copy of this venue yet.",
    );
    expect(q(el, "[data-test=check]")).not.toBeNull();
    expect(q(el, "setup-recovery-copy")).toBeNull();
  });

  it("locks both choices during Review backup and keeps them locked after success", async () => {
    const view = approvedView();
    const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: { ...view, points: [view.point, older] },
    });
    let finishReview!: (preview: typeof REVIEWED_PREVIEW) => void;
    const reply = new Promise<typeof REVIEWED_PREVIEW>((resolve) => {
      finishReview = resolve;
    });
    vi.spyOn(el.api, "previewCloudRestore").mockReturnValue(reply);
    const copy = el.shadowRoot!.querySelector("setup-recovery-copy")!;
    await copy.updateComplete;
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    const reviewing = copy.review();
    await el.updateComplete;
    const choices = el.shadowRoot!.querySelector<HTMLFieldSetElement>("fieldset")!;
    expect(choices.disabled).toBe(true);
    finishReview(REVIEWED_PREVIEW);
    await reviewing;
    await el.updateComplete;
    expect(choices.disabled).toBe(true);
  });
  it("starts pairing and shows only the code, link and deadline", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {},
    );
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    q(el, "[data-test=start]")!.click();
    expect(listener.mock.calls[0]?.[0].detail.action).toBe("start");
    el.view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "awaiting_owner",
    };
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain("12345678");
    expect(q(el, "[data-test=open-cloud]")?.getAttribute("href")).toBe(el.view.openCloudUrl);
    expect(q(el, "[data-test=check]")).not.toBeNull();
    q(el, "[data-test=check]")!.click();
    expect(listener.mock.calls.at(-1)?.[0].detail.action).toBe("status");
  });
  it("requires a local acknowledgement of the approved snapshot before restoring", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {},
    );
    el.view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "approved",
      point: {
        id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
        venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    await el.updateComplete;
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    q(el, "[data-test=restore]")!.click();
    expect(listener).not.toHaveBeenCalled();
    await el.updateComplete;
    const masterKey = q(el, "[data-test=master-key]") as HTMLElement & { error: string };
    expect(masterKey.error).toBe("Enter the master key.");
    const checkbox = q(el, "[data-test=acknowledge]") as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    await el.updateComplete;
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener.mock.calls[0]?.[0].detail).toEqual({
      action: "restore",
      masterKey: REVIEWED_CREDENTIALS.nodeRecoverySecret,
      ...REVIEWED_CREDENTIALS,
      pointId: el.view.point!.id,
      oldBoxGone: false,
    });
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
    expect(q(el, "time[datetime='2026-09-24T10:00:00.000Z']")).not.toBeNull();
  });
  it("sends nothing and reports an incomplete backup review", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {},
    );
    el.view = approvedView();
    await el.updateComplete;
    await tick(el, "[data-test=acknowledge]");
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe("The backup review is incomplete.");
  });
  it.each([
    ["another point is approved", false],
    ["approval is lost, then another point is approved", true],
  ])("drops the Review backup line when %s", async (_name, viaPending) => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {});
    el.view = approvedView();
    await el.updateComplete;
    await tick(el, "[data-test=acknowledge]");
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("The backup review is incomplete.");
    if (viaPending) {
      el.view = { ...el.view, state: "awaiting_owner", point: undefined };
      await el.updateComplete;
    }
    el.view = approvedView("e8722eb0-3f02-4f35-920b-9b5f6bfb05e9");
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));
    expect((q(el, "[data-test=restore]") as HTMLElement & { disabled: boolean }).disabled).toBe(
      false,
    );
  });
  it("offers a new request only when the displayed request has expired", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {},
    );
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    el.view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "expired",
    };
    await el.updateComplete;
    expect(q(el, "[data-test=start-again]")).not.toBeNull();
    expect(q(el, "[data-test=open-cloud]")).toBeNull();
    q(el, "[data-test=start-again]")!.click();
    expect(listener.mock.calls[0]?.[0].detail.action).toBe("start-again");
  });

  it("requires a fresh acknowledgement when the approved request or point changes or disappears", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {},
    );
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    const first = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "approved" as const,
      point: {
        id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
        venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    el.view = first;
    await el.updateComplete;
    const acknowledge = () => {
      const checkbox = q(el, "[data-test=acknowledge]") as HTMLInputElement;
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event("change"));
    };
    acknowledge();
    await el.updateComplete;
    el.view = { ...first, point: { ...first.point, id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e9" } };
    q(el, "[data-test=restore]")!.click();
    expect(listener).not.toHaveBeenCalled();
    await el.updateComplete;
    expect((q(el, "[data-test=acknowledge]") as HTMLInputElement).checked).toBe(false);
    q(el, "[data-test=restore]")!.click();
    expect(listener).not.toHaveBeenCalled();

    acknowledge();
    await el.updateComplete;
    el.view = { ...first, requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea4" };
    await el.updateComplete;
    expect((q(el, "[data-test=acknowledge]") as HTMLInputElement).checked).toBe(false);
    q(el, "[data-test=restore]")!.click();
    expect(listener).not.toHaveBeenCalled();

    acknowledge();
    await el.updateComplete;
    el.view = { ...first, state: "awaiting_owner", point: undefined };
    await el.updateComplete;
    expect(q(el, "[data-test=restore]")).toBeNull();
    el.view = first;
    await el.updateComplete;
    expect((q(el, "[data-test=acknowledge]") as HTMLInputElement).checked).toBe(false);
    q(el, "[data-test=restore]")!.click();
    expect(listener).not.toHaveBeenCalled();
  });

  it("blocks Cloud actions while busy and allows the operator to return to backup file restore", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      busy: true,
    });
    const actions = vi.fn();
    const navigation = vi.fn();
    host.addEventListener("cloud-restore-action", actions);
    host.addEventListener("setup-goto", navigation);
    expect(q(el, "[data-test=start]")?.hasAttribute("disabled")).toBe(true);
    q(el, "[data-test=start]")!.click();
    expect(actions).not.toHaveBeenCalled();

    el.view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "approved",
      point: {
        id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
        venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    await el.updateComplete;
    for (const selector of ["[data-test=check]", "[data-test=restore]"]) {
      expect(q(el, selector)?.hasAttribute("disabled")).toBe(true);
      q(el, selector)!.click();
    }
    expect(actions).not.toHaveBeenCalled();
    q(el, "wt-button[slot=cancel]")!.click();
    expect(navigation.mock.calls[0]?.[0].detail).toEqual({ screen: "restore" });
  });

  it("shows a server error and clears a stale confirmation prompt after approval changes", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      errorMessage: "Cloud recovery is unavailable. Try again.",
    });
    expect((await bottomElement(el))?.getAttribute("role")).toBe("alert");
    expect(await bottomOf(el)).toContain("Cloud recovery is unavailable. Try again.");
    el.view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "approved",
      point: {
        id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
        venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([ACKNOWLEDGE_PROBLEM]);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    el.view = { ...el.view, state: "awaiting_owner", point: undefined };
    await el.updateComplete;
    el.view = {
      ...el.view,
      state: "approved",
      point: {
        id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e9",
        venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
        capturedAt: "2026-09-24T10:00:00.000Z",
        modules: { core: 1 },
      },
    };
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([]);
    expect(await bottomOf(el)).not.toMatch(FIELD_COUNT);
    expect(await bottomOf(el)).toContain("Cloud recovery is unavailable");
    el.errorMessage = undefined;
    await el.updateComplete;
    expect(q(el, "[role=alert]")).toBeNull();
    expect(await bottomElement(el)).toBeNull();
  });
});

describe("Cloud restore screen asking whether the old box is gone", () => {
  it("moves focus to the old-box question when it appears", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    el.liveUnknown = true;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=old-box-heading]"));
  });

  it("when the question appears the red line is empty, the reason sits under the heading and the tick shows no error", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    await tick(el, "[data-test=acknowledge]");
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener.mock.calls[0]?.[0].detail.oldBoxGone).toBe(false);
    el.busy = true;
    await el.updateComplete;
    const liveSince = new Date(2026, 11, 12, 20, 14).toISOString();
    el.busy = false;
    el.liveSince = liveSince;
    await el.updateComplete;
    expect(reasonOf(el)).toBe(
      `The old box wrote to its backup location at ${localTime(liveSince, "absolute")}.`,
    );
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "[data-test=old-box-reason] time")!.getAttribute("datetime")).toBe(liveSince);
    expect(fieldMessages(el)).toEqual([]);
    expect(q(el, "#old-box-gone-error")).toBeNull();
    expect(q(el, "[data-test=old-box-gone]")!.hasAttribute("aria-invalid")).toBe(false);
    const restore = q(el, "[data-test=restore]") as HTMLElement & { disabled: boolean };
    expect(restore.disabled).toBe(false);
    restore.click();
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(reasonOf(el)).toBe(
      `The old box wrote to its backup location at ${localTime(liveSince, "absolute")}.`,
    );
  });

  it("a press with the tick unticked shows the tick's error and '1 field is not valid.'", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    await tick(el, "[data-test=acknowledge]");
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it("a new approval of the same snapshot clears the tick's error with the page's others", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    await tick(el, "[data-test=acknowledge]");
    await reviewBackup(el);
    const restore = () => q(el, "[data-test=restore]") as HTMLElement & { disabled: boolean };
    restore().click();
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    el.view = { ...el.view!, requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea4" };
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([]);
    expect(q(el, "[data-test=old-box-gone]")!.hasAttribute("aria-invalid")).toBe(false);
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
    expect(restore().disabled).toBe(false);
  });

  it("names when the old server last wrote, and restores only once the owner says it is gone", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    expect(reasonOf(el)).toBe(
      `El servidor anterior escribió en su ubicación de la copia de seguridad el ${localTime("2026-09-23T11:58:00.000Z", "absolute")}.`,
    );
    expect(await bottomOf(el)).toBe("");
    await tick(el, "[data-test=acknowledge]");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(oldBoxProblem());
    expect(q(el, "[data-test=old-box-gone]")!.getAttribute("aria-invalid")).toBe("true");
    await tick(el, "[data-test=old-box-gone]");
    expect(q(el, "#old-box-gone-error")).toBeNull();
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener.mock.calls.map(([event]) => event.detail)).toEqual([
      {
        action: "restore",
        masterKey: REVIEWED_CREDENTIALS.nodeRecoverySecret,
        ...REVIEWED_CREDENTIALS,
        pointId: el.view!.point!.id,
        oldBoxGone: true,
      },
    ]);
  });

  it("sends nothing when everything but the I confirm tick is answered", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    q(el, "[data-test=old-box-gone]")!.click();
    await el.updateComplete;
    await reviewBackup(el);
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect((q(el, "[data-test=old-box-gone]") as HTMLInputElement).checked).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, "#acknowledge-error")!.textContent).toBe(ACKNOWLEDGE_PROBLEM);
  });

  it("sends nothing once the I confirm tick is ticked and then unticked", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    q(el, "[data-test=old-box-gone]")!.click();
    const ack = q(el, "[data-test=acknowledge]") as HTMLInputElement;
    ack.click();
    await el.updateComplete;
    expect(ack.checked).toBe(true);
    ack.click();
    await el.updateComplete;
    await reviewBackup(el);
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect((q(el, "[data-test=acknowledge]") as HTMLInputElement).checked).toBe(false);
    expect(q(el, "#acknowledge-error")!.textContent).toBe(ACKNOWLEDGE_PROBLEM);
  });

  it("says the old server could not be checked, and still needs the acknowledgement", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
    await tick(el, "[data-test=old-box-gone]");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, "#old-box-gone-error")).toBeNull();
    await tick(el, "[data-test=acknowledge]");
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener.mock.calls[0]?.[0].detail.oldBoxGone).toBe(true);
  });

  it("asks nothing before a snapshot is approved", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: { ...approvedView(), state: "awaiting_owner", point: undefined },
      liveUnknown: true,
    });
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
  });

  it("needs a fresh answer when the approved snapshot changes", async () => {
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    const listener = vi.fn();
    host.addEventListener("cloud-restore-action", listener);
    await tick(el, "[data-test=acknowledge]");
    await tick(el, "[data-test=old-box-gone]");
    el.view = approvedView("e8722eb0-3f02-4f35-920b-9b5f6bfb05e9");
    await el.updateComplete;
    expect((q(el, "[data-test=old-box-gone]") as HTMLInputElement).checked).toBe(false);
    await tick(el, "[data-test=acknowledge]");
    q(el, "[data-test=restore]")!.click();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("Cloud restore screen listing what is still unanswered", () => {
  it("marks the acknowledgement beside the field and in one message above Restore", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    const acknowledge = q(el, "[data-test=acknowledge]") as HTMLInputElement;
    expect(acknowledge.required).toBe(true);
    expect(acknowledge.name).toBe("no-running-server");
    expect(acknowledge.hasAttribute("aria-invalid")).toBe(false);
    expect(acknowledge.getAttribute("aria-describedby")).toBe("acknowledge-description");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([ACKNOWLEDGE_PROBLEM]);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    expect(acknowledge.getAttribute("aria-invalid")).toBe("true");
    expect(acknowledge.getAttribute("aria-describedby")).toBe(
      "acknowledge-description acknowledge-error",
    );
    expect(q(el, "#acknowledge-error")!.textContent).toBe(ACKNOWLEDGE_PROBLEM);
  });

  it("puts Review backup above Before you restore and its tick, and the old-box question last", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    expect(confirmationOrder(el.shadowRoot!)).toEqual(CONFIRMATION_ORDER);
    expect(q(el, "[data-test=before-restore]")!.textContent!.trim()).toBe("Before you restore");
  });

  it("says that later changes are lost on the I confirm tick's grey line, not in a note", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    expect(q(el, "#acknowledge-description")!.textContent!.trim()).toBe(
      "Later changes will not be in this restored venue.",
    );
    expect(q(el, ".warning")).toBeNull();
    expect(
      [...el.shadowRoot!.querySelectorAll("p, small")].filter((p) =>
        p.textContent!.includes("Later changes"),
      ),
    ).toEqual([q(el, "#acknowledge-description")]);
  });

  it("makes Restore the only filled button among the page's own buttons and Review backup", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    const copy = q(el, "setup-recovery-copy")!;
    const filled = [
      ...el.shadowRoot!.querySelectorAll("wt-button"),
      ...copy.shadowRoot!.querySelectorAll("wt-button"),
    ].filter((button) => button.getAttribute("variant") === "primary");
    expect(filled.map((button) => button.getAttribute("data-test"))).toEqual(["restore"]);
  });

  it("reads the I confirm sentence once: no group title repeats it", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    const ack = q(el, "[data-test=acknowledge]") as HTMLInputElement;
    const words = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
    const sentence = words(ack.closest("label")!.querySelector(".name")!).replace(/\*$/, "");
    expect(sentence).toMatch(/^I confirm/);
    const legends = [...el.shadowRoot!.querySelectorAll("legend")].map(words);
    expect(legends).not.toContain(sentence);
  });

  it("draws the I confirm tick as a required tick-list row", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    const ack = q(el, "[data-test=acknowledge]") as HTMLInputElement;
    expect(ack.closest(".tick-list.tick-list-full-size")).not.toBeNull();
    const star = ack.closest("label")!.querySelector(".required")!;
    expect(star.textContent).toBe("*");
    expect(star.getAttribute("aria-hidden")).toBe("true");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(ack.getAttribute("aria-invalid")).toBe("true");
    expect(ack.getAttribute("aria-describedby")).toBe("acknowledge-description acknowledge-error");
    expect(q(el, "#acknowledge-error")!.textContent).toBe(ACKNOWLEDGE_PROBLEM);
  });

  it("lists both questions when neither is answered, then only the one left, then nothing", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
      errorMessage: "Cloud recovery is unavailable. Try again.",
    });
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([ACKNOWLEDGE_PROBLEM, oldBoxProblem()]);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    await tick(el, "[data-test=acknowledge]");
    expect(fieldMessages(el)).toEqual([oldBoxProblem()]);
    expect(q(el, "#acknowledge-error")).toBeNull();
    const acknowledge = q(el, "[data-test=acknowledge]")!;
    expect(acknowledge.hasAttribute("aria-invalid")).toBe(false);
    expect(acknowledge.getAttribute("aria-describedby")).toBe("acknowledge-description");
    await tick(el, "[data-test=acknowledge]", false);
    await tick(el, "[data-test=old-box-gone]");
    expect(fieldMessages(el)).toEqual([ACKNOWLEDGE_PROBLEM]);
    await tick(el, "[data-test=acknowledge]");
    expect(fieldMessages(el)).toEqual([]);
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
  });

  it("before the first press the red line above Restore is empty, the reason sits under the heading and Restore stays enabled", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
    expect(fieldMessages(el)).toEqual([]);
    expect(q(el, "wt-form-error-summary")).toBeNull();
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
  });

  it("focuses the first unanswered question and holds Restore until the last is answered", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
    });
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(true);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=acknowledge]")),
    );
    await tick(el, "[data-test=acknowledge]");
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(true);
    await tick(el, "[data-test=old-box-gone]");
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
  });

  it("shows the server's refusal above Restore, leaves Restore working, and drops it on the next press", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      errorMessage: "Cloud recovery is unavailable. Try again.",
    });
    expect(await bottomOf(el)).toBe("Cloud recovery is unavailable. Try again.");
    expect(q(el, "[data-test=server-error]")).toBeNull();
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
  });

  it("shows a refusal of starting recovery in the bottom row and leaves Start working", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      errorMessage: "Cloud recovery is unavailable. Try again.",
    });
    expect(await bottomOf(el)).toBe("Cloud recovery is unavailable. Try again.");
    expect(q(el, "[data-test=start]")!.hasAttribute("disabled")).toBe(false);
  });
});

describe("Cloud restore screen showing the server's refusal of a detail", () => {
  const CHECK_OLD_BOX = "Your answer about the old box was not accepted.";
  const CHECK_POINT = "The approved snapshot was not accepted.";

  it("drops the old-server refusal once the owner changes the tick box", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
      errorMessage: CHECK_OLD_BOX,
      invalidField: "oldBoxGone",
    });
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(CHECK_OLD_BOX);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    await tick(el, "[data-test=old-box-gone]");
    expect(q(el, "#old-box-gone-error")).toBeNull();
    expect(q(el, "[data-test=old-box-gone]")!.hasAttribute("aria-invalid")).toBe(false);
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
  });

  it("shows a second old-server refusal after the owner dropped the first", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
      errorMessage: CHECK_OLD_BOX,
      invalidField: "oldBoxGone",
    });
    await tick(el, "[data-test=old-box-gone]");
    expect(q(el, "#old-box-gone-error")).toBeNull();
    el.errorMessage = undefined;
    el.invalidField = undefined;
    await el.updateComplete;
    el.errorMessage = CHECK_OLD_BOX;
    el.invalidField = "oldBoxGone";
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(CHECK_OLD_BOX);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
  });

  it("keeps a field's refusal away once the owner edits the field, through a new message about it", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
      errorMessage: CHECK_OLD_BOX,
      invalidField: "oldBoxGone",
    });
    expect(fieldMessages(el)).toEqual([CHECK_OLD_BOX]);
    await tick(el, "[data-test=old-box-gone]");
    expect(fieldMessages(el)).toEqual([]);
    el.errorMessage = "The box did not accept the latest answer.";
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([]);
  });

  // The old server is answered first: an unanswered box shows its own problem in place of a
  // refusal, which would hide whether the refusal came back.
  it("keeps a pressed-away refusal away when the server then names a field for it", async () => {
    const refusal = "Cloud recovery is unavailable. Try again.";
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      liveUnknown: true,
      errorMessage: refusal,
    });
    await tick(el, "[data-test=old-box-gone]");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    const pressed = fieldMessages(el);
    expect(await bottomOf(el)).toMatch(FIELD_COUNT);
    el.invalidField = "oldBoxGone";
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual(pressed);
    expect(fieldMessages(el)).not.toContain(refusal);
  });

  it("shows the old-server refusal above Restore while the server has not asked the question", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      errorMessage: CHECK_OLD_BOX,
      invalidField: "oldBoxGone",
    });
    expect(q(el, "[data-test=old-box-gone]")).toBeNull();
    expect(await bottomOf(el)).toBe(CHECK_OLD_BOX);
  });

  it("shows the snapshot refusal above Restore, marking no field, and drops it when approval is checked again", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
      errorMessage: CHECK_POINT,
    });
    expect(await bottomOf(el)).toBe(CHECK_POINT);
    expect(fieldMessages(el)).toEqual([]);
    expect(q(el, "[aria-invalid=true]")).toBeNull();
    expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
    q(el, "[data-test=check]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
  });
});

describe("Cloud restore screen in Spanish", () => {
  afterEach(() => setLocale("en-GB"));

  it("walks through the approved snapshot in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde Waitron Cloud");
    expect(q(el, "[data-test=open-cloud]")!.textContent).toBe("Abrir Waitron Cloud");
    expect(q(el, "[data-test=restore]")!.textContent).toBe("Restaurar esta instantánea");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([
      "Confirma que el servidor anterior y los demás servidores que queden están detenidos, y que aceptas perder los cambios posteriores a esta instantánea.",
    ]);
    expect(await bottomOf(el)).toBe("2 campos no son válidos.");
  });

  it("switches language live, keeping the acknowledgement already ticked", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view: approvedView(),
    });
    await tick(el, "[data-test=acknowledge]");
    setLocale("es-ES");
    await el.updateComplete;
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde Waitron Cloud");
    expect((q(el, "[data-test=acknowledge]") as HTMLInputElement).checked).toBe(true);
  });
});

describe("Cloud restore screen times", () => {
  it.each([
    ["en-GB", "Today 12:00", "Yesterday 10:00"],
    ["es-ES", "Hoy 12:00", "Ayer 10:00"],
  ])(
    "shows the deadline today and the capture yesterday as local date-times in %s",
    async (lang, expires, captured) => {
      setLocale(lang);
      vi.setSystemTime(new Date(2026, 8, 24, 11));
      const view = approvedView();
      view.expiresAt = new Date(2026, 8, 24, 12).toISOString();
      view.point.capturedAt = new Date(2026, 8, 23, 10).toISOString();
      const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
        view,
      });
      const shown = [...el.shadowRoot!.querySelectorAll("time")].map((time) => ({
        text: time.textContent,
        datetime: time.getAttribute("datetime"),
      }));
      expect(shown).toEqual([
        { text: expires, datetime: view.expiresAt },
        { text: captured, datetime: view.point.capturedAt },
      ]);
      expect(shown.map((time) => time.text)).not.toContain(view.expiresAt);
    },
  );
});

describe("Cloud restore retry confirmations", () => {
  it.each(["request", "snapshot", "venue", "capture", "modules", "unapproved"])(
    "does not reuse a confirmation after the approved %s changes",
    async (change) => {
      const view = approvedView();
      const { el: original } = await mountWidget<SetupCloudRestoreScreen>(
        "setup-cloud-restore-screen",
        { view, liveUnknown: true },
      );
      await tick(original, "[data-test=acknowledge]");
      await tick(original, "[data-test=old-box-gone]");
      const retryConfirmation = original.readConfirmation();
      const changed = structuredClone(view);
      if (change === "request") changed.requestId = "09ad3854-971e-4f82-8fd5-aa9ff60d5265";
      if (change === "snapshot") changed.point.id = "26d71468-e561-41d0-af8d-31da802fda4e";
      if (change === "venue") changed.point.venueId = "e6c97482-8e17-4cda-b676-e4a897d11a7b";
      if (change === "capture") changed.point.capturedAt = "2026-09-24T11:00:00.000Z";
      if (change === "modules") changed.point.modules.core = 2;
      const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
        view:
          change === "unapproved"
            ? { ...changed, state: "awaiting_owner", point: undefined }
            : changed,
        liveUnknown: true,
        retryConfirmation,
      });
      if (change === "unapproved") {
        el.view = view;
        await el.updateComplete;
      }
      expect(q(el, "[data-test=acknowledge]")).not.toBeNull();
      expect((q(el, "[data-test=acknowledge]") as HTMLInputElement).checked).toBe(false);
      expect((q(el, "[data-test=old-box-gone]") as HTMLInputElement).checked).toBe(false);
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([ACKNOWLEDGE_PROBLEM, oldBoxProblem()]);
    },
  );
});

it("pressing Restore with the confirmation missing brings its row and error above the held buttons", async () => {
  await phoneScreen(600);
  const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
    view: approvedView(),
  });
  await reviewBackup(el);
  const box = q(el, "[data-test=acknowledge]")!;
  box.scrollIntoView({ block: "end" });
  await expectRestoreReveals(el, box);
});
