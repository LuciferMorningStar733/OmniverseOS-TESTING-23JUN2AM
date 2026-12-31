import React, { useEffect, useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { taskBoardApi, getAuthToken } from "../lib/api";
import { useScopedWorkspaceRead } from "../lib/useScopedWorkspaceRead";
import { normalizeTaskBoard, createReceipt, moveReceipt, operationId, TASK_STATES } from "../lib/taskBoardEvidence";

/* ─────────────────────────────────────────────────────────────────────────────
   Column definitions
   ───────────────────────────────────────────────────────────────────────────── */
const COLS = [
  { id: "todo",  name: "Todo",        color: "#94A3B8", icon: "fa-circle-dashed",  bg: "rgba(148,163,184,0.08)" },
  { id: "doing", name: "In Progress", color: "#FCEE09", icon: "fa-spinner",        bg: "rgba(252,238,9,0.07)"   },
  { id: "done",  name: "Done",        color: "#39FF14", icon: "fa-circle-check",   bg: "rgba(57,255,20,0.07)"   },
];

/* ─────────────────────────────────────────────────────────────────────────────
   Task card
   ───────────────────────────────────────────────────────────────────────────── */
function TaskCard({ task, cols, onMove, onDelete, busy }) {
  const [hovering, setHovering] = useState(false);
  const otherCols = cols.filter((c) => c.id !== task.status);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.93, y: 6 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      data-testid={`task-card-${task.id}`}
      className="relative rounded-xl p-3 cursor-default"
      style={{
        background: hovering ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.025)",
        border: `1px solid ${hovering ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.05)"}`,
        transition: "background 0.18s, border-color 0.18s",
      }}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
    >
      {/* Title + delete */}
      <div className="flex items-start gap-2 mb-2.5">
        <p className="text-[13px] leading-snug flex-1 break-words text-white/90">{task.title}</p>
        <motion.button
          whileTap={{ scale: 0.85 }}
          onClick={() => onDelete(task)}
          disabled={busy}
          aria-label={`Delete task: ${task.title}`}
          className="flex-shrink-0 min-w-[32px] min-h-[32px] sm:w-6 sm:h-6 rounded-md flex items-center justify-center mt-0.5 focus:outline-none focus:ring-2 focus:ring-red-500/50"
          style={{
            color: "#FF003C",
            opacity: hovering ? 1 : 0.7,
            transition: "opacity 0.15s",
            background: "rgba(255,0,60,0.12)",
          }}
          title="Delete task"
        >
          <i className="fa-solid fa-xmark text-[11px]" />
        </motion.button>
      </div>

      {task.description && <p className="text-[11px] leading-relaxed break-words text-white/55 mb-2">{task.description}</p>}

      {/* Move buttons */}
      <div
        className="flex flex-wrap gap-1.5"
        style={{
          opacity: hovering ? 1 : 0.85,
          transform: hovering ? "translateY(0)" : "translateY(1px)",
          transition: "opacity 0.18s, transform 0.18s",
        }}
      >
        {otherCols.map((col) => (
          <motion.button
            key={col.id}
            whileTap={{ scale: 0.92 }}
            onClick={() => onMove(task, col.id)}
            disabled={busy || !task.status_editable}
            aria-label={`Move task to ${col.name}: ${task.title}`}
            className="flex items-center gap-1 text-[11px] font-mono rounded-lg px-2.5 py-1.5 min-h-[36px] sm:min-h-0 focus:outline-none focus:ring-2 focus:ring-white/20"
            style={{
              color: col.color,
              background: `${col.color}14`,
              border: `1px solid ${col.color}30`,
              letterSpacing: "0.03em",
              touchAction: "manipulation",
            }}
          >
            <i className={`fa-solid ${col.icon} text-[9px]`} />
            {col.name}
          </motion.button>
        ))}
      </div>
    </motion.div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Column header
   ───────────────────────────────────────────────────────────────────────────── */
function ColHeader({ col, count }) {
  return (
    <div
      className="px-4 py-3 flex items-center justify-between flex-shrink-0"
      style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="flex items-center gap-2">
        <i className={`fa-solid ${col.icon} text-[11px]`} style={{ color: col.color }} />
        <span className="font-mono text-[11px] uppercase tracking-widest text-white/70">{col.name}</span>
      </div>
      <AnimatePresence mode="popLayout">
        <motion.span
          key={count===null?"unknown":count}
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.7, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="font-mono text-xs font-bold rounded-lg px-2 py-0.5"
          style={{
            background: count > 0 ? `${col.color}18` : "rgba(255,255,255,0.04)",
            color: count > 0 ? col.color : "#475569",
            minWidth: 24, textAlign: "center",
          }}
        >
          {count===null?"—":count}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Empty column with Apple-level explanatory state
   ───────────────────────────────────────────────────────────────────────────── */
function EmptyCol({ col, incomplete }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex flex-col items-center justify-center gap-2.5 py-8 px-4 text-center"
    >
      <div
        className="w-10 h-10 rounded-2xl flex items-center justify-center"
        style={{ background: col.bg, border: `1px solid ${col.color}25` }}
      >
        <i className={`fa-solid ${col.icon} text-sm`} style={{ color: col.color, opacity: 0.7 }} />
      </div>
      <div>
        <div className="text-xs font-semibold text-white/80 mb-0.5">
          {incomplete?"No loaded tasks in this column":col.id === "todo" ? "No Tasks Pending" : col.id === "doing" ? "Nothing In Progress" : "No Completed Tasks"}
        </div>
        <div className="text-[11px] text-white/45 max-w-[200px] leading-relaxed">
          {incomplete?"More records may exist outside this view.":col.id === "todo"
            ? "Create your first task above to start tracking workflow priorities."
            : col.id === "doing"
            ? "Move active tasks here to focus your daily execution."
            : "Completed tasks are retained as workspace records."
          }
        </div>
      </div>
    </motion.div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Tasks
   ───────────────────────────────────────────────────────────────────────────── */
export default function Tasks(){
  const read=useCallback(async(scope,signal)=>normalizeTaskBoard(await taskBoardApi.list(scope,signal)),[]);
  const {value,scope,status,refresh,scopeVersion}=useScopedWorkspaceRead(read);
  useEffect(()=>{const changed=()=>refresh(true);window.addEventListener("cortex:tasks-changed",changed);return()=>window.removeEventListener("cortex:tasks-changed",changed);},[refresh]);
  return <TaskBoard key={scopeVersion} snapshot={value} scope={scope} loadStatus={status} refresh={refresh}/>;
}
const UNKNOWN_COL={id:"legacy",name:"Needs classification",color:"#A78BFA",icon:"fa-question-circle",bg:"rgba(167,139,250,0.08)"};
function TaskBoard({snapshot,scope,loadStatus,refresh}) {
  const [newTitle,setNewTitle]=useState("");
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(null),[confirm,setConfirm]=useState(null);
  const active=useRef(null),attempt=useRef(null),alive=useRef(true);
  useEffect(()=>{setConfirm(null);},[snapshot]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();active.current=null;};},[]);
  const tasks=snapshot?.items??[],loading=loadStatus==="loading",loadErr=loadStatus==="unavailable",blocked=busy||loading||!scope||!snapshot;
  const incomplete=snapshot?.hasMore||snapshot?.invalid>0;
  const legacy=tasks.filter(t=>!TASK_STATES.includes(t.status));
  const load=()=>refresh(true);
  async function mutate(action,acknowledged){
    if(blocked||active.current||!scope||scope!==getAuthToken())return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setNotice(null);
    const current=()=>alive.current&&active.current===ctrl&&!ctrl.signal.aborted&&scope===getAuthToken();
    try{
      const success=await action(ctrl.signal);
      if(!current())return;
      if(!success)throw Error("Unconfirmed receipt");
      acknowledged?.();setNotice({ok:true,text:"Change confirmed; refreshing board."});
    }catch{
      if(current())setNotice({ok:false,text:"Change not confirmed. Refresh before retrying; a request may already have been saved."});
    }finally{
      if(current()){setBusy(false);active.current=null;refresh(true);}
    }
  }
  const add=()=>{
    const title=newTitle.trim();if(blocked||!title||title.length>500||active.current)return;
    try{if(attempt.current?.title!==title)attempt.current={title,id:operationId()};}catch{setNotice({ok:false,text:"Secure operation identity unavailable."});return;}
    const data={title,description:"",status:"todo",priority:"medium",operation_id:attempt.current.id};
    mutate(async signal=>createReceipt(await taskBoardApi.create(data,scope,signal),data),()=>{attempt.current=null;setNewTitle("");});
  };
  const move=(task,status)=>{
    if(!task.status_editable||!TASK_STATES.includes(status)||task.status===status)return;
    mutate(async signal=>moveReceipt(await taskBoardApi.move(task.id,{status,expected_status:task.status},scope,signal),task.id,status));
  };
  const del=()=>{
    if(!confirm||blocked)return;const id=confirm.id;setConfirm(null);
    mutate(async signal=>{const result=await taskBoardApi.remove(id,scope,signal);return result?.ok===true&&result.id===id;});
  };
  const setTitle=value=>{if(attempt.current&&attempt.current.title!==value.trim())attempt.current=null;setNewTitle(value);};

  return (
    <div className="flex flex-col h-full text-white p-3 sm:p-5" data-testid="tasks-app">

      {/* ── Load error banner ───────────────────────────────────── */}
      {loadErr && (
        <div
          className="flex items-center justify-between gap-3 mb-3 px-3 py-2 rounded-lg flex-shrink-0"
          style={{ background: "rgba(255,0,60,0.08)", border: "1px solid rgba(255,0,60,0.22)" }}
        >
          <span className="text-[11px] font-mono" style={{ color: "#FF7090" }}>
            <i className="fa-solid fa-triangle-exclamation mr-1.5" />
            Failed to load tasks — check your connection.
          </span>
          <motion.button
            onClick={load}
            whileTap={{ scale: 0.92 }}
            className="text-[10px] font-mono px-2 py-1 rounded"
            style={{ background: "rgba(255,0,60,0.15)", color: "#FF7090", border: "1px solid rgba(255,0,60,0.3)" }}
          >
            Retry
          </motion.button>
        </div>
      )}

      {loading&&<p role="status" className="text-xs text-slate-400 mb-2">{snapshot?"Refreshing workspace tasks…":"Loading workspace tasks…"}</p>}
      {incomplete&&<p role="status" className="text-xs text-amber-300 mb-2">{snapshot.hasMore?"Showing latest 200 tasks; older tasks are not loaded. ":""}{snapshot.invalid?`${snapshot.invalid} incomplete or ambiguous records omitted.`:""}</p>}
      {notice&&<p role={notice.ok?"status":"alert"} className={notice.ok?"text-xs text-emerald-300 mb-2":"text-xs text-amber-300 mb-2"}>{notice.text}</p>}
      {confirm&&<div role="alertdialog" aria-label="Confirm task deletion" className="flex items-center gap-2 p-2 mb-2 rounded-lg border border-red-500/40"><span className="flex-1 text-xs break-words">Delete {confirm.title}?</span><button onClick={()=>setConfirm(null)} className="text-xs px-2 py-1">Cancel</button><button disabled={blocked} onClick={del} className="text-xs px-2 py-1 text-red-400">Delete task</button></div>}
      {/* ── Header ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-2 flex-shrink-0">
        <div>
          <div className="mono-label text-[10px] mb-0.5">// Workflow</div>
          <h2 className="font-heading text-xl sm:text-2xl font-bold tracking-tight">Tasks Board</h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:flex-none">
            <input
              data-testid="task-input"
              value={newTitle}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={500}
              disabled={!scope||busy}
              placeholder="New task…"
              className="input-cyber sm:!w-64 pr-8"
              onKeyDown={(e) => e.key === "Enter" && add()}
            />
          </div>
          <motion.button
            data-testid="task-add"
            onClick={add}
            whileTap={{ scale: 0.93 }}
            disabled={blocked || !newTitle.trim()}
            className="neon-btn primary flex-shrink-0"
          >
            {busy
              ? <i className="fa-solid fa-spinner fa-spin text-[11px]" />
              : <><i className="fa-solid fa-plus text-[11px]" /> Add</>
            }
          </motion.button>
        </div>
      </div>

      {/* ── Kanban board ────────────────────────────────────────── */}
      <div
        className="flex-1 overflow-hidden"
        style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}
      >
        <div
          className="grid gap-3 h-full"
          style={{
            gridTemplateColumns: `repeat(${legacy.length?4:3}, minmax(230px, 1fr))`,
            minWidth: "min(700px, 100%)",
            height: "100%",
          }}
        >
          {(legacy.length?[...COLS,UNKNOWN_COL]:COLS).map((col) => {
            const colTasks = col.id==="legacy"?legacy:tasks.filter(t=>t.status===col.id);
            return (
              <div
                key={col.id}
                className="flex flex-col rounded-2xl overflow-hidden"
                style={{
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <ColHeader col={col} count={snapshot?colTasks.length:null} />

                <div className="flex-1 overflow-y-auto p-2.5 space-y-2 scrollbar-none">
                  <AnimatePresence initial={false}>
                    {colTasks.length === 0
                      ? snapshot?<EmptyCol col={col} incomplete={incomplete}/>:<p className="text-xs text-slate-500 p-2">{loading?"Loading…":"Unavailable"}</p>
                      : colTasks.map((task) => (
                          <TaskCard
                            key={task.id}
                            task={task}
                            cols={COLS}
                            onMove={move}
                            onDelete={setConfirm}
                            busy={blocked}
                          />
                        ))
                    }
                  </AnimatePresence>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
