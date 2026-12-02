// The codes undici 8.14.0 gave when a test server refused the client certificate (measurements in
// A1777's undici commit), except that a TLS 1.2 refusal with no certificate sent gives
// `ERR_SSL_TLS_ALERT_HANDSHAKE_FAILURE`, which is not counted. `UND_ERR_SOCKET` also marks a socket
// the server closed mid-request.
export const CLOSED_CONNECTION_CODES: ReadonlySet<string> = new Set([
  "UND_ERR_SOCKET",
  "ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED",
  "ECONNRESET",
]);
