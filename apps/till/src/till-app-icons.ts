import { DROPDOWN_ICONS, NUTRITION_ICONS, registerIcons } from "@waitron/ui";

registerIcons({
  ...NUTRITION_ICONS,
  minus: "M2.5 7.25H13.5V8.75H2.5Z",
  plus: "M7.25 2.5H8.75V7.25H13.5V8.75H8.75V13.5H7.25V8.75H2.5V7.25H7.25Z",
  ...DROPDOWN_ICONS,
});
