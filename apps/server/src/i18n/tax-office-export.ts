const catalanColumns = {
  number: "Número de factura",
  kind: "Tipus",
  issueDate: "Data d’emissió",
  issueTime: "Hora d’emissió",
  operationDate: "Data de l’operació",
  customerName: "Client",
  customerTaxId: "NIF del client",
  vatRate: "Tipus d’IVA (%)",
  base: "Base imposable (EUR)",
  vat: "Quota d’IVA (EUR)",
  total: "Total de la factura (EUR)",
  corrects: "Rectifica o substitueix",
  cancelledOn: "Anul·lada el",
  reissueOf: "Emesa a partir del tiquet",
};

type ReadmeArgs = { venue: string | null; month: string; timeZone: string; date: string };

const catalanReadme =
  (body: readonly [csv: string, copies: string, failed: string]) => (args: ReadmeArgs) =>
    [
      `Factures emeses${args.venue === null ? "" : ` per ${args.venue}`} el mes ${args.month}, segons el calendari del local (${args.timeZone}).`,
      "",
      body[0],
      "",
      body[1],
      "",
      body[2],
      "",
      `Preparat el ${args.date}.`,
      "",
    ].join("\r\n");

/** The month's export for the tax office: its CSV headings and its README, in the person's language. */
export const TAX_OFFICE_EXPORT_WORDS = {
  en: {
    columns: {
      number: "Invoice number",
      kind: "Type",
      issueDate: "Issue date",
      issueTime: "Issue time",
      operationDate: "Operation date",
      customerName: "Customer",
      customerTaxId: "Customer tax number",
      vatRate: "VAT rate (%)",
      base: "Base (EUR)",
      vat: "VAT (EUR)",
      total: "Invoice total (EUR)",
      corrects: "Corrects or replaces",
      cancelledOn: "Cancelled on",
      reissueOf: "Made from receipt",
    },
    readme: (args: { venue: string | null; month: string; timeZone: string; date: string }) =>
      [
        `Invoices issued${args.venue === null ? "" : ` by ${args.venue}`} in ${args.month}, by the venue's calendar (${args.timeZone}).`,
        "",
        "invoices.csv: one row for each VAT rate of each invoice. An invoice's other columns, its total included, repeat on each of its rows. Amounts are in euros. Amounts and VAT rates use a decimal point. The operation date is shown only where it differs from the issue date. For totals, use “Download for accountant (XLSX)” in Sales & takings because amounts can repeat, for example when an invoice is reissued to correct the customer’s details.",
        "",
        "invoices/: a duplicate copy of each invoice, named by its number. A simplified invoice (ticket) is laid out as its receipt printer prints it, or on A4 when it does not fit on one page; any other invoice is on A4.",
        "",
        "failed.txt, if present: the invoices whose copy could not be made. Their rows are in invoices.csv.",
        "",
        `Prepared on ${args.date}.`,
        "",
      ].join("\r\n"),
    failed: (numbers: readonly string[]) =>
      ["The copy of each of these invoices could not be made:", ...numbers, ""].join("\r\n"),
  },
  es: {
    columns: {
      number: "Número de factura",
      kind: "Tipo",
      issueDate: "Fecha de expedición",
      issueTime: "Hora de expedición",
      operationDate: "Fecha de operación",
      customerName: "Cliente",
      customerTaxId: "NIF del cliente",
      vatRate: "Tipo de IVA (%)",
      base: "Base imponible (EUR)",
      vat: "Cuota de IVA (EUR)",
      total: "Total de la factura (EUR)",
      corrects: "Rectifica o sustituye",
      cancelledOn: "Anulada el",
      reissueOf: "Emitida a partir del ticket",
    },
    readme: (args: { venue: string | null; month: string; timeZone: string; date: string }) =>
      [
        `Facturas expedidas${args.venue === null ? "" : ` por ${args.venue}`} en ${args.month}, según el calendario del local (${args.timeZone}).`,
        "",
        "invoices.csv: una fila por cada tipo de IVA de cada factura. Las demás columnas de una factura, su total incluido, se repiten en cada una de sus filas. Los importes están en euros. Los importes y los tipos de IVA llevan coma decimal. La fecha de operación solo aparece cuando es distinta de la de expedición. Para calcular los totales, usa «Descargar para tu gestor (XLSX)» en Ventas y recaudación porque los importes pueden repetirse, por ejemplo cuando se vuelve a emitir una factura para corregir los datos del cliente.",
        "",
        "invoices/: un duplicado de cada factura, con su número como nombre. Una factura simplificada (ticket) aparece como la imprime su impresora de tickets, o en A4 cuando no cabe en una página; las demás, en A4.",
        "",
        "failed.txt, si existe: las facturas cuya copia no se pudo hacer. Sus filas están en invoices.csv.",
        "",
        `Preparado el ${args.date}.`,
        "",
      ].join("\r\n"),
    failed: (numbers: readonly string[]) =>
      ["No se pudo hacer la copia de estas facturas:", ...numbers, ""].join("\r\n"),
  },
  "gl-ES": {
    columns: {
      number: "Número de factura",
      kind: "Tipo",
      issueDate: "Data de expedición",
      issueTime: "Hora de expedición",
      operationDate: "Data da operación",
      customerName: "Cliente",
      customerTaxId: "NIF do cliente",
      vatRate: "Tipo de IVE (%)",
      base: "Base impoñible (EUR)",
      vat: "Cota de IVE (EUR)",
      total: "Total da factura (EUR)",
      corrects: "Rectifica ou substitúe",
      cancelledOn: "Anulada o",
      reissueOf: "Emitida a partir do tícket",
    },
    readme: (args: ReadmeArgs) =>
      [
        `Facturas emitidas${args.venue === null ? "" : ` por ${args.venue}`} en ${args.month}, segundo o calendario do local (${args.timeZone}).`,
        "",
        "invoices.csv: unha fila por cada tipo de IVE de cada factura. As demais columnas da factura, incluído o total, repítense en cada unha das súas filas. Os importes están en euros. Os importes e os tipos de IVE levan coma decimal. A data da operación só aparece cando é distinta da de expedición. Para calcular os totais, usa «Descarga para a asesoría (XLSX)» en Vendas e cobramentos porque os importes poden repetirse, por exemplo cando se volve emitir unha factura para corrixir os datos do cliente.",
        "",
        "invoices/: un duplicado de cada factura, co seu número como nome. Unha factura simplificada (tícket) aparece como a imprime a impresora de tíckets ou en A4 se non cabe nunha páxina. As demais aparecen en A4.",
        "",
        "failed.txt, se existe: as facturas das que non se puido facer unha copia. As súas filas están en invoices.csv.",
        "",
        `Preparado o ${args.date}.`,
        "",
      ].join("\r\n"),
    failed: (numbers: readonly string[]) =>
      ["Non se puido facer unha copia destas facturas:", ...numbers, ""].join("\r\n"),
  },
  "ca-ES": {
    columns: catalanColumns,
    readme: catalanReadme([
      "invoices.csv: una fila per cada tipus d’IVA de cada factura. Les altres columnes d’una factura, inclòs el total, es repeteixen a cadascuna de les seves files. Els imports són en euros. Els imports i els tipus d’IVA porten coma decimal. La data de l’operació només hi apareix quan és diferent de la d’emissió. Per calcular els totals, fes servir «Descarrega per a la gestoria (XLSX)» a Vendes i cobraments perquè els imports es poden repetir, per exemple quan es torna a emetre una factura per corregir les dades del client.",
      "invoices/: un duplicat de cada factura, amb el número com a nom. Una factura simplificada (tiquet) apareix tal com la imprimeix la seva impressora de tiquets, o en A4 quan no cap en una pàgina; les altres, en A4.",
      "failed.txt, si existeix: les factures de les quals no s’ha pogut fer la còpia. Les seves files són a invoices.csv.",
    ]),
    failed: (numbers: readonly string[]) =>
      ["No s’ha pogut fer la còpia d’aquestes factures:", ...numbers, ""].join("\r\n"),
  },
  "ca-ES-valencia": {
    columns: { ...catalanColumns, corrects: "Rectifica o substituïx" },
    readme: catalanReadme([
      "invoices.csv: una fila per cada tipus d’IVA de cada factura. Les altres columnes d’una factura, inclòs el total, es repetixen en cadascuna de les seues files. Els imports són en euros. Els imports i els tipus d’IVA porten coma decimal. La data de l’operació només hi apareix quan és diferent de la d’emissió. Per a calcular els totals, usa «Descarrega per a la gestoria (XLSX)» en Vendes i cobraments perquè els imports es poden repetir, per exemple quan es torna a emetre una factura per a corregir les dades del client.",
      "invoices/: un duplicat de cada factura, amb el número com a nom. Una factura simplificada (tiquet) apareix tal com la imprimix la seua impressora de tiquets, o en A4 quan no cap en una pàgina; les altres, en A4.",
      "failed.txt, si existix: les factures de les quals no s’ha pogut fer la còpia. Les seues files estan en invoices.csv.",
    ]),
    failed: (numbers: readonly string[]) =>
      ["No s’ha pogut fer la còpia d’estes factures:", ...numbers, ""].join("\r\n"),
  },
} as const;
