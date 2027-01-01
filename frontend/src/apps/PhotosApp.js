import React,{useCallback,useEffect,useRef,useState} from "react";
import {getAuthToken,photoLibraryApi,imageWorkspaceApi} from "../lib/api";
import {normalizeImageHistory,imageSrc} from "../lib/imageWorkspaceEvidence";
import {normalizePhotoList,preparePhoto,verifyPhotoUpload,verifyPhotoAsset,verifyPhotoFavorite,verifyPhotoRemoval,previewGeneratedPhoto} from "../lib/photoLibraryEvidence";
import {browserDownload,formatSize} from "../lib/workspaceFiles";

const SIDEBAR_ITEMS=[
 {id:"all",label:"All Photos",icon:"fa-images"},
 {id:"favorites",label:"Favourites",icon:"fa-heart",color:"#EC4899"},
 {id:"recent",label:"Recently Added",icon:"fa-clock",color:"#60A5FA"},
 {id:"artwork",label:"AI Artwork · saved",icon:"fa-wand-magic-sparkles",color:"#A78BFA"}
];
const transition=e=>e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
const errorText=(e,fallback)=>typeof e?.message==="string"&&e.message.length<=300?e.message:fallback;
const day=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString():"Not recorded";
const buttonClass="text-[#007aff] hover:text-[#0056b3] text-xs font-semibold bg-[#007aff]/10 px-2 py-1 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const lightButton="text-white text-xs bg-white/10 hover:bg-white/20 border border-white/20 px-3 py-2 rounded-lg disabled:opacity-50";
const pendingNotice="The upload is not confirmed. Retry the same upload here, or refresh the library before starting another one.";

export default function PhotosApp(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),version:0}));
 useEffect(()=>{
  const changed=e=>{if(transition(e))setIdentity(v=>({scope:getAuthToken(),version:v.version+1}));};
  window.addEventListener("omniverse:auth-changed",changed);window.addEventListener("storage",changed);
  return()=>{window.removeEventListener("omniverse:auth-changed",changed);window.removeEventListener("storage",changed);};
 },[]);
 // An account change may already be visible to the interceptor before its
 // queued storage event reaches React. Never render the retired photo session.
 if(!identity.scope||identity.scope!==getAuthToken())return <div data-testid="photos-app" className="h-full bg-[#f6f6f7] text-slate-700 p-5" role="status">Photo library unavailable. Sign in to view your workspace.</div>;
 return <PhotoSession key={identity.version} scope={identity.scope}/>;
}

function PhotoSession({scope}){
 const [category,setCategory]=useState("all"),[search,setSearch]=useState(""),[query,setQuery]=useState(""),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0);
 const [page,setPage]=useState(null),[status,setStatus]=useState("loading"),[message,setMessage]=useState("");
 const [pending,setPending]=useState(null),[uncertain,setUncertain]=useState(false),[preparing,setPreparing]=useState(false),[mutating,setMutating]=useState(false);
 const [active,setActive]=useState(null),[opening,setOpening]=useState(false),[deleteConfirm,setDeleteConfirm]=useState(false),[discardConfirm,setDiscardConfirm]=useState(false);
 const [broken,setBroken]=useState([]);
 const alive=useRef(false),readRef=useRef(null),prepareRef=useRef(null),writeRef=useRef(null),assetRef=useRef(null),fileRef=useRef(null),dialogRef=useRef(null),closeRef=useRef(null),confirmRef=useRef(null);
 const matches=useCallback(()=>alive.current&&getAuthToken()===scope,[scope]);
 const live=useCallback((ref,ctrl)=>matches()&&ref.current===ctrl&&!ctrl.signal.aborted,[matches]);
 const cancelOperations=useCallback(()=>{
  alive.current=false;
  [readRef,prepareRef,writeRef,assetRef].forEach(r=>{r.current?.abort();r.current=null;});
 },[]);
 useEffect(()=>{
  alive.current=true;
  const revoke=e=>{if(transition(e))cancelOperations();};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{
   cancelOperations();
   window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);
  };
 },[cancelOperations]);
 const refresh=useCallback(()=>setRevision(x=>x+1),[]);
 useEffect(()=>{
  const ctrl=new AbortController();readRef.current?.abort();readRef.current=ctrl;
  setPage(null);setStatus("loading");setBroken([]);
  const current=()=>live(readRef,ctrl);
  const load=async()=>{
   try{
    if(!matches())return;
    let result;
    if(category==="artwork"){
     const raw=await imageWorkspaceApi.history(scope,ctrl.signal),history=normalizeImageHistory(raw);
     if(!history)throw Error("Saved image history unavailable");
     result={items:history.items,invalid:history.invalid,hasMore:history.hasMore,nextOffset:null,capped:history.hasMore,offset:0};
    }else{
     const raw=await photoLibraryApi.list({offset,favorite:category==="favorites",recent:category==="recent",search:query},scope,ctrl.signal);
     result=await normalizePhotoList(raw,offset);
     if(!result)throw Error("Photo listing receipt unavailable");
    }
    if(current()){setPage(result);setStatus("loaded");}
   }catch{if(current()){setPage(null);setStatus("unavailable");}}
   finally{if(readRef.current===ctrl)readRef.current=null;}
  };
  load();
  return()=>{ctrl.abort();};
 },[category,query,offset,revision,scope,matches,live]);
 const closePhoto=useCallback(()=>{
  assetRef.current?.abort();assetRef.current=null;
  setOpening(false);setActive(null);setDeleteConfirm(false);
 },[]);
 const activeId=active?.id;
 useEffect(()=>{
  if(!activeId)return;
  const previous=document.activeElement;closeRef.current?.focus();
  return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
 },[activeId]);
 useEffect(()=>{if(deleteConfirm)confirmRef.current?.focus();},[deleteConfirm]);
 useEffect(()=>{
  const key=e=>{
   if(e.key==="Escape"){
    if(deleteConfirm){setDeleteConfirm(false);}
    else if(active||opening){closePhoto();}
    else if(discardConfirm){setDiscardConfirm(false);}
   }
   if(e.key==="Tab"&&active&&dialogRef.current){
    const controls=[...dialogRef.current.querySelectorAll("button:not([disabled])")];
    const first=controls[0],last=controls[controls.length-1];
    if(first&&last){
     if(e.shiftKey&&(document.activeElement===first||!dialogRef.current.contains(document.activeElement))){e.preventDefault();last.focus();}
     else if(!e.shiftKey&&(document.activeElement===last||!dialogRef.current.contains(document.activeElement))){e.preventDefault();first.focus();}
    }
   }
  };
  window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);
 },[active,opening,deleteConfirm,discardConfirm,closePhoto]);
 const switchCategory=next=>{closePhoto();setOffset(0);setCategory(next);setQuery("");setSearch("");setMessage("");};
 const searchLibrary=e=>{
  e.preventDefault();if(category==="artwork")return;
  closePhoto();setOffset(0);setQuery(search.trim().slice(0,100));refresh();
 };
 const changePage=next=>{closePhoto();setOffset(next);};
 const select=async row=>{
  if(!matches())return;
  closePhoto();const ctrl=new AbortController();assetRef.current=ctrl;setOpening(true);setMessage("");
  try{
   let photo;
   if(category==="artwork")photo=await previewGeneratedPhoto(row,ctrl.signal);
   else{
    const data=await photoLibraryApi.asset(row.id,scope,ctrl.signal);
    if(!live(assetRef,ctrl))return;
    photo=await verifyPhotoAsset(data,row,ctrl.signal);
   }
   if(live(assetRef,ctrl))setActive(photo);
  }catch(e){if(live(assetRef,ctrl))setMessage(errorText(e,"Photo preview unavailable."));}
  finally{if(assetRef.current===ctrl){assetRef.current=null;if(matches())setOpening(false);}}
 };
 const chooseFile=async e=>{
  const file=e.target.files?.[0];e.target.value="";
  if(!file||!matches()||writeRef.current||pending?.request)return;
  prepareRef.current?.abort();const ctrl=new AbortController();prepareRef.current=ctrl;
  closePhoto();setPreparing(true);setMessage("");setUncertain(false);
  try{
   const prepared=await preparePhoto(file,ctrl.signal);
   if(live(prepareRef,ctrl))setPending(prepared);
  }catch(err){if(live(prepareRef,ctrl))setMessage(errorText(err,"Photo could not be opened."));}
  finally{if(prepareRef.current===ctrl){prepareRef.current=null;if(matches())setPreparing(false);}}
 };
 const beginWrite=()=>{
  if(!matches()||writeRef.current)return null;
  const ctrl=new AbortController();writeRef.current=ctrl;setMutating(true);setMessage("");return ctrl;
 };
 const finishWrite=ctrl=>{if(writeRef.current===ctrl){writeRef.current=null;if(matches())setMutating(false);}};
 const save=async()=>{
  if(!pending||preparing)return;
  const ctrl=beginWrite();if(!ctrl)return;
  const request=pending;
  try{
   const raw=await photoLibraryApi.upload(request.request,scope,ctrl.signal);
   if(!live(writeRef,ctrl))return;
   const meta=await verifyPhotoUpload(raw,request);
   if(!live(writeRef,ctrl))return;
   setPending(null);setUncertain(false);setDiscardConfirm(false);
   setMessage(`Saved and checksum-confirmed: ${meta.name}`);
   setCategory("all");setSearch("");setQuery("");setOffset(0);refresh();
  }catch(e){if(live(writeRef,ctrl)){setUncertain(true);setMessage(pendingNotice+(e?.response?.status===410?" This operation was removed.":""));}}
  finally{finishWrite(ctrl);}
 };
 const discard=()=>{
  if(mutating)return;
  if(uncertain&&!discardConfirm){setDiscardConfirm(true);return;}
  setPending(null);setUncertain(false);setDiscardConfirm(false);
  setMessage(uncertain?"Local preview discarded. Refresh before re-uploading; the server request was not cancelled.":"");
 };
 const favourite=async row=>{
  if(!row||category==="artwork"||row.kind==="generated")return;
  const ctrl=beginWrite();if(!ctrl)return;
  try{
   const wanted=!row.favorite,raw=await photoLibraryApi.favorite(row.id,{expected:row.favorite,favorite:wanted,sha256:row.sha256},scope,ctrl.signal);
   if(!live(writeRef,ctrl))return;
   const meta=await verifyPhotoFavorite(raw,row,wanted);
   if(!live(writeRef,ctrl))return;
   setActive(current=>current?.id===meta.id?{...current,favorite:meta.favorite}:current);
   setMessage(wanted?"Favourite confirmed.":"Removed from favourites.");refresh();
  }catch(e){if(live(writeRef,ctrl)){setMessage("Favourite change not confirmed. Refresh and retry.");refresh();}}
  finally{finishWrite(ctrl);}
 };
 const remove=async()=>{
  if(!active||active.kind!=="stored"||!deleteConfirm)return;
  const row=active,ctrl=beginWrite();if(!ctrl)return;
  try{
   const raw=await photoLibraryApi.remove(row.id,{sha256:row.sha256},scope,ctrl.signal);
   if(!live(writeRef,ctrl))return;
   verifyPhotoRemoval(raw,row);
   closePhoto();setMessage("Photo removed from the library; original and thumbnail bytes removed from the active record.");refresh();
  }catch(e){if(live(writeRef,ctrl)){setMessage("Removal not confirmed. Refresh before retrying.");refresh();}}
  finally{finishWrite(ctrl);}
 };
 const download=()=>{
  if(!matches()||!active||active.kind!=="stored")return;
  try{browserDownload({bytes:active.bytes,name:active.name});setMessage("Verified original passed to your browser for download.");}
  catch{setMessage("Original download could not be started.");}
 };
 const list=page?.items||[],visible=category==="artwork"&&search.trim()?list.filter(x=>x.prompt.toLowerCase().includes(search.toLowerCase().trim())):list;
 const artworkPartial=!!(page?.invalid||page?.hasMore);
 const artworkEmptyTitle=artworkPartial?(list.length?"No matching saved artwork in this partial view.":"No verified artwork in this partial view."):list.length?"No saved artwork matches this search.":"No saved artwork in this view.";
 const artworkEmptyHint=artworkPartial?(list.length?"Change or clear your search. Additional or unavailable saved artwork may exist.":"Additional or unavailable saved artwork may exist."):list.length?"Change or clear your search.":"Generate and save in Image Gen first.";
 const busy=preparing||mutating;
 const nav=(mobile)=>SIDEBAR_ITEMS.map(item=><button key={item.id} onClick={()=>switchCategory(item.id)} aria-pressed={category===item.id}
  className={mobile?`px-3 py-1 rounded-full text-xs whitespace-nowrap flex items-center gap-1.5 font-medium transition-colors ${category===item.id?"bg-[#007aff] text-white shadow-sm":"bg-white/80 text-[#374151] border border-slate-200"}`:
   `w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md transition-colors text-left ${category===item.id?"bg-[#007aff] text-white font-medium shadow-sm":"hover:bg-[#e2e5e9] text-[#374151]"}`}>
  <i className={`fa-solid ${item.icon}`} style={{color:category===item.id?"#ffffff":item.color}}/><span className="truncate">{item.label}</span>
 </button>);
 const uploadButton=<button className={buttonClass} onClick={()=>fileRef.current?.click()} disabled={busy||!!pending||status!=="loaded"||category==="artwork"} aria-label="Choose photo to upload"><i className="fa-solid fa-plus mr-1"/>Upload</button>;
 return <div className="flex h-full w-full bg-[#f6f6f7] text-[#1c1c1e] font-sans overflow-hidden select-none" data-testid="photos-app">
  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseFile} className="hidden" aria-label="Photo file"/>
  <aside className="hidden md:flex w-56 bg-[#eef0f3]/90 border-r border-[#d1d5db] flex-col p-3 flex-shrink-0 backdrop-blur-md">
   <div className="flex items-center justify-between mb-3 px-2">
    <div><div className="font-bold text-sm text-[#111827]">Photos Library</div><div className="text-[11px] text-[#6b7280]">Workspace media</div></div>
    {uploadButton}
   </div>
   <div className="flex-1 overflow-y-auto space-y-1 text-xs"><div className="px-2 text-[10px] font-semibold tracking-wider text-[#9ca3af] uppercase mb-1">Library Categories</div>{nav(false)}</div>
   <div className="pt-2 border-t border-[#d1d5db] text-[10px] text-slate-500 text-center font-mono">Personal photos · verified originals</div>
  </aside>
  <div className="flex-1 flex flex-col min-w-0 bg-white">
   <div className="flex md:hidden overflow-x-auto gap-1.5 p-2 bg-[#eef0f3] border-b border-[#d1d5db] flex-shrink-0">{nav(true)}</div>
   <div className="min-h-11 border-b border-[#e5e7eb] px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#f9fafb]">
    <div className="flex items-center gap-2 truncate"><h2 className="text-sm font-bold text-slate-800">{SIDEBAR_ITEMS.find(s=>s.id===category)?.label}</h2>
     {status==="loaded"&&<span className="text-xs text-slate-500 font-mono">({visible.length} shown)</span>}</div>
    <div className="flex items-center gap-2 flex-wrap">
     <div className="md:hidden">{uploadButton}</div>
     <button className={buttonClass} disabled={busy} onClick={refresh}>Refresh</button>
     <form onSubmit={searchLibrary} className="flex items-center gap-1">
      <label className="relative"><span className="sr-only">Search photos</span><i className="fa-solid fa-magnifying-glass absolute left-2 top-2 text-slate-400 text-xs"/>
       <input value={search} maxLength={100} onChange={e=>setSearch(e.target.value)} placeholder="Search…" className="pl-7 pr-2 py-1 bg-white border border-[#d1d5db] rounded-lg text-xs text-slate-800 w-28 sm:w-44 shadow-sm"/></label>
      {category!=="artwork"&&<button className={buttonClass} type="submit">Search</button>}
     </form>
    </div>
   </div>
   <div className="px-3 py-2 text-[11px] text-slate-500 border-b border-slate-100">
    {category==="artwork"?"Read-only saved Image Gen results. No generation or cloud fetch from Photos.":category==="recent"?"Photos added in the past 7 days. Original uploads are stored on the workspace server.":"PNG, JPEG or static WebP up to 5 MiB / 24 megapixels. Upload only after preview and confirmation; original bytes are stored on the workspace server, including any embedded metadata."}
   </div>
   {message&&<p role="status" className="px-3 py-2 bg-amber-50 text-amber-900 text-xs">{message}</p>}
   {preparing&&<p role="status" className="px-3 py-2 text-xs text-slate-600">Checking local photo preview…</p>}
   {pending&&<section className="mx-3 my-2 p-3 rounded-xl border border-sky-200 bg-sky-50" aria-label="Local photo preview">
    <div className="flex flex-wrap items-center gap-3">
     <img src={pending.preview.src} alt="Local upload preview" className="w-28 h-20 object-contain bg-slate-900 rounded-lg"/>
     <div className="flex-1 min-w-40"><p className="font-semibold text-sm break-all">{pending.preview.name}</p><p className="text-xs text-slate-600">{pending.preview.width}×{pending.preview.height} · {formatSize(pending.preview.size)} · not yet confirmed saved</p></div>
     <button className={buttonClass} onClick={save} disabled={mutating}>{mutating?"Saving…":uncertain?"Retry same upload":"Save to Photos"}</button>
     <button className={buttonClass} onClick={discard} disabled={mutating}>Discard local preview</button>
    </div>
    {discardConfirm&&<div role="alertdialog" aria-label="Discard uncertain upload" className="mt-2 text-xs text-amber-900">
     The upload might already have been stored. Discarding clears the local retry marker, not a server request. Check the library before re-uploading.
     <button className={buttonClass+" ml-2"} onClick={discard}>Confirm discard</button>
     <button className={buttonClass+" ml-2"} onClick={()=>setDiscardConfirm(false)}>Keep preview</button>
    </div>}
   </section>}
   <div className="flex-1 overflow-y-auto p-4">
    {status==="loading"&&<p role="status" className="text-xs text-slate-600">Checking photo library…</p>}
    {status==="unavailable"&&<p role="alert" className="text-xs text-amber-800">{category==="artwork"?"Saved image history unavailable.":"Photo storage unavailable. The updated persistent backend is required."} Refresh to retry.</p>}
    {page&&(page.invalid>0||page.hasMore)&&<p role="status" className="text-xs text-amber-800 mb-2">{page.invalid>0?`${page.invalid} unavailable or invalid items omitted. `:""}{page.hasMore?(category==="artwork"?"Additional saved images may exist.":page.capped?"Listing limit reached; refine your search.":"More photos available on the next page."):""}</p>}
    {status==="loaded"&&visible.length===0&&<div className="py-12 text-center text-slate-500">
     <i className="fa-solid fa-images text-4xl text-slate-300"/><p className="font-semibold text-sm mt-3">{category==="artwork"?artworkEmptyTitle:page.invalid||page.hasMore?"No verified photos in this page.":"No photos match this view."}</p>
     <p className="text-xs mt-1">{category==="artwork"?artworkEmptyHint:"Choose Upload to add a photo, or change your filter."}</p>
    </div>}
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
     {visible.map(row=>{
      const generated=category==="artwork",name=generated?row.prompt:row.name,src=generated?imageSrc(row):row.thumb;
      return <div key={row.id} className="group relative aspect-[4/3] rounded-xl shadow-sm hover:shadow-md transition-all duration-200">
       <button onClick={()=>select(row)} aria-label={`View ${name}`} className="relative w-full h-full rounded-xl overflow-hidden border border-slate-200 bg-slate-900 cursor-pointer hover:scale-[1.02] transition-transform duration-200 focus-visible:ring-2 focus-visible:ring-sky-500">
        {broken.includes(row.id)?<span className="text-white/70 text-xs">Preview unavailable</span>:<img src={src} alt={name} onError={()=>setBroken(b=>b.includes(row.id)?b:[...b,row.id])} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" loading="lazy"/>}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2 text-left">
         <div className="text-white text-xs font-bold truncate">{name}</div><div className="text-white/70 text-[10px] font-mono">{row.width}×{row.height}</div>
        </div>
       </button>
       {!generated&&<button aria-label={`${row.favorite?"Remove from favourites":"Add to favourites"}: ${name}`} aria-pressed={row.favorite} disabled={mutating}
        onClick={()=>favourite(row)} className="absolute top-2 right-2 rounded-full bg-black/60 text-white w-7 h-7 text-xs hover:bg-black/80 disabled:opacity-50">
        <i className={`${row.favorite?"fa-solid text-pink-400":"fa-regular"} fa-heart`}/></button>}
      </div>;
     })}
    </div>
    {opening&&<div className="mt-3 flex gap-2 items-center text-xs text-slate-600" role="status">Verifying photo bytes… <button className={buttonClass} onClick={closePhoto}>Cancel preview</button></div>}
    {category!=="artwork"&&page&&<div className="flex justify-between mt-4 text-xs">
     <button className={buttonClass} disabled={offset===0||status!=="loaded"||busy} onClick={()=>changePage(Math.max(0,offset-24))}>Previous page</button>
     <span>Page {Math.floor(offset/24)+1}</span>
     <button className={buttonClass} disabled={page.nextOffset===null||status!=="loaded"||busy} onClick={()=>changePage(page.nextOffset)}>Next page</button>
    </div>}
   </div>
  </div>
  {active&&<div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Photo viewer" className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl flex flex-col items-center justify-between p-4 text-white">
   <div className="w-full flex items-center justify-between max-w-5xl border-b border-white/10 pb-3 gap-3">
    <div className="min-w-0"><h3 className="text-base font-bold truncate">{active.name}</h3><p className="text-xs text-white/60 font-mono">{active.kind==="generated"?"Saved AI artwork · read-only":"Verified library original"}</p></div>
    <button ref={closeRef} className={lightButton} onClick={closePhoto} aria-label="Close photo viewer">Close</button>
   </div>
   {message&&<p role="status" className="text-xs text-amber-300 mt-2">{message}</p>}
   <div className="flex-1 min-h-0 flex items-center justify-center p-3 w-full">
    <img src={active.src} alt={active.name} onError={()=>{setMessage("Photo display became unavailable.");closePhoto();}} className="max-h-full max-w-full object-contain rounded-lg shadow-2xl border border-white/10"/>
   </div>
   <div className="w-full max-w-5xl bg-white/5 border border-white/10 rounded-xl p-3 backdrop-blur-md grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
    <div><span className="text-white/40 block text-[10px]">TYPE</span><span className="font-semibold text-cyan-400">{active.mime}</span></div>
    <div><span className="text-white/40 block text-[10px]">DIMENSIONS & SIZE</span><span className="font-semibold text-purple-400">{active.width}×{active.height} · {formatSize(active.size)}</span></div>
    <div><span className="text-white/40 block text-[10px]">RECORDED DATE</span><span className="font-semibold text-amber-400">{day(active.added_at)}</span></div>
    <div><span className="text-white/40 block text-[10px]">{active.kind==="generated"?"RECORDED PROVIDER":"SOURCE"}</span><span className="font-semibold text-emerald-400">{active.kind==="generated"?(active.provider||"Not recorded"):"Explicit user upload"}</span></div>
   </div>
   {active.kind==="stored"&&<div className="flex gap-2 flex-wrap mt-2">
    <button className={lightButton} disabled={mutating} onClick={()=>favourite(active)}>{active.favorite?"Remove favourite":"Add favourite"}</button>
    <button className={lightButton} onClick={download}>Download original</button>
    <button className={lightButton} disabled={mutating} onClick={()=>setDeleteConfirm(true)}>Remove photo</button>
   </div>}
   {deleteConfirm&&<div role="alertdialog" aria-label="Confirm photo removal" className="text-xs text-amber-200 mt-2 bg-white/10 rounded-lg p-3">
    Remove {active.name} from this library? Original and thumbnail bytes in the active record will be removed. Storage backups, if any, are not controlled by this action.
    <button ref={confirmRef} className={lightButton+" ml-2"} disabled={mutating} onClick={remove}>Confirm removal</button>
    <button className={lightButton+" ml-2"} disabled={mutating} onClick={()=>setDeleteConfirm(false)}>Cancel</button>
   </div>}
  </div>}
 </div>;
}
