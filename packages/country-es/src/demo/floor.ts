import type { CountryDemoZone, CountryDemoRawTable, DemoPlainText } from "@waitron/country";
import type { CasaDelgadoLanguage } from "./casa-delgado-es.js";
export const DEMO_ZONES = [
  {
    key: "dining",
    name: {
      en: "Dining room",
      es: "Comedor",
      ca: "Menjador",
      "ca-ES-valencia": "Menjador",
      gl: "Comedor",
    },
    orderStart: "table",
  },
  {
    key: "terrace",
    name: {
      en: "Terrace",
      es: "Terraza",
      ca: "Terrassa",
      "ca-ES-valencia": "Terrassa",
      gl: "Terraza",
    },
    orderStart: "table",
  },
  {
    key: "bar",
    name: {
      en: "Downstairs bar",
      es: "Bar de abajo",
      ca: "Bar de baix",
      "ca-ES-valencia": "Bar de baix",
      gl: "Bar de abaixo",
    },
    orderStart: "counter",
  },
] as const satisfies readonly CountryDemoZone[];

type ZoneWords = Readonly<Record<CasaDelgadoLanguage, string>>;

const TABLE_WORDS = {
  dining: {
    en: "Dining",
    es: "Comedor",
    ca: "Menjador",
    "ca-ES-valencia": "Menjador",
    gl: "Comedor",
  },
  terrace: {
    en: "Terrace",
    es: "Terraza",
    ca: "Terrassa",
    "ca-ES-valencia": "Terrassa",
    gl: "Terraza",
  },
  bar: { en: "Bar", es: "Barra", ca: "Barra", "ca-ES-valencia": "Barra", gl: "Barra" },
} as const satisfies Record<string, ZoneWords>;

function perLanguage(words: ZoneWords, text: (word: string) => string): DemoPlainText {
  return Object.fromEntries(
    Object.entries(words).map(([language, word]) => [language, text(word)]),
  ) as DemoPlainText;
}

function named(zoneKey: keyof typeof TABLE_WORDS, number: number) {
  const words = TABLE_WORDS[zoneKey];
  return {
    label: perLanguage(words, (word) => `${word} ${number}`),
    zoneKey,
  };
}

export const DEMO_TABLES = [
  {
    ...named("dining", 1),
    capacity: 2,
    posX: 120,
    posY: 100,
    shape: "round",
    rotation: 0,
  },
  {
    ...named("dining", 2),
    capacity: 2,
    posX: 280,
    posY: 100,
    shape: "round",
    rotation: 0,
  },
  {
    ...named("dining", 3),
    capacity: 4,
    posX: 120,
    posY: 220,
    shape: "square",
    rotation: 0,
  },
  {
    ...named("dining", 4),
    capacity: 4,
    posX: 280,
    posY: 220,
    shape: "square",
    rotation: 0,
  },
  {
    ...named("dining", 5),
    capacity: 4,
    posX: 120,
    posY: 350,
    shape: "square",
    rotation: 45,
  },
  {
    ...named("dining", 6),
    capacity: 4,
    posX: 280,
    posY: 340,
    shape: "square",
    rotation: 0,
  },
  {
    ...named("dining", 7),
    capacity: 6,
    posX: 120,
    posY: 490,
    shape: "rect",
    rotation: 90,
  },
  {
    ...named("dining", 8),
    capacity: 8,
    posX: 280,
    posY: 490,
    shape: "rect",
    rotation: 90,
  },
  {
    ...named("terrace", 1),
    capacity: 2,
    posX: 650,
    posY: 120,
    shape: "round",
    rotation: 0,
  },
  {
    ...named("terrace", 2),
    capacity: 2,
    posX: 800,
    posY: 120,
    shape: "round",
    rotation: 0,
  },
  {
    ...named("terrace", 3),
    capacity: 4,
    posX: 650,
    posY: 280,
    shape: "square",
    rotation: 0,
  },
  {
    ...named("terrace", 4),
    capacity: 4,
    posX: 800,
    posY: 280,
    shape: "square",
    rotation: 0,
  },
  {
    ...named("terrace", 5),
    capacity: 6,
    posX: 725,
    posY: 440,
    shape: "rect",
    rotation: 90,
  },
  { ...named("bar", 1), capacity: 2, posX: 150, posY: 750, shape: "rect", rotation: 0 },
  { ...named("bar", 2), capacity: 2, posX: 192, posY: 750, shape: "rect", rotation: 0 },
  { ...named("bar", 3), capacity: 2, posX: 167, posY: 825, shape: "rect", rotation: 0 },
] as const satisfies readonly CountryDemoRawTable[];
