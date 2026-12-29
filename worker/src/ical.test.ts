import { describe, it, expect } from "vitest";
import { parseICalRanges } from "./ical";

const wrap = (events: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events}END:VCALENDAR\r\n`;

const event = (dtstart: string, dtend: string) =>
  `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${dtstart}\r\nDTEND;VALUE=DATE:${dtend}\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\n`;

describe("parseICalRanges", () => {
  it("parses a basic VEVENT into a date range", () => {
    const ranges = parseICalRanges(wrap(event("20241201", "20241205")));
    expect(ranges).toEqual([{ start: "2024-12-01", end: "2024-12-05" }]);
  });

  it("parses multiple events", () => {
    const ranges = parseICalRanges(
      wrap(event("20241201", "20241205") + event("20241210", "20241215"))
    );
    expect(ranges).toHaveLength(2);
    expect(ranges[1]).toEqual({ start: "2024-12-10", end: "2024-12-15" });
  });

  it("handles datetime format (YYYYMMDDTHHMMSSZ)", () => {
    const ical = wrap(
      `BEGIN:VEVENT\r\nDTSTART:20241201T150000Z\r\nDTEND:20241205T110000Z\r\nEND:VEVENT\r\n`
    );
    const ranges = parseICalRanges(ical);
    expect(ranges).toEqual([{ start: "2024-12-01", end: "2024-12-05" }]);
  });

  it("unfolds RFC 5545 continuation lines", () => {
    const ical =
      "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE\r\n :20241201\r\nDTEND;VALUE=DATE\r\n :20241205\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    const ranges = parseICalRanges(ical);
    expect(ranges).toEqual([{ start: "2024-12-01", end: "2024-12-05" }]);
  });

  it("DTEND is exclusive: checkout day is available", () => {
    // Event runs 2024-12-10 to 2024-12-15; Dec 15 is checkout, must be free
    const ranges = parseICalRanges(wrap(event("20241210", "20241215")));
    const isUnavailable = (d: string) =>
      ranges.some((r) => d >= r.start && d < r.end);

    expect(isUnavailable("2024-12-10")).toBe(true);  // first night
    expect(isUnavailable("2024-12-14")).toBe(true);  // last night
    expect(isUnavailable("2024-12-15")).toBe(false); // checkout day: free
    expect(isUnavailable("2024-12-16")).toBe(false); // day after: free
  });

  it("returns an empty array for a calendar with no events", () => {
    expect(parseICalRanges(wrap(""))).toEqual([]);
  });
});
