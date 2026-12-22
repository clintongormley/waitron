import type { StringKey } from "../i18n/strings.js";

export const packErrors = new Map<string, StringKey>([
  ["password.invalid", "done.pack.invalid"],
  ["password.throttled", "emergency.throttled"],
  ["storage.disk_full", "shell.configuration.disk_full"],
  ["management_session.expired", "done.pack.expired"],
  ["authorization.not_permitted", "done.pack.permission"],
  ["recovery.pack_connection_insecure", "shell.connection.provision_secure"],
]);
