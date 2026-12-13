/** What a person reads in Spanish when a refund ends, for the till refund window's tests. A line
 * starting with "!" is drawn in the normal text colour. */
export const SPANISH_ENDINGS = {
  buttons: ["Volver al ticket", "Buscar cuenta"],
  cashInTwoSteps: {
    title: "Devuelto",
    heading: "25,00 € devueltos en efectivo",
    details: ["!Da al cliente 6,50 € en efectivo.", "18,50 € devueltos en efectivo"],
    error: "Este dispositivo no tiene ninguna impresora de tickets disponible.",
  },
  cancelled: { title: "Devolución anulada", heading: "No se devolvió nada", details: [] },
  unrecorded: {
    title: "Devuelto",
    heading: "6,00 € devueltos",
    details: ["!No se pudo registrar la devolución."],
  },
};

/** What the open refund says in Spanish after a first press gave back €18.50 in cash of €25.00. */
export const SPANISH_UNDER_WAY = [
  "Devueltos 18,50 € hasta ahora, de 25,00 €.",
  "Quedan 6,50 € por devolver.",
  "Da al cliente 18,50 € en efectivo.",
];
