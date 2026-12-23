export function billMoneyWords(locale: string) {
  switch (locale) {
    case "es":
    case "es-ES":
      return {
        "give_back.how": "Cómo devolver",
        "give_back.method_limit": "hasta {amount}",
      };
    case "ca-ES":
    case "ca-ES-valencia":
      return {
        "give_back.how": "Com retornar",
        "give_back.method_limit": "fins a {amount}",
      };
    case "gl-ES":
      return {
        "give_back.how": "Como devolver",
        "give_back.method_limit": "ata {amount}",
      };
    default:
      return {
        "give_back.how": "Refund method",
        "give_back.method_limit": "up to {amount}",
      };
  }
}
