import { DEV_DEVICE_HEADER } from "@waitron/shared";
import { sessionStorageOrNull } from "../state/local-storage.js";

export const DEVICE_LOCALE = "waitron.devDeviceLocale";
export const DEV_DEVICE_STORAGE_KEY = "waitron.devDeviceId";
export { DEV_DEVICE_HEADER };

export function readDevDeviceId(): string | null {
  const value = sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY);
  return value === null || value === "" ? null : value;
}

export function setDevDeviceId(id: string, locale?: string): void {
  sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, id);
  if (locale) sessionStorage.setItem(DEVICE_LOCALE, locale);
  else sessionStorage.removeItem(DEVICE_LOCALE);
}

export function readDeviceLocale(): string | undefined {
  return sessionStorageOrNull()?.getItem(DEVICE_LOCALE) || undefined;
}

export function clearDeviceLocale(): void {
  try {
    sessionStorageOrNull()?.removeItem(DEVICE_LOCALE);
  } catch {
    // A storage refusal must not interrupt a successful sign-in.
  }
}

export function clearDevDeviceId(): void {
  sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
  clearDeviceLocale();
}

export function withDevDeviceHeader(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const id = readDevDeviceId();
    if (id === null) return fetchImpl(input, init);
    const headers = new Headers(init?.headers);
    headers.set(DEV_DEVICE_HEADER, id);
    return fetchImpl(input, { ...init, headers });
  };
}
