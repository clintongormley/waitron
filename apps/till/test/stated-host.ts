import { vi, type Mock } from "vitest";

/** A host answering only what a test states; every other member is a mock answering undefined. */
export function statedHost<T extends object>(stated: T): T & Record<string, Mock> {
  return new Proxy(stated as T & Record<string, Mock>, {
    get: (host, key: string) =>
      Reflect.get(key in host ? host : Object.assign(host, { [key]: vi.fn() }), key),
  });
}
