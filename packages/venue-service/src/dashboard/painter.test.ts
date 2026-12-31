import { hoursActions } from "./paint-hours-dialog.js";
import { render } from "lit";
import { hoursFields, addHoursStyles } from "./paint-grid-add-hours.js";
import { PainterDayStrip } from "./painter-day-strip.js";
import { describe, expect, it } from "vitest";
import * as painter from "@waitron/venue-service/painter";
import { PainterFrame } from "./painter-frame.js";
import { stepAt, stepMinuteAt } from "../paint-model.js";
import { clockAt } from "../day-paint.js";
import { periodColourStyles } from "./period-colour-styles.js";
import { paintRowStyles } from "./paint-row.js";
import { byStart, seasonLastDay, seasonOnSorted } from "../season-rules.js";
import {
  ColumnStroke,
  CopyChooser,
  OverflowFade,
  ROWS,
  columnMenu,
  columnTimeRuler,
  hourLines,
  hourMarks,
  isDeleteKey,
  paintGridStyles,
  paintPopupStyles,
  timeRuler,
} from "./paint-grid-parts.js";
import { formatDateRuns } from "./date-runs.js";

describe("@waitron/venue-service/painter", () => {
  it("exposes the painter frame and the helpers another module's painter draws with", () => {
    expect({ ...painter }).toEqual({
      PainterFrame,
      HoursEdit: expect.any(Function),
      PaintGrid: expect.any(Function),
      copyDayRefusal: expect.any(Function),
      dateChooser: expect.any(Function),
      layerPaint: expect.any(Function),
      paintRow: expect.any(Function),
      phoneArea: expect.any(Function),
      phoneDay: expect.any(Function),
      samePaint: expect.any(Function),
      stepSpan: expect.any(Function),
      stripWeekday: expect.any(Function),
      weekdayLabel: expect.any(Function),
      guideHref: expect.any(Function),
      PainterDayStrip,
      watchPainterPhone: expect.any(Function),
      joinPlacedRanges: expect.any(Function),
      phoneStyles: expect.anything(),
      PainterDayList: expect.any(Function),
      hoursFields,
      addHoursStyles,
      hoursActions,
      stepAt,
      stepMinuteAt,
      clockAt,
      periodColourStyles,
      paintRowStyles,
      seasonLastDay,
      byStart,
      seasonOnSorted,
      ROWS,
      hourMarks,
      timeRuler,
      columnTimeRuler,
      hourLines,
      paintGridStyles,
      paintPopupStyles,
      OverflowFade,
      columnMenu,
      ColumnStroke,
      CopyChooser,
      isDeleteKey,
      formatDateRuns,
    });
  });

  it("registers the frame's element", () => {
    expect(customElements.get("painter-frame")).toBe(painter.PainterFrame);
  });
});

it("offers only whole quarters for staffing when the day starts at 06:10", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    render(
      hoursFields({ startsAt: "06:15", endsAt: "06:30" }, "06:10", "", () => {}, {
        quartersOnly: true,
      }),
      host,
    );
    const fields = [...host.querySelectorAll("wt-combobox")];
    await Promise.all(fields.map((field) => field.updateComplete));
    expect(fields.map(({ options }) => [options[0]?.value, options.at(-1)?.value])).toEqual([
      ["06:15", "05:45"],
      ["06:30", "06:00"],
    ]);
  } finally {
    host.remove();
  }
});
