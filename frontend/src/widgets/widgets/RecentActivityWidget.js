import React, { useEffect, useState } from "react";
import { api } from "../../lib/api";

const SOURCES = [
  { path: "/notes", type: "note", fallback: "Note" },
  { path: "/tasks", type: "task", fallback: "Task" },
  { path: "/events", type: "event", fallback: "Event" },
];

function timeAgo(stamp, now) {
  if (stamp === null) return "Time unknown";
  if (stamp > now) return "Future timestamp";
  const m = Math.floor((now - stamp) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const TYPE_META = {
  note:  { icon: "fa-note-sticky", color: "#FCEE09" },
  task:  { icon: "fa-list-check",  color: "#00F0FF" },
  event: { icon: "fa-calendar",    color: "#FF003C" },
};

function makeSnapshot(results) {
  let available = 0;
  let partial = false;
  const sources = results.map((result, index) => {
    const source = SOURCES[index];
    const rows = result.status === "fulfilled" ? result.value?.data : null;
    if (!Array.isArray(rows)) {
      partial = true;
      return [];
    }
    available++;
    // The legacy list endpoints can return only their first 200 records.
    if (rows.length >= 200) partial = true;
    return rows.flatMap((row, position) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        partial = true;
        return [];
      }
      const stamp = typeof row.created_at === "string" && row.created_at.length <= 64
        ? Date.parse(row.created_at) : NaN;
      if (!Number.isFinite(stamp)) partial = true;
      const title = typeof row.title === "string" ? row.title.trim() : "";
      if (row.title != null && typeof row.title !== "string") partial = true;
      return [{
        key: `${source.type}:${position}`,
        type: source.type,
        label: title || source.fallback,
        stamp: Number.isFinite(stamp) ? stamp : null,
      }];
    });
  });
  return { status: available ? "loaded" : "unavailable", sources, partial };
}

export default function RecentActivityWidget() {
  const [snapshot, setSnapshot] = useState({ status: "loading", sources: [], partial: false });
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let alive = true;
    // The same three existing reads, handled independently. A bad source
    // cannot erase useful records returned by another source.
    Promise.allSettled(SOURCES.map(({ path }) => {
      try { return api.get(path); } catch (error) { return Promise.reject(error); }
    }))
      .then(results => {
        if (alive) setSnapshot(makeSnapshot(results));
      });
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const recentStamp = item => item.stamp !== null && item.stamp <= now ? item.stamp : -Infinity;
  const newestFirst = (a, b) => {
    const x = recentStamp(a), y = recentStamp(b);
    return x === y ? 0 : x > y ? -1 : 1;
  };
  const items = snapshot.sources
    .flatMap(source => [...source].sort(newestFirst).slice(0, 3))
    .sort(newestFirst).slice(0, 8);
  const incomplete = snapshot.status === "loaded" &&
    (snapshot.partial || snapshot.sources.some(source => source.some(item => item.stamp !== null && item.stamp > now)));
  const emptyMessage = snapshot.status === "loading" ? "Loading activity…" :
    snapshot.status === "unavailable" ? "Activity unavailable" :
    incomplete ? "No activity in loaded records" : "No recent activity";

  return (
    <div className="w-full h-full flex flex-col px-3 py-2 gap-1 select-none overflow-y-auto">
      {items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <span role="status" className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.2)" }}>{emptyMessage}</span>
        </div>
      ) : (
        items.map(item => {
          const meta = TYPE_META[item.type];
          return (
            <div key={item.key} className="flex items-center gap-2 py-1">
              <i
                aria-hidden="true"
                className={`fa-solid ${meta.icon} text-[10px] flex-shrink-0`}
                style={{ color: meta.color }}
              />
              <span className="text-[11px] font-mono flex-1 truncate" style={{ color: "rgba(255,255,255,0.65)" }}>
                {item.label}
              </span>
              <span className="text-[9px] font-mono flex-shrink-0" style={{ color: "rgba(255,255,255,0.2)" }}>
                {timeAgo(item.stamp, now)}
              </span>
            </div>
          );
        })
      )}
      {incomplete && <div role="status" className="text-[9px] font-mono text-amber-300">Activity may be incomplete</div>}
    </div>
  );
}
