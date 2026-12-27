export const expectedGalicianDailyReport = [
  "Main room",
  "Vendas e cobramentos",
  "12 out. 2026",
  "Total con IVE",
  "1,50 €",
  "",
  "Contas pechadas  0 · 0,00 €",
  "Pagamentos recibidos  0,00 €",
  "Propinas  0,00 €",
  "Pagamentos aprazados  0,00 €",
  "",
  "Ver informe completo:",
  "https://box.test/sales/daily-report/2026-10-12",
].join("\n");

export const expectedDailyReport = [
  "Main room",
  "Vendes i cobraments",
  "12 d’oct. 2026",
  "Total amb IVA",
  "1,50 €",
  "",
  "Comptes tancats  0 · 0,00 €",
  "Pagaments rebuts  0,00 €",
  "Propines  0,00 €",
  "Pagaments ajornats  0,00 €",
  "",
  "Mostra l’informe complet:",
  "https://box.test/sales/daily-report/2026-10-12",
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

export const regionalWarnings = [
  ["es", "Puede que estos totales no incluyan"],
  ["ca-ES-valencia", "Pot ser que estos totals no incloguen"],
] as const;

export const galicianMonthly = {
  subject: "Revisa as horas de xaneiro de 2026",
  text: "Hai 1 incidencia pendente. As horas de xaneiro de 2026 péchanse o 5 feb. 2026 00:00 CET.\n\nAbre Horas\nhttps://box.test/hours",
};

export const galicianAttendance = {
  subject: "Fichaxes pendentes: 5 xan. 2026",
  text: "O 5 xan. 2026, en Madrid, faltouche fichar a saída. Corrixe as horas a próxima vez que fiches a entrada.",
};

export function galicianNotice(venue: string, record: boolean, contacts: string) {
  const filing = record
    ? ", entre elas enviar á Axencia Tributaria un rexistro da factura co teu nome e número fiscal"
    : "";
  return [
    `Protección de datos. ${venue} usa o teu nome, número fiscal e domicilio para emitir esta factura e cumprir as súas obrigas fiscais${filing}.`,
    "Se estaban activadas as suxestións de enderezos, é posible que Waitron Cloud enviase a Google Maps o enderezo que escribiu o persoal e a suxestión que escollese, de ser o caso.",
    "Dereitos e máis información en " + contacts,
  ].join("\n");
}

export const galicianBackups = {
  link: "Abrir Copias de seguridade",
  place: "Almacenamento fóra do servidor",
  "backup.overdue": "unha copia de seguridade deixou de funcionar",
  "backup.resumed": "unha copia de seguridade volve funcionar",
};
