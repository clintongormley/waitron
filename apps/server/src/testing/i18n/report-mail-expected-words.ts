export const expectedGalicianDailyReport = [
  "Sala",
  "Vendas e cobramentos · 2026-10-12",
  "",
  "Pagamentos recibidos  0,00\u00a0€",
  "Pagamentos aprazados  0,00\u00a0€",
  "Propinas  0,00\u00a0€",
  "Contas pechadas  0 · 0,00\u00a0€",
  "Total con IVE  1,50\u00a0€",
  "",
  "Descarga o informe completo en Vendas e cobramentos: https://box.test/sales/daily-report/2026-10-12",
].join("\n");

export const expectedDailyReport = [
  "Sala",
  "Vendes i cobraments · 2026-10-12",
  "",
  "Pagaments rebuts  0,00\u00a0€",
  "Pagaments ajornats  0,00\u00a0€",
  "Propines  0,00\u00a0€",
  "Comptes tancats  0 · 0,00\u00a0€",
  "Total amb IVA  1,50\u00a0€",
  "",
  "Descarrega l’informe complet de Vendes i cobraments: https://box.test/sales/daily-report/2026-10-12",
].join("\n");

export const monthlyReminderCases = [
  ["ca-ES", 1, "1 incidència pendent", "Obre"],
  ["ca-ES-valencia", 2, "2 incidències pendents", "Obri"],
] as const;

export function regionalNotice(valencian: boolean, record: boolean, contacts: string) {
  const sent = valencian ? "enviara" : "enviés";
  const invoice = valencian ? "esta" : "aquesta";
  const filing = record
    ? ", inclòs l’enviament a l’Agència Tributària d’un registre de la factura amb el vostre nom i NIF"
    : "";
  return [
    `Protecció de dades. Charcutería La Buena SL tracta el vostre nom, el vostre NIF i la vostra adreça per emetre ${invoice} factura i complir les obligacions fiscals${filing}.`,
    `Si els suggeriments d’adreces estaven activats, és possible que Waitron Cloud ${sent} a Google Maps l’adreça que va escriure el personal i el suggeriment que va triar, si en va triar cap.`,
    "Drets i més informació: " + contacts,
  ].join("\n");
}
