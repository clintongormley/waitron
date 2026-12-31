import { render } from "lit";
import { afterEach, describe, expect, it, test, vi } from "vitest";
import {
  cancelPasskeyAuthentication,
  linkAddress,
  requestPasskeyAssertion,
  supportsPasskeyAutofill,
  wrongAddressOr,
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

describe("wrongAddressOr", () => {
  const refusal = new DOMException("x", "SecurityError");

  it("names the server's address when the passkey's site name is not this page's host", () => {
    expect(wrongAddressOr(refusal, "waitron.local", "https://box-a1.waitron.local/x")).toEqual({
      code: "passkey.wrong_address",
      params: { address: "https://box-a1.waitron.local" },
    });
  });

  it("passes the error on when the site name is this page's host or the error is another", () => {
    expect(wrongAddressOr(refusal, location.hostname, "https://waitron.local")).toBe(refusal);
    const other = new DOMException("x", "NotAllowedError");
    expect(wrongAddressOr(other, "waitron.local", "https://waitron.local")).toBe(other);
  });

  it("passes the error on when the server names no web address to go to", () => {
    for (const origin of [undefined, "not an address", "javascript:alert(1)"])
      expect(wrongAddressOr(refusal, "waitron.local", origin)).toBe(refusal);
  });
});

describe("linkAddress", () => {
  const drawn = (message: string, address: string) => {
    const host = document.createElement("div");
    render(linkAddress(message, { address }), host);
    return host;
  };

  it("keeps the address and port in the words when linking to a particular page", () => {
    const host = document.createElement("div");
    const address = "https://waitron.local:8443";
    render(linkAddress(address, { address }, "/cloud"), host);
    expect(host.textContent).toBe(address);
    expect(host.querySelector("a")?.href).toBe("https://waitron.local:8443/cloud");
  });

  it("draws a plain-http address as a link to it", () => {
    const host = drawn(
      "Passkeys for the box at http://waitron.local cannot be used at this address.",
      "http://waitron.local",
    );
    expect(host.textContent).toBe(
      "Passkeys for the box at http://waitron.local cannot be used at this address.",
    );
    expect(host.querySelector("a")?.getAttribute("href")).toBe("http://waitron.local");
  });

  it("leaves the words unlinked when the address is not a web address or is not in them", () => {
    expect(linkAddress("Open javascript:alert(1) now.", { address: "javascript:alert(1)" })).toBe(
      "Open javascript:alert(1) now.",
    );
    expect(linkAddress("Open the box to use one.", { address: "https://waitron.local" })).toBe(
      "Open the box to use one.",
    );
  });

  it("leaves the words unlinked when no address is named", () => {
    expect(linkAddress("Use the box's address.", undefined)).toBe("Use the box's address.");
    expect(linkAddress("Use the box's address.", { address: 42 })).toBe("Use the box's address.");
  });
});
