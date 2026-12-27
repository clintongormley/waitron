import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  coffee,
  emit,
  flush,
  lock,
  mountApp,
  resetDraftServer,
  stubApi,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { TillApi, type FetchLike, type MadeHereItem } from "./api/client.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

beforeEach(resetDraftServer);
afterEach(cleanupWidgets);

const unloadStopped = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true, bubbles: true }));

/** A practice till page whose setup read and card payment go through the real client, each payment
 * taking the next of `answers`. `sent` leaves out the other reads. */
async function practiceTill(...answers: (() => Response)[]) {
  const sent: { path: string; mode: string | null }[] = [];
  const setup = { ...till, onboardingIntent: "prepare" as "prepare" | "live" };
  const box: FetchLike = async (input, init) => {
    const mode = new Headers(init?.headers).get("x-waitron-venue-mode");
    const read = init?.method === "GET";
    if (read && input !== "/api/till") return new Response(null, { status: 404 });
    sent.push({ path: String(input), mode });
    return read ? Response.json(setup) : answers.shift()!();
  };
  const stubs: Partial<TillApi> = stubApi();
  delete stubs.getTill;
  delete stubs.pay;
  const { el } = await mountWidget<TillApp>("till-app", {
    api: Object.assign(new TillApi("", box), stubs),
    smallScreen: false,
  });
  const stopped: boolean[] = [];
  el.reload = () => void stopped.push(unloadStopped());
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  const counter = await toCounter(el);
  counter.store.addProduct(coffee, "2");
  await el.updateComplete;
  const pay = async () => {
    emit(counter, "collect-card", {});
    await flush(el);
  };
  return { el, sent, setup, stopped, pay };
}

const changed = () =>
  Response.json({ error: { code: "session.venue_changed", params: {} } }, { status: 409 });

it("reloads once, unasked, when the box refuses the payment of an order typed in practice", async () => {
  const { sent, stopped, pay } = await practiceTill(changed);
  expect(unloadStopped()).toBe(true);
  await pay();
  await vi.waitFor(() => expect(stopped).toEqual([false]));
  expect(sent.map(({ path, mode }) => [path, mode])).toEqual([
    ["/api/till", null],
    [expect.stringMatching(/pay/), "prepare"],
  ]);
});

it("reloads once when an unanswered practice payment is sent again, and sends it no more", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  onTestFinished(() => void vi.useRealTimers());
  const lost = () => {
    throw new TypeError("Failed to fetch");
  };
  const { sent, stopped, pay } = await practiceTill(lost, changed);
  await pay();
  expect(stopped).toEqual([]);
  await pay();
  await vi.waitFor(() => expect(stopped).toEqual([false]));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(stopped).toEqual([false]);
  expect(sent).toHaveLength(3);
});

it("goes on naming practice after a later setup read says live", async () => {
  const { el, sent, setup, pay } = await practiceTill(changed);
  setup.onboardingIntent = "live";
  await el.api.getTill();
  await pay();
  expect(sent.map(({ mode }) => mode)).toEqual([null, "prepare", "prepare"]);
});

it("keeps practice's make-now list for a restart in practice, and never shows it on live", async () => {
  onTestFinished(() => localStorage.clear());
  const restarted = async (onboardingIntent: "prepare" | "live") => {
    const onMadeHere = vi.fn<TillApi["onMadeHere"]>();
    const getTill = vi.fn().mockResolvedValue({ ...till, onboardingIntent });
    const { el } = await mountApp({ getTill, onMadeHere });
    await flush(el);
    const [make, source] = onMadeHere.mock.calls[0]!;
    const shown = () => el.shadowRoot!.querySelector("till-make-now")?.shadowRoot!.textContent;
    return { el, shown, make: (item: MadeHereItem) => make([item], source()!) };
  };
  const practice = await restarted("prepare");
  practice.make({
    ...{ lineId: "l1", name: "Lager", quantity: "2.000", unitName: null, soldInEach: true },
    ...{ optionSnapshots: [], extras: [], note: null },
  });
  practice.el.remove();
  const live = await restarted("live");
  expect(live.shown() ?? "").not.toContain("Lager");
  live.el.remove();
  expect((await restarted("prepare")).shown()).toContain("Lager");
});
