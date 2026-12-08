import { html, render, nothing } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveMediaImage, invalidateMediaImages, watchMediaImage } from "./live-media-image.js";
import { setMediaServer } from "./media-server.js";
import "./components/wt-data-table.js";
import type { WtDataTable } from "./components/wt-data-table.js";

let a: string;
let b: string;
let referenceSequence = 0;
let host: HTMLDivElement;
let network: ReturnType<typeof vi.fn<typeof fetch>>;
let visible = true;
const SPARE = "https://spare.deli.test";
function entry(version: string) {
  return {
    id: version,
    revision: 1,
    source: `/media/${version}.webp`,
    square: `/media/${version}-square.webp`,
    till: `/media/${version}-till.webp`,
    display: `/media/${version}-display.webp`,
  };
}
function reply(images: Record<string, ReturnType<typeof entry>>) {
  return new Response(JSON.stringify({ images }), {
    headers: { "Content-Type": "application/json" },
  });
}
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
beforeEach(() => {
  a = `${(10_000 + ++referenceSequence).toString(16).padStart(64, "0")}.webp`;
  b = `${(10_000 + ++referenceSequence).toString(16).padStart(64, "0")}.png`;
  visible = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    visible ? "visible" : "hidden",
  );
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  host = document.createElement("div");
  document.body.append(host);
  network = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => reply({ [a]: entry("A"), [b]: entry("B") }));
  vi.stubGlobal("fetch", network);
});
it("shows the last successful picture on remount while a refresh is pending or fails", async () => {
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  render(nothing, host);
  let fail!: (reason: unknown) => void;
  network.mockImplementationOnce(() => new Promise((_yes, no) => (fail = no)));
  render(html`<img src=${liveMediaImage(a, "till")} />`, host);
  expect(src()).toBe("/media/A-till.webp");
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  fail(new Error("offline"));
  await frame();
  expect(src()).toBe("/media/A-till.webp");
  network.mockResolvedValueOnce(reply({}));
  invalidateMediaImages();
  await vi.waitFor(() => expect(src()).toBeNull());
  render(nothing, host);
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  expect(src()).toBeNull();
});
it("bounds remembered inactive presentations while retaining all mounted pictures", async () => {
  const references = Array.from(
    { length: 257 },
    (_, i) => `${i.toString(16).padStart(64, "0")}.webp`,
  );
  network.mockImplementation(async (url) => {
    const refs = new URL(String(url), location.origin).searchParams.get("references")!.split(",");
    return reply(Object.fromEntries(refs.map((ref) => [ref, entry("kept")])));
  });
  render(
    html`${references.map((ref) => html`<img src=${liveMediaImage(ref, "square")} />`)}`,
    host,
  );
  await vi.waitFor(() =>
    expect(
      [...host.querySelectorAll("img")].every(
        (image) => image.getAttribute("src") === "/media/kept-square.webp",
      ),
    ).toBe(true),
  );
  render(nothing, host);
  render(
    html`${references.map((ref) => html`<img src=${liveMediaImage(ref, "square")} />`)}`,
    host,
  );
  const pictures = [...host.querySelectorAll("img")].map((image) => image.getAttribute("src"));
  expect(pictures.filter((value) => value === null)).toHaveLength(1);
  expect(pictures.filter((value) => value === "/media/kept-square.webp")).toHaveLength(256);
});
afterEach(() => {
  render(nothing, host);
  setMediaServer("");
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const src = (index = 0) => host.querySelectorAll("img")[index]!.getAttribute("src");
it("batches duplicate mounted consumers and resolves each shape without an empty src", async () => {
  render(
    html`<img src=${liveMediaImage(a, "square")} /><img src=${liveMediaImage(a, "till")} /><img
        src=${liveMediaImage(b, "source")}
      />`,
    host,
  );
  expect(src()).toBeNull();
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  expect(src(1)).toBe("/media/A-till.webp");
  expect(src(2)).toBe("/media/B.webp");
  expect(network).toHaveBeenCalledTimes(1);
  const [url, options] = network.mock.calls[0]!;
  expect(String(url)).toBe(`/media/presentations?references=${a}%2C${b}`);
  expect(options).toMatchObject({ credentials: "same-origin", cache: "no-store" });
});
it("chunks 201 distinct references into at most 100 per passive public request", async () => {
  const references = Array.from(
    { length: 201 },
    (_, i) => `${i.toString(16).padStart(64, "0")}.webp`,
  );
  render(
    html`${references.map((ref) => html`<img src=${liveMediaImage(ref, "square")} />`)}`,
    host,
  );
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(3));
  const chunks = network.mock.calls.map(([url]) =>
    new URL(String(url), location.origin).searchParams.get("references")!.split(","),
  );
  expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 1]);
  expect(chunks.flat()).toEqual(references);
});
it("polls at 15 seconds, stops when hidden and refreshes immediately on return and online", async () => {
  const started = Date.now();
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  await vi.advanceTimersByTimeAsync(14_999 - (Date.now() - started));
  expect(network).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  visible = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(network).toHaveBeenCalledTimes(2);
  visible = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(3));
  window.dispatchEvent(new Event("online"));
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(4));
});
it("keeps the last successful URL after a failed refresh and clears an explicitly missing image", async () => {
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  network.mockRejectedValueOnce(new Error("offline"));
  invalidateMediaImages();
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  await frame();
  expect(src()).toBe("/media/A-square.webp");
  network.mockResolvedValueOnce(reply({}));
  invalidateMediaImages();
  await vi.waitFor(() => expect(src()).toBeNull());
});
it("ignores an older refresh after a newer successful response", async () => {
  let answer!: (value: Response) => void;
  network.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
  );
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  network.mockResolvedValueOnce(reply({ [a]: entry("new") }));
  invalidateMediaImages();
  await vi.waitFor(() => expect(src()).toBe("/media/new-square.webp"));
  answer(reply({ [a]: entry("old") }));
  await frame();
  expect(src()).toBe("/media/new-square.webp");
});
it("unsubscribes replaced references and drops late answers after all consumers disconnect", async () => {
  let answer!: (value: Response) => void;
  network.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
  );
  const template = (ref: string) => html`<img src=${liveMediaImage(ref, "display")} />`;
  render(template(a), host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  render(template(b), host);
  await vi.waitFor(() => expect(src()).toBe("/media/B-display.webp"));
  answer(reply({ [a]: entry("late") }));
  await frame();
  expect(src()).toBe("/media/B-display.webp");
  render(nothing, host);
  const calls = network.mock.calls.length;
  await vi.advanceTimersByTimeAsync(60_000);
  window.dispatchEvent(new Event("online"));
  invalidateMediaImages();
  await frame();
  expect(network).toHaveBeenCalledTimes(calls);
});
it("refreshes when a Lit tree reconnects", async () => {
  const root = render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  root.setConnected(false);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(network).toHaveBeenCalledTimes(1);
  network.mockResolvedValueOnce(reply({ [a]: entry("returned") }));
  root.setConnected(true);
  await vi.waitFor(() => expect(src()).toBe("/media/returned-square.webp"));
});
it("updates image cells inside the real data table shadow root", async () => {
  render(html`<wt-data-table></wt-data-table>`, host);
  const table = host.querySelector<WtDataTable<{ id: string }>>("wt-data-table")!;
  table.columns = [
    {
      key: "photo",
      label: "Photo",
      cell: () => html`<img part="photo" alt="Bread" src=${liveMediaImage(a, "square")} />`,
    },
  ];
  table.rows = [{ id: "bread" }];
  table.rowKey = (row) => row.id;
  await table.updateComplete;
  await vi.waitFor(() =>
    expect(table.shadowRoot!.querySelector("img")?.getAttribute("src")).toBe(
      "/media/A-square.webp",
    ),
  );
  network.mockResolvedValueOnce(reply({ [a]: entry("saved") }));
  invalidateMediaImages();
  await vi.waitFor(() =>
    expect(table.shadowRoot!.querySelector("img")?.getAttribute("src")).toBe(
      "/media/saved-square.webp",
    ),
  );
});
it("does not request invalid or empty references or start work for a hidden page", async () => {
  visible = false;
  render(
    html`<img src=${liveMediaImage(a, "square")} /><img src=${liveMediaImage("", "square")} /><img
        src=${liveMediaImage("../bad", "square")}
      />`,
    host,
  );
  await frame();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(network).not.toHaveBeenCalled();
  expect(src()).toBeNull();
  visible = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  expect(network).toHaveBeenCalledTimes(1);
  expect(src(1)).toBeNull();
  expect(src(2)).toBeNull();
});
it("keeps the prior presentation across HTTP, JSON and entry-shape refusals", async () => {
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  const malformed = [
    null,
    [],
    {},
    { images: null },
    { images: [] },
    { images: { [a]: { ...entry("bad"), revision: -1 } } },
    { images: { [a]: { ...entry("bad"), square: "https://elsewhere.invalid/photo" } } },
    { images: { [a]: { ...entry("bad"), till: "/media/\\invalid" } } },
    { images: { [a]: null } },
    { images: { [a]: [] } },
  ];
  for (const body of malformed) {
    network.mockResolvedValueOnce(new Response(JSON.stringify(body)));
    const before = network.mock.calls.length;
    invalidateMediaImages();
    await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(before + 1));
    await frame();
    expect(src()).toBe("/media/A-square.webp");
  }
  for (const response of [
    new Response("unavailable", { status: 503 }),
    new Response("broken JSON"),
  ]) {
    network.mockResolvedValueOnce(response);
    const before = network.mock.calls.length;
    invalidateMediaImages();
    await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(before + 1));
    await frame();
    expect(src()).toBe("/media/A-square.webp");
  }
});
it("never publishes an in-flight answer while hidden, then retries on visibility return", async () => {
  let answer!: (value: Response) => void;
  network.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
  );
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  visible = false;
  document.dispatchEvent(new Event("visibilitychange"));
  answer(reply({ [a]: entry("hidden") }));
  await frame();
  expect(src()).toBeNull();
  visible = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
});
it("finishes an in-flight lookup when another thumbnail arrives, then resolves the new row", async () => {
  let firstAnswer!: (value: Response) => void;
  let nextAnswer: ((value: Response) => void) | undefined;
  network.mockImplementationOnce(() => new Promise<Response>((yes) => (firstAnswer = yes)));
  network.mockImplementationOnce(() => new Promise<Response>((yes) => (nextAnswer = yes)));
  const template = (refs: string[]) =>
    html`${refs.map((ref) => html`<img src=${liveMediaImage(ref, "square")} />`)}`;
  render(template([a]), host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  try {
    render(template([a, b]), host);
    await frame();
    firstAnswer(reply({ [a]: entry("A") }));
    await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
    expect(src(1)).toBeNull();
    await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
    nextAnswer!(reply({ [a]: entry("A"), [b]: entry("B") }));
    await vi.waitFor(() => expect(src(1)).toBe("/media/B-square.webp"));
  } finally {
    firstAnswer(reply({ [a]: entry("A") }));
    nextAnswer?.(reply({ [a]: entry("A"), [b]: entry("B") }));
  }
});
it("a watcher hears each refreshed address", async () => {
  network.mockResolvedValueOnce(reply({ [a]: entry("1") }));
  const heard: (string | undefined)[] = [];
  const stop = watchMediaImage(a, "display", (address) => heard.push(address));
  try {
    await vi.waitFor(() => expect(heard).toEqual(["/media/1-display.webp"]));
    network.mockResolvedValueOnce(reply({ [a]: entry("2") }));
    invalidateMediaImages();
    await vi.waitFor(() =>
      expect(heard).toEqual(["/media/1-display.webp", "/media/2-display.webp"]),
    );
    expect(String(network.mock.calls[0]![0])).toBe(`/media/presentations?references=${a}`);
  } finally {
    stop();
  }
});
it("a watcher shares the directive's batched refresh and hears its own shape", async () => {
  const heard: (string | undefined)[] = [];
  render(html`<img src=${liveMediaImage(b, "square")} />`, host);
  const stop = watchMediaImage(a, "till", (address) => heard.push(address));
  try {
    await vi.waitFor(() => expect(heard).toEqual(["/media/A-till.webp"]));
    expect(network).toHaveBeenCalledTimes(1);
    expect(String(network.mock.calls[0]![0])).toBe(`/media/presentations?references=${b}%2C${a}`);
  } finally {
    stop();
  }
});
it("an explicitly missing image is heard as undefined", async () => {
  network.mockResolvedValueOnce(reply({ [b]: entry("B") }));
  const listener = vi.fn();
  const stop = watchMediaImage(a, "display", listener);
  try {
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(listener).toHaveBeenCalledWith(undefined);
  } finally {
    stop();
  }
});
it("unsubscribing a watcher stops the calls and the poll", async () => {
  const listener = vi.fn();
  const stop = watchMediaImage(a, "display", listener);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  stop();
  network.mockResolvedValueOnce(reply({ [a]: entry("after") }));
  invalidateMediaImages();
  await vi.waitFor(() => expect(src()).toBe("/media/after-square.webp"));
  expect(listener).toHaveBeenCalledTimes(1);
  const polled = network.mock.calls.length;
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(polled + 1));
  expect(listener).toHaveBeenCalledTimes(1);
  render(nothing, host);
  const calls = network.mock.calls.length;
  await vi.advanceTimersByTimeAsync(60_000);
  window.dispatchEvent(new Event("online"));
  invalidateMediaImages();
  await frame();
  expect(network).toHaveBeenCalledTimes(calls);
});
it("the last watcher leaving stops the poll", async () => {
  const listener = vi.fn();
  const stop = watchMediaImage(a, "display", listener);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  stop();
  await vi.advanceTimersByTimeAsync(60_000);
  window.dispatchEvent(new Event("online"));
  invalidateMediaImages();
  await frame();
  expect(network).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledTimes(1);
});
it("a name that is not a library name subscribes nothing", async () => {
  const listener = vi.fn();
  const stop = watchMediaImage("../x.png", "display", listener);
  await frame();
  await vi.advanceTimersByTimeAsync(60_000);
  invalidateMediaImages();
  await frame();
  expect(network).not.toHaveBeenCalled();
  expect(listener).not.toHaveBeenCalled();
  stop();
});
it("a watcher's stop called twice leaves another consumer of the same image subscribed", async () => {
  const stop = watchMediaImage(a, "display", () => {});
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  stop();
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  stop();
  network.mockResolvedValueOnce(reply({ [a]: entry("still") }));
  invalidateMediaImages();
  await vi.waitFor(() => expect(src()).toBe("/media/still-square.webp"));
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(4));
});
it("asks a set media server and hands out its addresses", async () => {
  setMediaServer(SPARE);
  const heard: (string | undefined)[] = [];
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  const stop = watchMediaImage(a, "display", (address) => heard.push(address));
  try {
    await vi.waitFor(() => expect(src()).toBe(`${SPARE}/media/A-square.webp`));
    await vi.waitFor(() => expect(heard).toEqual([`${SPARE}/media/A-display.webp`]));
    expect(String(network.mock.calls[0]![0])).toBe(`${SPARE}/media/presentations?references=${a}`);
  } finally {
    stop();
  }
});
it("a media server change re-asks the new server and redraws from it", async () => {
  let answer!: (value: Response) => void;
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  network.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
  );
  invalidateMediaImages();
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  network.mockResolvedValueOnce(reply({ [a]: entry("spare") }));
  setMediaServer(SPARE);
  await vi.waitFor(() => expect(src()).toBe(`${SPARE}/media/spare-square.webp`));
  expect(String(network.mock.calls[2]![0])).toBe(`${SPARE}/media/presentations?references=${a}`);
  answer(reply({ [a]: entry("old") }));
  await frame();
  expect(src()).toBe(`${SPARE}/media/spare-square.webp`);
});
it("skips a malformed entry or answer and still updates the good entries asked with it", async () => {
  const refs = Array.from(
    { length: 5 },
    () => `${(10_000 + ++referenceSequence).toString(16).padStart(64, "0")}.webp`,
  );
  network.mockResolvedValueOnce(reply(Object.fromEntries(refs.map((ref) => [ref, entry("old")]))));
  render(html`${refs.map((ref) => html`<img src=${liveMediaImage(ref, "till")} />`)}`, host);
  await vi.waitFor(() => expect(src(4)).toBe("/media/old-till.webp"));
  network.mockResolvedValueOnce(new Response(JSON.stringify({ images: 5 })));
  invalidateMediaImages();
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  await frame();
  expect(src(4)).toBe("/media/old-till.webp");
  const images = {
    [refs[0]!]: null,
    [refs[1]!]: { ...entry("bad"), id: 7 },
    [refs[2]!]: { ...entry("bad"), revision: 1.5 },
    [refs[3]!]: { ...entry("bad"), till: undefined },
    [refs[4]!]: { ...entry("new"), revision: 0 },
  };
  network.mockResolvedValueOnce(new Response(JSON.stringify({ images })));
  invalidateMediaImages();
  await vi.waitFor(() => expect(src(4)).toBe("/media/new-till.webp"));
  expect([0, 1, 2, 3].map((index) => src(index))).toEqual(Array(4).fill("/media/old-till.webp"));
});
it("still updates a picture when another asked in the same request has left the screen", async () => {
  let answer!: (value: Response) => void;
  network.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
  const stop = watchMediaImage(a, "square", () => {});
  render(html`<img src=${liveMediaImage(b, "square")} />`, host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  stop();
  answer(reply({ [a]: entry("A"), [b]: entry("B") }));
  await vi.waitFor(() => expect(src()).toBe("/media/B-square.webp"));
});
it("aborts the lookup when the page hides and restarts the 15-second poll from its return", async () => {
  network.mockImplementationOnce(() => new Promise<Response>(() => {}));
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  visible = false;
  document.dispatchEvent(new Event("visibilitychange"));
  expect(network.mock.calls[0]![1]!.signal!.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(10_000);
  visible = true;
  document.dispatchEvent(new Event("visibilitychange"));
  const returned = Date.now();
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  await vi.advanceTimersByTimeAsync(14_999 - (Date.now() - returned));
  expect(network).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(3));
});
it("drops an answer to a lookup begun before the page was last hidden", async () => {
  let stale!: (value: Response) => void;
  let fresh!: (value: Response) => void;
  network.mockImplementationOnce(() => new Promise<Response>((resolve) => (stale = resolve)));
  network.mockImplementationOnce(() => new Promise<Response>((resolve) => (fresh = resolve)));
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  visible = false;
  document.dispatchEvent(new Event("visibilitychange"));
  visible = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  const late = reply({ [a]: entry("stale") });
  const read = vi.spyOn(late, "json");
  stale(late);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  await read.mock.results[0]!.value;
  await frame();
  expect(src()).toBeNull();
  fresh(reply({ [a]: entry("fresh") }));
  await vi.waitFor(() => expect(src()).toBe("/media/fresh-square.webp"));
});
it("a picture switched to no image, or to a name that is not a library name, asks nothing", async () => {
  const template = (ref: string | null) => html`<img src=${liveMediaImage(ref, "square")} />`;
  render(template(a), host);
  await vi.waitFor(() => expect(src()).toBe("/media/A-square.webp"));
  for (const ref of [null, "../bad"]) {
    render(template(ref), host);
    invalidateMediaImages();
    await frame();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(src()).toBeNull();
  }
  expect(network).toHaveBeenCalledTimes(1);
});
it("a picture mounted during a lookup waits for it, and one mounted after asks at once", async () => {
  let first!: (value: Response) => void;
  let second!: (value: Response) => void;
  network.mockImplementationOnce(() => new Promise<Response>((resolve) => (first = resolve)));
  network.mockImplementationOnce(() => new Promise<Response>((resolve) => (second = resolve)));
  const template = (refs: string[]) =>
    html`${refs.map((ref) => html`<img src=${liveMediaImage(ref, "square")} />`)}`;
  render(template([a]), host);
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  invalidateMediaImages();
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  first(reply({ [a]: entry("A") }));
  await frame();
  render(template([a, b]), host);
  await frame();
  expect(network).toHaveBeenCalledTimes(2);
  second(reply({ [a]: entry("A") }));
  await vi.waitFor(() => expect(src(1)).toBe("/media/B-square.webp"));
  expect(network).toHaveBeenCalledTimes(3);
  const later = `${(10_000 + ++referenceSequence).toString(16).padStart(64, "0")}.webp`;
  network.mockResolvedValueOnce(reply({ [later]: entry("later") }));
  render(template([a, b, later]), host);
  await vi.waitFor(() => expect(src(2)).toBe("/media/later-square.webp"));
});
it("asks for exactly 100 pictures in one request", async () => {
  const references = Array.from(
    { length: 100 },
    (_, i) => `${(30_000 + i).toString(16).padStart(64, "0")}.webp`,
  );
  render(
    html`${references.map((ref) => html`<img src=${liveMediaImage(ref, "square")} />`)}`,
    host,
  );
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  await frame();
  expect(network).toHaveBeenCalledTimes(1);
});
it("a page hidden before its first lookup starts asks nothing", async () => {
  render(html`<img src=${liveMediaImage(a, "square")} />`, host);
  visible = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await frame();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(network).not.toHaveBeenCalled();
});
