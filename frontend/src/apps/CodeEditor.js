import React, { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import * as SelectPrimitive from "@radix-ui/react-select";
import { codeStudioApi, getAuthToken } from "../lib/api";
import { MAX_CODE, staticCheck, snapshotName, prepareCodeSnapshot, verifyProposal } from "../lib/codeStudio";
import { verifyWriteReceipt } from "../lib/workspaceFiles";

/* ── CyberSelect — fixed Radix UI (no invalid render props) ─────────────── */
function CyberSelect({ value, onValueChange, options, placeholder, small }) {
  const selectedOption=options.find(opt=>(opt.value??opt)===value);
  const selectedLabel=selectedOption?.label??selectedOption??value;
  const triggerStyle = {
    display:"inline-flex", alignItems:"center", gap:6,
    background:"rgba(255,255,255,0.04)", border:"1px solid rgba(255,255,255,0.10)",
    borderRadius:8, cursor:"pointer", padding:small?"3px 10px":"6px 12px",
    color:"#fff", fontFamily:"'JetBrains Mono', monospace", fontSize:small?11:12,
    letterSpacing:"0.04em", transition:"border-color 0.18s, box-shadow 0.18s",
    outline:"none", userSelect:"none", whiteSpace:"nowrap",
  };
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <SelectPrimitive.Trigger aria-label={selectedLabel?`${placeholder}: ${selectedLabel}`:placeholder} style={triggerStyle}
        onMouseEnter={e=>{e.currentTarget.style.borderColor="rgba(0,240,255,0.45)";e.currentTarget.style.boxShadow="0 0 14px rgba(0,240,255,0.12)";}}
        onMouseLeave={e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.10)";e.currentTarget.style.boxShadow="none";}}>
        <SelectPrimitive.Value placeholder={placeholder}/>
        <SelectPrimitive.Icon>
          <i className="fa-solid fa-chevron-down" style={{ fontSize:9, opacity:0.5, marginLeft:2 }}/>
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={6} style={{
          background:"rgba(8,10,18,0.96)", backdropFilter:"blur(24px)",
          border:"1px solid rgba(0,240,255,0.18)", borderRadius:12, padding:"6px",
          boxShadow:"0 16px 48px rgba(0,0,0,0.7), 0 0 0 1px rgba(0,240,255,0.08)",
          zIndex:9999, minWidth:160,
        }}>
          <SelectPrimitive.Viewport>
            {options.map(opt=>(
              <SelectPrimitive.Item key={opt.value??opt} value={opt.value??opt}
                style={{ outline:"none", listStyle:"none" }}>
                <div style={{
                  display:"flex", alignItems:"center", justifyContent:"space-between",
                  padding:"7px 12px", borderRadius:8, cursor:"pointer",
                  fontFamily:"'JetBrains Mono', monospace", fontSize:12,
                  color:"rgba(255,255,255,0.85)", transition:"background 0.12s",
                }}
                onMouseEnter={e=>{e.currentTarget.style.background="rgba(255,255,255,0.06)";}}
                onMouseLeave={e=>{e.currentTarget.style.background="transparent";}}>
                  <SelectPrimitive.ItemText>{opt.label??opt}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator>
                    <i className="fa-solid fa-check" style={{ fontSize:10, color:"#00F0FF" }}/>
                  </SelectPrimitive.ItemIndicator>
                </div>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

/* ── Language config ─────────────────────────────────────────────────────── */
const LANGS = [
  { value:"javascript", label:"JavaScript", icon:"fa-js",         color:"#FCEE09" },
  { value:"python",     label:"Python",     icon:"fa-python",     color:"#39FF14" },
  { value:"html",       label:"HTML",       icon:"fa-html5",      color:"#FF6B35" },
  { value:"css",        label:"CSS",        icon:"fa-css3-alt",   color:"#00F0FF" },
  { value:"json",       label:"JSON",       icon:"fa-code",       color:"#C778DD" },
  { value:"typescript", label:"TypeScript", icon:"fa-code",       color:"#60A5FA" },
  { value:"bash",       label:"Bash",       icon:"fa-terminal",   color:"#39FF14" },
];

const THEMES = [
  { value:"cyber",   label:"Cyber Dark"  },
  { value:"matrix",  label:"Matrix"      },
  { value:"solarized",label:"Solarized"  },
];

const STARTERS = {
  javascript:`// OmniverseOS Code Editor — JavaScript
// Press Check syntax or ⌘↵ to validate without executing

function fibonacci(n) {
  if (n < 2) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

const result = Array.from({ length: 10 }, (_, i) => fibonacci(i));
console.log("Fibonacci sequence:", result);
console.log("Sum:", result.reduce((a, b) => a + b, 0));
console.log("Golden ratio ≈", (fibonacci(20) / fibonacci(19)).toFixed(6));
`,
  python:`# Python — edit and save; no runtime is connected
def fibonacci(n):
    if n < 2:
        return n
    return fibonacci(n - 1) + fibonacci(n - 2)

result = [fibonacci(i) for i in range(10)]
print("Fibonacci:", result)
print("Sum:", sum(result))
`,
  typescript:`// TypeScript — syntax preview
interface User {
  id: number;
  name: string;
  email: string;
}

const greet = (user: User): string => {
  return \`Hello, \${user.name}!\`;
};

const user: User = { id: 1, name: "OmniUser", email: "user@omniverse.os" };
console.log(greet(user));
`,
  html:`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8"/>
    <title>OmniverseOS Preview</title>
    <style>
      body { background: #080a12; color: #00F0FF; font-family: 'JetBrains Mono', monospace; }
      h1 { text-shadow: 0 0 20px #00F0FF; }
    </style>
  </head>
  <body>
    <h1>Hello from OmniverseOS</h1>
    <p>HTML source example — no live preview or runtime.</p>
  </body>
</html>`,
  css:`/* OmniverseOS CSS Theme */
:root {
  --cyan:   #00f0ff;
  --green:  #39ff14;
  --red:    #ff003c;
  --yellow: #fcee09;
  --bg:     #080a12;
}

body {
  background: var(--bg);
  color: var(--cyan);
  font-family: 'JetBrains Mono', monospace;
}

.glass {
  background: rgba(255, 255, 255, 0.04);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
}`,
  json:`{
  "app": "OmniverseOS",
  "version": "2.0.0",
  "codename": "NEXUS",
  "features": ["AI Chat", "Voice", "Browser", "Finance", "Memory"],
  "theme": {
    "primary": "#00F0FF",
    "accent":  "#FF003C",
    "success": "#39FF14"
  },
  "ai": {
    "model": "cortex-v3",
    "capabilities": ["memory", "context", "voice", "vision"]
  }
}`,
  bash:`#!/bin/bash
# OmniverseOS — illustrative shell source, not live system telemetry

echo "=== OmniverseOS System Info ==="
echo "OS: OmniverseOS v2.0"
echo "Kernel: omni-6.1.0-cyber"
echo "Uptime: $(uptime -p)"

# List running services
services=("ai-cortex" "memory-layer" "network-mesh" "storage-pool")
for svc in "\${services[@]}"; do
  echo "✓ $svc [ONLINE]"
done
`,
};

/* ── Console line colors ─────────────────────────────────────────────────── */
const LINE_STYLE = {
  error:  { color:"#FF003C", icon:"fa-circle-xmark"     },
  return: { color:"#39FF14", icon:"fa-arrow-turn-down"  },
  info:   { color:"#00F0FF", icon:"fa-circle-info"       },
  log:    { color:"#C8D3E0", icon:"fa-terminal"          },
  warn:   { color:"#FCEE09", icon:"fa-triangle-exclamation" },
};

/* ── CodeEditor ──────────────────────────────────────────────────────────── */
export default function CodeEditor() {
  const [lang,    setLang]    = useState("javascript");
  const [theme,   setTheme]   = useState("cyber");
  const [code,    setCode]    = useState(STARTERS.javascript);
  const [output,  setOutput]  = useState([]);
  const [consoleH, setConsoleH] = useState(190);
  const [aiPrompt, setAiPrompt] = useState("");
  const [includeSource,setIncludeSource]=useState(false);
  const [aiLoading,setAiLoading]=useState(false);
  const [proposal,setProposal]=useState(null);
  const [undo,setUndo]=useState(null);
  const [saving,setSaving]=useState(false);
  const [pending,setPending]=useState(null);
  const [saved,setSaved]=useState(null);
  const [fileName,setFileName]=useState(()=>snapshotName("javascript"));
  const textareaRef = useRef(null), gutterRef=useRef(null);
  const scope=useRef(getAuthToken()), mounted=useRef(false), generation=useRef(0), aiLock=useRef(null),saveLock=useRef(false);
  const drafts=useRef({}), current=useRef({lang,code});
  current.current={lang,code};
  const activeLang = LANGS.find(l=>l.value===lang);
  const valid=useCallback(()=>mounted.current&&!!scope.current&&scope.current===getAuthToken(),[]);
  const bumpGeneration=useCallback(()=>{generation.current+=1;},[]);
  useEffect(()=>{
    mounted.current=true;
    const invalidate=()=>{
      bumpGeneration();aiLock.current?.abort();aiLock.current=null; saveLock.current=false;
      scope.current=getAuthToken();drafts.current={};
      setLang("javascript");setCode(STARTERS.javascript);setProposal(null);setUndo(null);setSaved(null);
      setPending(null);setSaving(false);setAiLoading(false);setAiPrompt("");setIncludeSource(false);
      setFileName(snapshotName("javascript"));setOutput([]);
    };
    const auth=()=>{if(scope.current!==getAuthToken())invalidate();};
    window.addEventListener("omniverse:auth-changed",auth);window.addEventListener("storage",auth);
    return ()=>{mounted.current=false;bumpGeneration();aiLock.current?.abort();aiLock.current=null;
      window.removeEventListener("omniverse:auth-changed",auth);window.removeEventListener("storage",auth);};
  },[bumpGeneration]);
  const editCode=useCallback(next=>{
    setCode(next.slice(0,MAX_CODE));setOutput([]);setUndo(null);
  },[]);
  const handleLangChange = useCallback((next) => {
    if(next===lang || saving)return;
    drafts.current[lang]={code,fileName,saved};
    aiLock.current?.abort();aiLock.current=null;setAiLoading(false);
    const draft=drafts.current[next];
    setLang(next);setCode(draft?.code??STARTERS[next]??"");
    setFileName(draft?.fileName??snapshotName(next));setSaved(draft?.saved??null);
    setProposal(null);setUndo(null);setOutput([]);
  }, [lang,code,fileName,saved,saving]);

  const run = useCallback(() => {
    setOutput([staticCheck(code,lang)]);
  }, [code,lang]);

  const saveSnapshot=useCallback(async(retry=false)=>{
    if(!valid()||saveLock.current)return;
    if(pending&&!retry){setOutput([{type:"warn",text:"Retry the previous uncertain snapshot first."}]);return;}
    const token=scope.current,epoch=generation.current;saveLock.current=true;setSaving(true);
    let record=retry?pending:null;
    const scopeStillCurrent=()=>valid()&&scope.current===token&&generation.current===epoch;
    try{
      if(!record)record={prepared:await prepareCodeSnapshot(code,lang,fileName),code,lang,name:fileName};
      if(!scopeStillCurrent())return;
      const receipt=verifyWriteReceipt(await codeStudioApi.saveSnapshot(record.prepared.request,token),record.prepared);
      if(!scopeStillCurrent())return;
      setPending(null);
      if(current.current.lang===record.lang)setSaved({code:record.code,name:record.name,id:receipt.id});
      setOutput([{type:"info",text:"Snapshot stored and checksum-verified: "+receipt.name+". Open File Manager to download it."}]);
    }catch{
      if(scopeStillCurrent()){
        if(record)setPending(record);
        setOutput([{type:"error",text:record?"No verified save receipt. Retry the same snapshot without creating duplicates.":"Snapshot could not be prepared. Check the filename and browser support."}]);
      }
    }finally{if(scopeStillCurrent()){saveLock.current=false;setSaving(false);}}
  },[valid,pending,code,lang,fileName]);

  const askCortex = useCallback(async () => {
    const prompt=aiPrompt.trim();
    if(!prompt||!valid()||aiLock.current)return;
    const ctrl=new AbortController(),token=scope.current,base=code,language=lang,epoch=generation.current;
    aiLock.current=ctrl;setAiLoading(true);setProposal(null);
    const stillCurrent=()=>valid()&&scope.current===token&&generation.current===epoch&&aiLock.current===ctrl&&!ctrl.signal.aborted;
    try{
      const result=await codeStudioApi.propose({language,instruction:prompt,source:includeSource?base:null},token,ctrl.signal);
      if(!stillCurrent())return;
      const revised=verifyProposal(result,language);
      setProposal({code:revised,base,language});
      setOutput([{type:"info",text:"Draft received for review. Nothing has been applied or executed."}]);
    }catch{
      if(stillCurrent())setOutput([{type:"error",text:"No usable code proposal received. Your editor is unchanged."}]);
    }finally{if(stillCurrent()){aiLock.current=null;setAiLoading(false);}}
  },[aiPrompt,valid,code,lang,includeSource]);

  const applyProposal=()=>{
    if(!proposal||proposal.base!==code||proposal.language!==lang||!valid())return;
    setUndo(code);setCode(proposal.code);setProposal(null);setOutput([staticCheck(proposal.code,lang)]);
  };

  const importSource=async e=>{
    const file=e.target.files?.[0];e.target.value="";
    if(!file||!valid())return;
    const token=scope.current,epoch=generation.current,base=code,language=lang;
    try{
      if(file.size>MAX_CODE*4)throw Error("Source file too large");
      const value=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(Error("Cannot read source file"));
        reader.readAsText(file);
      });
      if(!valid()||scope.current!==token||generation.current!==epoch||
        current.current.lang!==language||current.current.code!==base)return;
      if(typeof value!=="string"||value.length>MAX_CODE||value.includes("\u0000"))
        throw Error("Not a supported text source file");
      setUndo(base);setCode(value);setProposal(null);setOutput([{type:"info",text:"Source loaded as text. Nothing was executed."}]);
    }catch{
      if(valid()&&scope.current===token&&generation.current===epoch)
        setOutput([{type:"error",text:"Source file could not be loaded. Your editor is unchanged."}]);
    }
  };

  const handleKeyDown = useCallback((e) => {
    if (e.key==="Tab") {
      e.preventDefault();
      const el=e.currentTarget, s=el.selectionStart, end=el.selectionEnd;
      const next=code.substring(0,s)+"  "+code.substring(end);
      editCode(next);
      requestAnimationFrame(()=>{ el.selectionStart=el.selectionEnd=s+2; });
    }
    if (e.key==="Enter"&&(e.ctrlKey||e.metaKey)) {e.preventDefault();run();}
  }, [code, run,editCode]);

  const themeEditorBg = theme==="matrix"?"rgba(0,20,0,0.5)":theme==="solarized"?"rgba(0,30,35,0.5)":"rgba(0,0,0,0.35)";
  const themeConsoleBg = theme==="matrix"?"rgba(0,10,0,0.6)":theme==="solarized"?"rgba(0,20,25,0.55)":"rgba(0,0,0,0.5)";

  return (
    <div className="flex flex-col h-full text-white" data-testid="code-app">

      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2.5 flex-shrink-0 gap-2 flex-wrap"
        style={{ borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{ background:`${activeLang?.color||"#00F0FF"}18` }}>
            <i className={`fa-brands ${activeLang?.icon??"fa-code"} text-[10px]`} style={{ color:activeLang?.color??"#00F0FF" }}/>
          </div>

          <CyberSelect value={lang} onValueChange={handleLangChange}
            options={LANGS.map(l=>({ value:l.value, label:l.label }))} placeholder="Language" small/>

          <CyberSelect value={theme} onValueChange={setTheme}
            options={THEMES} placeholder="Theme" small/>

          <span className="font-mono text-[10px] text-slate-500 hidden sm:block" style={{ letterSpacing:"0.12em" }}>⌘↵ check syntax</span>
        </div>

        <div className="flex items-center gap-2">
          {output.length>0 && (
            <motion.button initial={{opacity:0,scale:0.85}} animate={{opacity:1,scale:1}}
              onClick={()=>setOutput([])} className="neon-btn !py-1 !px-2.5 text-[11px]" title="Clear output">
              <i className="fa-solid fa-trash-can text-[10px]"/>
            </motion.button>
          )}
          <motion.button data-testid="code-run" onClick={run} whileTap={{scale:0.93}}
            className="neon-btn primary !py-1.5 text-xs flex items-center gap-2">
            <i className="fa-solid fa-check text-[10px]"/> Check syntax
          </motion.button>
        </div>
      </div>

      <div className="flex items-center flex-wrap gap-2 px-3 py-1 text-xs font-mono border-b border-white/10">
        <input aria-label="Snapshot filename" value={fileName} maxLength={180} onChange={e=>setFileName(e.target.value)}
          className="bg-black/30 border border-white/10 rounded px-2 py-1 min-w-0 flex-1"/>
        <label className="neon-btn !py-1 cursor-pointer">Open source<input type="file" aria-label="Open source file" onChange={importSource} className="sr-only" disabled={!scope.current||saving}/></label>
        <button className="neon-btn !py-1" disabled={saving||!!pending||!scope.current} onClick={()=>saveSnapshot()}>Save new snapshot</button>
        {pending&&<button className="neon-btn !py-1" disabled={saving} onClick={()=>saveSnapshot(true)}>Retry previous snapshot</button>}
        <span role="status">{saving?"Verifying…":saved?.code===code&&saved?.name===fileName?"Saved snapshot":"Editor changes not saved"}</span>
      </div>
      {/* Editor + Console */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Code textarea */}
        <div className="relative flex-1 overflow-hidden">
          {/* Line numbers */}
          <div ref={gutterRef} className="absolute left-0 top-0 bottom-0 w-10 flex flex-col overflow-hidden pointer-events-none"
            style={{ background:"rgba(0,0,0,0.15)", borderRight:"1px solid rgba(255,255,255,0.04)", zIndex:2 }}>
            {code.split("\n").slice(0,2000).map((_,i)=>(
              <div key={i} className="font-mono text-[9px] text-slate-600 px-1.5 leading-7 select-none flex-shrink-0"
                style={{ lineHeight:"1.7rem" }}>
                {i+1}
              </div>
            ))}
          </div>
          <textarea ref={textareaRef} data-testid="code-input"
            value={code} onChange={e=>editCode(e.target.value)} onKeyDown={handleKeyDown} maxLength={MAX_CODE}
            aria-label="Source code" onScroll={e=>{if(gutterRef.current)gutterRef.current.scrollTop=e.currentTarget.scrollTop;}}
            spellCheck={false} autoCapitalize="off" autoCorrect="off"
            className="absolute inset-0 w-full h-full p-4 font-mono text-sm text-slate-200 outline-none resize-none scrollbar-none"
            style={{ background:themeEditorBg, tabSize:2, lineHeight:1.7, caretColor:"#00F0FF", letterSpacing:"0.01em", paddingLeft:48 }}/>
        </div>

        {/* Console */}
        <div className="flex-shrink-0 overflow-y-auto scrollbar-none"
          style={{ height:consoleH, borderTop:"1px solid rgba(255,255,255,0.07)", background:themeConsoleBg }}>
          <div className="flex items-center justify-between px-3 py-2"
            style={{ borderBottom:"1px solid rgba(255,255,255,0.05)", background:"rgba(0,0,0,0.2)" }}>
            <div className="font-mono text-[9px] uppercase tracking-widest text-slate-600 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-600 inline-block"/>
              Console Output
            </div>
            <div className="flex gap-1">
              {[160,190,260].map(h=>(
                <button key={h} onClick={()=>setConsoleH(h)}
                  className="font-mono text-[8px] px-1.5 py-0.5 rounded"
                  style={{ background:consoleH===h?"rgba(0,240,255,0.12)":"rgba(255,255,255,0.04)", color:consoleH===h?"#00F0FF":"#475569", border:"none", cursor:"pointer" }}>
                  {h===160?"S":h===190?"M":"L"}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 space-y-1">
            {output.length===0 && (
              <div className="text-slate-600 text-xs font-mono flex items-center gap-2 py-2">
                <i className="fa-solid fa-terminal text-[10px]"/>
                Ready. Check syntax locally; no source is executed.
              </div>
            )}
            <AnimatePresence initial={false}>
              {output.map((o,i)=>{
                const style=LINE_STYLE[o.type]??LINE_STYLE.log;
                return (
                  <motion.div key={i} initial={{opacity:0,x:-6}} animate={{opacity:1,x:0}}
                    transition={{ delay:i*0.04, duration:0.18, ease:"easeOut" }}
                    className="flex items-start gap-2 font-mono text-xs" style={{ color:style.color }}>
                    <i className={`fa-solid ${style.icon} mt-0.5 flex-shrink-0 text-[10px] opacity-70`}/>
                    <pre className="whitespace-pre-wrap break-all leading-relaxed">{o.text}</pre>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* AI Code Agent bar */}
      <div className="flex-shrink-0 px-3 pb-3 pt-2" style={{ borderTop: "1px solid rgba(0,240,255,0.08)" }}>
        <div className="flex items-center gap-2">
          <input
            value={aiPrompt}
            onChange={e => setAiPrompt(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); askCortex(); } }}
            placeholder="Ask Cortex for a code proposal…"
            disabled={aiLoading}
            className="w-full bg-[#050B14] border border-cyan-500/20 text-white p-3 rounded-xl focus:outline-none focus:border-cyan-400 font-mono text-sm placeholder:text-white/25 transition-colors"
          />
          <button
            onClick={askCortex}
            aria-label="Request code proposal" disabled={aiLoading || !aiPrompt.trim() || !scope.current}
            className="flex-shrink-0 flex items-center justify-center rounded-xl transition-all"
            style={{
              width: 40, height: 40,
              background: aiLoading ? "rgba(0,240,255,0.05)" : "rgba(0,240,255,0.12)",
              border: "1px solid rgba(0,240,255,0.25)",
              color: "#00F0FF", cursor: aiLoading || !aiPrompt.trim() ? "not-allowed" : "pointer",
              opacity: aiPrompt.trim() || aiLoading ? 1 : 0.4,
            }}
          >
            {aiLoading
              ? <i className="fa-solid fa-spinner fa-spin text-xs" />
              : <i className="fa-solid fa-bolt text-xs" />
            }
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] text-slate-400">
          <label><input type="checkbox" checked={includeSource} onChange={e=>setIncludeSource(e.target.checked)}/> Include current source in provider request</label>
          <span>Do not send secrets. Proposals are never executed.</span>
        </div>
        {proposal&&<div className="mt-2 p-2 border border-cyan-500/20 rounded-xl text-xs max-h-48 overflow-auto">
          <p>Review replacement source before applying. {proposal.base!==code?"Editor changed; request a new proposal.":""}</p>
          <pre aria-label="Proposed source" className="whitespace-pre-wrap break-all py-2">{proposal.code}</pre>
          <button className="neon-btn !py-1" disabled={proposal.base!==code||proposal.language!==lang} onClick={applyProposal}>Apply reviewed proposal</button>
          <button className="neon-btn !py-1 ml-2" onClick={()=>setProposal(null)}>Discard proposal</button>
        </div>}
        {undo!==null&&<button className="neon-btn !py-1 mt-2" onClick={()=>{setCode(undo);setUndo(null);setOutput([]);}}>Undo last replacement</button>}
      </div>
    </div>
  );
}
