import { staffCatalogueText } from "@waitron/shared";

export const enBoxTimeWords = {
  "box_time.on_box": "This screen is on the box itself, so it cannot confirm the time.",
  "box_time.title": "Check the time",
  "box_time.loading": "Reading the box's time…",
  "box_time.important": "It is very important that the time on the box is correct.",
  "box_time.server_says": "The box's clock says the current date and time is:",
  "box_time.device_says": "This device's clock says the current date and time is:",
  "box_time.which_correct": "Which is correct:",
  "box_time.server": "The box",
  "box_time.device": "This device",
  "box_time.both_wrong": "Both times are wrong",
  "box_time.is_correct": "Is this time correct:",
  "box_time.no": "No",
  "box_time.yes": "Yes",
  "box_time.correct_device":
    "Please correct the time on this device and then reconnect to the box.",
  "box_time.set_to": "The box's clock is set to {after}.",
  "box_time.confirmed": "The box's time is confirmed.",
  "box_time.close": "Close",
  "box_time.check_again": "Check again",
  "box_time.admin": "Administrator sign-in",
};

export type BoxTimeWord = keyof typeof enBoxTimeWords;

export const esBoxTimeWords = {
  "box_time.on_box": "Esta pantalla está en el propio servidor y no sirve para confirmar la hora.",
  "box_time.title": "Comprobar la hora",
  "box_time.loading": "Leyendo la hora del servidor…",
  "box_time.important": "Es muy importante que la hora del servidor sea correcta.",
  "box_time.server_says": "El reloj del servidor dice que la fecha y la hora actuales son:",
  "box_time.device_says": "El reloj de este dispositivo dice que la fecha y la hora actuales son:",
  "box_time.which_correct": "¿Cuál es la correcta?",
  "box_time.server": "El servidor",
  "box_time.device": "Este dispositivo",
  "box_time.both_wrong": "Las dos horas están mal",
  "box_time.is_correct": "¿Es correcta esta hora?",
  "box_time.no": "No",
  "box_time.yes": "Sí",
  "box_time.correct_device":
    "Corrige la hora de este dispositivo y vuelve a conectarte al servidor.",
  "box_time.set_to": "El reloj del servidor marca ahora {after}.",
  "box_time.confirmed": "La hora del servidor está confirmada.",
  "box_time.close": "Cerrar",
  "box_time.check_again": "Comprobar otra vez",
  "box_time.admin": "Acceso de administrador",
} satisfies Record<BoxTimeWord, string>;

export const catalanBoxTimeWords = {
  "box_time.on_box": "Aquesta pantalla és del mateix servidor i no serveix per confirmar l’hora.",
  "box_time.title": "Comprova l’hora",
  "box_time.loading": "S’està llegint l’hora del servidor…",
  "box_time.important": "És molt important que l’hora del servidor sigui correcta.",
  "box_time.server_says": "Data i hora del servidor:",
  "box_time.device_says": "Data i hora d’aquest dispositiu:",
  "box_time.which_correct": "Quina hora és la correcta?",
  "box_time.server": "El servidor",
  "box_time.device": "Aquest dispositiu",
  "box_time.both_wrong": "Cap de les dues hores és correcta",
  "box_time.is_correct": "És correcta aquesta hora?",
  "box_time.no": "No",
  "box_time.yes": "Sí",
  "box_time.correct_device":
    "Corregeix l’hora d’aquest dispositiu i torna’t a connectar al servidor.",
  "box_time.set_to": "El rellotge del servidor ara marca {after}.",
  "box_time.confirmed": "S’ha confirmat l’hora del servidor.",
  "box_time.close": "Tanca",
  "box_time.check_again": "Torna a comprovar l’hora",
  "box_time.admin": "Inicia la sessió com a administrador",
} satisfies Record<BoxTimeWord, string>;

export const valencianBoxTimeWords = {
  "box_time.both_wrong": "Cap de les dos hores és correcta",
  "box_time.on_box": "Esta pantalla és del mateix servidor i no servix per a confirmar l’hora.",
  "box_time.important": "És molt important que l’hora del servidor siga correcta.",
  "box_time.device_says": "Data i hora d’este dispositiu:",
  "box_time.device": "Este dispositiu",
  "box_time.is_correct": "És correcta esta hora?",
  "box_time.correct_device": "Corregix l’hora d’este dispositiu i torna’t a connectar al servidor.",
};

export const galicianBoxTimeWords = {
  "box_time.on_box": "Esta pantalla é do propio servidor e non serve para confirmar a hora.",
  "box_time.title": "Comproba a hora",
  "box_time.loading": "Lendo a hora do servidor…",
  "box_time.important": "É moi importante que a hora do servidor sexa correcta.",
  "box_time.server_says": "Data e hora do servidor:",
  "box_time.device_says": "Data e hora deste dispositivo:",
  "box_time.which_correct": "Cal é a hora correcta?",
  "box_time.server": "O servidor",
  "box_time.device": "Este dispositivo",
  "box_time.both_wrong": "Ningunha das dúas horas é correcta",
  "box_time.is_correct": "É correcta esta hora?",
  "box_time.no": "Non",
  "box_time.yes": "Si",
  "box_time.correct_device": "Corrixe a hora deste dispositivo e volve conectarte ao servidor.",
  "box_time.set_to": "O reloxo do servidor marca agora {after}.",
  "box_time.confirmed": "Confirmouse a hora do servidor.",
  "box_time.close": "Pecha",
  "box_time.check_again": "Volve comprobar a hora",
  "box_time.admin": "Inicia sesión como administrador",
} satisfies Record<BoxTimeWord, string>;

export const basqueBoxTimeWords = {
  "box_time.on_box":
    "Pantaila hau Waitron zerbitzariarena da eta ezin da erabili ordua berresteko.",
  "box_time.title": "Egiaztatu ordua",
  "box_time.loading": "Waitron zerbitzariaren ordua irakurtzen…",
  "box_time.important": "Oso garrantzitsua da Waitron zerbitzariaren ordua zuzena izatea.",
  "box_time.server_says": "Waitron zerbitzariaren data eta ordua:",
  "box_time.device_says": "Gailu honen data eta ordua:",
  "box_time.which_correct": "Zein da ordu zuzena?",
  "box_time.server": "Waitron zerbitzaria",
  "box_time.device": "Gailu hau",
  "box_time.both_wrong": "Bi orduak oker daude",
  "box_time.is_correct": "Zuzena al da ordu hau?",
  "box_time.no": "Ez",
  "box_time.yes": "Bai",
  "box_time.correct_device":
    "Zuzendu gailu honen ordua eta konektatu berriro Waitron zerbitzariarekin.",
  "box_time.set_to": "Waitron zerbitzariaren erlojuak orain hau dio: {after}.",
  "box_time.confirmed": "Waitron zerbitzariaren ordua baieztatu da.",
  "box_time.close": "Itxi",
  "box_time.check_again": "Egiaztatu berriro",
  "box_time.admin": "Hasi saioa administratzaile gisa",
} satisfies Record<BoxTimeWord, string>;

const catalogues: Record<string, Partial<Record<BoxTimeWord, string>>> = {
  "en-GB": enBoxTimeWords,
  "es-ES": esBoxTimeWords,
  "ca-ES": catalanBoxTimeWords,
  "ca-ES-valencia": valencianBoxTimeWords,
  "gl-ES": galicianBoxTimeWords,
  "eu-ES": basqueBoxTimeWords,
};

export function boxTimeWord(locale: string, key: BoxTimeWord): string {
  return staffCatalogueText(locale, (tag) => catalogues[tag]?.[key]) ?? enBoxTimeWords[key];
}
