import React, { useState, useEffect, useRef, useCallback } from "react";

const WORKER_URL =
  process.env.GATSBY_WORKER_URL ||
  "https://chalet-availability.pierre-7a1.workers.dev";

const AIRBNB_FR = "https://fr.airbnb.ca/rooms/1413810727910339261";
const AIRBNB_EN = "https://airbnb.ca/rooms/1413810727910339261";

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isUnavailable(dateStr, unavailable) {
  return unavailable.some((r) => dateStr >= r.start && dateStr < r.end);
}

function getMonthDays(year, month) {
  const days = [];
  const d = new Date(year, month, 1);
  while (d.getMonth() === month) {
    days.push(formatDate(new Date(d)));
    d.setDate(d.getDate() + 1);
  }
  return days;
}

function MonthGrid({ year, month, unavailable, today, t, focusedDate, onFocus, onKeyDown }) {
  const days = getMonthDays(year, month);
  // Monday-first offset: Sunday=0 → offset 6, Monday=1 → offset 0, …
  const firstDow = new Date(year, month, 1).getDay();
  const offset = (firstDow + 6) % 7;
  const monthLabel = new Date(year, month, 1).toLocaleString(t.locale, {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="bg-base-100 rounded-xl p-4 shadow">
      <div className="text-center font-semibold capitalize mb-3 text-base-content">
        {monthLabel}
      </div>
      <div role="grid" aria-label={monthLabel} className="grid grid-cols-7 gap-y-1">
        {/* Day-of-week headers */}
        {t.days.map((d) => (
          <div
            key={d}
            role="columnheader"
            aria-label={d}
            className="text-center text-xs font-medium opacity-50 pb-1"
          >
            {d}
          </div>
        ))}
        {/* Empty cells for offset */}
        {Array(offset)
          .fill(null)
          .map((_, i) => (
            <div key={`pad-${i}`} role="gridcell" aria-hidden="true" />
          ))}
        {/* Day cells */}
        {days.map((dateStr) => {
          const isPast = dateStr < today;
          const unavail = !isPast && isUnavailable(dateStr, unavailable);
          const isFocused = dateStr === focusedDate;
          const dayNum = parseInt(dateStr.slice(8), 10);

          let cellClass =
            "text-center text-sm py-1 rounded focus:outline-none focus:ring-2 focus:ring-primary ";
          let ariaLabel = `${dateStr}`;

          if (isPast) {
            cellClass += "opacity-30 cursor-default";
            ariaLabel += ` — ${t.past}`;
          } else if (unavail) {
            cellClass +=
              "bg-error/20 text-error line-through cursor-not-allowed";
            ariaLabel += ` — ${t.unavailable}`;
          } else {
            cellClass += "bg-success/20 text-success";
            ariaLabel += ` — ${t.available}`;
          }

          return (
            <div
              key={dateStr}
              id={`cal-day-${dateStr}`}
              role="gridcell"
              tabIndex={isFocused ? 0 : -1}
              aria-label={ariaLabel}
              aria-disabled={unavail || isPast}
              className={cellClass}
              onFocus={() => onFocus(dateStr)}
              onKeyDown={(e) => onKeyDown(e, dateStr)}
            >
              {dayNum}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AvailabilityCalendar({ langKey, t }) {
  const [status, setStatus] = useState("loading"); // "loading" | "error" | "ok"
  const [unavailable, setUnavailable] = useState([]);
  const today = formatDate(new Date());

  // Build the list of 6 months to display
  const months = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months.push({ year: d.getFullYear(), month: d.getMonth() });
  }

  // Flat list of all navigable dates across the 6 months (not past)
  const navigableDates = months
    .flatMap(({ year, month }) => getMonthDays(year, month))
    .filter((d) => d >= today);

  const firstNavigable = navigableDates[0] ?? today;
  const [focusedDate, setFocusedDate] = useState(firstNavigable);

  useEffect(() => {
    let cancelled = false;
    fetch(WORKER_URL, {
      headers: { Origin: typeof window !== "undefined" ? window.location.origin : "" },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        if (!Array.isArray(data.unavailable)) throw new Error("Bad response");
        setUnavailable(data.unavailable);
        setStatus("ok");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => { cancelled = true; };
  }, []);

  const handleKeyDown = useCallback(
    (e, dateStr) => {
      const idx = navigableDates.indexOf(dateStr);
      let newIdx = -1;

      if (e.key === "ArrowRight") newIdx = idx + 1;
      else if (e.key === "ArrowLeft") newIdx = idx - 1;
      else if (e.key === "ArrowDown") newIdx = idx + 7;
      else if (e.key === "ArrowUp") newIdx = idx - 7;
      else return;

      e.preventDefault();
      newIdx = Math.max(0, Math.min(navigableDates.length - 1, newIdx));
      const target = navigableDates[newIdx];
      setFocusedDate(target);
      document.getElementById(`cal-day-${target}`)?.focus();
    },
    [navigableDates]
  );

  const airbnbUrl = langKey === "fr" ? AIRBNB_FR : AIRBNB_EN;

  return (
    <section className="py-16 bg-base-200" aria-label={t.calendar.title}>
      <div className="container mx-auto px-4">
        <div className="text-center mb-8">
          <h2 className="text-3xl font-bold text-primary">{t.calendar.title}</h2>
        </div>

        {/* Legend */}
        <div className="flex justify-center gap-6 mb-8 text-sm flex-wrap">
          <span className="flex items-center gap-2">
            <span className="inline-block w-4 h-4 rounded bg-success/20" aria-hidden="true" />
            {t.calendar.available}
          </span>
          <span className="flex items-center gap-2">
            <span className="inline-block w-4 h-4 rounded bg-error/20" aria-hidden="true" />
            {t.calendar.unavailable}
          </span>
        </div>

        {status === "loading" && (
          <div className="text-center py-16 opacity-60" aria-live="polite" aria-busy="true">
            {t.calendar.loading}
          </div>
        )}

        {status === "error" && (
          <div className="text-center py-16" aria-live="polite">
            <p className="mb-4 text-error">{t.calendar.error}</p>
            <a
              href={airbnbUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              {t.calendar.errorCta}
            </a>
          </div>
        )}

        {status === "ok" && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
              {months.map(({ year, month }) => (
                <MonthGrid
                  key={`${year}-${month}`}
                  year={year}
                  month={month}
                  unavailable={unavailable}
                  today={today}
                  t={t.calendar}
                  focusedDate={focusedDate}
                  onFocus={setFocusedDate}
                  onKeyDown={handleKeyDown}
                />
              ))}
            </div>

            <div className="text-center">
              <a
                href={airbnbUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-lg"
              >
                {t.hero.cta}
              </a>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
