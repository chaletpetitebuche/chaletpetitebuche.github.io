import { describe, it, expect } from "vitest";
import { parseICalRanges, parseICalEvents, buildAnonymousFeed } from "./ical";

const wrap = (events: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events}END:VCALENDAR\r\n`;

const event = (dtstart: string, dtend: string, extra = "") =>
  `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${dtstart}\r\nDTEND;VALUE=DATE:${dtend}\r\nSUMMARY:Reserved\r\n${extra}END:VEVENT\r\n`;

// ── parseICalRanges ───────────────────────────────────────────────────────────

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
    const ranges = parseICalRanges(wrap(event("20241210", "20241215")));
    const isUnavailable = (d: string) =>
      ranges.some((r) => d >= r.start && d < r.end);

    expect(isUnavailable("2024-12-10")).toBe(true);
    expect(isUnavailable("2024-12-14")).toBe(true);
    expect(isUnavailable("2024-12-15")).toBe(false); // checkout day: free
    expect(isUnavailable("2024-12-16")).toBe(false);
  });

  it("returns an empty array for a calendar with no events", () => {
    expect(parseICalRanges(wrap(""))).toEqual([]);
  });
});

// ── parseICalEvents ───────────────────────────────────────────────────────────

describe("parseICalEvents", () => {
  it("captures uid, start, end", () => {
    const ical = wrap(
      `BEGIN:VEVENT\r\nUID:abc-123\r\nDTSTART;VALUE=DATE:20250101\r\nDTEND;VALUE=DATE:20250105\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\n`
    );
    const events = parseICalEvents(ical);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ uid: "abc-123", start: "2025-01-01", end: "2025-01-05" });
  });

  it("captures description including parentheses", () => {
    const ical = wrap(
      `BEGIN:VEVENT\r\nUID:xyz\r\nDTSTART;VALUE=DATE:20250101\r\nDTEND;VALUE=DATE:20250103\r\nDESCRIPTION:Guest: Alice (confirmed) - deposit paid\r\nEND:VEVENT\r\n`
    );
    const events = parseICalEvents(ical);
    expect(events[0].description).toBe("Guest: Alice (confirmed) - deposit paid");
  });

  it("generates a uid when none is present", () => {
    const ical = wrap(event("20250201", "20250205"));
    const events = parseICalEvents(ical);
    expect(events[0].uid).toBeTruthy();
  });

  it("parses events from two feeds merged together", () => {
    const feed1 = wrap(event("20250101", "20250105"));
    const feed2 = wrap(
      `BEGIN:VEVENT\r\nUID:g-001\r\nDTSTART;VALUE=DATE:20250110\r\nDTEND;VALUE=DATE:20250115\r\nSUMMARY:Direct booking\r\nEND:VEVENT\r\n`
    );
    const merged = [...parseICalEvents(feed1), ...parseICalEvents(feed2)];
    expect(merged).toHaveLength(2);
    expect(merged[1].uid).toBe("g-001");
  });
});

// ── buildAnonymousFeed ────────────────────────────────────────────────────────

describe("buildAnonymousFeed", () => {
  it("sets SUMMARY to Réservé when no parenthetical", () => {
    const events = parseICalEvents(
      wrap(
        `BEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20250101\r\nDTEND;VALUE=DATE:20250105\r\nSUMMARY:Reservation\r\nEND:VEVENT\r\n`
      )
    );
    const ics = buildAnonymousFeed(events);
    expect(ics).toContain("SUMMARY:Réservé\r\n");
    expect(ics).not.toContain("SUMMARY:Reservation");
  });

  it("appends parenthetical from original SUMMARY", () => {
    const events = parseICalEvents(
      wrap(
        `BEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20250101\r\nDTEND;VALUE=DATE:20250105\r\nSUMMARY:Reserved (deposit $200)\r\nEND:VEVENT\r\n`
      )
    );
    const ics = buildAnonymousFeed(events);
    expect(ics).toContain("SUMMARY:Réservé (deposit $200)");
    expect(ics).not.toContain("Reserved");
  });

  it("preserves DESCRIPTION including parentheses", () => {
    const events = parseICalEvents(
      wrap(
        `BEGIN:VEVENT\r\nUID:b\r\nDTSTART;VALUE=DATE:20250201\r\nDTEND;VALUE=DATE:20250205\r\nDESCRIPTION:Note (deposit: $200)\r\nEND:VEVENT\r\n`
      )
    );
    const ics = buildAnonymousFeed(events);
    expect(ics).toContain("DESCRIPTION:Note (deposit: $200)");
  });

  it("omits DESCRIPTION when not present", () => {
    const events = parseICalEvents(wrap(event("20250101", "20250105")));
    const ics = buildAnonymousFeed(events);
    expect(ics).not.toContain("DESCRIPTION:");
  });

  it("produces valid iCal structure", () => {
    const events = parseICalEvents(wrap(event("20250101", "20250105")));
    const ics = buildAnonymousFeed(events);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("END:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("DTSTART;VALUE=DATE:20250101");
    expect(ics).toContain("DTEND;VALUE=DATE:20250105");
  });

  it("produces an empty but valid calendar when no events", () => {
    const ics = buildAnonymousFeed([]);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("END:VCALENDAR");
    expect(ics).not.toContain("BEGIN:VEVENT");
  });
});
