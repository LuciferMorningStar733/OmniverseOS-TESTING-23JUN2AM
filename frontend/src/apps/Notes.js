import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import GhostTextArea from "../components/GhostTextArea";
import { motion, AnimatePresence } from "framer-motion";
import { api, crud } from "../lib/api";
import useDocumentSaves from "../hooks/useDocumentSaves";
import DocumentSaveStatus, {DraftRecovery} from "../components/DocumentSaveStatus";
import { toast } from "sonner";

const c = crud("notes");
const writeNote = (id,patch,expectedAuthScope) => api.patch("/notes/"+encodeURIComponent(id),patch,{expectedAuthScope}).then(r=>r.data);

// Count user-perceived characters rather than UTF-16 code units. Keep the
// common ASCII path cheap; label bounded/older-engine fallbacks honestly.
function noteCharacterCount(raw) {
  const text=typeof raw==="string"?raw:"";
  // Keep character feedback bounded even while editing an oversized draft.
  if(text.length>16384)return {count:text.length,label:"UTF-16 units"};
  if (/^[\x00-\x7F]*$/.test(text)&&!text.includes("\r\n")) return {count:text.length,label:"chars"};
  if(typeof Intl!=="undefined"&&typeof Intl.Segmenter==="function"){
    try{
      let count=0;
      for(const _ of new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(text))count++;
      return {count,label:"chars"};
    }catch{ /* older engine: fall back to code points, not grapheme claims */ }
  }
  let count=0;
  for(const _ of text)count++;
  return {count,label:"code points"};
}

const NOTE_COLORS = [
  { hex: "#00F0FF", label: "Cyan"    },
  { hex: "#FF003C", label: "Crimson" },
  { hex: "#FCEE09", label: "Yellow"  },
  { hex: "#39FF14", label: "Green"   },
  { hex: "#C778DD", label: "Purple"  },
];

/* ─────────────────────────────────────────────────────────────────────────────
   Sidebar note item
   ───────────────────────────────────────────────────────────────────────────── */
function NoteItem({ note, isSelected, onClick }) {
  return (
    <motion.button
      layout
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -8, scale: 0.95 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      onClick={onClick}
      className="flex-shrink-0 sm:flex-shrink text-left px-3 py-2.5 sm:w-full rounded-xl transition-colors"
      style={{
        background: isSelected ? "rgba(255,255,255,0.06)" : "transparent",
        borderLeft: `2px solid ${isSelected ? note.color : "transparent"}`,
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0"
          style={{ background: note.color, boxShadow: isSelected ? `0 0 6px ${note.color}88` : "none" }}
        />
        <span className="text-sm font-medium truncate text-white/85">
          {note.title || "Untitled"}
        </span>
      </div>
      <p className="text-[11px] text-slate-500 truncate mt-0.5 pl-3.5 hidden sm:block leading-tight">
        {note.content?.slice(0, 48) || "No content yet"}
      </p>
    </motion.button>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Empty state with Apple-level explanatory guidance
   ───────────────────────────────────────────────────────────────────────────── */
function EmptyState({ onNew }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex flex-col items-center justify-center h-full gap-4 p-8 text-center max-w-sm mx-auto"
    >
      <div
        className="w-16 h-16 rounded-2xl flex items-center justify-center"
        style={{
          background: "rgba(0,240,255,0.07)",
          border: "1px solid rgba(0,240,255,0.18)",
          boxShadow: "0 0 20px rgba(0,240,255,0.06), inset 0 0 20px rgba(0,240,255,0.04)",
        }}
      >
        <i className="fa-solid fa-note-sticky text-[#00F0FF]/70 text-2xl" />
      </div>
      <div>
        <div className="text-white/90 font-bold text-base mb-1">No Note Selected</div>
        <div className="text-slate-400 text-xs leading-relaxed">
          Create structured notes and ideas. Saved notes are available to your workspace and may be used by Cortex and Mirror where supported.
        </div>
      </div>
      <motion.button
        whileTap={{ scale: 0.94 }}
        onClick={onNew}
        aria-label="Create a new note"
        className="neon-btn primary"
      >
        <i className="fa-solid fa-plus text-[11px]" />
        Create First Note
      </motion.button>
    </motion.div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Color swatch
   ───────────────────────────────────────────────────────────────────────────── */
function ColorSwatch({ color, isActive, onClick }) {
  return (
    <motion.button
      whileTap={{ scale: 0.82 }}
      whileHover={{ scale: 1.15 }}
      onClick={onClick}
      aria-label={`Select color accent ${color.label}`}
      title={color.label}
      className="flex-shrink-0 min-w-[28px] min-h-[28px] sm:min-w-0 sm:min-h-0 flex items-center justify-center"
      style={{
        width: 24, height: 24, borderRadius: "50%",
        background: color.hex,
        outline: isActive ? `2px solid white` : "2px solid transparent",
        outlineOffset: 2,
        boxShadow: isActive ? `0 0 12px ${color.hex}99` : "none",
        transition: "box-shadow 0.2s, outline-color 0.2s",
        touchAction: "manipulation",
      }}
    />
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Notes
   ───────────────────────────────────────────────────────────────────────────── */
export default function Notes() {
  const [records,setRecords]=useState([]);
  const [selectedId,setSelectedId]=useState(null);
  const [loading,setLoading]=useState(true);
  const [loadFailed,setLoadFailed]=useState(false);
  const [creating,setCreating]=useState(false);
  const createLock=useRef(false),mounted=useRef(false),loadSeq=useRef(0),recordsOwner=useRef(null);
  const {queue,revision}=useDocumentSaves("notes",writeNote,receipt=>{
    setRecords(rs=>rs.map(r=>r.id===receipt.id?receipt:r));
  },600);
  const notes=useMemo(()=>recordsOwner.current===queue?records.map(r=>queue.overlay(r)):[],[records,queue,revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel=notes.find(n=>n.id===selectedId)||null;
  const load=useCallback(async()=>{
    const request=++loadSeq.current;setLoading(true);setLoadFailed(false);
    try{
      const n=await c.list();
      if(!mounted.current||!queue.valid()||request!==loadSeq.current)return;
      if(!Array.isArray(n))throw new Error("Invalid note list");
      recordsOwner.current=queue;setRecords(n);setSelectedId(id=>n.some(x=>x.id===id)?id:n[0]?.id||null);
    }catch{if(mounted.current&&request===loadSeq.current){setLoadFailed(true);toast.error("Couldn't load notes — check your connection.");}}
    finally{if(mounted.current&&request===loadSeq.current)setLoading(false);}
  },[queue]);
  useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;};},[load]);
  const add=async()=>{
    if(createLock.current||!queue.valid())return;
    createLock.current=true;setCreating(true);
    try{
      const n=await c.create({title:"Untitled",content:"",color:NOTE_COLORS[notes.length%NOTE_COLORS.length].hex});
      if(!mounted.current||!queue.valid())return;
      if(!n?.id)throw new Error("Missing create receipt");
      recordsOwner.current=queue;setRecords(p=>[n,...p]);setSelectedId(n.id);
    }catch{if(mounted.current)toast.error("Note creation unconfirmed. Refresh before retrying.");}
    finally{createLock.current=false;if(mounted.current)setCreating(false);}
  };
  const save=patch=>{if(sel&&!queue.enqueue(sel.id,patch))toast.error("Save unavailable; sign in again.");};
  const del=async id=>{
    if(queue.hasPending(id)){toast.error("Save unsaved edits before deleting.");return;}
    if(!queue.valid())return;
    try{
      const result=await c.remove(id);
      if(!mounted.current||!queue.valid())return;
      if(result?.ok!==true)throw new Error("Missing delete receipt");
      queue.forget(id);setRecords(p=>p.filter(n=>n.id!==id));
      setSelectedId(s=>s===id?notes.find(n=>n.id!==id)?.id||null:s);
    }catch{if(mounted.current)toast.error("Note deletion unconfirmed; refresh to check.");}
  };

  const wordCount = sel?.content
    ? sel.content.trim().split(/\s+/).filter(Boolean).length
    : 0;
  const characterCount=useMemo(()=>noteCharacterCount(sel?.content),[sel?.content]);

  /* Writing samples for ghost writer — all notes except the one being edited.
     Stable reference: only rebuilds when the notes list or selected id changes. */
  const writingSamples = useMemo(
    () => notes.filter(n => n.id !== sel?.id && n.content).map(n => n.content),
    [notes, sel?.id]
  );

  return (
    <div className="flex flex-col sm:flex-row h-full text-white" data-testid="notes-app" style={{ background: "rgba(5,5,16,0.6)" }}>

      {/* ── Sidebar ──────────────────────────────────────────────── */}
      <div
        className="sm:w-60 flex flex-col flex-shrink-0"
        style={{ borderRight: "1px solid rgba(255,255,255,0.07)" }}
      >
        {/* Sidebar header */}
        <div
          className="px-3 py-3 flex items-center justify-between flex-shrink-0"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}
        >
          <div className="mono-label text-[10px]">// Notes</div>
          <motion.button
            data-testid="notes-new"
            whileTap={{ scale: 0.88 }}
            onClick={add}
            disabled={creating||loading}
            className="w-7 h-7 rounded-xl flex items-center justify-center"
            style={{
              background: "rgba(0,240,255,0.08)",
              border: "1px solid rgba(0,240,255,0.2)",
              color: "#00F0FF",
            }}
            title="New note"
          >
            <i className="fa-solid fa-plus text-[11px]" />
          </motion.button>
        </div>

        <DraftRecovery queue={queue} resource="notes" />
        {/* Note list */}
        <div
          className="flex sm:flex-col overflow-x-auto sm:overflow-x-hidden overflow-y-visible sm:overflow-y-auto
                     flex-shrink-0 sm:flex-1 p-1.5 gap-0.5 scrollbar-none"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          <AnimatePresence initial={false}>
            {loading ? <div role="status" className="p-3 text-xs text-slate-400">Loading notes…</div> : loadFailed ? <button onClick={load} className="p-3 text-xs text-cyan-300">Notes unavailable · Retry</button> : notes.length === 0 ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="w-full py-6 text-center text-slate-600 text-xs font-mono"
              >
                No notes yet
              </motion.div>
            ) : notes.map((n) => (
              <NoteItem
                key={n.id}
                note={n}
                isSelected={sel?.id === n.id}
                onClick={() => setSelectedId(n.id)}
              />
            ))}
          </AnimatePresence>
        </div>
      </div>

      {/* ── Editor ───────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-h-0">
        <AnimatePresence mode="wait">
          {sel ? (
            <motion.div
              key={sel.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="flex flex-col h-full min-h-0"
            >
              {/* Toolbar */}
              <div
                className="px-4 py-3 flex items-center gap-x-3 gap-y-2 flex-wrap flex-shrink-0"
                style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}
              >
                <input
                  value={sel.title}
                  onChange={(e) => save({ title: e.target.value })}
                  className="bg-transparent outline-none font-heading text-lg sm:text-xl font-bold basis-full sm:basis-auto sm:flex-1 min-w-0"
                  style={{ letterSpacing: "-0.01em", caretColor: sel.color }}
                  placeholder="Untitled"
                />

                {/* Color swatches */}
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {NOTE_COLORS.map((col) => (
                    <ColorSwatch
                      key={col.hex}
                      color={col}
                      isActive={sel.color === col.hex}
                      onClick={() => save({ color: col.hex })}
                    />
                  ))}
                </div>

                <DocumentSaveStatus status={queue.state(sel.id)} onRetry={()=>void queue.flush(sel.id)} />

                <motion.button
                  whileTap={{ scale: 0.85 }}
                  onClick={() => del(sel.id)}
                  disabled={queue.hasPending(sel.id)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ color: "#FF003C" }}
                  title="Delete note"
                >
                  <i className="fa-solid fa-trash-can text-[11px]" />
                </motion.button>
              </div>

              {/* Text area — Cortex ghost writing enabled */}
              <GhostTextArea
                data-testid="note-content"
                value={sel.content}
                onChange={(e) => save({ content: e.target.value })}
                className="flex-1 bg-transparent outline-none p-4 sm:p-5 resize-none text-sm leading-relaxed font-body min-h-0 scrollbar-none"
                wrapperClassName="flex-1 min-h-0"
                placeholder="Start writing…"
                caretColor={sel.color}
                writingSamples={writingSamples}
              />

              {/* Footer — word count */}
              <div
                className="px-5 py-2 flex items-center justify-end gap-3 flex-shrink-0"
                style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}
              >
                <span className="text-[10px] font-mono text-slate-600">
                  {wordCount} {wordCount === 1 ? "word" : "words"}
                </span>
                <span className="text-[10px] font-mono text-slate-700">
                  {characterCount.count} {characterCount.label}
                </span>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1"
            >
              <EmptyState onNew={add} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
