import React, { useState, useCallback, useRef, useEffect } from "react";
  import { motion, AnimatePresence } from "framer-motion";
  import { useOS } from "../context/OSContext";
  import { getAuthToken, imageWorkspaceApi } from "../lib/api";
  import { imageSrc, normalizeImageHistory } from "../lib/imageWorkspaceEvidence";
  import { decodeWallpaper, readWallpaperFile } from "../lib/wallpaperWorkspace";
  import { WALLPAPERS, WALLPAPER_CATEGORIES, getWallpaperQuality, setWallpaperQuality,
    getWallpaperMotion, setWallpaperMotion, getAdjacentWallpaperId } from "../lib/wallpapers";

  /* ── Category pill ───────────────────────────────────────────────────────── */
  function CatPill({ label, active, onClick }) {
    return (
      <motion.button
        whileTap={{ scale: 0.92 }}
        onClick={onClick}
        style={{
          padding: "5px 12px", borderRadius: 20,
          fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
          border: active ? "1px solid rgba(0,240,255,0.6)" : "1px solid rgba(255,255,255,0.1)",
          background: active ? "rgba(0,240,255,0.12)" : "rgba(255,255,255,0.04)",
          color: active ? "#00F0FF" : "rgba(255,255,255,0.5)",
          cursor: "pointer", flexShrink: 0,
          transition: "all 0.18s ease",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        {label}
      </motion.button>
    );
  }

  /* ── Wallpaper card ──────────────────────────────────────────────────────── */
  function WallpaperCard({ wp, active, isFav, onApply, onFav, onDelete, customDataURL }) {
    return (
      <motion.div
        layout
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        style={{ position: "relative", aspectRatio: "16 / 10" }}
      >
        <motion.button
          onClick={onApply}
          aria-label={`Apply ${wp.name}`}
          aria-pressed={active}
          whileHover={{ y: -2, scale: 1.01 }}
          whileTap={{ scale: 0.97 }}
          transition={{ type: "spring", stiffness: 340, damping: 22 }}
          style={{
            width: "100%", height: "100%",
            borderRadius: 14, overflow: "hidden",
            border: active
              ? "2px solid rgba(0,240,255,0.8)"
              : "1px solid rgba(255,255,255,0.08)",
            boxShadow: active
              ? "0 0 0 3px rgba(0,240,255,0.18), 0 18px 40px rgba(0,0,0,0.5)"
              : "0 4px 20px rgba(0,0,0,0.3)",
            cursor: "pointer", position: "relative",
            WebkitTapHighlightColor: "transparent",
            transition: "border-color 0.2s ease, box-shadow 0.2s ease",
            background: "transparent",
          }}
        >
          {/* Preview */}
          {customDataURL ? (
            <div style={{
              position: "absolute", inset: 0,
              backgroundImage: `url(${customDataURL})`,
              backgroundSize: "cover", backgroundPosition: "center",
            }} />
          ) : (
            <div className={`absolute inset-0 ${wp.className}`}>
              {wp.typo?.main && (
                <div className="wp-typo" style={{
                  fontSize: "clamp(16px, 3vw, 28px)",
                  WebkitTextStroke: "0.7px rgba(0,240,255,0.5)",
                  textShadow: "0 0 8px rgba(0,240,255,0.2)",
                }}>
                  {wp.typo.main}
                  {wp.typo.line2 && <span style={{ WebkitTextStroke: "0.7px rgba(255,0,60,0.6)" }}>{wp.typo.line2}</span>}
                </div>
              )}
            </div>
          )}

          {/* Name overlay */}
          <div style={{
            position: "absolute", inset: "auto 0 0 0",
            padding: "20px 10px 8px",
            background: "linear-gradient(to top, rgba(0,0,0,0.9) 0%, transparent 100%)",
          }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#fff" }}>{wp.name}</div>
            {wp.category && (
              <div style={{ fontSize: 9, fontFamily: "'JetBrains Mono', monospace",
                color: "rgba(255,255,255,0.35)", letterSpacing: "0.1em", marginTop: 1 }}>
                {wp.category.toUpperCase()}
              </div>
            )}
          </div>

          {/* Active checkmark */}
          <AnimatePresence>
            {active && (
              <motion.div
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 18 }}
                style={{
                  position: "absolute", top: 8, right: onDelete ? 30 : 8,
                  width: 22, height: 22, borderRadius: "50%",
                  background: "#00F0FF", color: "#000",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 10, fontWeight: 700,
                  boxShadow: "0 0 14px rgba(0,240,255,0.7)",
                }}
              >
                <i className="fa-solid fa-check" />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.button>

        {/* Fav button */}
        <motion.button
          whileTap={{ scale: 0.8 }}
          onClick={onFav}
          style={{
            position: "absolute", top: 7, left: 7,
            width: 24, height: 24, borderRadius: 8,
            background: "rgba(0,0,0,0.6)",
            border: "1px solid rgba(255,255,255,0.1)",
            color: isFav ? "#FCEE09" : "rgba(255,255,255,0.35)",
            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 10, zIndex: 2,
            WebkitTapHighlightColor: "transparent",
            transition: "color 0.2s ease",
          }}
          aria-label={`${isFav?"Remove favorite":"Add to favorites"}: ${wp.name}`}
          title={isFav ? "Remove favorite" : "Add to favorites"}
        >
          <i className={isFav ? "fa-solid fa-star" : "fa-regular fa-star"} />
        </motion.button>

        {/* Delete (custom only) */}
        {onDelete && (
          <motion.button
            whileTap={{ scale: 0.8 }}
            onClick={onDelete}
            style={{
              position: "absolute", top: 7, right: 7,
              width: 24, height: 24, borderRadius: 8,
              background: "rgba(0,0,0,0.6)",
              border: "1px solid rgba(255,0,60,0.2)",
              color: "rgba(255,0,60,0.6)", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 10, zIndex: 2, WebkitTapHighlightColor: "transparent",
            }}
            aria-label={`Delete ${wp.name}`} title="Delete custom wallpaper"
          >
            <i className="fa-solid fa-trash-can" />
          </motion.button>
        )}
      </motion.div>
    );
  }

  /* ── Saved Image Workspace artwork ─────────────────────────────────────── */
  function Preview({image,onApply,onClose}) {
    if(!image)return null;
    return <motion.div initial={{opacity:0,y:4}} animate={{opacity:1,y:0}} style={{padding:10,border:"1px solid rgba(168,85,247,0.35)",borderRadius:12}}>
      <img src={image.dataURL} alt="Wallpaper preview" style={{width:"100%",aspectRatio:"16/10",objectFit:"cover",borderRadius:8}} />
      <div style={{fontSize:11,color:"#cbd5e1",margin:"6px 0"}}>{image.name} · {image.width}×{image.height} · cropped to fill the desktop</div>
      <div style={{display:"flex",gap:8}}>
        <button className="neon-btn" onClick={onApply}>Save and apply</button>
        <button className="neon-btn" onClick={onClose}>Discard preview</button>
      </div>
    </motion.div>;
  }

  function AIArtworkTab({ownerReady,storageReady,isCurrent,onApply,openApp}) {
    const [history,setHistory]=useState(null),[status,setStatus]=useState("loading"),[revision,setRevision]=useState(0);
    const [preview,setPreview]=useState(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
    const checking=useRef(null);
    useEffect(()=>{
      setHistory(null);setStatus("loading");setPreview(null);setMessage("");
      if(!ownerReady||!isCurrent()){setStatus("unavailable");return;}
      const scope=getAuthToken(),ctrl=new AbortController();
      if(!scope){setStatus("unavailable");return;}
      const active=()=>!ctrl.signal.aborted&&scope===getAuthToken()&&isCurrent();
      imageWorkspaceApi.history(scope,ctrl.signal).then(raw=>{
        if(!active())return;
        const accepted=normalizeImageHistory(raw);
        setHistory(accepted);setStatus(accepted?"loaded":"unavailable");
      }).catch(()=>{if(active())setStatus("unavailable");});
      const revoke=e=>{if(e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)))){ctrl.abort();checking.current?.abort();checking.current=null;}};
      window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
      return()=>{ctrl.abort();checking.current?.abort();checking.current=null;window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
    },[ownerReady,isCurrent,revision]);
    async function select(asset){
      if(!ownerReady||!storageReady||!isCurrent())return;
      checking.current?.abort();
      const ctrl=new AbortController();checking.current=ctrl;
      setPreview(null);setBusy(true);setMessage("");
      try{
        const decoded=await decodeWallpaper(imageSrc(asset),ctrl.signal);
        if(checking.current!==ctrl||ctrl.signal.aborted||!isCurrent())return;
        if(decoded.width!==asset.width||decoded.height!==asset.height||decoded.mime!==asset.mime||decoded.byteSize!==asset.byte_size)throw Error("Saved image dimensions or bytes could not be verified.");
        setPreview({...decoded,name:asset.prompt.trim().slice(0,100),aiGenerated:true});
      }catch(err){if(checking.current===ctrl&&!ctrl.signal.aborted&&isCurrent())setMessage(err.message||"Image unavailable.");}
      finally{if(checking.current===ctrl){checking.current=null;if(isCurrent())setBusy(false);}}
    }
    const apply=()=>{
      if(!preview||!isCurrent())return;
      const result=onApply(preview);
      if(result.ok){setPreview(null);setMessage("Wallpaper saved and applied on this browser.");}
      else setMessage(result.message);
    };
    return <div style={{display:"flex",flexDirection:"column",gap:14}}>
      <motion.div initial={{opacity:0,y:4}} animate={{opacity:1,y:0}} style={{
        padding:12,borderRadius:14,background:"rgba(168,85,247,0.06)",border:"1px solid rgba(168,85,247,0.2)"}}>
        <div style={{fontSize:12,fontWeight:600,color:"#A855F7"}}>✦ AI artwork from Image Gen</div>
        <p style={{fontSize:11,color:"#cbd5e1",margin:"6px 0"}}>Generate in Image Gen using its configured server-local runtime, then return here and refresh. No separate cloud generation or automatic wallpaper change.</p>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <button className="neon-btn" onClick={()=>openApp("image")}>Open Image Gen</button>
          <button className="neon-btn" disabled={!ownerReady||busy} onClick={()=>{setBusy(false);setRevision(x=>x+1);}}>Refresh saved images</button>
        </div>
      </motion.div>
      {!storageReady&&<p role="status" style={{fontSize:11,color:"#fcd34d"}}>Custom wallpaper storage unavailable. Built-in scenes remain available.</p>}
      {status==="loading"&&<p role="status" style={{fontSize:11,color:"#cbd5e1"}}>Checking saved images…</p>}
      {status==="unavailable"&&<p role="alert" style={{fontSize:11,color:"#fcd34d"}}>Saved image history unavailable. Refresh after checking Image Gen. Older servers require the updated workspace.</p>}
      {history&&(history.hasMore||history.invalid>0)&&<p role="status" style={{fontSize:11,color:"#fcd34d"}}>Partial history; some images are unavailable.</p>}
      {history?.items.length===0&&<p style={{fontSize:11,color:"#cbd5e1"}}>{history.hasMore||history.invalid?"No verified image in this partial snapshot.":"No saved images yet."}</p>}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
        {history?.items.map(asset=><motion.button key={asset.id} whileHover={{y:-2}} whileTap={{scale:0.96}}
          disabled={!storageReady} onClick={()=>select(asset)} aria-label={`Preview ${asset.prompt}`}
          style={{aspectRatio:"16/10",borderRadius:10,overflow:"hidden",border:"1px solid rgba(168,85,247,0.2)",background:"#14101d",position:"relative",cursor:"pointer"}}>
          <img src={imageSrc(asset)} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
          <span style={{position:"absolute",inset:"auto 0 0",padding:6,background:"rgba(0,0,0,0.75)",color:"#fff",fontSize:10}}>{asset.prompt.slice(0,45)} · {asset.width}×{asset.height}</span>
        </motion.button>)}
      </div>
      {busy&&<p role="status" style={{fontSize:11,color:"#cbd5e1"}}>Checking image preview…</p>}
      {message&&<p role="status" style={{fontSize:11,color:"#fcd34d"}}>{message}</p>}
      <Preview image={preview} onApply={apply} onClose={()=>setPreview(null)}/>
    </div>;
  }

  /* ── Main WallpaperStudio ────────────────────────────────────────────────── */
  export default function WallpaperStudio() {
    const os=useOS();
    return <WallpaperSession key={os.wallpaperScopeVersion} os={os}/>;
  }
  function WallpaperSession({os}) {
    const {wallpaper,setWallpaper,wallpaperState,wallpaperOwnerReady,wallpaperStorageReady,
      isWallpaperScopeCurrent,mutateWallpaper,openApp}=os;
    const [tab,setTab]=useState("browse"),[category,setCategory]=useState("All"),[search,setSearch]=useState("");
    const [random,setRandom]=useState(false),[motionPref,setMotionPref]=useState(()=>getWallpaperMotion()),[quality,setQuality]=useState(()=>getWallpaperQuality());
    const [preview,setPreview]=useState(null),[message,setMessage]=useState(""),[uploading,setUploading]=useState(false),[deleteId,setDeleteId]=useState(null);
    const fileRef=useRef(null),upload=useRef(null);
    const {favorites:favs,recent,customs}=wallpaperState;
    useEffect(()=>{
      const revoke=e=>{if(e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)))){upload.current?.abort();upload.current=null;}};
      window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
      return()=>{upload.current?.abort();upload.current=null;window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
    },[]);
    const changeTab=next=>{
      upload.current?.abort();upload.current=null;setUploading(false);setPreview(null);setDeleteId(null);setMessage("");setTab(next);
    };
    const applyWallpaper=useCallback(id=>{
      const r=setWallpaper(id);
      setMessage(r.message||"");return r;
    },[setWallpaper]);
    const saveAndApply=useCallback(image=>{
      const r=mutateWallpaper({kind:"saveApply",image});
      if(r.ok){setCategory("Custom");setPreview(null);setMessage("Wallpaper saved and applied on this browser.");}
      else setMessage(r.message);
      return r;
    },[mutateWallpaper]);

    const handlePrev=useCallback(()=>applyWallpaper(getAdjacentWallpaperId(wallpaper,-1)),[wallpaper,applyWallpaper]);
    const handleNext=useCallback(()=>applyWallpaper(getAdjacentWallpaperId(wallpaper,1)),[wallpaper,applyWallpaper]);
    const handleRandom=useCallback(()=>{
      const all=[...WALLPAPERS,...customs].filter(w=>w.id!==wallpaper);
      const next=all[Math.floor(Math.random()*all.length)];
      if(next)applyWallpaper(next.id);
    },[customs,wallpaper,applyWallpaper]);
    const handleToggleMotion=useCallback(()=>{
      const next=motionPref==="playing"?"paused":"playing";
      if(setWallpaperMotion(next)){setMotionPref(next);setMessage("");}
      else setMessage("Motion setting could not be saved.");
    },[motionPref]);
    const handleQualityChange=useCallback(q=>{
      if(setWallpaperQuality(q)){setQuality(q);setMessage("");}
      else setMessage("Quality setting could not be saved.");
    },[]);
    useEffect(()=>{
      if(!random)return;
      const timer=setInterval(()=>{if(isWallpaperScopeCurrent())handleRandom();},5*60*1000);
      return()=>clearInterval(timer);
    },[random,handleRandom,isWallpaperScopeCurrent]);
    const handleFav=useCallback(id=>{
      const r=mutateWallpaper({kind:"favorite",id});setMessage(r.message||"");
    },[mutateWallpaper]);
    const handleUpload=useCallback(async e=>{
      const file=e.target.files?.[0];e.target.value="";
      if(!file||!wallpaperStorageReady||!isWallpaperScopeCurrent())return;
      upload.current?.abort();const ctrl=new AbortController();upload.current=ctrl;
      const current=()=>upload.current===ctrl&&!ctrl.signal.aborted&&isWallpaperScopeCurrent();
      setPreview(null);setUploading(true);setMessage("");
      try{
        const data=await readWallpaperFile(file,ctrl.signal);
        if(!current())return;
        const image=await decodeWallpaper(data,ctrl.signal);
        if(!current())return;
        const name=file.name.replace(/\.[^.]+$/,"").trim().slice(0,100)||"Custom image";
        setPreview({...image,name,aiGenerated:false});
      }catch(err){if(current())setMessage(err.message||"File could not be verified.");}
      finally{if(upload.current===ctrl){upload.current=null;if(isWallpaperScopeCurrent())setUploading(false);}}
    },[wallpaperStorageReady,isWallpaperScopeCurrent]);
    const handleDeleteCustom=id=>setDeleteId(id);
    const confirmDelete=()=>{
      if(!deleteId||!isWallpaperScopeCurrent())return;
      const r=mutateWallpaper({kind:"delete",id:deleteId});
      if(r.ok){setDeleteId(null);setMessage("Custom wallpaper deleted.");}
      else setMessage(r.message);
    };
    const matches=w=>!search.trim()||w.name.toLowerCase().includes(search.toLowerCase());
    const builtInFiltered=(category==="Custom"?[]:category==="Favorites"?WALLPAPERS.filter(w=>favs.includes(w.id)):
      category==="All"?WALLPAPERS:WALLPAPERS.filter(w=>w.category===category)).filter(matches);
    const customFiltered=(category==="All"||category==="Custom"?customs:category==="Favorites"?customs.filter(w=>favs.includes(w.id)):[]).filter(matches);
    const allVisible=[...builtInFiltered,...customFiltered];

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Tab bar: Browse / AI Generate */}
        <div style={{ display: "flex", gap: 6, marginBottom: -4 }}>
          <button
            onClick={() => changeTab("browse")}
            style={{
              padding: "6px 14px", borderRadius: 8, fontSize: 11,
              fontFamily: "'JetBrains Mono', monospace",
              border: tab === "browse" ? "1px solid rgba(0,240,255,0.5)" : "1px solid rgba(255,255,255,0.1)",
              background: tab === "browse" ? "rgba(0,240,255,0.10)" : "rgba(255,255,255,0.04)",
              color: tab === "browse" ? "#00F0FF" : "rgba(255,255,255,0.45)",
              cursor: "pointer", transition: "all 0.18s",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <i className="fa-solid fa-image" style={{ marginRight: 5, fontSize: 9 }} />Browse
          </button>
          <button
            onClick={() => changeTab("ai")}
            style={{
              padding: "6px 14px", borderRadius: 8, fontSize: 11,
              fontFamily: "'JetBrains Mono', monospace",
              border: tab === "ai" ? "1px solid rgba(168,85,247,0.55)" : "1px solid rgba(255,255,255,0.1)",
              background: tab === "ai" ? "rgba(168,85,247,0.12)" : "rgba(255,255,255,0.04)",
              color: tab === "ai" ? "#A855F7" : "rgba(255,255,255,0.45)",
              cursor: "pointer", transition: "all 0.18s",
              WebkitTapHighlightColor: "transparent",
              display: "flex", alignItems: "center", gap: 5,
            }}
          >
            <i className="fa-solid fa-wand-magic-sparkles" style={{ fontSize: 9 }} />
            ✦ AI Artwork
            <span style={{ fontSize: 8, padding: "1px 5px", borderRadius: 4,
              background: "rgba(168,85,247,0.2)", color: "#A855F7", fontWeight: 700 }}>
              NEW
            </span>
          </button>
        </div>

        {/* AI Generate tab */}
        {tab === "ai" && <AIArtworkTab ownerReady={wallpaperOwnerReady} storageReady={wallpaperStorageReady} isCurrent={isWallpaperScopeCurrent} onApply={saveAndApply} openApp={openApp} />}

        {/* Browse tab */}
        {tab === "browse" && (
        <>
        {!wallpaperStorageReady&&<p role="status" style={{fontSize:11,color:"#fcd34d"}}>Account wallpaper storage unavailable. Built-in scenes can still be selected.</p>}
        <p style={{fontSize:10,color:"#94a3b8"}}>Custom images are organised by signed-in account in this browser, not synced or encrypted. Older unassigned files remain untouched; re-upload the original image if needed.</p>
        {message&&<p role="status" style={{fontSize:11,color:"#fcd34d"}}>{message}</p>}
        {uploading&&<p role="status" style={{fontSize:11,color:"#cbd5e1"}}>Checking image preview…</p>}
        <Preview image={preview} onApply={()=>saveAndApply(preview)} onClose={()=>setPreview(null)}/>
        {deleteId&&<div role="alertdialog" aria-label="Delete custom wallpaper" style={{padding:12,border:"1px solid #be123c",borderRadius:10}}>
          <p style={{fontSize:11,color:"#fff"}}>Delete {customs.find(w=>w.id===deleteId)?.name||"this custom wallpaper"} from this browser? If active, the default scenic wallpaper will be selected.</p>
          <button className="neon-btn" onClick={confirmDelete}>Confirm delete</button>{" "}
          <button className="neon-btn" onClick={()=>setDeleteId(null)}>Cancel</button>
        </div>}
        {/* Quick controls toolbar: Prev, Next, Random, Motion, Quality */}
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          flexWrap: "wrap", gap: 8, padding: "8px 12px",
          background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 10,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              onClick={handlePrev}
              title="Previous Wallpaper"
              style={{
                height: 28, padding: "0 10px", borderRadius: 6,
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)",
                color: "#fff", fontSize: 11, cursor: "pointer", display: "flex", alignItems: "center", gap: 5,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              <i className="fa-solid fa-chevron-left" style={{ fontSize: 9 }} /> Prev
            </button>
            <button
              onClick={handleNext}
              title="Next Wallpaper"
              style={{
                height: 28, padding: "0 10px", borderRadius: 6,
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)",
                color: "#fff", fontSize: 11, cursor: "pointer", display: "flex", alignItems: "center", gap: 5,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              Next <i className="fa-solid fa-chevron-right" style={{ fontSize: 9 }} />
            </button>
            <button
              onClick={handleRandom}
              title="Random Wallpaper"
              style={{
                height: 28, padding: "0 10px", borderRadius: 6,
                background: "rgba(0,240,255,0.08)", border: "1px solid rgba(0,240,255,0.25)",
                color: "#00F0FF", fontSize: 11, cursor: "pointer", display: "flex", alignItems: "center", gap: 5,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              <i className="fa-solid fa-shuffle" style={{ fontSize: 10 }} /> Random
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {/* Motion toggle */}
            <button
              onClick={handleToggleMotion}
              title={motionPref === "playing" ? "Pause wallpaper animation" : "Resume wallpaper animation"}
              style={{
                height: 28, padding: "0 10px", borderRadius: 6,
                background: motionPref === "playing" ? "rgba(57,255,20,0.12)" : "rgba(255,0,85,0.12)",
                border: motionPref === "playing" ? "1px solid rgba(57,255,20,0.4)" : "1px solid rgba(255,0,85,0.4)",
                color: motionPref === "playing" ? "#39FF14" : "#FF0055",
                fontSize: 11, cursor: "pointer", display: "flex", alignItems: "center", gap: 5,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              <i className={motionPref === "playing" ? "fa-solid fa-pause" : "fa-solid fa-play"} style={{ fontSize: 9 }} />
              {motionPref === "playing" ? "Motion Active" : "Motion Paused"}
            </button>

            {/* Quality mode */}
            <div style={{ display: "flex", gap: 2, background: "rgba(0,0,0,0.3)", borderRadius: 6, padding: 2 }}>
              {["auto", "high", "medium", "low"].map((q) => (
                <button
                  key={q}
                  onClick={() => handleQualityChange(q)}
                  style={{
                    height: 24, padding: "0 7px", borderRadius: 4,
                    border: "none",
                    background: quality === q ? "rgba(0,240,255,0.22)" : "transparent",
                    color: quality === q ? "#00F0FF" : "rgba(255,255,255,0.45)",
                    fontSize: 9, cursor: "pointer", textTransform: "uppercase",
                    fontFamily: "'JetBrains Mono', monospace", fontWeight: quality === q ? 700 : 400,
                  }}
                >
                  {q === "low" ? "Eco" : q}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Header row */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* Search */}
          <div style={{ flex: 1, minWidth: 120, position: "relative" }}>
            <i className="fa-solid fa-magnifying-glass" style={{
              position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)",
              fontSize: 11, color: "rgba(255,255,255,0.3)", pointerEvents: "none",
            }} />
            <input
              type="text"
              placeholder="Search wallpapers…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: "100%", height: 34, paddingLeft: 30, paddingRight: 10,
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 10, outline: "none", color: "#fff",
                fontSize: 12, fontFamily: "'JetBrains Mono', monospace",
              }}
            />
          </div>

          {/* Upload button */}
          <motion.button
            whileTap={{ scale: 0.93 }}
            onClick={() => fileRef.current?.click()}
            disabled={!wallpaperStorageReady}
            style={{
              height: 34, padding: "0 12px", borderRadius: 10, flexShrink: 0,
              background: "rgba(0,240,255,0.08)", border: "1px solid rgba(0,240,255,0.25)",
              color: "#00F0FF", fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
              cursor: "pointer", display: "flex", alignItems: "center", gap: 6,
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <i className="fa-solid fa-upload" style={{ fontSize: 10 }} />
            Upload
          </motion.button>
          <input
            ref={fileRef}
            type="file" aria-label="Upload custom wallpaper" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }}
            onChange={handleUpload}
          />

          {/* Random toggle */}
          <motion.button
            whileTap={{ scale: 0.93 }}
            onClick={() => setRandom((v) => !v)}
            aria-pressed={random} title="Rotate wallpaper every 5 minutes while this studio is open"
            style={{
              height: 34, width: 34, borderRadius: 10, flexShrink: 0,
              background: random ? "rgba(252,238,9,0.12)" : "rgba(255,255,255,0.05)",
              border: random ? "1px solid rgba(252,238,9,0.4)" : "1px solid rgba(255,255,255,0.1)",
              color: random ? "#FCEE09" : "rgba(255,255,255,0.4)",
              cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <i className="fa-solid fa-shuffle" style={{ fontSize: 12 }} />
          </motion.button>
        </div>

        {/* Category pills */}
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
          {WALLPAPER_CATEGORIES.map((cat) => (
            <CatPill
              key={cat}
              label={cat === "Favorites" ? `★ Favs (${favs.length})` : cat === "Custom" ? `Custom (${customs.length})` : cat}
              active={category === cat}
              onClick={() => setCategory(cat)}
            />
          ))}
        </div>

        {/* Recently used strip */}
        {category === "All" && recent.length > 0 && !search && (
          <div>
            <div style={{
              fontSize: 10, fontFamily: "'JetBrains Mono', monospace",
              color: "rgba(255,255,255,0.3)", letterSpacing: "0.1em",
              marginBottom: 8, textTransform: "uppercase",
            }}>Recent</div>
            <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
              {recent.slice(0, 6).map((id) => {
                const wp = [...WALLPAPERS, ...customs].find((w) => w.id === id);
                if (!wp) return null;
                const active = wallpaper === id;
                return (
                  <motion.button
                    key={id}
                    aria-label={`Apply recently used ${wp.name}`}
                    aria-pressed={active}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => applyWallpaper(id)}
                    style={{
                      flexShrink: 0, width: 64, height: 40, borderRadius: 8, overflow: "hidden",
                      border: active ? "2px solid rgba(0,240,255,0.8)" : "1px solid rgba(255,255,255,0.1)",
                      cursor: "pointer", position: "relative", background: "transparent",
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    {wp.dataURL ? (
                      <div style={{
                        position: "absolute", inset: 0,
                        backgroundImage: `url(${wp.dataURL})`,
                        backgroundSize: "cover", backgroundPosition: "center",
                      }} />
                    ) : (
                      <div className={`absolute inset-0 ${wp.className}`} style={{ transform: "scale(1)" }} />
                    )}
                    {active && (
                      <div style={{
                        position: "absolute", inset: 0, display: "flex",
                        alignItems: "center", justifyContent: "center",
                        background: "rgba(0,240,255,0.1)",
                      }}>
                        <i className="fa-solid fa-check" style={{ color: "#00F0FF", fontSize: 10 }} />
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>
        )}

        {/* Count */}
        <div style={{
          fontSize: 10, fontFamily: "'JetBrains Mono', monospace",
          color: "rgba(255,255,255,0.3)", letterSpacing: "0.08em",
        }}>
          {allVisible.length} wallpaper{allVisible.length !== 1 ? "s" : ""} · {random ? "🔀 rotating while studio is open" : "manual"}
        </div>

        {/* Grid */}
        <AnimatePresence mode="popLayout">
          {allVisible.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              style={{
                padding: "40px 0", textAlign: "center",
                color: "rgba(255,255,255,0.25)", fontSize: 13,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              No wallpapers found
            </motion.div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <AnimatePresence>
                {allVisible.map((wp) => (
                  <WallpaperCard
                    key={wp.id}
                    wp={wp}
                    active={wallpaper === wp.id}
                    isFav={favs.includes(wp.id)}
                    onApply={() => applyWallpaper(wp.id)}
                    onFav={() => handleFav(wp.id)}
                    onDelete={wp.category === "Custom" ? () => handleDeleteCustom(wp.id) : undefined}
                    customDataURL={wp.dataURL}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}
        </AnimatePresence>
        </>
        )}
      </div>
    );
  }
  