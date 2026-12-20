export const expected = {
  replaced: {
    "ca-ES": "Corner Bistro: aquest servidor s’ha substituït",
    "ca-ES-valencia": "Corner Bistro: este servidor s’ha substituït",
  },
  roles: "Els teus rols: Personal, Bar <&.",
  rolesHtml: "Els teus rols: Personal, Bar &lt;&amp;.",
  addressSubject: "Ha canviat el teu correu d’accés",
  address:
    "Editor ha canviat el correu amb què accedixes a Corner Bistro el 13 de nov. 2026 13:00. Ara els missatges del teu compte s’envien a la nova adreça.",
  added: (role: string) => `Rol afegit: ${role}`,
  addedText: (role: string) => `Editor t’ha afegit al rol ${role} el 13 de nov. 2026 13:00.`,
  security: "Ha canviat la seguretat del teu compte",
  password: "Ha canviat la teva contrasenya.",
  passwordValencia: "Ha canviat la teua contrasenya.",
  pin: "Ha canviat el teu PIN de Waitron",
  pinText: "Alex ha canviat el teu PIN a Corner Bistro el 13 de nov. 2026 13:00.",
};
