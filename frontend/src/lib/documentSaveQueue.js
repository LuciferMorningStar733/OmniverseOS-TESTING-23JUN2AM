// In-memory, account/session-scoped editor drafts. No document data or new
// credential is written to browser storage. Pending writes are serialized by ID.
export function equalValue(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a)!==Array.isArray(b)) return false;
  const ka=Object.keys(a),kb=Object.keys(b);
  return ka.length===kb.length && ka.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equalValue(a[k],b[k]));
}
export function createDocumentSaveQueue({ scope, currentScope, write, delay=600 }) {
  const entries=new Map(), listeners=new Set();
  let disposed=false;
  const valid=()=>!disposed && Boolean(scope) && scope===currentScope();
  const notify=(receipt)=>listeners.forEach(fn=>fn(receipt));
  const clear=e=>{clearTimeout(e.timer);e.timer=null;};
  const dirty=e=>Object.keys(e.pending).length>0 || Boolean(e.flight);
  const get=id=>{
    if(!entries.has(id))entries.set(id,{pending:{},flight:null,timer:null,status:"idle",receipt:null});
    return entries.get(id);
  };
  function abandon(){
    disposed=true;
    entries.forEach(clear); entries.clear(); notify();
  }
  async function flush(id){
    if(!valid()){abandon();return false;}
    const e=entries.get(id);
    if(!e)return true;
    clear(e);
    if(e.flight)return false;
    if(!Object.keys(e.pending).length)return true;
    const patch=e.pending;
    e.pending={}; e.flight=patch; e.status="saving"; notify();
    try{
      const receipt=await write(id,patch,scope);
      if(!valid())return false;
      if(!receipt || receipt.id!==id || !Object.keys(patch).every(k=>equalValue(receipt[k],patch[k])))
        throw new Error("Save receipt did not match edited fields");
      e.receipt=receipt;
      e.flight=null; e.status=Object.keys(e.pending).length?"pending":"saved";
      notify(receipt);
      if(Object.keys(e.pending).length)void flush(id);
      return true;
    }catch{
      if(!valid())return false;
      e.pending={...patch,...e.pending};e.flight=null;e.status="failed";notify();
      return false;
    }
  }
  function enqueue(id,patch){
    if(!valid() || !id || !Object.keys(patch).length)return false;
    const e=get(id);
    e.pending={...e.pending,...patch};e.status=e.flight?"saving":"pending";
    clear(e);
    if(!e.flight)e.timer=setTimeout(()=>{void flush(id);},delay);
    notify();return true;
  }
  function overlay(row){
    if(!valid() || !row)return row;
    const e=entries.get(row.id);if(!e)return row;
    // A list read that began before a receipt can be older than the write.
    const receipt=e.receipt;
    const base=receipt && (!row.updated_at || (receipt.updated_at && receipt.updated_at>row.updated_at)) ? {...row,...receipt} : row;
    return {...base,...(e.flight||{}),...e.pending};
  }
  return {
    enqueue,flush,overlay,abandon,valid,
    state:id=>valid() ? entries.get(id)?.status||"idle" : "unavailable",
    hasPending:id=>valid() && (id ? Boolean(entries.get(id)&&dirty(entries.get(id))) : [...entries.values()].some(dirty)),
    flushAll:()=>{if(valid())entries.forEach((e,id)=>{if(e.status!=="failed"&&dirty(e))void flush(id);});},
    recovery:()=>valid() ? [...entries].filter(([,e])=>dirty(e)).map(([id,e])=>({id,patch:{...(e.flight||{}),...e.pending},status:e.status})) : [],
    forget:id=>{const e=entries.get(id);if(e&&!dirty(e)){clear(e);entries.delete(id);notify();}},
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
  };
}
