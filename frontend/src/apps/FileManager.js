import React, {useCallback,useEffect,useRef,useState} from "react";
import {workspaceFiles} from "../lib/api";
import {prepareUpload,prepareFolder,normalizeListing,verifyWriteReceipt,verifyDownload,browserDownload,formatSize} from "../lib/workspaceFiles";

const rootPath=[{id:"root",name:"Workspace Root"}];
const iconFor=row=>row.type==="folder"?"fa-folder text-[#3b82f6]":
  row.media_type==="application/pdf"?"fa-file-pdf text-red-500":
  row.media_type?.startsWith("image/")?"fa-file-image text-emerald-500":"fa-file text-slate-500";
const kindFor=row=>row.type==="folder"?"Directory":row.storage==="stored-upload"?"Stored file":"Legacy record";
function dateFor(raw) {
  if(!raw || !Number.isFinite(Date.parse(raw)))return "Not recorded";
  return new Date(raw).toLocaleString();
}
const errorText=(err,fallback)=>typeof err?.response?.data?.detail==="string" ?
  err.response.data.detail : typeof err?.message==="string" ? err.message : fallback;

export default function FileManager() {
  const [path,setPath]=useState(rootPath),[files,setFiles]=useState([]);
  const [selectedId,setSelectedId]=useState(null),[search,setSearch]=useState("");
  const [loading,setLoading]=useState(true),[listingError,setListingError]=useState("");
  const [nextOffset,setNextOffset]=useState(null),[capped,setCapped]=useState(false);
  const [refreshVersion,setRefreshVersion]=useState(0);
  const [notice,setNotice]=useState(""),[error,setError]=useState("");
  const [working,setWorking]=useState(false),[pending,setPending]=useState(null);
  const [downloading,setDownloading]=useState(false),[folderForm,setFolderForm]=useState(false),[folderName,setFolderName]=useState("");
  const parent=path[path.length-1].id;
  const parentRef=useRef(parent),requestSeq=useRef(0),writeLock=useRef(false),downloadLock=useRef(false);
  parentRef.current=parent;
  const selected=files.find(row=>row.id===selectedId)||null;
  const visible=files.filter(row=>(row.name+" "+kindFor(row)).toLowerCase().includes(search.trim().toLowerCase()));
  const folders=files.filter(row=>row.type==="folder");

  const fetchPage=useCallback(async(scope,offset=0,append=false)=>{
    const seq=++requestSeq.current;
    setLoading(true);setListingError("");
    if(!append){setFiles([]);setNextOffset(null);setCapped(false);setSelectedId(null);}
    try {
      const result=normalizeListing(await workspaceFiles.list(scope,offset),scope);
      if(result.nextOffset!==null && result.nextOffset<=offset)throw Error("Invalid workspace page");
      if(seq!==requestSeq.current || parentRef.current!==scope)return;
      setFiles(prev=>append?[...new Map([...prev,...result.entries].map(e=>[e.id,e])).values()]:result.entries);
      setNextOffset(result.nextOffset);setCapped(result.capped);
    } catch(err) {
      if(seq===requestSeq.current && parentRef.current===scope)setListingError(errorText(err,"Workspace list unavailable"));
    } finally {
      if(seq===requestSeq.current && parentRef.current===scope)setLoading(false);
    }
  },[]);
  const invalidateRequests=useCallback(()=>{requestSeq.current++;},[]);
  useEffect(()=>{
    fetchPage(parent);
    return invalidateRequests;
  },[parent,refreshVersion,fetchPage,invalidateRequests]);

  const navigate=next=>{
    requestSeq.current++;
    setPath(next);setSearch("");setSelectedId(null);setFolderForm(false);setFolderName("");
    setFiles([]);setNextOffset(null);setListingError("");setCapped(false);setLoading(true);
    // If the same breadcrumb was chosen, trigger a new confirmed read.
    if(next[next.length-1].id===parent)setRefreshVersion(v=>v+1);
  };
  const openFolder=row=>{
    if(row?.type!=="folder")return;
    if(path.some(p=>p.id===row.id)){setError("Folder ancestry is inconsistent. Return to root.");return;}
    navigate([...path,{id:row.id,name:row.name}]);
  };
  const reload=()=>setRefreshVersion(v=>v+1);

  const executeWrite=async(builder)=>{
    if(writeLock.current)return;
    writeLock.current=true;setWorking(true);setError("");setNotice("");
    let prepared;
    try {
      prepared=await builder();
      const receipt=verifyWriteReceipt(await workspaceFiles.create(prepared.request),prepared);
      setPending(null);setFolderForm(false);setFolderName("");
      setNotice((receipt.type==="folder"?"Created folder: ":"Stored and checksum-verified: ")+receipt.name+
        (receipt.parent!==parentRef.current?" (in the original folder)":""));
      reload();
    } catch(err) {
      if(prepared)setPending(prepared);
      setError(errorText(err,"Upload or creation unavailable")+(prepared?" · No verified receipt. Retry the same operation to avoid duplicate records.":""));
    } finally {writeLock.current=false;setWorking(false);}
  };
  const handleUpload=e=>{
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    const scope=parent;
    executeWrite(()=>prepareUpload(file,scope));
  };
  const handleFolder=e=>{
    e.preventDefault();
    const scope=parent,name=folderName;
    executeWrite(async()=>prepareFolder(name,scope));
  };
  const handleDownload=async row=>{
    if(!row || row.type!=="file" || downloadLock.current)return;
    downloadLock.current=true;setDownloading(true);setError("");setNotice("");
    try{
      const verified=await verifyDownload(await workspaceFiles.download(row.id),row);
      browserDownload(verified);
      setNotice("Verified file bytes passed to your browser download: "+row.name);
    }catch(err){setError(errorText(err,"No verified file download"));}
    finally{downloadLock.current=false;setDownloading(false);}
  };

  return (
    <div className="flex h-full w-full bg-[#f8fafc] text-[#1e293b] font-sans overflow-hidden select-none" data-testid="files-app">
      {/* Finder sidebar: logical, persisted folders only. */}
      <div className="hidden md:flex w-56 bg-[#ebedf0]/90 border-r border-[#cbd5e1] flex-col p-3 flex-shrink-0 backdrop-blur-md">
        <div className="mb-2 px-2 text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">Workspace Locations</div>
        <div className="flex-1 overflow-y-auto space-y-0.5">
          <button onClick={()=>navigate(rootPath)} className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-xs transition-colors text-left font-medium ${parent==="root"?"bg-[#3b82f6] text-white shadow-sm":"hover:bg-[#e2e8f0] text-[#334155]"}`}>
            <i className="fa-solid fa-hard-drive"/> Workspace Root
          </button>
          {folders.map(folder=><button key={folder.id} onClick={()=>openFolder(folder)}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-xs transition-colors text-left font-medium hover:bg-[#e2e8f0] text-[#334155]">
            <i className="fa-solid fa-folder text-[#3b82f6]"/><span className="truncate">{folder.name}</span></button>)}
        </div>
        <div className="pt-2 border-t border-[#cbd5e1] text-[10px] text-slate-500 font-mono text-center">Account workspace storage</div>
      </div>

      <div className="flex-1 flex flex-col min-w-0 bg-white">
        <div className="flex items-center gap-1 p-2 bg-[#ebedf0] border-b border-[#cbd5e1] flex-shrink-0 overflow-x-auto">
          {path.map((p,i)=><React.Fragment key={p.id}>
            {i>0&&<i className="fa-solid fa-chevron-right text-[9px] text-slate-400"/>}
            <button onClick={()=>navigate(path.slice(0,i+1))}
              className={`px-2 py-1 rounded text-xs whitespace-nowrap font-medium transition-colors ${i===path.length-1?"bg-[#3b82f6] text-white":"bg-white text-[#334155]"}`}>
              {p.name}
            </button>
          </React.Fragment>)}
        </div>

        <div className="border-b border-[#e2e8f0] px-3 py-2 flex flex-wrap items-center gap-2 bg-[#f8fafc]">
          <label className={`px-2 py-1 text-xs rounded border border-[#cbd5e1] text-[#3b82f6] font-semibold flex items-center gap-1 ${working?"opacity-50":"cursor-pointer hover:bg-white"}`}>
            <i className="fa-solid fa-cloud-arrow-up"/> Upload
            <input type="file" aria-label="Upload file" onChange={handleUpload} disabled={working} className="sr-only"/>
          </label>
          <button onClick={()=>{setFolderForm(v=>!v);setError("");}} disabled={working}
            className="px-2 py-1 rounded text-xs border border-[#cbd5e1] text-[#3b82f6] font-semibold"><i className="fa-solid fa-folder-plus"/> New folder</button>
          <button onClick={reload} disabled={loading} className="px-2 py-1 rounded text-xs border border-[#cbd5e1] text-slate-600">Refresh</button>
          {selected?.type==="folder"&&<button onClick={()=>openFolder(selected)} className="px-2 py-1 rounded text-xs border border-[#3b82f6] text-[#3b82f6]">Open folder</button>}
          {selected?.type==="file"&&<button onClick={()=>handleDownload(selected)} disabled={downloading}
            className="px-2 py-1 rounded text-xs bg-[#3b82f6] text-white disabled:opacity-50">{downloading?"Verifying…":"Download"}</button>}
          <div className="ml-auto relative flex items-center">
            <i className="fa-solid fa-magnifying-glass absolute left-2.5 text-slate-400 text-xs"/>
            <input type="text" placeholder="Filter loaded files..." value={search} onChange={e=>setSearch(e.target.value)}
              className="pl-7 pr-3 py-1 bg-white border border-[#cbd5e1] rounded-md text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#3b82f6] w-32 sm:w-48"/>
          </div>
        </div>
        {folderForm&&<form onSubmit={handleFolder} className="p-2 flex gap-2 bg-[#eff6ff] border-b border-[#cbd5e1]">
          <input aria-label="Folder name" value={folderName} onChange={e=>setFolderName(e.target.value)} maxLength={180}
            placeholder="Folder name" className="flex-1 min-w-0 border border-slate-300 rounded px-2 text-xs py-1"/>
          <button type="submit" disabled={working||!folderName.trim()} className="px-3 py-1 rounded text-xs bg-[#3b82f6] text-white">Create folder</button>
          <button type="button" onClick={()=>setFolderForm(false)} className="text-xs text-slate-500">Cancel</button>
        </form>}
        <div className="px-3 py-1.5 text-[11px] font-mono border-b border-slate-100 text-slate-500">
          Virtual account workspace · upload limit 5 MiB per file · not the computer's filesystem
          {selected&&!visible.some(row=>row.id===selected.id)&&<div role="status" className="text-amber-700 break-words">Selected outside current filter: {selected.name}. Toolbar actions still apply to this selection.</div>}
          {working&&<span role="status" className="ml-2 text-blue-600">Verifying storage…</span>}
          {notice&&<div role="status" className="text-emerald-700">{notice}</div>}
          {error&&<div role="alert" className="text-red-700">{error}</div>}
          {pending&&<button disabled={working} onClick={()=>executeWrite(async()=>pending)} className="mt-1 underline text-blue-700">Retry previous operation in original folder</button>}
        </div>

        <div className="grid grid-cols-12 px-4 py-1.5 border-b border-[#e2e8f0] bg-[#f1f5f9] text-[11px] font-semibold text-[#64748b]">
          <div className="col-span-8 md:col-span-5 flex items-center gap-1">File Name</div>
          <div className="hidden md:block md:col-span-3">Date Modified</div>
          <div className="col-span-4 md:col-span-2 text-right md:text-left">Size</div>
          <div className="hidden md:block md:col-span-2">Kind</div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loading && !files.length && <div className="p-6 text-sm text-slate-500" role="status">Loading stored workspace records…</div>}
          {!!listingError&&<div role="alert" className="p-4 text-sm text-red-700">Workspace unavailable: {listingError}</div>}
          {!loading&&!listingError&&!visible.length&&<div className="p-6 text-sm text-slate-500">{search?"No matches in loaded records.":"This workspace folder is empty."}</div>}
          {visible.map(row=>(
            <button type="button" key={row.id} onClick={()=>setSelectedId(row.id)} onDoubleClick={()=>openFolder(row)}
              aria-pressed={selectedId===row.id}
              className={`w-full text-left grid grid-cols-12 px-4 py-2 text-xs text-[#1e293b] cursor-pointer items-center transition-colors ${selectedId===row.id?"bg-[#eff6ff] font-semibold border-l-2 border-[#3b82f6]":"hover:bg-slate-50"}`}>
              <div className="col-span-8 md:col-span-5 flex items-center gap-2 truncate font-medium">
                <i className={`fa-solid ${iconFor(row)} text-sm flex-shrink-0`}/>
                <div className="truncate">
                  <div className="truncate">{row.name}</div>
                  <div className="text-[10px] text-slate-400 md:hidden font-mono">{kindFor(row)} · {dateFor(row.updated_at)}</div>
                </div>
              </div>
              <div className="hidden md:block md:col-span-3 text-slate-500 text-[11px] font-mono">{dateFor(row.updated_at)}</div>
              <div className="col-span-4 md:col-span-2 text-slate-500 text-[11px] font-mono text-right md:text-left">{formatSize(row.size)}</div>
              <div className="hidden md:block md:col-span-2 text-slate-500 text-[11px]">{kindFor(row)}</div>
            </button>
          ))}
          {nextOffset!==null&&<button disabled={loading} onClick={()=>fetchPage(parent,nextOffset,true)} className="w-full p-2 text-sm text-blue-700">Load more records</button>}
          {capped&&<p className="p-2 text-xs text-slate-500">Listing limit reached; more records may exist.</p>}
        </div>

        <div className="h-7 border-t border-[#e2e8f0] px-4 flex items-center justify-between gap-2 overflow-hidden bg-[#f8fafc] text-[10px] sm:text-[11px] text-[#64748b] font-mono">
          <span className="truncate">{listingError?"Listing unavailable":loading?"Loading…":visible.length+" of "+files.length+" loaded records"}</span>
          <span className="truncate">Checksums verified on upload and download</span>
        </div>
      </div>
    </div>
  );
}
