import { expect, it, vi } from "vitest";
import { stalledBox } from "../../test/stalled-read.js";
import { limited, resendUnanswered } from "./draft-request.js";

it("does not resend a draft when the shared deadline expires", async () => {
  vi.useFakeTimers();
  const limit = limited(150_000);
  try {
    const { api } = stalledBox();
    const send = vi.fn((signal: AbortSignal) =>
      api.submitDraft(
        "v1",
        "d1",
        {
          submissionId: "s1",
          expectedPartyRevision: 4,
          draftRevision: 2,
          dining: "eat_in",
          expectedEdit: { billId: "wo", editorVersion: 1, draftId: "d1", draftRevision: 2 },
          groups: [{ lineIds: ["l1"], release: "fire" }],
        },
        { signal },
      ),
    );
    const result = resendUnanswered(send, limit.signal, () => true).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(151_000);
    expect(await result).toBeInstanceOf(TypeError);
    expect(send).toHaveBeenCalledOnce();
  } finally {
    limit.done();
    vi.useRealTimers();
  }
});
