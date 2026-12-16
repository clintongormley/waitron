import { interactiveHost, clock } from "../test/hour-recovery-host.js";
import { describe, expect, it } from "vitest";

type Answer = { status?: string; targetMs?: number; remainingMs?: number; identity?: string };

// The setup page makes a new restore event at every Restore press because of what these pin.
describe("Restore pressed again on the box's real minute selection", () => {
  it("Restore pressed again after the countdown's target: the same event starts at once, a new event waits again", async () => {
    const f = await interactiveHost();
    await f.compare();
    const first = (await f.select()) as Answer;
    expect(first.status).toBe("waiting");
    const target = first.targetMs!;

    clock.set(target + 30_000);
    await f.compare();
    const same = (await f.select()) as Answer;
    expect(same.status).toBe("selected");

    const again = { binding: { ...f.request.binding, eventId: "pressed-again" } };
    await f.compare(again);
    const fresh = (await f.select(again)) as Answer;
    expect(fresh.status).toBe("waiting");
    expect(fresh.remainingMs).toBeGreaterThanOrEqual(90_000);
    expect(fresh.remainingMs).toBeLessThanOrEqual(150_000);

    const chosen = (await f.selectPastWaits(again)) as Answer;
    expect(chosen.status).toBe("selected");
    expect(chosen.identity).not.toBe(same.identity);
  });

  it("Restore pressed again before the target: the same event resumes the remainder, a new event waits in full", async () => {
    const f = await interactiveHost();
    await f.compare();
    const first = (await f.select()) as Answer;
    expect(first.status).toBe("waiting");

    clock.set(first.targetMs! - 40_000);
    await f.compare();
    expect(await f.select()).toMatchObject({ status: "waiting", remainingMs: 40_000 });

    const again = { binding: { ...f.request.binding, eventId: "pressed-again" } };
    await f.compare(again);
    const fresh = (await f.select(again)) as Answer;
    expect(fresh.status).toBe("waiting");
    expect(fresh.remainingMs).toBeGreaterThanOrEqual(90_000);
  });
});
