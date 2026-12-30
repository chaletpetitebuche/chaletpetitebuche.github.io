export interface DateRange {
  start: string; // YYYY-MM-DD inclusive
  end: string;   // YYYY-MM-DD exclusive (checkout day is available)
}

export interface ICalEvent {
  uid: string;
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD exclusive
  summary: string;
  description?: string;
}

function parseICalDate(value: string): string {
  // Handles "YYYYMMDD", "YYYYMMDDTHHMMSSZ", "YYYYMMDDTHHMMSS"
  const digits = value.replace(/[^0-9]/g, "").slice(0, 8);
  if (digits.length < 8) throw new Error(`Unparseable date: ${value}`);
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function unfold(ical: string): string {
  return ical
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "");
}

function parseProp(line: string): { name: string; value: string } | null {
  const colonIdx = line.indexOf(":");
  if (colonIdx === -1) return null;
  return {
    name: line.slice(0, colonIdx).split(";")[0].toUpperCase(),
    value: line.slice(colonIdx + 1),
  };
}

// RFC 5545 line folding: fold at 75 octets, continuation lines start with a space.
function foldLine(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 0) {
    parts.push(" " + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  return parts.join("\r\n");
}

export function parseICalRanges(ical: string): DateRange[] {
  const ranges: DateRange[] = [];
  let inEvent = false;
  let start: string | null = null;
  let end: string | null = null;

  for (const line of unfold(ical).split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      start = null;
      end = null;
    } else if (trimmed === "END:VEVENT") {
      if (inEvent && start && end) ranges.push({ start, end });
      inEvent = false;
    } else if (inEvent) {
      const prop = parseProp(trimmed);
      if (!prop) continue;
      try {
        if (prop.name === "DTSTART") start = parseICalDate(prop.value);
        else if (prop.name === "DTEND") end = parseICalDate(prop.value);
      } catch {
        // skip malformed dates
      }
    }
  }

  return ranges;
}

export function parseICalEvents(ical: string): ICalEvent[] {
  const events: ICalEvent[] = [];
  let inEvent = false;
  let uid: string | null = null;
  let start: string | null = null;
  let end: string | null = null;
  let summary = "";
  let description: string | undefined = undefined;

  for (const line of unfold(ical).split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      uid = null;
      start = null;
      end = null;
      summary = "";
      description = undefined;
    } else if (trimmed === "END:VEVENT") {
      if (inEvent && start && end) {
        events.push({ uid: uid ?? crypto.randomUUID(), start, end, summary, description });
      }
      inEvent = false;
    } else if (inEvent) {
      const prop = parseProp(trimmed);
      if (!prop) continue;
      try {
        if (prop.name === "DTSTART") start = parseICalDate(prop.value);
        else if (prop.name === "DTEND") end = parseICalDate(prop.value);
        else if (prop.name === "UID") uid = prop.value || null;
        else if (prop.name === "SUMMARY") summary = prop.value;
        else if (prop.name === "DESCRIPTION") description = prop.value || undefined;
      } catch {
        // skip malformed dates
      }
    }
  }

  return events;
}

export function buildAnonymousFeed(events: ICalEvent[]): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Chalet La Petite Buche//Availability//EN",
    "X-WR-CALNAME:Chalet La Petite Buche",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const ev of events) {
    const s = ev.start.replace(/-/g, "");
    const e = ev.end.replace(/-/g, "");
    lines.push("BEGIN:VEVENT");
    lines.push(foldLine(`UID:${ev.uid}`));
    lines.push(`DTSTART;VALUE=DATE:${s}`);
    lines.push(`DTEND;VALUE=DATE:${e}`);
    const parenMatch = ev.summary.match(/\(([^)]+)\)/);
    const anonSummary = parenMatch ? `Réservé (${parenMatch[1]})` : "Réservé";
    lines.push(foldLine(`SUMMARY:${anonSummary}`));
    if (ev.description) lines.push(foldLine(`DESCRIPTION:${ev.description}`));
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
