import type { DemoWork } from "@waitron/country";
import { SPAIN_WORK_RULES } from "../work-rules.js";

const { extraHours, night } = SPAIN_WORK_RULES.profileStart;
export const DEMO_WORK: DemoWork = {
  profiles: [
    {
      name: { en: "Floor", es: "Sala", ca: "Sala", "ca-ES-valencia": "Sala", gl: "Sala" },
      differences: { extraHours: { ...extraHours, kind: "either" } },
    },
    {
      name: { en: "Kitchen", es: "Cocina", ca: "Cuina", "ca-ES-valencia": "Cuina", gl: "Cociña" },
      differences: { night: { ...night, extraBasisPoints: 2500 } },
    },
  ],
  people: [
    {
      weekdays: [3, 4, 5, 6, 0],
      minutes: 360,
      contract: { profile: 0, fullTime: false, balance: -360 },
    },
    {
      weekdays: [1, 2, 3, 4, 5],
      minutes: 480,
      contract: { profile: 0, fullTime: true, balance: 210 },
    },
    {
      weekdays: [2, 3, 4, 5, 6],
      minutes: 360,
      contract: { profile: 0, fullTime: false, balance: 240 },
      leaveDays: 2,
    },
    {
      weekdays: [1, 2, 3, 4, 5],
      minutes: 480,
      contract: { profile: 1, fullTime: true, balance: 300 },
      draftExtra: 360,
    },
    { weekdays: [3, 4, 5, 6, 0], minutes: 360 },
  ],
};
