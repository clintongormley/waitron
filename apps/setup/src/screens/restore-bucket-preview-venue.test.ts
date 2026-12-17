import { afterEach, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import { SetupApi, type RecoveryBackupPreview } from "../api/client.js";
import type { BucketRestoreRequestDetail } from "../events.js";
import {
  checkPreview,
  cleanupWidgets,
  confirmCheckPage,
  enterBucket,
  fakeFileRestoreApi,
  mountWidget,
} from "../widgets/test-helpers.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import { SetupRestoreBucketScreen } from "./restore-bucket-screen.js";

const preview: RecoveryBackupPreview = checkPreview({
  sourceId: "selected-generation",
  taxpayer: { legalName: "Olivo SL", taxId: "89890001K" },
  venueName: "Centro",
});
afterEach(cleanupWidgets);
const copy = (el: SetupRestoreBucketScreen) =>
  el.shadowRoot!.querySelector<LitElement>("setup-recovery-copy")!;
const check = (el: SetupRestoreBucketScreen) =>
  copy(el).shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check");
const ticks = (el: SetupRestoreBucketScreen) => [
  ...check(el)!.shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=checkbox]"),
];
function change(el: SetupRestoreBucketScreen, field: string, value: string) {
  el.shadowRoot!.querySelector(`[data-test=${field}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
}
async function review(el: SetupRestoreBucketScreen) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
  await vi.waitFor(() => expect(check(el)).not.toBeNull());
  await check(el)!.updateComplete;
}
async function mount() {
  const box = fakeFileRestoreApi({ preview });
  const { el, host } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
    api: box.api,
  });
  enterBucket(el);
  await el.updateComplete;
  const requests: BucketRestoreRequestDetail[] = [];
  host.addEventListener("bucket-restore-requested", (event) => {
    requests.push((event as CustomEvent<{ request: BucketRestoreRequestDetail }>).detail.request);
  });
  return { el, requests, ...box };
}

it("names the reviewed business on the check page, asks for no tick about it and sends its tax id", async () => {
  const { el, requests } = await mount();
  await review(el);
  expect(check(el)!.shadowRoot!.textContent).toContain("Olivo SL");
  expect(check(el)!.shadowRoot!.textContent).toContain("89890001K");
  expect(ticks(el).map((tick) => tick.id)).toEqual([
    "restore-before-newer",
    "restore-before-off",
    "restore-before-alone",
  ]);
  check(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  await check(el)!.updateComplete;
  expect(requests).toEqual([]);
  check(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull());
  await confirmCheckPage(el);
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0]!.venueConfirmed).toBe("89890001K");
  expect(requests[0]!.selectedSourceId).toBe("selected-generation");
});

it.each(["prefix", "api", "review"])(
  "asks for every tick again after changing %s",
  async (field) => {
    const { el } = await mount();
    await review(el);
    for (const tick of ticks(el)) tick.click();
    await check(el)!.updateComplete;
    expect(ticks(el).map((tick) => tick.checked)).toEqual([true, true, true]);
    if (field === "api") el.api = fakeFileRestoreApi({ preview }).api;
    else check(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull(),
    );
    expect(check(el)).toBeNull();
    if (field === "prefix") change(el, field, "restaurant/different");
    await el.updateComplete;
    await review(el);
    expect(ticks(el).map((tick) => tick.checked)).toEqual([false, false, false]);
  },
);

it("opens no check page from a late response for the previous folder", async () => {
  let finish!: (response: Response) => void;
  let read!: Promise<string>;
  const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
    api: new SetupApi(
      "",
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    ),
  });
  enterBucket(el);
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
  await vi.waitFor(() => expect(finish).toBeDefined());
  change(el, "prefix", "restaurant/replacement");
  await el.updateComplete;
  await copy(el).updateComplete;
  const response = Response.json(preview);
  const original = response.text.bind(response);
  vi.spyOn(response, "text").mockImplementation(() => (read = original()));
  finish(response);
  await vi.waitFor(() => expect(read).toBeDefined());
  await read;
  await copy(el).updateComplete;
  await el.updateComplete;
  expect(check(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull();
});
