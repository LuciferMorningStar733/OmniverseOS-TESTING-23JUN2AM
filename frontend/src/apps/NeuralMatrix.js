import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { memoryApi, workspaceHealth } from "../lib/api";
import { buildNeuralGraph, filterNeuralGraph, canvasPoint, hitNode } from "../lib/workspaceTelemetry";

/**
 * NeuralMatrix — Futuristic Spatial Memory & Sub-Agent Constellation HUD
 * Visualizes Cortex vector memories, active AI agents, and system health nodes
 * in a 3D spatial interactive network with real-time vector similarity beams.
 */
export default function NeuralMatrix() {
  const [graph, setGraph] = useState(()=>buildNeuralGraph(null,null));
  const [selectedId, setSelectedId] = useState(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const requestSeq=useRef(0);
  const {nodes,links}=useMemo(()=>filterNeuralGraph(graph,filterQuery),[graph,filterQuery]);
  const selectedNode=nodes.find(n=>n.id===selectedId) || null;

  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);
  const transformRef = useRef({ x: 0, y: 0, scale: 1 });
  const dragRef = useRef(null);

  // Read authenticated memory records without incrementing usage counters,
  // running a relevance query or implying configured agents are active.
  const fetchMatrixData = useCallback(async () => {
    const request=++requestSeq.current;
    setLoading(true);
    try {
      const [memoriesRes,healthRes]=await Promise.allSettled([memoryApi.list(),workspaceHealth()]);
      if (request!==requestSeq.current) return;
      setGraph(buildNeuralGraph(memoriesRes.status==="fulfilled"?memoriesRes.value:null,
        healthRes.status==="fulfilled"?healthRes.value:null));
      setSelectedId(null);
    } catch {
      if (request===requestSeq.current) {setGraph(buildNeuralGraph(null,null));setSelectedId(null);}
    } finally {
      if (request===requestSeq.current) setLoading(false);
    }
  }, []);

  const invalidateRequests=useCallback(()=>{requestSeq.current++;},[]);
  useEffect(() => {
    fetchMatrixData();
    return invalidateRequests;
  }, [fetchMatrixData,invalidateRequests]);

  // Spatial Canvas Rendering Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let running = true;
    let phase = 0;

    const render = () => {
      if (!running) return;
      phase += 0.02;

      const width = canvas.width;
      const height = canvas.height;
      const t = transformRef.current;

      ctx.clearRect(0, 0, width, height);

      ctx.save();
      ctx.translate(width / 2 + t.x, height / 2 + t.y);
      ctx.scale(t.scale, t.scale);

      // Render Links (Vector Similarity Beams)
      links.forEach((link) => {
        const srcNode = nodes.find((n) => n.id === link.source);
        const tgtNode = nodes.find((n) => n.id === link.target);
        if (!srcNode || !tgtNode) return;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(srcNode.x, srcNode.y);
        ctx.lineTo(tgtNode.x, tgtNode.y);
        ctx.strokeStyle = srcNode.color || "#00F0FF";
        ctx.globalAlpha = 0.35 + Math.sin(phase + (link.similarity ?? 0) * 10) * 0.15;
        ctx.lineWidth = link.similarity==null ? 1 : Math.max(1, link.similarity * 3);
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.restore();

        // Render Vector Similarity Label Badge halfway along the beam
        const midX = (srcNode.x + tgtNode.x) / 2;
        const midY = (srcNode.y + tgtNode.y) / 2;
        ctx.save();
        ctx.font = "10px monospace";
        ctx.fillStyle = "#00F0FF";
        ctx.globalAlpha = 0.8;
        ctx.fillText(link.kind==="cosine" ? "cos "+link.similarity.toFixed(2) : link.kind==="record" ? "record" : "configured", midX + 6, midY - 4);
        ctx.restore();
      });

      // Render Nodes
      nodes.forEach((node) => {
        const isSelected = selectedNode?.id === node.id;
        const pulse = Math.sin(phase * 2 + node.x) * 2;

        ctx.save();

        // Outer Node Glow Ring
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 6 + pulse, 0, Math.PI * 2);
        ctx.fillStyle = node.color;
        ctx.globalAlpha = isSelected ? 0.4 : 0.15;
        ctx.fill();

        // Inner Solid Node Core
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + (isSelected ? 3 : 0), 0, Math.PI * 2);
        ctx.fillStyle = node.color;
        ctx.shadowColor = node.color;
        ctx.shadowBlur = isSelected ? 20 : 10;
        ctx.globalAlpha = 0.9;
        ctx.fill();
        ctx.restore();

        // Node Text Label
        ctx.save();
        ctx.font = "12px 'Outfit', sans-serif";
        ctx.fillStyle = "#E2E8F0";
        ctx.textAlign = "center";
        ctx.fillText(node.label, node.x, node.y + node.radius + 18);
        ctx.restore();
      });

      ctx.restore();

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      running = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [nodes, links, selectedNode]);

  // Canvas backing pixels and CSS pixels are different. Reverse the
  // same transform used to draw, and treat a short pointer press as a click.
  const handlePointerDown = (e) => {
    const canvas=canvasRef.current,rect=canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    dragRef.current={id:e.pointerId,x:e.clientX,y:e.clientY,px:canvas.width/rect.width,py:canvas.height/rect.height,
      startX:transformRef.current.x,startY:transformRef.current.y,moved:false};
    canvas.setPointerCapture?.(e.pointerId);
  };
  const handlePointerMove = (e) => {
    const drag=dragRef.current;if(!drag || drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if (Math.hypot(dx,dy)>4) drag.moved=true;
    if (drag.moved) {
      transformRef.current.x=drag.startX+dx*drag.px;
      transformRef.current.y=drag.startY+dy*drag.py;
    }
  };
  const handlePointerUp = (e) => {
    const drag=dragRef.current,canvas=canvasRef.current;
    dragRef.current=null;
    if (!drag || drag.id!==e.pointerId || drag.moved || Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4) return;
    const point=canvasPoint(e.clientX,e.clientY,canvas.getBoundingClientRect(),canvas.width,canvas.height,transformRef.current);
    setSelectedId(hitNode(nodes,point)?.id ?? null);
  };
  const handlePointerCancel=()=>{dragRef.current=null;};

  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;
    const wheel=e=>{
      e.preventDefault();
      const point=canvasPoint(e.clientX,e.clientY,canvas.getBoundingClientRect(),canvas.width,canvas.height,transformRef.current);
      const old=transformRef.current;
      const next=Math.min(2.5,Math.max(0.4,old.scale*(e.deltaY<0?1.1:0.9)));
      if(point){old.x+=(old.scale-next)*point.x;old.y+=(old.scale-next)*point.y;}
      old.scale=next;
    };
    canvas.addEventListener("wheel",wheel,{passive:false});
    return ()=>canvas.removeEventListener("wheel",wheel);
  },[]);


  return (
    <div className="relative w-full h-full bg-[#05050A] text-slate-100 flex flex-col overflow-hidden select-none font-sans">
      {/* Header Toolbar */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-cyan-500/20 bg-zinc-950/80 backdrop-blur-md z-10">
        <div className="flex items-center gap-3">
          <i className="fa-solid fa-project-diagram text-cyan-400 text-lg animate-pulse" />
          <h2 className="text-sm font-bold tracking-wider uppercase text-cyan-400">
            Spatial Neural Matrix
          </h2>
          <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-950/60 border border-cyan-500/30 text-cyan-300 font-mono">
            {loading ? "Loading" : graph.memoryStatus==="unavailable" ? "Memory source unavailable" : graph.visibleMemoryCount+" of "+graph.memoryCount+" listed memories"}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchMatrixData}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-cyan-500/30 text-xs font-mono text-cyan-300 flex items-center gap-2 transition-all"
          >
            <i className={`fa-solid fa-rotate ${loading ? "animate-spin" : ""}`} />
            Refresh records
          </button>
        </div>
      </div>

      <div className="px-4 py-2 flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-400 border-b border-cyan-500/10">
        <span role="status">{graph.health ? "Backend reports "+graph.health.status : "Backend health unavailable"} · configured nodes are not live agents · cosine = stored vector comparison, not proof of common model</span>
        <input aria-label="Filter memory nodes" placeholder="Filter shown memories…" value={filterQuery}
          onChange={e=>{setFilterQuery(e.target.value);setSelectedId(null);}} className="bg-zinc-950 border border-cyan-500/30 rounded px-2 py-1 text-slate-200"/>
      </div>
      <div className="px-4 py-1 flex gap-1 overflow-x-auto flex-shrink-0" aria-label="Neural nodes">
        {nodes.map(node=><button key={node.id} onClick={()=>setSelectedId(node.id)} aria-pressed={selectedId===node.id}
          className="px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap border border-cyan-500/20" style={{color:node.color}}>
          {node.label}</button>)}
      </div>
      {/* 3D Spatial Canvas */}
      <div className="relative flex-1 cursor-grab active:cursor-grabbing overflow-hidden">
        <canvas
          ref={canvasRef}
          width={1200}
          height={800}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          style={{touchAction:"none"}}
          aria-label="Neural graph canvas"
          className="w-full h-full"
        />

        {/* Selected Node Details Overlay */}
        {selectedNode && (
          <div className="absolute top-4 right-4 w-80 bg-zinc-950/90 border border-cyan-500/40 rounded-xl p-4 shadow-2xl backdrop-blur-xl z-20 transition-all">
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2 mb-3">
              <span className="text-xs font-mono text-cyan-400 uppercase tracking-wide">
                {selectedNode.type} Node Details
              </span>
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Close node details"
                className="text-slate-400 hover:text-slate-200 text-sm"
              >
                <i className="fa-solid fa-xmark" />
              </button>
            </div>
            <h3 className="text-sm font-bold text-slate-100 mb-2">{selectedNode.label}</h3>
            {selectedNode.fullContent && (
              <p className="text-xs text-slate-300 font-mono bg-zinc-900/80 p-2.5 rounded-lg border border-white/5 mb-3 leading-relaxed">
                {selectedNode.fullContent}
              </p>
            )}
            <p className="text-xs font-mono text-slate-400">{selectedNode.detail}</p>
            {links.filter(l=>l.kind==="cosine" && (l.source===selectedNode.id || l.target===selectedNode.id)).map(l=>{
              const other=nodes.find(n=>n.id===(l.source===selectedNode.id?l.target:l.source));
              return <div key={l.source+"-"+l.target} className="mt-1 text-xs font-mono text-cyan-400">Stored vector cosine with {other?.label}: {l.similarity.toFixed(3)}</div>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}
