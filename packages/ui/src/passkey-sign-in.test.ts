import { afterEach, expect, test, vi } from "vitest";
import {
  cancelPasskeyAuthentication,
  requestPasskeyAssertion,
  supportsPasskeyAutofill,
} from "./passkey-sign-in.js";

const options = { challenge: "AQID", rpId: "box.example.test" };

afterEach(() => {
  vi.restoreAllMocks();
});

test.each([
  { mode: "prompt", mediation: undefined },
  { mode: "autofill", mediation: "conditional" },
] as const)(
  "$mode asks the browser for the server's passkey challenge",
  async ({ mode, mediation }) => {
    vi.spyOn(PublicKeyCredential, "isConditionalMediationAvailable").mockResolvedValue(true);
    const buffer = new Uint8Array([4, 5, 6]).buffer;
    const get = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
      id: "BAUG",
      rawId: buffer,
      type: "public-key",
      authenticatorAttachment: "platform",
      response: {
        authenticatorData: buffer,
        clientDataJSON: buffer,
        signature: buffer,
        userHandle: null,
      },
      getClientExtensionResults: () => ({}),
      toJSON: vi.fn(),
    } as PublicKeyCredential);

    const assertion = await requestPasskeyAssertion(options, mode);
    expect(get).toHaveBeenCalledOnce();
    const request = get.mock.calls[0]?.[0];
    expect(request?.mediation).toBe(mediation);
    expect(request?.publicKey).toMatchObject({
      challenge: new Uint8Array([1, 2, 3]).buffer,
      rpId: "box.example.test",
    });
    expect(assertion).toMatchObject({
      id: "BAUG",
      response: { signature: "BAUG" },
    });
  },
);

test("cancelling the shared prompt aborts its pending browser request", async () => {
  let start!: (signal: AbortSignal) => void;
  const started = new Promise<AbortSignal>((resolve) => {
    start = resolve;
  });
  vi.spyOn(navigator.credentials, "get").mockImplementation(
    (request) =>
      new Promise<Credential | null>((_, reject) => {
        const signal = request!.signal!;
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        start(signal);
      }),
  );

  const assertion = requestPasskeyAssertion(options);
  const signal = await started;
  const refused = expect(assertion).rejects.toMatchObject({ name: "AbortError" });
  cancelPasskeyAuthentication();
  expect(signal.aborted).toBe(true);
  await refused;
});

test.each([true, false])("uses the browser's autofill support result %s", async (supported) => {
  vi.spyOn(PublicKeyCredential, "isConditionalMediationAvailable").mockResolvedValue(supported);
  await expect(supportsPasskeyAutofill()).resolves.toBe(supported);
});

test("reports no autofill support when the browser check rejects", async () => {
  vi.spyOn(PublicKeyCredential, "isConditionalMediationAvailable").mockRejectedValue(
    new DOMException("Unavailable", "NotAllowedError"),
  );
  await expect(supportsPasskeyAutofill()).resolves.toBe(false);
});
