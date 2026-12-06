import { LitElement, html } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TickingClock } from "./ticking-clock.js";

class StubHost {
  updates = 0;
  controllers: { hostConnected?(): void; hostDisconnected?(): void }[] = [];
  addController(c: { hostConnected?(): void; hostDisconnected?(): void }) {
    this.controllers.push(c);
  }
  requestUpdate() {
    this.updates++;
  }
}

/** A real Lit host, because what the constructor has to get right is handing itself to the host:
 * nothing here calls hostConnected, so only a registered controller ever starts ticking. */
class TickingWidget extends LitElement {
  readonly clock = new TickingClock(this, 1000);

  override render() {
    return html`<span>${this.clock.now}</span>`;
  }
}
customElements.define("ticking-clock-widget", TickingWidget);

describe("TickingClock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("advances now and requests an update each interval while connected", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000);
    clock.hostConnected();
    const first = clock.now;
    vi.advanceTimersByTime(3000);
    expect(clock.now).toBeGreaterThanOrEqual(first);
    expect(host.updates).toBe(3);
  });

  it("stops ticking after disconnect", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000);
    clock.hostConnected();
    clock.hostDisconnected();
    vi.advanceTimersByTime(5000);
    expect(host.updates).toBe(0);
  });

  it("does not leak a second interval when hostConnected runs twice without a disconnect in between", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000);
    clock.hostConnected();
    clock.hostConnected(); // reconnect / DOM adoption without an intervening hostDisconnected
    vi.advanceTimersByTime(3000);
    // One interval firing three times, not two intervals firing three times each (6).
    expect(host.updates).toBe(3);
  });

  it("waits for an explicit start after connecting in manual mode", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000, undefined, { startOnConnect: false });
    clock.hostConnected();
    vi.advanceTimersByTime(2000);
    expect(host.updates).toBe(0);
  });

  it("starts only while connected and keeps the first deadline across repeated starts", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000, undefined, { startOnConnect: false });
    expect(clock.start).toBeTypeOf("function");
    clock.start();
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(0);

    clock.hostConnected();
    clock.start();
    vi.advanceTimersByTime(500);
    clock.start();
    vi.advanceTimersByTime(499);
    expect(host.updates).toBe(0);
    vi.advanceTimersByTime(1);
    expect(host.updates).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(2);
  });

  it("respects the redraw condition and stops a manual clock on request and on disconnect", () => {
    const host = new StubHost();
    let redraw = false;
    const clock = new TickingClock(host as never, 1000, () => redraw, { startOnConnect: false });
    expect(clock.stop).toBeTypeOf("function");
    clock.hostConnected();
    clock.start();
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(0);
    redraw = true;
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(1);

    clock.stop();
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(1);
    clock.start();
    clock.hostDisconnected();
    clock.start();
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(1);
    clock.hostConnected();
    vi.advanceTimersByTime(1000);
    expect(host.updates).toBe(1);
  });

  it("runs a callback instead of redrawing, only at scheduled ticks while connected", () => {
    const host = new StubHost();
    const onTick = vi.fn();
    let redraw = false;
    const clock = new TickingClock(host as never, 1000, () => redraw, { onTick });

    clock.hostConnected();
    const startedAt = clock.now;
    vi.advanceTimersByTime(999);
    expect(onTick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(clock.now).toBe(startedAt + 1000);

    clock.hostDisconnected();
    vi.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(1);

    redraw = true;
    clock.hostConnected();
    vi.advanceTimersByTime(999);
    expect(onTick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(onTick).toHaveBeenCalledTimes(2);
    expect(host.updates).toBe(0);
  });

  it("runs a scheduled callback once at the supplied delay", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000, undefined, { startOnConnect: false });
    const run = vi.fn();
    clock.hostConnected();
    clock.schedule(run, 250);
    vi.advanceTimersByTime(249);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("replaces a pending callback and lets it schedule the next one", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000, undefined, { startOnConnect: false });
    const replaced = vi.fn();
    const next = vi.fn();
    clock.hostConnected();
    clock.schedule(replaced, 100);
    clock.schedule(() => clock.schedule(next), 200);
    vi.advanceTimersByTime(1199);
    expect(replaced).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("cancels a scheduled callback on stop or disconnect and ignores requests while disconnected", () => {
    const host = new StubHost();
    const clock = new TickingClock(host as never, 1000, undefined, { startOnConnect: false });
    const run = vi.fn();
    clock.hostConnected();
    clock.schedule(run);
    clock.stop();
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();

    clock.schedule(run);
    clock.hostDisconnected();
    clock.schedule(run);
    clock.hostConnected();
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
  });

  it("advances a real host's rendering from the moment that host connects", async () => {
    const widget = new TickingWidget();
    const startedAt = Date.now();
    document.body.append(widget);
    try {
      await widget.updateComplete;
      expect(widget.shadowRoot!.textContent).toBe(String(startedAt));

      vi.advanceTimersByTime(1000);
      await widget.updateComplete;

      expect(widget.shadowRoot!.textContent).toBe(String(startedAt + 1000));
    } finally {
      widget.remove();
    }
  });
});
