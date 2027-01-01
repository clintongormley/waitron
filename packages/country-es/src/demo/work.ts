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
      differences: { maxWeekMinutes: 2400, night: { ...night, extraBasisPoints: 2500 } },
    },
  ],
  people: [
    {
      weekdays: [3, 4, 5, 6, 0],
      minutes: 360,
      contract: {
        profile: 0,
        fullTime: false,
        balance: -360,
        pay: { unit: "month", amountCents: 210000, paymentsPerYear: 12 },
        limit: { kind: "prefers_not", weekdays: [0] },
      },
    },
    {
      weekdays: [1, 2, 3, 4, 5],
      minutes: 480,
      contract: {
        profile: 0,
        fullTime: true,
        balance: 210,
        differences: { allowanceEnabled: false },
        pay: { unit: "hour", amountCents: 1100 },
      },
    },
    {
      weekdays: [2, 3, 4, 5, 6],
      minutes: 360,
      contract: {
        profile: 0,
        fullTime: false,
        balance: 240,
        differences: { extraHours: { ...extraHours, kind: "paid" } },
        pay: { unit: "hour", amountCents: 1200, extraHourCents: 1500 },
        limit: { kind: "cannot", weekdays: [2] },
      },
      leaveDays: 2,
    },
    {
      weekdays: [1, 2, 3, 4, 5],
      minutes: 480,
      contract: {
        profile: 1,
        fullTime: true,
        balance: 300,
        pay: { unit: "month", amountCents: 165000, paymentsPerYear: 14 },
      },
      draftExtra: 360,
    },
    { weekdays: [3, 4, 5, 6, 0], minutes: 360 },
  ],
};
