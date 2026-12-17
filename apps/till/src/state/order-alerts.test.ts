import { expect, it } from "vitest";
import { at, sentCurrent, sentDish, sentGroup } from "../../test/sent-row-fixtures.js";
import { sentSections } from "./sent-sections.js";
import { orderAlert } from "./order-alerts.js";

it("keeps repeated and ungrouped waits separate and picks Forgotten then oldest on a mixed heading", () => {
  const data = sentCurrent(
    [sentDish("tea")],
    [
      sentGroup(
        "first",
        [
          sentDish("one"),
          sentDish("two", { courseId: "main" }),
          sentDish("three", { courseId: "side" }),
        ],
        { state: "fired", firedAt: at(1) },
      ),
      sentGroup("second", [sentDish("four")], { state: "fired", firedAt: at(2), position: 2 }),
    ],
  );
  const wait = {
    workingOrderId: "b1",
    groupId: "first",
    courseId: null,
    band: "forgotten" as const,
    waitingSince: at(30),
  };
  data.courseLateness = [
    { ...wait, workingOrderId: "b2", waitingSince: at(1) },
    { ...wait, groupId: null, waitingSince: at(10) },
    { ...wait, courseId: "main", band: "overdue", waitingSince: at(15) },
    wait,
    { ...wait, courseId: "side", waitingSince: at(25) },
  ];
  expect(
    sentSections(data, "b1").map(
      (section) => orderAlert(data.courseLateness, section)?.waitingSince,
    ),
  ).toEqual([at(25), undefined, at(10)]);
});
