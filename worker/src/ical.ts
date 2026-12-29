export interface DateRange {
  start: string; // YYYY-MM-DD inclusive
  end: string;   // YYYY-MM-DD exclusive (checkout day is available)
}

function parseICalDate(value: string): string {
  // Handles "YYYYMMDD", "YYYYMMDDTHHMMSSZ", "YYYYMMDDTHHMMSS"
  const digits = value.replace(/[^0-9]/g, "").slice(0, 8);
  if (digits.length < 8) throw new Error(`Unparseable date: ${value}`);
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

export function parseICalRanges(ical: string): DateRange[] {
  const ranges: DateRange[] = [];

  // Unfold RFC 5545 continuation lines, normalise line endings
  const text = ical
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "");

  let inEvent = false;
  let start: string | null = null;
  let end: string | null = null;

  for (const line of text.split("\n")) {
    const trimmed = line.trim();

    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      start = null;
      end = null;
    } else if (trimmed === "END:VEVENT") {
      if (inEvent && start && end) {
        ranges.push({ start, end });
      }
      inEvent = false;
    } else if (inEvent) {
      // Property name is everything before the first ':' or ';'
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx === -1) continue;
      const propName = trimmed.slice(0, colonIdx).split(";")[0].toUpperCase();
      const propValue = trimmed.slice(colonIdx + 1);

      try {
        if (propName === "DTSTART") start = parseICalDate(propValue);
        else if (propName === "DTEND") end = parseICalDate(propValue);
      } catch {
        // skip malformed dates
      }
    }
  }

  return ranges;
}
