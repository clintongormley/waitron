import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { encodeMasterKeyCode } from "@waitron/shared";
import { EMPTY_REQUIRED, type WtButton, type WtMasterKeyInput } from "@waitron/ui";
import { masterKeyFieldWords } from "../i18n/master-key-words.js";
import { localTime, setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  confirmCheckPage,
  fakeFileRestoreApi,
  mountWidget,
  RESTORABLE_PREVIEW,
  REVIEWED_CREDENTIALS,
  REVIEWED_PREVIEW,
  timesShown,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import type { CloudRestoreActionDetail } from "../events.js";
import type { CloudRecoveryView } from "../api/client.js";
import type { SetupCloudRestoreScreen } from "./cloud-restore-screen.js";
import "./cloud-restore-screen.js";
import type { SetupRestoreCheck } from "./restore-check.js";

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
/** The message `wt-form-actions` shows above the page's buttons; "" when there is none. */
async function bottomOf(page: LitElement): Promise<string> {
  const actions = page.shadowRoot!.querySelector<LitElement>("wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}
const KEY = REVIEWED_CREDENTIALS.nodeRecoverySecret;
const keyField = (el: SetupCloudRestoreScreen) =>
  el.shadowRoot!.querySelector<WtMasterKeyInput>("[data-test=master-key]")!;

async function keyLine(el: SetupCloudRestoreScreen): Promise<string> {
  const key = keyField(el);
  await key.updateComplete;
  const field = key.shadowRoot!.querySelector<LitElement & { error: string }>(
    '[name="master-key"]',
  )!;
  await field.updateComplete;
  return field.error;
}
async function expectMissingKey(el: SetupCloudRestoreScreen) {
  expect(await keyLine(el)).toBe(EMPTY_REQUIRED);
  const root = keyField(el).shadowRoot!.querySelector("wt-input")!.shadowRoot!;
  const input = root.querySelector("input")!;
  expect(input.required).toBe(true);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(root.querySelector("[data-error]")).toBeNull();
}
const review = (el: SetupCloudRestoreScreen) =>
  el.shadowRoot!.querySelector<WtButton>("[data-test=review]");
const checkOf = (el: SetupCloudRestoreScreen) =>
  q(el, "setup-recovery-copy")?.shadowRoot!.querySelector<SetupRestoreCheck>(
    "setup-restore-check",
  ) ?? null;
const inCheck = <T extends HTMLElement = HTMLElement>(el: SetupCloudRestoreScreen, name: string) =>
  checkOf(el)!.shadowRoot!.querySelector<T>(`[data-test=${name}]`);
const ticksOf = (el: SetupCloudRestoreScreen) =>
  ["newer", "alone"].map(
    (id) =>
      checkOf(el)!.shadowRoot!.querySelector<HTMLInputElement>(`#restore-before-${id}`)!.checked,
  );
async function checkShown(el: SetupCloudRestoreScreen): Promise<void> {
  await vi.waitFor(() => expect(checkOf(el)).not.toBeNull());
  await checkOf(el)!.updateComplete;
}
async function reviewed(el: SetupCloudRestoreScreen): Promise<void> {
  review(el)!.click();
  await checkShown(el);
}
async function pageBefore(el: SetupCloudRestoreScreen): Promise<void> {
  await vi.waitFor(() => expect(review(el)).not.toBeNull());
  await el.updateComplete;
}
/** An approved copy with its key typed, every request answered by `fakeFileRestoreApi`. */
async function mountApproved(
  props: Partial<SetupCloudRestoreScreen> = {},
  options: Parameters<typeof fakeFileRestoreApi>[0] = {},
) {
  const box = fakeFileRestoreApi(options);
  const { el, host } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
    mainFor: null,
    api: box.api,
    view: approvedView(),
    ...props,
  });
  const sent: CloudRestoreActionDetail[] = [];
  host.addEventListener("cloud-restore-action", (event) =>
    sent.push((event as CustomEvent<CloudRestoreActionDetail>).detail),
  );
  if (keyField(el)?.error === "" && props.retryConfirmation === undefined) {
    await typeMasterKey(el, KEY);
    await el.updateComplete;
  }
  return { el, host, sent, ...box };
}
const LIVE = {
  code: "restore.stream_source_live",
  params: { lastChangeAt: new Date(2026, 11, 12, 20, 14).toISOString() },
};
describe("Cloud restore screen", () => {
  it("keeps Back and other copies available while a month is checked or refused", async () => {
    const { point, ...base } = approvedView();
    const month = { ...point, id: "month", capturedAt: "2026-08-01T10:00:00Z" };
    for (const [status, words] of [
      ["checking", "Checking the copy"],
      [
        "failed",
        "Waitron Cloud couldn't finish checking this backup, so it can't be restored yet. Choose this backup again to repeat the check, or choose another backup.",
      ],
      [
        "damaged",
        "This backup couldn't be opened: it's damaged, or the key that Waitron Cloud holds for it is the wrong one. Choose another backup.",
      ],
    ] as const) {
      const { el } = await mountApproved();
      const root = el.shadowRoot!;
      el.view = {
        ...base,
        points: Array.from({ length: 6 }, (_, i) => ({ ...point, id: String(i) })),
        monthsToCheck: [{ ...month, status }],
      };
      await el.updateComplete;
      expect(root.querySelector("li:last-child")?.textContent).toContain(words);
      const announcement = root.querySelector("[role=status]")?.textContent;
      if (status === "checking") {
        expect(announcement).toContain(words);
      } else {
        const row = root.querySelector("li:last-child")!;
        const reason = row.querySelector("[role=alert] > span")!;
        expect(reason.textContent).toContain(words);
        expect.soft(announcement).not.toContain(words);
        expect
          .soft(reason.getBoundingClientRect().left)
          .toBe(row.querySelector("time")!.getBoundingClientRect().left);
      }
      expect(!!root.querySelector("wt-spinner[size=sm][decorative]")).toBe(status === "checking");
      expect(root.querySelector<HTMLInputElement>("li:last-child input")?.disabled).toBe(
        status !== "failed",
      );
      expect(root.querySelector("li:first-child input:enabled")).toBeTruthy();
      expect(el.readConfirmation().masterKey).toBe("");
      expect(root.querySelector("[data-test=review]")).toBeNull();
      expect(root.querySelector("[data-test=back]")?.hasAttribute("disabled")).toBe(false);
    }
  });

  it("the Cloud page before has Back and Review backup, and no tick", async () => {
    const view = approvedView();
    const { el } = await mountApproved({ view: { ...view, points: [view.point] } });
    const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-form-actions wt-button")].map((button) => [
        button.getAttribute("data-test"),
        button.getAttribute("variant"),
        text(button),
      ]),
    ).toEqual([
      ["back", "ghost", "Back"],
      ["review", "primary", "Review backup"],
    ]);
    expect([...el.shadowRoot!.querySelectorAll("p")].map(text)).toEqual([
      "Enter this code in your Waitron Cloud account:",
      view.code,
      `Request expires: ${localTime(view.expiresAt)}`,
      "Open Waitron Cloud",
    ]);
    expect(q(el, "input[type=checkbox]")).toBeNull();
    expect(q(el, "[data-test=before-restore]")).toBeNull();
    expect(q(el, "[data-test=restore]")).toBeNull();
    expect(q(el, "[data-test=start-again]")).toBeNull();
    expect(checkOf(el)).toBeNull();
  });
  it.each<[string, CloudRecoveryView | undefined]>([
    ["there is no request", undefined],
    [
      "the request waits for approval",
      { ...approvedView(), state: "awaiting_owner", point: undefined },
    ],
    ["the request expired", { ...approvedView(), state: "expired", point: undefined }],
    ["Cloud has no checked copy", { ...approvedView(), point: undefined, points: [] }],
  ])("offers no Review backup while %s", async (_name, view) => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      view,
    });
    expect(review(el)).toBeNull();
    expect(keyField(el)).toBeNull();
    expect(q(el, "[data-test=back]")).not.toBeNull();
    if (!view || view.state === "expired") {
      const start = q(el, view ? "[data-test=start-again]" : "[data-test=start]")!;
      const actions = q(el, "wt-form-actions")!;
      expect(actions.getBoundingClientRect().top - start.getBoundingClientRect().bottom).toBe(16);
    }
  });
  it("draws Open Waitron Cloud as a link in the product's colour, tall enough to tap", async () => {
    const { el, host } = await mountApproved();
    const link = getComputedStyle(q(el, "[data-test=open-cloud]")!);
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-primary-text)";
    probe.style.height = "var(--wt-tap-min)";
    probe.style.display = "block";
    host.append(probe);
    expect(link.color).toBe(getComputedStyle(probe).color);
    expect(link.color).not.toBe("rgb(0, 0, 238)");
    expect(q(el, "[data-test=open-cloud]")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      probe.getBoundingClientRect().height,
    );
  });
  it.each([
    ["en-GB", "Master key"],
    ["es-ES", "Clave maestra"],
  ] as const)("uses the selected copy's master key for review in %s", async (locale, label) => {
    setLocale(locale);
    const { el, previewCloudRestore } = await mountApproved();
    expect(keyField(el).copy?.label).toBe(label);
    await reviewed(el);
    expect(previewCloudRestore.mock.calls).toEqual([[el.view!.point!.id, KEY]]);
  });
  it("names the dated copies, leaves nightly rows unlabelled and reveals older choices", async () => {
    const view = approvedView();
    const points = (
      [
        "weekly",
        "continuous",
        "monthly",
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ] as const
    ).map((kind, i) => ({
      ...view.point,
      id: String(i),
      kind,
      capturedAt: new Date(Date.parse(view.point.capturedAt) - i * 86400000).toISOString(),
    }));
    const { el } = await mountApproved({ view: { ...view, point: points[0], points } });
    const rows = () => [...el.shadowRoot!.querySelectorAll(".backup-choices label")];
    expect(rows().map((row) => row.textContent!.trim().replace(/\s+/g, " "))).toEqual(
      ["Weekly backup", "Live backup", "Monthly backup", "", ""].map((label, i) =>
        [localTime(points[i]!.capturedAt), label].filter(Boolean).join(" "),
      ),
    );
    q(el, "[data-test=show-more]")!.click();
    await el.updateComplete;
    expect(rows()).toHaveLength(10);
    expect(el.shadowRoot!.activeElement).toBe(rows()[5]!.querySelector("input"));
    q(el, "[data-test=show-more]")!.click();
    await el.updateComplete;
    expect(rows()).toHaveLength(11);
    expect(el.shadowRoot!.activeElement).toBe(rows()[10]!.querySelector("input"));
    expect(q(el, "[data-test=show-more]")).toBeNull();
  });
  it("reviews the newer live backup under the same approval without carrying over the ticks", async () => {
    const view = approvedView();
    const newer = {
      ...view.point,
      id: "b".repeat(64),
      kind: "continuous" as const,
      capturedAt: "2026-09-25T10:00:00.000Z",
    };
    const { el, sent, previewCloudRestore } = await mountApproved({
      mainFor: undefined,
      view: { ...view, points: [newer, view.point] },
    });
    async function chooseMain() {
      expect(inCheck(el, "use-live")).toBeNull();
      expect(checkOf(el)!.shadowRoot!.querySelector("dl.details")).toBeNull();
      expect(await bottomOf(checkOf(el)!)).toBe("");
      inCheck(el, "main")!.click();
      await checkOf(el)!.updateComplete;
    }
    await reviewed(el);
    await chooseMain();
    expect(await bottomOf(checkOf(el)!)).toBe(
      "The live backup is newer than the backup you chose.",
    );
    expect(checkOf(el)!.shadowRoot!.querySelector("time.whole")?.getAttribute("datetime")).toBe(
      newer.capturedAt,
    );
    checkOf(el)!.shadowRoot!.querySelector<HTMLInputElement>("#restore-before-newer")!.click();
    inCheck(el, "use-live")!.click();
    expect(sent).toEqual([{ action: "select", pointId: newer.id }]);
    await pageBefore(el);
    previewCloudRestore.mockResolvedValueOnce({
      ...RESTORABLE_PREVIEW,
      locationWrittenAt: newer.capturedAt,
    });
    el.view = { ...el.view!, point: newer };
    await checkShown(el);
    await chooseMain();
    expect(previewCloudRestore.mock.calls).toEqual([
      [view.point.id, KEY],
      [newer.id, KEY],
    ]);
    expect(checkOf(el)!.shadowRoot!.querySelector("time")?.getAttribute("datetime")).toBe(
      newer.capturedAt,
    );
    expect(ticksOf(el)).toEqual([false, false]);
    expect(await bottomOf(checkOf(el)!)).toBe("");
    expect(inCheck(el, "use-live")).toBeNull();
    inCheck(el, "back")!.click();
    await checkOf(el)!.updateComplete;
    inCheck(el, "back")!.click();
    await pageBefore(el);
  });
  it("keeps older choices visible and does not recommend a stalled live backup", async () => {
    const view = approvedView();
    const points = Array.from({ length: 6 }, (_, i) => ({
      ...view.point,
      id: String(i),
      kind: i === 1 ? ("continuous" as const) : ("weekly" as const),
      capturedAt: new Date(Date.parse(view.point.capturedAt) - i * 86400000).toISOString(),
    }));
    const { el } = await mountApproved({ view: { ...view, point: points[5], points } });
    expect((q(el, "[name=backup-copy]:checked") as HTMLInputElement).value).toBe("5");
    await reviewed(el);
    expect(inCheck(el, "use-live")).toBeNull();
    inCheck(el, "back")!.click();
    await pageBefore(el);
    el.view = { ...el.view!, point: points[2] };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("[name=backup-copy]")).toHaveLength(6);
  });
  it.each(["fixed", "same time"] as const)("offers no switch for %s", async (reason) => {
    const view = approvedView();
    const first = {
      ...view.point,
      id: "b".repeat(64),
      kind: "continuous" as const,
      capturedAt: reason === "fixed" ? "2026-09-25T10:00:00.000Z" : view.point.capturedAt,
    };
    const { el } = await mountApproved({
      view: {
        ...view,
        points: [first, view.point],
        selectionNotice: reason === "fixed" ? "fixed" : undefined,
      },
    });
    await reviewed(el);
    expect(inCheck(el, "use-live")).toBeNull();
  });
  it("keeps the key when only the retention label changes", async () => {
    const { el } = await mountApproved();
    el.view = { ...el.view!, point: { ...el.view!.point!, kind: "monthly" } };
    await el.updateComplete;
    expect(el.readConfirmation().masterKey).toBe(KEY);
  });
  it("keeps focus on Review when the live backup is still active after switching", async () => {
    const view = approvedView();
    const newer = {
      ...view.point,
      id: "b".repeat(64),
      kind: "continuous" as const,
      capturedAt: "2026-09-25T10:00:00.000Z",
    };
    const { el, host, previewCloudRestore } = await mountApproved({
      view: { ...view, points: [newer, view.point] },
    });
    await reviewed(el);
    host.addEventListener("cloud-restore-action", () => {
      el.busy = true;
    });
    inCheck(el, "use-live")!.click();
    await pageBefore(el);
    let refuse!: (cause: unknown) => void;
    previewCloudRestore.mockReturnValueOnce(
      new Promise<never>((_, reject) => {
        refuse = reject;
      }),
    );
    el.view = { ...el.view!, point: newer };
    el.busy = false;
    await vi.waitFor(() => expect(review(el)?.loading).toBe(true));
    refuse(LIVE);
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "The old box was active recently, so it may still be working. Ensure that the old box is switched off, wait 11 minutes, then press Review backup again.",
      ),
    );
    expect(el.shadowRoot!.activeElement).toBe(review(el));
  });
  it("returns focus to the selected backup when switching fails", async () => {
    const view = approvedView();
    const newer = {
      ...view.point,
      id: "b".repeat(64),
      kind: "continuous" as const,
      capturedAt: "2026-09-25T10:00:00.000Z",
    };
    const { el, host } = await mountApproved({ view: { ...view, points: [newer, view.point] } });
    await reviewed(el);
    host.addEventListener("cloud-restore-action", () => {
      el.busy = true;
    });
    inCheck(el, "use-live")!.click();
    await pageBefore(el);
    el.busy = false;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[name=backup-copy]:checked"));
    el.view = { ...el.view!, point: newer };
    await el.updateComplete;
    expect(el.readConfirmation().masterKey).toBe("");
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
    expect(first!.closest("label")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    first!.focus();
    await userEvent.keyboard("{ArrowDown}");
    await el.updateComplete;
    expect(el.busy).toBe(true);
    el.view = { ...el.view!, point: older };
    el.busy = false;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(second);
  });
  it("locks the copies while a request is open, and opens them when it ends", async () => {
    const view = approvedView();
    const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
    const { el, host, sent } = await mountApproved({
      view: { ...view, points: [view.point, older] },
    });
    host.addEventListener("cloud-restore-action", () => {
      el.busy = true;
    });
    const choices = [...el.shadowRoot!.querySelectorAll<HTMLInputElement>("[name=backup-copy]")];
    const now = () => ({
      sent,
      checked: choices.map((choice) => choice.checked),
      locked: choices.map((choice) => choice.matches(":disabled")),
    });
    // `force` skips Playwright's wait for the radio to be enabled.
    const pickSecond = () => userEvent.click(choices[1]!, { force: true });
    q(el, "[data-test=check]")!.click();
    await el.updateComplete;
    await pickSecond();
    await el.updateComplete;
    expect(now()).toEqual({
      sent: [{ action: "status" }],
      checked: [true, false],
      locked: [true, true],
    });
    el.busy = false;
    await el.updateComplete;
    expect(now().locked).toEqual([false, false]);
    await pickSecond();
    expect(sent).toEqual([{ action: "status" }, { action: "select", pointId: older.id }]);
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
      "Waitron Cloud has no checked backup of this venue yet. Press Back to restore from a backup file or from your backup location instead.",
    );
    expect(q(el, "[data-test=check]")).not.toBeNull();
    expect(q(el, "setup-recovery-copy")).toBeNull();
  });

  it("locks both choices only during Review backup, and opens them again after Back", async () => {
    const view = approvedView();
    const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
    const { el, previewCloudRestore } = await mountApproved({
      view: { ...view, points: [view.point, older] },
    });
    let finishReview!: (preview: typeof REVIEWED_PREVIEW) => void;
    previewCloudRestore.mockReturnValueOnce(
      new Promise((resolve) => {
        finishReview = resolve;
      }),
    );
    const choices = () => el.shadowRoot!.querySelector<HTMLFieldSetElement>("fieldset")!;
    expect(choices().disabled).toBe(false);
    review(el)!.click();
    await el.updateComplete;
    expect(choices().disabled).toBe(true);
    finishReview(RESTORABLE_PREVIEW);
    await checkShown(el);
    inCheck(el, "back")!.click();
    await pageBefore(el);
    expect(choices().disabled).toBe(false);
  });
  it("keeps 16 px between the list of copies and the master key", async () => {
    const view = approvedView();
    const { el } = await mountApproved({ view: { ...view, points: [view.point] } });
    const list = q(el, "fieldset ul")!.getBoundingClientRect();
    expect(keyField(el).getBoundingClientRect().top - list.bottom).toBe(16);
  });
  it.each(["a refused Review backup", "Back from the check page", "a refused Restore backup"])(
    "after %s, another copy can be picked, and Review asks for that one",
    async (after) => {
      const view = approvedView();
      const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
      const refusedRestore = after === "a refused Restore backup";
      const { el, sent, previewCloudRestore } = await mountApproved({
        view: { ...view, points: [view.point, older] },
        ...(refusedRestore && {
          retryConfirmation: {
            approvalBinding: JSON.stringify([view.requestId, view.point]),
            masterKey: KEY,
            sourceId: REVIEWED_PREVIEW.sourceId,
            reviewAgain: false,
          },
        }),
      });
      const refused =
        "This box couldn't open this backup file. Check the master key, or choose another file.";
      if (after === "a refused Review backup") {
        previewCloudRestore.mockRejectedValueOnce({ code: "backup.archive_invalid" });
        review(el)!.click();
        await vi.waitFor(async () => expect(await bottomOf(el)).toBe(refused));
      } else if (!refusedRestore) {
        await reviewed(el);
        inCheck(el, "back")!.click();
        await pageBefore(el);
      }
      expect(el.readConfirmation().masterKey).toBe(KEY);
      previewCloudRestore.mockClear();

      const second = el.shadowRoot!.querySelectorAll<HTMLInputElement>("[name=backup-copy]")[1]!;
      await userEvent.click(second);
      expect(sent).toEqual([{ action: "select", pointId: older.id }]);
      el.view = { ...el.view!, point: older };
      await el.updateComplete;
      expect(second.checked).toBe(true);
      expect(el.readConfirmation().masterKey).toBe("");
      await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));

      const olderKey = encodeMasterKeyCode(new Uint8Array(16).fill(3));
      await typeMasterKey(el, olderKey);
      await el.updateComplete;
      await reviewed(el);
      expect(previewCloudRestore.mock.calls).toEqual([[older.id, olderKey]]);
    },
  );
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
  it("marks a missing master key, and asks the box nothing", async () => {
    const { el, sent, previewCloudRestore } = await mountApproved();
    await typeMasterKey(el, "");
    await el.updateComplete;
    review(el)!.click();
    await el.updateComplete;
    await expectMissingKey(el);
    expect(await bottomOf(el)).toBe("");
    expect(review(el)!.disabled).toBe(true);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(keyField(el)));
    await typeMasterKey(el, KEY);
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    expect(review(el)!.disabled).toBe(false);
    expect(previewCloudRestore).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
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
    for (const selector of ["[data-test=check]", "[data-test=review]"]) {
      expect(q(el, selector)?.hasAttribute("disabled")).toBe(true);
      q(el, selector)!.click();
    }
    expect(actions).not.toHaveBeenCalled();
    q(el, "[data-test=back]")!.click();
    expect(navigation.mock.calls[0]?.[0].detail).toEqual({ screen: "restore" });
  });

  it("shows a server error through a new approval, which clears the mark under the key", async () => {
    const refusal =
      "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.";
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      errorMessage: refusal,
    });
    const actions = q(el, "wt-form-actions")!.shadowRoot!;
    expect(actions.querySelector("[data-error]")!.getAttribute("role")).toBe("alert");
    expect(await bottomOf(el)).toBe(refusal);
    el.view = approvedView();
    await el.updateComplete;
    review(el)!.click();
    await el.updateComplete;
    await expectMissingKey(el);
    expect(await bottomOf(el)).toBe("");
    el.view = { ...approvedView(), state: "awaiting_owner", point: undefined };
    await el.updateComplete;
    el.view = approvedView("e8722eb0-3f02-4f35-920b-9b5f6bfb05e9");
    await el.updateComplete;
    expect(await keyLine(el)).toBe("");
    expect(await bottomOf(el)).toBe(refusal);
    el.errorMessage = undefined;
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
  });
  it("shows a refusal of starting recovery in the bottom row and leaves Start working", async () => {
    const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
      errorMessage:
        "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.",
    });
    expect(await bottomOf(el)).toBe(
      "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.",
    );
    expect(q(el, "[data-test=start]")!.hasAttribute("disabled")).toBe(false);
  });
  it("shows the snapshot refusal above Review backup, marking no field, and drops it when approval is checked again", async () => {
    const { el } = await mountApproved({
      errorMessage:
        "This box didn't accept the backup that was approved. Press Check approval, then choose a backup again.",
    });
    expect(await bottomOf(el)).toBe(
      "This box didn't accept the backup that was approved. Press Check approval, then choose a backup again.",
    );
    expect(await keyLine(el)).toBe("");
    expect(review(el)!.disabled).toBe(false);
    q(el, "[data-test=check]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
  });
  it.each(["oldBoxGone", "recoveryOperation"] as const)(
    "shows a refusal about %s above Review backup, the page having no such field",
    async (invalidField) => {
      const { el } = await mountApproved({ errorMessage: "Refused.", invalidField });
      expect(await bottomOf(el)).toBe("Refused.");
      expect(await keyLine(el)).toBe("");
      review(el)!.click();
      await el.updateComplete;
      expect(await bottomOf(el)).toBe("");
    },
  );
  it("shows a refused master key under its field, focused, until the key is edited", async () => {
    const line = "This box didn't accept this master key. Check it, then try again.";
    const { el } = await mountApproved();
    Object.assign(el, { errorMessage: line, invalidField: "masterKey", refusal: {} });
    await el.updateComplete;
    expect(await keyLine(el)).toBe(line);
    expect(timesShown(el, line)).toBe(1);
    expect(await bottomOf(el)).toBe("");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(keyField(el)));
    await typeMasterKey(el, "q");
    await el.updateComplete;
    expect(keyField(el).error).not.toBe(line);
    el.errorMessage = "A reworded refusal.";
    await el.updateComplete;
    expect(keyField(el).error).not.toBe("A reworded refusal.");
    Object.assign(el, { errorMessage: undefined, invalidField: undefined, refusal: undefined });
    await el.updateComplete;
    Object.assign(el, { errorMessage: line, invalidField: "masterKey", refusal: {} });
    await el.updateComplete;
    expect(keyField(el).error).toBe(line);
  });
  it("says once what the send and the Review after it were both refused for", async () => {
    const line =
      "The connection to the box was lost before this step finished. Check that the box is switched on and connected to the network, then try again.";
    const { el, previewCloudRestore } = await mountApproved();
    const confirmation = { ...el.readConfirmation(), masterKey: KEY, sourceId: "copy" };
    previewCloudRestore.mockRejectedValue({ code: "restore.connection_interrupted" });
    const back = await mountApproved({
      api: el.api,
      errorMessage: line,
      refusal: {},
      retryConfirmation: { ...confirmation, reviewAgain: true },
    });
    await vi.waitFor(() => expect(previewCloudRestore).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(review(back.el)!.disabled).toBe(false));
    await back.el.updateComplete;
    expect(await bottomOf(back.el)).toBe(line);
    expect(timesShown(back.el, line)).toBe(1);
  });
  it.each([
    [
      "restore.stream_disk_full",
      "The box does not have enough free space to restore this backup, or could not measure its free space.",
    ],
    [
      "restore.stream_source_live",
      "The old box was active recently, so it may still be working. Ensure that the old box is switched off, wait 11 minutes, then press Review backup again.",
    ],
  ])("says why Cloud could not review the copy for %s", async (code, message) => {
    const { el, previewCloudRestore } = await mountApproved();
    previewCloudRestore.mockRejectedValueOnce({ code });
    review(el)!.click();
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(message));
  });
  it("a refused Review shows its line above Review backup, and a refused key its line under the field", async () => {
    const { el, previewCloudRestore } = await mountApproved();
    previewCloudRestore.mockRejectedValueOnce({ code: "restore.schema_too_new" });
    review(el)!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "This version of Waitron can't restore this backup from Waitron Cloud. Install the latest version of Waitron on this box and try again, or choose another backup.",
      ),
    );
    previewCloudRestore.mockRejectedValueOnce({
      code: "promotion.break_glass_invalid",
      params: { masterKeyId: "13b5f8e1798205df" },
    });
    review(el)!.click();
    await vi.waitFor(() => expect(keyField(el).error).toBe("Wrong master key."));
    previewCloudRestore.mockRejectedValueOnce({ code: "promotion.break_glass_invalid" });
    review(el)!.click();
    await vi.waitFor(() =>
      expect(keyField(el).error).toBe(
        "This box didn't accept this master key. Check it, then try again.",
      ),
    );
    expect(await bottomOf(el)).toBe("");
    expect(checkOf(el)).toBeNull();
  });
});

describe("Cloud's check page", () => {
  it("Restore checks the old box through the Cloud copy before the countdown", async () => {
    const { el, sent, checkRecoverySource, prepareRecovery } = await mountApproved();
    let clear!: () => void;
    checkRecoverySource.mockReturnValueOnce(
      new Promise((resolve) => {
        clear = () => resolve({ status: "clear" });
      }),
    );
    await confirmCheckPage(el);
    await vi.waitFor(() => expect(checkRecoverySource).toHaveBeenCalledOnce());
    const source = { kind: "cloud", pointId: el.view!.point!.id, masterKey: KEY };
    expect(checkRecoverySource.mock.calls).toEqual([[source]]);
    expect(prepareRecovery).not.toHaveBeenCalled();
    clear();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      action: "restore",
      pointId: el.view!.point!.id,
      masterKey: KEY,
      nodeRecoverySecret: KEY,
      oldBoxGone: true,
      recoveryContext: {
        selectedSourceId: RESTORABLE_PREVIEW.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    });
    expect(checkRecoverySource).toHaveBeenCalledOnce();
    expect(prepareRecovery.mock.calls[0]![0]).toEqual(source);
  });

  it("asks about an old box still writing, and answers true only after Main", async () => {
    const { el, sent, checkRecoverySource, prepareRecovery } = await mountApproved();
    checkRecoverySource.mockRejectedValueOnce(LIVE);
    await confirmCheckPage(el);
    await vi.waitFor(() => expect(inCheck(el, "successor-heading")).not.toBeNull());
    await vi.waitFor(() =>
      expect(checkOf(el)!.shadowRoot!.activeElement).toBe(inCheck(el, "successor-heading")),
    );
    expect(inCheck(el, "old-box-reason")!.textContent).toContain(
      localTime(LIVE.params.lastChangeAt, "absolute"),
    );
    expect(inCheck(el, "restore")).toBeNull();
    expect(prepareRecovery).not.toHaveBeenCalled();
    inCheck(el, "main")!.click();
    await checkOf(el)!.updateComplete;
    inCheck(el, "restore")!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ oldBoxGone: true });
    expect(checkRecoverySource).toHaveBeenCalledTimes(2);
  });

  it("Back returns to the Cloud page with its key kept and the cursor on Review backup", async () => {
    const { el, host, previewCloudRestore } = await mountApproved();
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    await reviewed(el);
    expect(q(el, "h1")).toBeNull();
    expect(q(el, "[data-test=code]")).toBeNull();
    expect(checkOf(el)!.shadowRoot!.textContent).toContain("Anything already on it is replaced.");
    inCheck(el, "back")!.click();
    await pageBefore(el);
    expect(goto).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(review(el)));
    expect(el.readConfirmation().masterKey).toBe(KEY);
    const typed = keyField(el).shadowRoot!.querySelector<HTMLInputElement & LitElement>(
      '[name="master-key"]',
    )!;
    expect(typed.value).toBe(KEY);
    await reviewed(el);
    expect(previewCloudRestore.mock.calls[1]).toEqual([el.view!.point!.id, KEY]);
  });

  it.each([
    ["invoicing settings", { fiscalSelection: undefined }],
    ["a master key", { nodeRecoveryKeyName: null }],
  ])(
    "a Cloud backup without %s offers only Choose another backup, back to the Cloud page",
    async (_name, without) => {
      const { el, host } = await mountApproved(
        {},
        { preview: { ...RESTORABLE_PREVIEW, ...without } },
      );
      const away = vi.fn();
      host.addEventListener("setup-goto", away);
      host.addEventListener("choose-another-backup", away);
      await reviewed(el);
      const buttons = [...checkOf(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")];
      expect(buttons.map((button) => button.textContent!.trim())).toEqual([
        "Choose another backup",
      ]);
      buttons[0]!.click();
      await pageBefore(el);
      expect(checkOf(el)).toBeNull();
      expect(q(el, "h1")!.textContent).toBe("Restore from Waitron Cloud");
      expect(away).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["the chosen copy", undefined],
    ["Review backup when the list is locked", "fixed" as const],
  ])("Choose another backup puts the cursor on %s", async (_name, selectionNotice) => {
    const view = approvedView();
    const older = approvedView("75ad2157-93d0-4438-8c56-7429c45e58ba").point;
    const { el } = await mountApproved(
      { view: { ...view, point: older, points: [view.point, older], selectionNotice } },
      { preview: { ...RESTORABLE_PREVIEW, fiscalSelection: undefined } },
    );
    await reviewed(el);
    await userEvent.click(inCheck(el, "another")!);
    await pageBefore(el);
    const chosen = q(el, "[name=backup-copy]:checked");
    expect((chosen as HTMLInputElement).value).toBe(older.id);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(selectionNotice ? review(el) : chosen),
    );
  });

  it.each(["Back", "a copy that changed"])(
    "%s puts the cursor on Review backup, also after Choose another backup",
    async (way) => {
      const view = approvedView();
      const { el, previewCloudRestore, prepareRecovery } = await mountApproved({
        view: { ...view, points: [view.point] },
      });
      previewCloudRestore.mockResolvedValueOnce({
        ...RESTORABLE_PREVIEW,
        fiscalSelection: undefined,
      });
      await reviewed(el);
      inCheck(el, "another")!.click();
      await pageBefore(el);
      if (way === "Back") {
        await reviewed(el);
        inCheck(el, "back")!.click();
      } else {
        prepareRecovery.mockRejectedValueOnce({ code: "restore.copy_changed" });
        await confirmCheckPage(el);
      }
      await pageBefore(el);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(review(el)));
    },
  );

  it.each([
    ["the key that opens the copy", { keyNumber: 2, keyName: "2026-11-02 · QZJV" }],
    ["the copy's current key", { keyName: "2026-11-02 · QZJV" }],
    ["a key it cannot name", {}],
    ["a field", undefined],
  ])(
    "a Cloud key refusal in the countdown, of %s, goes back to the page before with the master key marked",
    async (_name, params) => {
      const { el, sent, prepareRecovery } = await mountApproved();
      prepareRecovery.mockRejectedValueOnce(
        params === undefined
          ? { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" } }
          : { code: "promotion.break_glass_invalid", params },
      );
      await confirmCheckPage(el);
      await pageBefore(el);
      await vi.waitFor(() =>
        expect(keyField(el).error).toBe(
          params !== undefined && "keyName" in params
            ? masterKeyFieldWords().wrongKey("2026-11-02 · QZJV")
            : "This box didn't accept this master key. Check it, then try again.",
        ),
      );
      expect(checkOf(el)).toBeNull();
      expect(await bottomOf(el)).toBe("");
      expect(sent).toEqual([]);
    },
  );

  it("a copy that changed while the minute is chosen goes back to the Cloud page, saying so once", async () => {
    const { el, sent, previewCloudRestore, prepareRecovery } = await mountApproved();
    prepareRecovery.mockRejectedValueOnce({ code: "restore.copy_changed" });
    await confirmCheckPage(el);
    await pageBefore(el);
    const line =
      "This backup changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.";
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(line));
    expect(timesShown(el, line)).toBe(1);
    expect(previewCloudRestore).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
  });

  it.each(["point", "request"])(
    "another approved %s drops the check page, its ticks and the key",
    async (what) => {
      const { el, sent } = await mountApproved();
      await reviewed(el);
      for (const id of ["newer", "alone"])
        checkOf(el)!.shadowRoot!.querySelector<HTMLElement>(`#restore-before-${id}`)!.click();
      expect(ticksOf(el)).toEqual([true, true]);
      el.view =
        what === "point"
          ? approvedView("e8722eb0-3f02-4f35-920b-9b5f6bfb05e9")
          : { ...approvedView(), requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea4" };
      await pageBefore(el);
      expect(el.readConfirmation().masterKey).toBe("");
      await typeMasterKey(el, KEY);
      await el.updateComplete;
      await reviewed(el);
      expect(ticksOf(el)).toEqual([false, false]);
      expect(sent).toEqual([]);
    },
  );
});
describe("Cloud restore screen in Spanish", () => {
  it("walks through the approved snapshot in Spanish", async () => {
    setLocale("es-ES");
    const view = approvedView();
    const { el } = await mountApproved({ view: { ...view, points: [view.point] } });
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde Waitron Cloud");
    expect(q(el, "[data-test=open-cloud]")!.textContent).toBe("Abrir Waitron Cloud");
    expect(q(el, "h1 + p")!.textContent).toBe(
      "Introduce este código en tu cuenta de Waitron Cloud:",
    );
    expect(q(el, "fieldset + *")).toBe(keyField(el));
    expect(q(el, "[data-test=back]")!.textContent).toBe("Volver");
    expect(review(el)!.textContent).toBe("Revisar copia");
    await typeMasterKey(el, "");
    await el.updateComplete;
    review(el)!.click();
    await el.updateComplete;
    await expectMissingKey(el);
    expect(await bottomOf(el)).toBe("");
  });

  it("switches language live, keeping the key already typed", async () => {
    const { el } = await mountApproved();
    setLocale("es-ES");
    await el.updateComplete;
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde Waitron Cloud");
    expect(el.readConfirmation().masterKey).toBe(KEY);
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
  async function confirmation() {
    const { el } = await mountApproved();
    await reviewed(el);
    return { ...el.readConfirmation(), reviewAgain: true };
  }

  it("any other refused send stays on the Cloud page, its key kept and its choice open", async () => {
    const view = approvedView();
    const retryConfirmation = { ...(await confirmation()), reviewAgain: false };
    const { el, previewCloudRestore } = await mountApproved({
      view: { ...view, points: [view.point] },
      retryConfirmation,
      errorMessage: "Refused.",
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(previewCloudRestore).not.toHaveBeenCalled();
    expect(checkOf(el)).toBeNull();
    expect(await bottomOf(el)).toBe("Refused.");
    expect(el.shadowRoot!.querySelector<HTMLFieldSetElement>("fieldset")!.disabled).toBe(false);
    await reviewed(el);
    expect(previewCloudRestore.mock.calls).toEqual([[view.point.id, KEY]]);
    expect(ticksOf(el)).toEqual([false, false]);
  });

  it.each(["request", "snapshot", "venue", "capture", "modules", "unapproved"])(
    "does not reuse a confirmation after the approved %s changes",
    async (change) => {
      const view = approvedView();
      const retryConfirmation = await confirmation();
      const changed = structuredClone(view);
      if (change === "request") changed.requestId = "09ad3854-971e-4f82-8fd5-aa9ff60d5265";
      if (change === "snapshot") changed.point.id = "26d71468-e561-41d0-af8d-31da802fda4e";
      if (change === "venue") changed.point.venueId = "e6c97482-8e17-4cda-b676-e4a897d11a7b";
      if (change === "capture") changed.point.capturedAt = "2026-09-24T11:00:00.000Z";
      if (change === "modules") changed.point.modules.core = 2;
      const { el, previewCloudRestore } = await mountApproved({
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
      expect(el.readConfirmation().masterKey).toBe("");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(previewCloudRestore).not.toHaveBeenCalled();
      await typeMasterKey(el, KEY);
      await el.updateComplete;
      await reviewed(el);
      expect(ticksOf(el)).toEqual([false, false]);
      expect(inCheck(el, "main")).toBeNull();
    },
  );
});
