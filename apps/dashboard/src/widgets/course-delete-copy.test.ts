import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import { courseDeleteCopy } from "./course-delete-copy.js";
const before = currentLocale();
afterEach(() => setLocale(before));
it.each([
  [
    "en-GB",
    "Delete Mains?",
    "This can't be undone.",
    "3 products will go to the kitchen as soon as they're ordered.",
    "1 product will go to the kitchen as soon as it's ordered.",
    "Delete",
    "Cancel",
  ],
  [
    "es-ES",
    "¿Eliminar Mains?",
    "Esta acción no se puede deshacer.",
    "3 productos irán a cocina en cuanto se pidan.",
    "1 producto irá a cocina en cuanto se pida.",
    "Eliminar",
    "Cancelar",
  ],
])(
  "shows concise permanent deletion copy in %s",
  (locale, heading, irreversible, products, oneProduct, confirm, cancel) => {
    setLocale(locale!);
    const copy = courseDeleteCopy("Mains");
    expect(copy.nameInHeading).toBe(true);
    expect([
      copy.heading,
      copy.irreversible,
      copy.item({ key: "course_products", count: 3, targets: [] }),
      copy.item({ key: "course_products", count: 1, targets: [] }),
      copy.confirm,
      copy.cancel,
    ]).toEqual([heading, irreversible, products, oneProduct, confirm, cancel]);
  },
);

it.each([
  ["en-GB", "1 set-menu line loses this course."],
  ["es-ES", "1 línea de un menú pierde este orden de plato."],
])("explains removed set-menu course choices in %s", (locale, line) => {
  setLocale(locale);
  const copy = courseDeleteCopy("Mains");
  expect(copy.item({ key: "course_set_menu_lines", count: 1, targets: [] })).toBe(line);
});

it.each([
  ["ca-ES", "Vols eliminar Mains?"],
  ["ca-ES-valencia", "Vols eliminar Mains?"],
])("asks the question naming the course in %s", (locale, heading) => {
  setLocale(locale);
  expect(courseDeleteCopy("Mains").heading).toBe(heading);
});
