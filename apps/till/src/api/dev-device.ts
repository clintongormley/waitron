import { sessionStorageOrNull } from "../state/local-storage.js";

const DEVICE_LOCALE = "waitron.devDeviceLocale";
export const DEV_DEVICE_STORAGE_KEY = "waitron.devDeviceId";
export const DEV_DEVICE_HEADER = "x-waitron-dev-device";

export function readDevDeviceId(): string | null {
  const value = sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY);
  return value === null || value === "" ? null : value;
}

export function setDevDeviceId(id: string, locale?: string): void {
  sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, id);
  if (locale) sessionStorage.setItem(DEVICE_LOCALE, locale);
  else sessionStorage.removeItem(DEVICE_LOCALE);
}

export function takeDeviceLocale(): string | undefined {
  const storage = sessionStorageOrNull();
  const locale = storage?.getItem(DEVICE_LOCALE);
  if (locale) storage?.removeItem(DEVICE_LOCALE);
  return locale || undefined;
}

export function clearDevDeviceId(): void {
  sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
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
