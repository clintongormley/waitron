import { expect, test } from "vitest";
import {
  dispatchBucketRestoreRequested,
  dispatchConfigurationRequested,
  dispatchLiveBackupRequested,
  dispatchProvisionRequested,
  dispatchResetRequested,
  dispatchRestoreRequested,
  dispatchSetupAdvance,
  dispatchSetupGoto,
  dispatchSetupPatch,
  dispatchTaxpayerChosen,
} from "./events.js";
import { REVIEWED_BUCKET, REVIEWED_CREDENTIALS } from "./widgets/test-helpers.js";

function capture(type: string, fire: (el: EventTarget) => void): CustomEvent {
  const el = document.createElement("div");
  let heard: CustomEvent | undefined;
  el.addEventListener(type, (e) => {
    heard = e as CustomEvent;
  });
  fire(el);
  if (heard === undefined) throw new Error(`no ${type} event was dispatched`);
  return heard;
}

test("dispatchSetupPatch fires a composed, bubbling setup-patch wrapping the patch", () => {
  const e = capture("setup-patch", (el) => dispatchSetupPatch(el, { mode: "demo" }));
  expect(e.detail).toEqual({ patch: { mode: "demo" } });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchSetupGoto fires a composed, bubbling setup-goto carrying the screen", () => {
  const e = capture("setup-goto", (el) => dispatchSetupGoto(el, "venue"));
  expect(e.detail).toEqual({ screen: "venue" });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchSetupAdvance fires a composed, bubbling setup-advance with no detail", () => {
  const e = capture("setup-advance", (el) => dispatchSetupAdvance(el));
  expect(e.detail).toBeNull();
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchProvisionRequested fires a composed, bubbling provision-requested with no detail", () => {
  const e = capture("provision-requested", (el) => dispatchProvisionRequested(el));
  expect(e.detail).toBeNull();
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchResetRequested fires a composed, bubbling reset-requested carrying nothing", () => {
  const e = capture("reset-requested", (el) => dispatchResetRequested(el));
  expect(e.detail).toBeNull();
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchConfigurationRequested fires a composed, bubbling configuration-requested wrapping the request", () => {
  const request = {
    artifact: new File(["encrypted"], "prepared.waitron-config"),
    passphrase: "pw",
  };
  const e = capture("configuration-requested", (el) => dispatchConfigurationRequested(el, request));
  expect(e.detail).toEqual({ request });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchTaxpayerChosen fires a composed, bubbling taxpayer-chosen carrying the choice", () => {
  const e = capture("taxpayer-chosen", (el) => dispatchTaxpayerChosen(el, true));
  expect(e.detail).toEqual({ newTaxpayer: true });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchRestoreRequested fires a composed, bubbling restore-requested wrapping the request", () => {
  const request = {
    file: { drive: "sdb1", path: "venue.waitron-backup" },
    masterKey: "recovery key",
    selectedSourceId: "reviewed-copy",
    oldBoxGone: true,
    ...REVIEWED_CREDENTIALS,
  };
  const e = capture("restore-requested", (el) => dispatchRestoreRequested(el, request));
  expect(e.detail).toEqual({ request });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchBucketRestoreRequested fires a composed, bubbling bucket-restore-requested wrapping the request", () => {
  const request = {
    ...REVIEWED_BUCKET,
    oldBoxGone: false,
    venueConfirmed: null,
    ...REVIEWED_CREDENTIALS,
  };
  const e = capture("bucket-restore-requested", (el) =>
    dispatchBucketRestoreRequested(el, request),
  );
  expect(e.detail).toEqual({ request });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});

test("dispatchLiveBackupRequested fires a composed, bubbling live-backup-requested carrying the file and its location", () => {
  const detail = { ...REVIEWED_BUCKET, file: { drive: "sdb1", path: "venue.waitron-backup" } };
  const e = capture("live-backup-requested", (el) => dispatchLiveBackupRequested(el, detail));
  expect(e.detail).toEqual(detail);
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
});
