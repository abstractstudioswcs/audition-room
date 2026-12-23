import { describe, expect, it } from "vitest";
import { dayDetails, dayTitle, makeSlots, timeSpan } from "./days";

describe("days", () => {
  it("makes evenly spaced slots inside the day", () => {
    const s = makeSlots("18:00", "19:00", 15);
    expect(s.map((x) => x.start_time)).toEqual(["18:00", "18:15", "18:30", "18:45"]);
    expect(s[3].end_time).toBe("19:00");
  });
  it("skips a slot that would run past the end", () => {
    expect(makeSlots("18:00", "18:50", 20).map((x) => x.start_time)).toEqual(["18:00", "18:20"]);
  });
  it("returns nothing for missing or backwards times", () => {
    expect(makeSlots("", "19:00", 15)).toEqual([]);
    expect(makeSlots("19:00", "18:00", 15)).toEqual([]);
    expect(makeSlots("18:00", "19:00", 0)).toEqual([]);
  });
  it("describes a day", () => {
    const d = { name: "Day 1", date: "2027-01-09", start_time: "18:00", end_time: "21:00", location: "Main stage" };
    expect(dayTitle(d)).toContain("9");
    expect(dayDetails(d)).toBe(`Day 1 · ${timeSpan("18:00", "21:00")} · Main stage`);
    expect(dayTitle({ ...d, date: null })).toBe("Day 1");
  });
});
