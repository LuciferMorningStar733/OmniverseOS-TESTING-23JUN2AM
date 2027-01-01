import React, { useEffect, useState, useRef } from "react";
import {getAuthToken,memoryBoardApi} from "../lib/api";
import {useScopedWorkspaceRead} from "../lib/useScopedWorkspaceRead";
import {operationId} from "../lib/taskBoardEvidence";
import {memoryFields,validMemoryFields,normalizeMemoryBoard,normalizeLegacyMemoryBoard,memoryCreateReceipt,memoryPatchReceipt,changeSet,memoryStats,normalizeMemoryTimeline} from "../lib/memoryBoardEvidence";

const CATEGORIES = ["All", "Personal", "Preferences", "Devices", "Vehicles", "Projects", "Work", "Contacts", "Locations", "Other"];
const CATEGORY_ICONS = {
  All: "fa-brain",
  Personal: "fa-user",
  Preferences: "fa-sliders",
  Devices: "fa-laptop",
  Vehicles: "fa-car",
  Projects: "fa-code-branch",
  Work: "fa-briefcase",
  Contacts: "fa-address-book",
  Locations: "fa-location-dot",
  Other: "fa-tag",
};

const IMPORTANCE_LABELS = ["Low", "Medium", "High", "Critical"];
function importanceLabel(score) {
  if (score >= 0.85) return "Critical";
  if (score >= 0.65) return "High";
  if (score >= 0.4) return "Medium";
  return "Low";
}
function importanceColor(score) {
  if (score >= 0.85) return "#FF003C";
  if (score >= 0.65) return "#F59E0B";
  if (score >= 0.4) return "#00F0FF";
  return "rgba(255,255,255,0.35)";
}

const readMemory=async(scope,signal)=>{
  try{return normalizeMemoryBoard(await memoryBoardApi.list(scope,signal));}
  catch(error){
    if(![404,405].includes(error?.response?.status)||signal?.aborted||scope!==getAuthToken())throw error;
    return normalizeLegacyMemoryBoard(await memoryBoardApi.legacyList(scope,signal));
  }
};
const readTimeline=async(scope,signal)=>normalizeMemoryTimeline(await memoryBoardApi.timeline(scope,signal));
const dateText=d=>d===null?"Unknown":new Date(d).toLocaleDateString();

function MemoryCard({ mem, onEdit, onDelete, onTogglePin, onToggleNeverForget, disabled }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      style={{
        background: mem.never_forget
          ? "rgba(255,0,60,0.06)"
          : mem.pinned
          ? "rgba(0,240,255,0.06)"
          : "rgba(255,255,255,0.03)",
        border: mem.never_forget
          ? "1px solid rgba(255,0,60,0.3)"
          : mem.pinned
          ? "1px solid rgba(0,240,255,0.25)"
          : "1px solid rgba(255,255,255,0.08)",
        borderRadius: 10,
        padding: "12px 14px",
        transition: "all 0.15s",
        cursor: "pointer",
        position: "relative",
      }}
      onClick={() => setExpanded(e => !e)}
    >
      {/* Top row */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {mem.pinned && (
              <i className="fa-solid fa-thumbtack" style={{ fontSize: 9, color: "#00F0FF" }} />
            )}
            {mem.never_forget && (
              <i className="fa-solid fa-infinity" style={{ fontSize: 9, color: "#FF003C" }} />
            )}
            <button type="button" aria-expanded={expanded} onClick={e=>{e.stopPropagation();setExpanded(v=>!v);}} style={{
              fontSize: 12, fontWeight: 600, color: "#E2E8F0",background:"transparent",border:0,textAlign:"left",
              fontFamily: "'Inter', sans-serif", wordBreak: "break-word",
            }}>
              {mem.title || mem.content.slice(0, 60)}
            </button>
          </div>
          {expanded && (
            <div style={{
              marginTop: 6, fontSize: 12.5, color: "rgba(255,255,255,0.7)",
              lineHeight: 1.55, wordBreak: "break-word",
            }}>
              {mem.content}
            </div>
          )}
          <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{
              fontSize: 9.5, fontFamily: "monospace",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 4, padding: "1px 6px", color: "rgba(255,255,255,0.45)",
            }}>
              <i className={`fa-solid ${CATEGORY_ICONS[mem.category] || "fa-tag"} mr-1`} style={{ fontSize: 8 }} />
              {mem.category}
            </span>
            <span style={{
              fontSize: 9.5, fontFamily: "monospace",
              color: importanceColor(mem.importance_score),
              border: `1px solid ${importanceColor(mem.importance_score)}40`,
              borderRadius: 4, padding: "1px 6px",
              background: `${importanceColor(mem.importance_score)}10`,
            }}>
              {importanceLabel(mem.importance_score)}
            </span>
            <span style={{ fontSize: 9, color: "rgba(255,255,255,0.25)", fontFamily: "monospace" }}>
              Created {dateText(mem.created_at)}
            </span>
            <span style={{fontSize:9,color:"rgba(255,255,255,0.35)"}}>Updated {dateText(mem.updated_at)}</span>
            <span style={{fontSize:9,color:"rgba(255,255,255,0.35)"}}>Last retrieved {mem.use_count===0?"Not yet":dateText(mem.last_used)}</span>
            <span style={{fontSize:9,color:"rgba(255,255,255,0.4)"}}>{mem.indexing==="keyword_only"?"Keyword matching":"Legacy indexing unverified"}</span>
          </div>
        </div>

        {/* Action buttons */}
        <div style={{ display: "flex", gap: 5, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
          <ActionBtn icon="fa-thumbtack" active={mem.pinned} activeColor="#00F0FF" title="Pin" disabled={disabled} onClick={() => onTogglePin(mem)} />
          <ActionBtn icon="fa-infinity" active={mem.never_forget} activeColor="#FF003C" title="Never forget" disabled={disabled} onClick={() => onToggleNeverForget(mem)} />
          <ActionBtn icon="fa-pen" title="Edit" disabled={disabled} onClick={() => onEdit(mem)} />
          <ActionBtn icon="fa-trash" title="Delete" disabled={disabled} onClick={() => onDelete(mem)} danger />
        </div>
      </div>
    </div>
  );
}

function ActionBtn({ icon, active, activeColor, title, onClick, danger, disabled }) {
  return (
    <button
      title={title} aria-label={title} disabled={disabled} aria-pressed={typeof active==="boolean"?active:undefined}
      onClick={onClick}
      style={{
        width: 26, height: 26, borderRadius: 6, border: "none",
        background: active ? `${activeColor}18` : "rgba(255,255,255,0.06)",
        color: active ? activeColor : danger ? "rgba(255,0,60,0.5)" : "rgba(255,255,255,0.35)",
        cursor: "pointer", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center",
        transition: "all 0.15s",
      }}
      onMouseEnter={e => {
        e.currentTarget.style.background = active ? `${activeColor}28` : danger ? "rgba(255,0,60,0.12)" : "rgba(255,255,255,0.1)";
        e.currentTarget.style.color = active ? activeColor : danger ? "#FF003C" : "rgba(255,255,255,0.7)";
      }}
      onMouseLeave={e => {
        e.currentTarget.style.background = active ? `${activeColor}18` : "rgba(255,255,255,0.06)";
        e.currentTarget.style.color = active ? activeColor : danger ? "rgba(255,0,60,0.5)" : "rgba(255,255,255,0.35)";
      }}
    >
      <i className={`fa-solid ${icon}`} />
    </button>
  );
}

function EditModal({ mem, onSave, onClose, busy, message, initial }) {
  const [form, setForm] = useState(initial||{
    title: mem?.title || "",
    content: mem?.content || "",
    category: mem?.category || "Other",
    importance_score: mem?.importance_score ?? 0.5,
    pinned: mem?.pinned || false,
    never_forget: mem?.never_forget || false,
  });

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
      background: "rgba(0,0,0,0.7)", backdropFilter: "blur(8px)",
    }} onClick={busy?undefined:onClose}>
      <div role="dialog" aria-label={mem?"Edit Memory":"New Memory"} aria-modal="true"
        onClick={e => e.stopPropagation()}
        style={{
          width: "min(480px, 95vw)", background: "rgba(8,10,18,0.98)",
          border: "1px solid rgba(0,240,255,0.2)", borderRadius: 14,
          padding: 24, boxShadow: "0 24px 60px rgba(0,0,0,0.8)",
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 700, color: "#00F0FF", marginBottom: 16, fontFamily: "monospace" }}>
          <i className="fa-solid fa-brain mr-2" /> {mem ? "Edit Memory" : "New Memory"}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", fontFamily: "monospace" }}>TITLE</label>
            <input
              aria-label="Memory title" maxLength={500} disabled={busy} value={form.title}
              onChange={e => set("title", e.target.value)}
              placeholder="Short label..."
              className="input-cyber"
              style={{ width: "100%", marginTop: 4, boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", fontFamily: "monospace" }}>CONTENT *</label>
            <textarea
              aria-label="Memory content" maxLength={4000} disabled={busy} value={form.content}
              onChange={e => set("content", e.target.value)}
              placeholder="The memorable fact..."
              rows={3}
              className="input-cyber"
              style={{ width: "100%", marginTop: 4, resize: "vertical", boxSizing: "border-box" }}
            />
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", fontFamily: "monospace" }}>CATEGORY</label>
              <select
                aria-label="Memory category" disabled={busy} value={form.category}
                onChange={e => set("category", e.target.value)}
                className="input-cyber"
                style={{ width: "100%", marginTop: 4 }}
              >
                {CATEGORIES.filter(c => c !== "All").map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", fontFamily: "monospace" }}>
                IMPORTANCE: {importanceLabel(form.importance_score)}
              </label>
              <input
                aria-label="Memory importance" disabled={busy} type="range" min={0} max={1} step={0.05}
                value={form.importance_score}
                onChange={e => set("importance_score", parseFloat(e.target.value))}
                style={{ width: "100%", marginTop: 10, accentColor: importanceColor(form.importance_score) }}
              />
            </div>
          </div>
          <div style={{ display: "flex", gap: 16 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12, color: "rgba(255,255,255,0.6)" }}>
              <input type="checkbox" disabled={busy} checked={form.pinned} onChange={e => set("pinned", e.target.checked)} style={{ accentColor: "#00F0FF" }} />
              <i className="fa-solid fa-thumbtack" style={{ color: "#00F0FF", fontSize: 10 }} /> Pin
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12, color: "rgba(255,255,255,0.6)" }}>
              <input type="checkbox" disabled={busy} checked={form.never_forget} onChange={e => set("never_forget", e.target.checked)} style={{ accentColor: "#FF003C" }} />
              <i className="fa-solid fa-infinity" style={{ color: "#FF003C", fontSize: 10 }} /> Never Forget
            </label>
          </div>
          <p className="text-xs text-slate-400">Manual content saves use keyword matching without external embedding. Changing title, content or category replaces any older embedding with keyword matching. Cortex may include retrieved memories in later AI requests; do not store credentials. Pin and Never Forget are preferences, not guarantees.</p>
          {message&&<p role="alert" className="text-xs text-amber-300">{message}</p>}
          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            <button
              disabled={busy||!validMemoryFields(form)} onClick={() => { if (validMemoryFields(form)) onSave(form); }}
              className="neon-btn primary"
              style={{ flex: 1 }}
            >
              <i className="fa-solid fa-floppy-disk mr-2" /> Save
            </button>
            <button disabled={busy} onClick={onClose} className="neon-btn" style={{ flex: 1 }}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}


const CATEGORY_COLORS = {
  Personal:    "#00F0FF",
  Preferences: "#A78BFA",
  Devices:     "#34D399",
  Vehicles:    "#F59E0B",
  Projects:    "#F97316",
  Work:        "#60A5FA",
  Contacts:    "#EC4899",
  Locations:   "#10B981",
  Other:       "rgba(255,255,255,0.35)",
};

const MONTH_LABELS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAY_LABELS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

function heatColor(count, max) {
  if (!count || count === 0) return "rgba(255,255,255,0.05)";
  const intensity = Math.min(1, count / Math.max(1, max));
  // Cyan gradient: very light → vivid cyan
  if (intensity < 0.25) return "rgba(0,240,255,0.18)";
  if (intensity < 0.5)  return "rgba(0,240,255,0.38)";
  if (intensity < 0.75) return "rgba(0,240,255,0.62)";
  return "rgba(0,240,255,0.90)";
}

function heatBorder(count, max) {
  if (!count || count === 0) return "rgba(255,255,255,0.07)";
  const intensity = Math.min(1, count / Math.max(1, max));
  if (intensity < 0.25) return "rgba(0,240,255,0.25)";
  return "rgba(0,240,255,0.50)";
}

function TimelineHeatmap({ data }) {
  const [tooltip, setTooltip] = React.useState(null); // {x, y, date, count}

  if (!data) return (
    <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", paddingTop: 30, fontSize: 13 }}>
      Timeline unavailable or incomplete. Refresh to retry.
    </div>
  );

  const { days, total_active_days, total_retrievals, max_count } = data;

  // Build 52-week grid (weeks = columns, days = rows Sun-Sat)
  // Pad start so first day aligns to correct weekday
  const firstDay = days.length > 0 ? new Date(days[0].date + "T12:00:00Z") : new Date();
  const startDow = firstDay.getUTCDay(); // 0=Sun

  // Build columns of 7 days each
  const paddedDays = [];
  for (let i = 0; i < startDow; i++) paddedDays.push(null); // empty leading cells
  for (const d of days) paddedDays.push(d);

  const weeks = [];
  for (let w = 0; w < Math.ceil(paddedDays.length / 7); w++) {
    weeks.push(paddedDays.slice(w * 7, w * 7 + 7));
  }

  // Month label positions: find first week of each month
  const monthLabels = [];
  for (let w = 0; w < weeks.length; w++) {
    const firstReal = weeks[w].find(d => d !== null);
    if (firstReal) {
      const d = new Date(firstReal.date + "T12:00:00Z");
      if (d.getUTCDate() <= 7) {
        monthLabels.push({ w, label: MONTH_LABELS[d.getUTCMonth()] });
      }
    }
  }

  const CELL = 10; // px per cell
  const GAP = 2;

  return (
    <div>
      {/* Summary stats */}
      <div style={{ display: "flex", gap: 20, marginBottom: 16, flexWrap: "wrap" }}>
        {[
          ["fa-calendar-check", total_active_days + " active days", "#00F0FF"],
          ["fa-brain",          total_retrievals + " total retrievals", "#A78BFA"],
          ["fa-fire-flame-curved", (max_count || 0) + " peak in one day", "#F97316"],
        ].map(([icon, label, color]) => (
          <div key={label} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11.5, fontFamily: "monospace" }}>
            <i className={"fa-solid " + icon} style={{ color, fontSize: 11 }} />
            <span style={{ color: "rgba(255,255,255,0.65)" }}>{label}</span>
          </div>
        ))}
      </div>

      {/* Grid */}
      <div role="group" aria-label="Daily recorded memory retrievals, UTC" style={{ overflowX: "auto", paddingBottom: 4 }}>
        <div style={{ display: "inline-flex", flexDirection: "column", gap: 0 }}>
          {/* Month labels row */}
          <div aria-hidden="true" style={{ display: "flex", gap: GAP, paddingLeft: 28, marginBottom: 2 }}>
            {weeks.map((_, w) => {
              const label = monthLabels.find(m => m.w === w);
              return (
                <div key={w} style={{
                  width: CELL, fontSize: 7.5, fontFamily: "monospace",
                  color: label ? "rgba(255,255,255,0.4)" : "transparent",
                  userSelect: "none", textAlign: "center", letterSpacing: 0,
                }}>
                  {label?.label || "·"}
                </div>
              );
            })}
          </div>

          {/* Day rows */}
          {[0, 1, 2, 3, 4, 5, 6].map(dow => (
            <div key={dow} style={{ display: "flex", alignItems: "center", gap: GAP, marginBottom: GAP }}>
              {/* Day label */}
              <div aria-hidden="true" style={{
                width: 22, fontSize: 7.5, fontFamily: "monospace",
                color: "rgba(255,255,255,0.25)", textAlign: "right",
                userSelect: "none", paddingRight: 4, flexShrink: 0,
              }}>
                {dow % 2 === 1 ? DAY_LABELS[dow] : ""}
              </div>
              {/* Week cells */}
              {weeks.map((week, w) => {
                const cell = week[dow];
                if (!cell) {
                  return <div key={w} aria-hidden="true" style={{ width: CELL, height: CELL, borderRadius: 2 }} />;
                }
                const bgColor = heatColor(cell.count, max_count);
                const bdColor = heatBorder(cell.count, max_count);
                const dateLabel = new Date(cell.date + "T12:00:00Z").toLocaleDateString(undefined, {
                  month: "short", day: "numeric", year: "numeric", timeZone:"UTC",
                });
                return (
                  <div
                    key={w}
                    role="img"
                    aria-label={`${dateLabel} · ${cell.count} recorded retrieval${cell.count === 1 ? "" : "s"}`}
                    style={{
                      width: CELL, height: CELL, borderRadius: 2,
                      background: bgColor,
                      border: "1px solid " + bdColor,
                      cursor: cell.count > 0 ? "pointer" : "default",
                      boxShadow: cell.count > 0 ? "0 0 4px " + bgColor : "none",
                      transition: "transform 0.1s, box-shadow 0.1s",
                      flexShrink: 0,
                    }}
                    onMouseEnter={e => {
                      if (cell.count > 0) {
                        e.currentTarget.style.transform = "scale(1.4)";
                        e.currentTarget.style.zIndex = "10";
                      }
                      const rect = e.currentTarget.getBoundingClientRect();
                      setTooltip({ x: rect.left, y: rect.top, date: dateLabel, count: cell.count });
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.transform = "scale(1)";
                      e.currentTarget.style.zIndex = "auto";
                      setTooltip(null);
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Legend */}
      <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 10, fontSize: 9, fontFamily: "monospace", color: "rgba(255,255,255,0.3)" }}>
        <span>Less</span>
        {[0, 0.2, 0.45, 0.7, 1.0].map((v, i) => (
          <div key={i} aria-hidden="true" style={{
            width: 9, height: 9, borderRadius: 2,
            background: heatColor(v * 5, 5),
            border: "1px solid " + heatBorder(v * 5, 5),
          }} />
        ))}
        <span>More</span>
      </div>

      {/* Tooltip portal (fixed position) */}
      {tooltip && (
        <div style={{
          position: "fixed",
          left: tooltip.x + 14,
          top: tooltip.y - 36,
          background: "rgba(6,8,16,0.97)",
          border: "1px solid rgba(0,240,255,0.3)",
          borderRadius: 8,
          padding: "5px 10px",
          fontSize: 11,
          fontFamily: "monospace",
          color: "#E2E8F0",
          zIndex: 99999,
          pointerEvents: "none",
          boxShadow: "0 8px 24px rgba(0,0,0,0.7)",
          whiteSpace: "nowrap",
        }}>
          <span style={{ color: "#00F0FF", fontWeight: 700 }}>{tooltip.count} retrieval{tooltip.count !== 1 ? "s" : ""}</span>
          {" · "}{tooltip.date}
        </div>
      )}
    </div>
  );
}


function StrengthGraph({onClose,snapshot}) {
  const stats=memoryStats(snapshot);
  const [view,setView]=React.useState("top");
  const {value:timeline,status:timelineStatus,refresh:refreshTimeline}=useScopedWorkspaceRead(readTimeline);
  const loading=view==="timeline"&&timelineStatus==="loading";

  const maxUses = stats?.top_by_usage?.[0]?.use_count || 1;

  const catEntries = stats
    ? Object.entries(stats.by_category)
        .sort((a, b) => b[1].uses - a[1].uses)
    : [];
  const maxCatUses = catEntries[0]?.[1]?.uses || 1;

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
      background: "rgba(0,0,0,0.75)", backdropFilter: "blur(10px)",
    }} onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: "min(560px, 96vw)", maxHeight: "80vh",
          background: "rgba(6,8,16,0.98)",
          border: "1px solid rgba(0,240,255,0.2)", borderRadius: 16,
          display: "flex", flexDirection: "column",
          boxShadow: "0 32px 80px rgba(0,0,0,0.85), 0 0 40px rgba(0,240,255,0.05)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div style={{
          padding: "16px 20px", borderBottom: "1px solid rgba(255,255,255,0.08)",
          display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0,
        }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#00F0FF", fontFamily: "'JetBrains Mono', monospace" }}>
              <i className="fa-solid fa-chart-bar mr-2" style={{ fontSize: 13 }} />
              Memory Strength
            </div>
            {stats && (
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", fontFamily: "monospace", marginTop: 2 }}>
                {stats.total} {stats.partial?"shown":""} memories · {stats.total_uses} {stats.partial?"known retrievals in shown records":"recorded retrievals by Cortex"}
              </div>
            )}
          </div>
          <button onClick={onClose} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 8, color: "rgba(255,255,255,0.5)", width: 30, height: 30,
            cursor: "pointer", fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        {/* View toggle */}
        <div style={{
          padding: "10px 20px", borderBottom: "1px solid rgba(255,255,255,0.06)",
          display: "flex", gap: 6, flexShrink: 0,
        }}>
          {[["top", "fa-ranking-star", "Most Used"], ["categories", "fa-layer-group", "By Category"], ["timeline", "fa-calendar-days", "Timeline"]].map(([v, icon, label]) => (
            <button
              key={v}
              onClick={() => setView(v)}
              style={{
                padding: "5px 12px", borderRadius: 8, fontSize: 11,
                fontFamily: "'JetBrains Mono', monospace",
                background: view === v ? "rgba(0,240,255,0.12)" : "rgba(255,255,255,0.04)",
                border: view === v ? "1px solid rgba(0,240,255,0.3)" : "1px solid rgba(255,255,255,0.08)",
                color: view === v ? "#00F0FF" : "rgba(255,255,255,0.45)",
                cursor: "pointer", display: "flex", alignItems: "center", gap: 6,
              }}
            >
              <i className={"fa-solid " + icon} style={{ fontSize: 9 }} />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
          {loading ? (
            <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", paddingTop: 40, fontSize: 13 }}>
              <i className="fa-solid fa-brain fa-pulse mr-2" /> Loading memory stats...
            </div>
          ) : view === "timeline" ? (
            timelineStatus==="loaded"?<><p className="text-xs text-slate-400 mb-2">364 calendar days in UTC · recorded retrievals</p><TimelineHeatmap data={timeline}/></>:<><p role="alert">Timeline unavailable or incomplete.</p><button className="neon-btn" onClick={()=>refreshTimeline(true)}>Retry timeline</button></>
          ) : !stats ? <p role="alert">Memory statistics unavailable.</p> : view === "top" ? (
            <>
              {stats?.top_by_usage?.length === 0 ? (
                <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", paddingTop: 30, fontSize: 13 }}>
                  {stats.partial?"No known retrievals in shown records; snapshot incomplete.":"No recorded memory retrievals yet."}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {stats.top_by_usage.map((m, i) => {
                    const pct = Math.max(4, (m.use_count / maxUses) * 100);
                    const color = CATEGORY_COLORS[m.category] || "#00F0FF";
                    return (
                      <div key={m.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, flex: 1, minWidth: 0 }}>
                            <span style={{
                              fontSize: 9, fontFamily: "monospace", color: "rgba(255,255,255,0.3)",
                              width: 16, textAlign: "right", flexShrink: 0,
                            }}>#{i + 1}</span>
                            <span style={{
                              fontSize: 11.5, color: "#E2E8F0", fontFamily: "'Inter', sans-serif",
                              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                            }}>
                              {m.never_forget && <i className="fa-solid fa-infinity mr-1" style={{ color: "#FF003C", fontSize: 8 }} />}
                              {m.pinned && <i className="fa-solid fa-thumbtack mr-1" style={{ color: "#00F0FF", fontSize: 8 }} />}
                              {m.title}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, marginLeft: 8 }}>
                            <span style={{
                              fontSize: 9, fontFamily: "monospace",
                              background: color + "18",
                              border: "1px solid " + color + "40",
                              borderRadius: 4, padding: "1px 5px",
                              color: color,
                            }}>{m.category}</span>
                            <span style={{
                              fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
                              color: color, fontWeight: 700, minWidth: 28, textAlign: "right",
                            }}>
                              {m.use_count}×
                            </span>
                          </div>
                        </div>
                        {/* Bar */}
                        <div style={{
                          height: 6, borderRadius: 3,
                          background: "rgba(255,255,255,0.06)", overflow: "hidden",
                          marginLeft: 23,
                        }}>
                          <div style={{
                            height: "100%", width: pct + "%",
                            borderRadius: 3,
                            background: "linear-gradient(90deg, " + color + "cc, " + color + "60)",
                            boxShadow: "0 0 8px " + color + "50",
                            transition: "width 0.5s cubic-bezier(0.4,0,0.2,1)",
                          }} />
                        </div>
                        {m.last_used && (
                          <div style={{ fontSize: 9, color: "rgba(255,255,255,0.22)", fontFamily: "monospace", marginLeft: 23 }}>
                            Last used {new Date(m.last_used).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            /* Category breakdown */
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {catEntries.length === 0 ? (
                <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", paddingTop: 30, fontSize: 13 }}>
                  {stats.partial?"No shown records; snapshot incomplete.":"No memories yet."}
                </div>
              ) : catEntries.map(([cat, d]) => {
                const color = CATEGORY_COLORS[cat] || "#00F0FF";
                const pct = (d.uses / maxCatUses) * 100;
                const memPct = (d.count / (stats?.total || 1)) * 100;
                return (
                  <div key={cat} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <i className={"fa-solid " + (CATEGORY_ICONS[cat] || "fa-tag")} style={{ color, fontSize: 10, width: 14, textAlign: "center" }} />
                        <span style={{ fontSize: 12, color: "#E2E8F0", fontFamily: "'Inter', sans-serif" }}>{cat}</span>
                      </div>
                      <div style={{ display: "flex", gap: 14, fontSize: 10.5, fontFamily: "monospace" }}>
                        <span style={{ color: "rgba(255,255,255,0.4)" }}>{d.count} memories</span>
                        <span style={{ color }}>{d.uses}× recorded{d.unknown?" (unknown counts exist)":""}</span>
                      </div>
                    </div>
                    {/* Dual bars: memory count + usage */}
                    <div style={{ paddingLeft: 22, display: "flex", flexDirection: "column", gap: 3 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ width: 36, fontSize: 8.5, fontFamily: "monospace", color: "rgba(255,255,255,0.25)", flexShrink: 0 }}>count</div>
                        <div style={{ flex: 1, height: 5, borderRadius: 3, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                          <div style={{ height: "100%", width: memPct + "%", borderRadius: 3, background: color + "60" }} />
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ width: 36, fontSize: 8.5, fontFamily: "monospace", color: "rgba(255,255,255,0.25)", flexShrink: 0 }}>used</div>
                        <div style={{ flex: 1, height: 5, borderRadius: 3, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                          <div style={{
                            height: "100%", width: pct + "%", borderRadius: 3,
                            background: "linear-gradient(90deg, " + color + ", " + color + "80)",
                            boxShadow: "0 0 6px " + color + "40",
                          }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer hint */}
        <div style={{
          padding: "10px 20px", borderTop: "1px solid rgba(255,255,255,0.06)",
          fontSize: 9.5, color: "rgba(255,255,255,0.22)", fontFamily: "monospace", flexShrink: 0,
        }}>
          Strength = recorded Cortex retrievals, not relevance or proof of use in an answer.
        </div>
      </div>
    </div>
  );
}
const identityStorageEvent=e=>e?.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue));
export default function Memory(){
  // An A→B→A cross-tab transition can arrive after the token returned.
  // A fresh mounted workspace cannot retain old drafts or graph state.
  const [revision,setRevision]=useState(0);
  useEffect(()=>{const changed=e=>{if(identityStorageEvent(e))setRevision(n=>n+1);};window.addEventListener("storage",changed);return()=>window.removeEventListener("storage",changed);},[]);
  return <MemorySession key={revision}/>;
}
function MemorySession(){
  const state=useScopedWorkspaceRead(readMemory);
  return <MemoryWorkspace key={state.scopeVersion} state={state}/>;
}
function MemoryWorkspace({state}){
  const {scope,value,status,refresh}=state;
  const memories=value?.items||[],loading=status==="loading",unavailable=status==="unavailable";
  const incomplete=!!value&&(value.hasMore||value.invalid>0);
  const [activeCategory,setActiveCategory]=useState("All"),[search,setSearch]=useState("");
  const [editTarget,setEditTarget]=useState(null),[showAddModal,setShowAddModal]=useState(false),[showStrength,setShowStrength]=useState(false);
  const [confirm,setConfirm]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[notice,setNotice]=useState("");
  const active=useRef(null),attempt=useRef(null),alive=useRef(true);
  useEffect(()=>{
    alive.current=true;
    const invalidate=e=>{if(identityStorageEvent(e)||getAuthToken()!==scope){active.current?.abort();active.current=null;attempt.current=null;}};
    window.addEventListener("omniverse:auth-changed",invalidate);window.addEventListener("storage",invalidate);
    return()=>{alive.current=false;active.current?.abort();active.current=null;window.removeEventListener("omniverse:auth-changed",invalidate);window.removeEventListener("storage",invalidate);};
  },[scope]);
  useEffect(()=>setConfirm(null),[value]);
  const blocked=busy||status!=="loaded"||!scope||!value||value.legacy;
  const filtered=memories.filter(m=>(activeCategory==="All"||m.category===activeCategory)&&
    (!search||m.content.toLowerCase().includes(search.toLowerCase())||m.title.toLowerCase().includes(search.toLowerCase())));
  const current=ctrl=>alive.current&&active.current===ctrl&&!ctrl.signal.aborted&&scope===getAuthToken();
  async function mutate(work,verify,done){
    if(blocked||active.current||scope!==getAuthToken())return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setMessage("");setNotice("");
    try{
      const receipt=await work(ctrl.signal);
      if(!current(ctrl))return;
      if(!verify(receipt))throw Error("Unconfirmed receipt");
      done?.();setNotice("Memory change confirmed");
      await refresh(true);
    }catch{if(current(ctrl)){setMessage("Change not confirmed. Refresh and check the record before retrying.");await refresh(true);}}
    finally{if(active.current===ctrl){active.current=null;if(alive.current&&scope===getAuthToken())setBusy(false);}}
  }
  const closeEditor=()=>{if(busy)return;setShowAddModal(false);setEditTarget(null);};
  const handleSave=form=>{
    if(blocked||active.current||!validMemoryFields(form))return;
    if(editTarget){
      const payload=changeSet(editTarget,form);
      if(!Object.keys(payload.changes).length){closeEditor();return;}
      return mutate(signal=>memoryBoardApi.patch(editTarget.id,payload,scope,signal),
        r=>memoryPatchReceipt(r,editTarget.id,payload.changes),()=>{setEditTarget(null);setShowAddModal(false);});
    }
    const fields=memoryFields(form),signature=JSON.stringify(fields);
    if(attempt.current&&attempt.current.signature!==signature){setMessage("An earlier save is unconfirmed. Check Memory and retry the original details first.");return;}
    try{if(!attempt.current)attempt.current={signature,fields,id:operationId()};}
    catch{setMessage("Secure memory operation identity unavailable; no request sent.");return;}
    const payload={...fields,operation_id:attempt.current.id};
    return mutate(signal=>memoryBoardApi.create(payload,scope,signal),r=>memoryCreateReceipt(r,fields,payload.operation_id),()=>{attempt.current=null;setShowAddModal(false);});
  };
  const toggle=(mem,field)=>{
    const changes={[field]:!mem[field]},expected={[field]:mem[field]};
    return mutate(signal=>memoryBoardApi.patch(mem.id,{expected,changes},scope,signal),r=>memoryPatchReceipt(r,mem.id,changes));
  };
  const handleDelete=()=>{
    const target=confirm;
    if(!target||blocked||!memories.some(m=>m.id===target.id))return;
    return mutate(signal=>memoryBoardApi.remove(target.id,{expected:memoryFields(target)},scope,signal),
      r=>r?.ok===true&&r.id===target.id,()=>setConfirm(null));
  };

  const pinnedCount = memories.filter(m => m.pinned).length;
  const neverForgetCount = memories.filter(m => m.never_forget).length;

  return (
    <div className="flex flex-col sm:flex-row h-full text-white" data-testid="memory-app">
      {/* Sidebar */}
      <div style={{
        width: 200, flexShrink: 0, borderRight: "1px solid rgba(255,255,255,0.08)",
        padding: "16px 10px", display: "flex", flexDirection: "column", gap: 4,
        overflowY: "auto",
      }} className="hidden sm:flex">
        <div style={{ fontFamily: "monospace", fontSize: 9.5, color: "rgba(0,240,255,0.5)", letterSpacing: "0.15em", marginBottom: 8, paddingLeft: 8 }}>
          // CORTEX MEMORY
        </div>

        {CATEGORIES.map(cat => {
          const count = cat === "All" ? memories.length : memories.filter(m => m.category === cat).length;
          return (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              style={{
                width: "100%", textAlign: "left", padding: "7px 10px", borderRadius: 8,
                background: activeCategory === cat ? "rgba(0,240,255,0.1)" : "transparent",
                border: activeCategory === cat ? "1px solid rgba(0,240,255,0.2)" : "1px solid transparent",
                color: activeCategory === cat ? "#00F0FF" : "rgba(255,255,255,0.55)",
                fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", gap: 8,
                transition: "all 0.12s",
              }}
            >
              <i className={`fa-solid ${CATEGORY_ICONS[cat]}`} style={{ fontSize: 11, width: 14, textAlign: "center" }} />
              <span style={{ flex: 1 }}>{cat}</span>
              {count > 0 && (
                <span style={{ fontSize: 9.5, fontFamily: "monospace", opacity: 0.5 }}>{count}</span>
              )}
            </button>
          );
        })}

        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", marginTop: 8, paddingTop: 8 }}>
          {pinnedCount > 0 && (
            <div style={{ fontSize: 10, color: "rgba(0,240,255,0.45)", fontFamily: "monospace", padding: "3px 10px" }}>
              <i className="fa-solid fa-thumbtack mr-1" /> {pinnedCount} pinned
            </div>
          )}
          {neverForgetCount > 0 && (
            <div style={{ fontSize: 10, color: "rgba(255,0,60,0.5)", fontFamily: "monospace", padding: "3px 10px" }}>
              <i className="fa-solid fa-infinity mr-1" /> {neverForgetCount} never forget
            </div>
          )}
        </div>
      </div>

      {/* Main content */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
        {/* Toolbar */}
        <div
          className="flex flex-wrap sm:flex-nowrap"
          style={{
            padding: "10px 14px", borderBottom: "1px solid rgba(255,255,255,0.08)",
            gap: 8, alignItems: "center", flexShrink: 0,
          }}
        >
          <div className="w-full sm:flex-1 sm:w-auto" style={{ position: "relative" }}>
            <i className="fa-solid fa-magnifying-glass" style={{
              position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)",
              fontSize: 11, color: "rgba(255,255,255,0.3)",
            }} />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search memories..."
              className="input-cyber"
              style={{ width: "100%", paddingLeft: 28, boxSizing: "border-box" }}
            />
          </div>
          <div className="flex w-full sm:w-auto" style={{ gap: 8 }}>
            <button
              disabled={status!=="loaded"} onClick={() => setShowStrength(true)}
              className="neon-btn flex-1 sm:flex-none"
              style={{ flexShrink: 0, whiteSpace: "nowrap" }}
              title="Memory Strength"
            >
              <i className="fa-solid fa-chart-bar mr-1" /> Strength
            </button>
            <button
              disabled={blocked} onClick={() => { setEditTarget(null);setMessage(""); setShowAddModal(true); }}
              className="neon-btn primary flex-1 sm:flex-none"
              style={{ flexShrink: 0, whiteSpace: "nowrap" }}
            >
              <i className="fa-solid fa-plus mr-1" /> Store
            </button>
            <button className="neon-btn" disabled={busy} aria-label="Refresh memories" onClick={()=>refresh(true)}>Refresh</button>
          </div>
        </div>
        {notice&&<p role="status" className="text-xs text-cyan-300 px-3 py-1">{notice}</p>}
        {message&&!showAddModal&&<p role="alert" className="text-xs text-amber-300 px-3 py-1">{message}</p>}
        {value?.legacy&&<p role="status" className="text-xs text-amber-300 px-3 py-1">Older memory server: read-only view. Updated backend required for confirmed local saves, edits and deletion.</p>}
        {incomplete&&<p role="status" className="text-xs text-amber-300 px-3 py-1">Partial snapshot: {value.hasMore?"showing up to 200 records. ":""}{value.invalid>0?`${value.invalid} invalid or ambiguous records omitted.`:""}</p>}
        {attempt.current&&!showAddModal&&<div className="px-3 py-1 text-xs text-amber-300">An earlier save remains unconfirmed. Check the records before retrying. <button className="neon-btn" disabled={blocked} onClick={()=>{setEditTarget(null);setShowAddModal(true);}}>Review original save</button> <button className="neon-btn" disabled={blocked} onClick={()=>{attempt.current=null;setNotice("Retry marker cleared after review; no stored record changed.");setMessage("");}}>Clear retry after checking records</button></div>}

        {/* Category tabs on mobile */}
        <div className="flex sm:hidden overflow-x-auto scrollbar-none" style={{ padding: "8px 12px 9px", gap: 6, borderBottom: "1px solid rgba(255,255,255,0.06)", flexShrink: 0 }}>
          {CATEGORIES.map(cat => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              style={{
                flexShrink: 0, padding: "4px 10px", borderRadius: 20, fontSize: 11,
                background: activeCategory === cat ? "rgba(0,240,255,0.12)" : "rgba(255,255,255,0.04)",
                border: activeCategory === cat ? "1px solid rgba(0,240,255,0.3)" : "1px solid rgba(255,255,255,0.08)",
                color: activeCategory === cat ? "#00F0FF" : "rgba(255,255,255,0.5)",
                cursor: "pointer",
              }}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Memory list */}
        <div style={{ flex: 1, overflowY: "auto", padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {loading ? (
            <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", paddingTop: 40, fontSize: 13 }}>
              <i className="fa-solid fa-brain fa-pulse mr-2" /> Loading memories...
            </div>
          ) : unavailable ? <div role="alert" className="text-center p-5">Memory unavailable. Check your connection or updated backend; no records were confirmed. <button className="neon-btn" onClick={()=>refresh(true)}>Retry</button></div>
          : filtered.length === 0 ? (
            <div style={{ textAlign: "center", color: "rgba(255,255,255,0.25)", paddingTop: 40, fontSize: 13 }}>
              {incomplete?"No matching records in this partial snapshot.":search?"No memories match your search.":`No memories in ${activeCategory}.`}
              <div style={{ marginTop: 8, fontSize: 11 }}>Store a memory explicitly to keep it in this workspace.</div>
            </div>
          ) : (
            filtered.map(mem => (
              <MemoryCard
                key={mem.id}
                mem={mem}
                disabled={blocked}
                onEdit={m=>{setEditTarget(m);setMessage("");setShowAddModal(true);}}
                onDelete={setConfirm}
                onTogglePin={m=>toggle(m,"pinned")}
                onToggleNeverForget={m=>toggle(m,"never_forget")}
              />
            ))
          )}
        </div>
      </div>

      {/* Strength Graph Modal */}
      {showStrength && (
        <StrengthGraph snapshot={value} onClose={()=>setShowStrength(false)}/>
      )}

      {confirm&&<div role="alertdialog" aria-label="Confirm memory deletion" aria-modal="true" className="fixed inset-0 z-[9999] bg-black/70 flex items-center justify-center p-4">
        <div className="p-5 bg-[#080a12] border border-red-400/40 rounded-xl max-w-md">
          <h3 className="font-heading font-bold">Delete this memory?</h3><p className="break-words py-2">{confirm.title||confirm.content.slice(0,60)}</p>
          <p className="text-xs text-slate-300">This removes the stored record, including if marked Never Forget.</p>
          <div className="flex gap-2 mt-3"><button className="neon-btn" disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button className="neon-btn" disabled={blocked} onClick={handleDelete}>Delete memory</button></div>
        </div>
      </div>}

      {/* Edit/Add Modal */}
      {showAddModal && (
        <EditModal
          mem={editTarget} initial={!editTarget?attempt.current?.fields:undefined}
          onSave={handleSave} busy={busy} message={message}
          onClose={closeEditor}
        />
      )}
    </div>
  );
}
