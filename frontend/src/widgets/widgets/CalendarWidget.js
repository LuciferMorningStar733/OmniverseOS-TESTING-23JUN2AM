import React, { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { civilDate, normalizeLegacyCalendar, upcomingEvents } from "../../lib/calendarEvidence";

export default function CalendarWidget() {
  const [snapshot, setSnapshot] = useState({ status: "loading", value: null });
  const [today, setToday] = useState(() => new Date());
  const year  = today.getFullYear();
  const month = today.getMonth();

  useEffect(() => {
    let alive = true;
    api.get("/events").then((r) => {
      if (!alive) return;
      const value = normalizeLegacyCalendar(r.data);
      setSnapshot({ status: value ? "loaded" : "unavailable", value });
    }).catch(() => {
      if (alive) setSnapshot({ status: "unavailable", value: null });
    });
    // Advance local calendar and upcoming selection without adding network reads.
    const timer = setInterval(() => setToday(new Date()), 60000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  // Build mini-calendar grid
  const firstDay  = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const monthName = today.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const todayDay  = today.getDate();

  // Next upcoming event
  const { status, value } = snapshot;
  const incomplete = !!value && (value.hasMore || value.invalid > 0);
  const upcoming = upcomingEvents(value?.items || [], today)[0];

  return (
    <div className="w-full h-full flex flex-col px-3 py-2 gap-2 select-none">
      <div className="text-[11px] font-mono font-semibold" style={{ color: "rgba(255,255,255,0.5)" }}>
        {monthName}
      </div>

      {/* Day headers */}
      <div className="grid grid-cols-7 gap-0.5">
        {["S","M","T","W","T","F","S"].map((d, i) => (
          <div key={i} className="text-center text-[9px] font-mono" style={{ color: "rgba(255,255,255,0.2)" }}>
            {d}
          </div>
        ))}
        {cells.map((d, i) => (
          <div
            key={i}
            className="aspect-square flex items-center justify-center text-[10px] font-mono rounded-full"
            style={{
              color: d === todayDay ? "#000" : d ? "rgba(255,255,255,0.55)" : "transparent",
              background: d === todayDay ? "#00F0FF" : "transparent",
              boxShadow: d === todayDay ? "0 0 10px rgba(0,240,255,0.6)" : "none",
              fontWeight: d === todayDay ? 700 : 400,
            }}
          >
            {d || ""}
          </div>
        ))}
      </div>

      {/* Upcoming event */}
      {upcoming ? (
        <div
          className="px-2 py-1.5 rounded-lg text-[10px] font-mono"
          style={{ background: "rgba(255,0,60,0.1)", border: "1px solid rgba(255,0,60,0.2)", color: "#FF003C" }}
        >
          <i className="fa-solid fa-circle text-[6px] mr-1.5" />
          {upcoming.title}
          <span className="ml-1 opacity-50">{civilDate(upcoming.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
        </div>
      ) : (
        <div role="status" className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.2)" }}>
          {status === "loading" ? "Loading calendar…" : status === "unavailable" ? "Calendar unavailable" :
            incomplete ? "No upcoming events in loaded records" : "No upcoming events"}
        </div>
      )}
      {incomplete && <div role="status" className="text-[9px] font-mono text-amber-300">Calendar may be incomplete</div>}
    </div>
  );
}
