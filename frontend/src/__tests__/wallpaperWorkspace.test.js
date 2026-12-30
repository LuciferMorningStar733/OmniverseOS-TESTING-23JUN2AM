import React,{useEffect} from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {useWallpaperWorkspace} from "../lib/useWallpaperWorkspace";
import {changeWallpaperState,readWallpaperState,rasterInfo,decodeWallpaper,readWallpaperFile,wallpaperStorageKey} from "../lib/wallpaperWorkspace";
import {WALLPAPERS,DEFAULT_WALLPAPER,setWallpaperMotion,setWallpaperQuality,getWallpaperQuality} from "../lib/wallpapers";
import WallpaperStudio from "../components/WallpaperStudio";
import fixtures from "./wallpaperRasterFixtures.json";
import {getAuthToken,imageWorkspaceApi} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),imageWorkspaceApi:{history:jest.fn(),generate:jest.fn()}}));
let mockOS;
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("framer-motion",()=>{
 const React=require("react"),cache={};
 return {AnimatePresence:({children})=><>{children}</>,motion:new Proxy({}, {get:(_,tag)=>cache[tag]||(cache[tag]=React.forwardRef(({initial,animate,exit,layout,transition,whileHover,whileTap,...r},ref)=>React.createElement(tag,{...r,ref})))})};
});
const png=fixtures.PNG,asset={id:"fixture-png",prompt:"Blue fixture scene",image_b64:png.dataURL.split(",")[1],mime:png.mime,byte_size:png.byteSize,width:png.width,height:png.height};
const history=(items=[])=>({schema:1,limit:12,items,invalid_count:0,has_more:false});
const image={...png,name:"Blue fixture",aiGenerated:false},openApp=jest.fn();
let state,decodeMode,decoders;
const storage=localStorage;
function Harness({studio=false,bind=true}){
 state=useWallpaperWorkspace();mockOS={...state,openApp};
 useEffect(()=>{if(bind)state.bindIdentity({id:"owner-a"},state.captureIdentity());},[bind]);
 return studio?<WallpaperStudio/>:<div data-testid="active">{state.wallpaperAsset.name}</div>;
}
const realImage=global.Image;
beforeEach(()=>{
 jest.clearAllMocks();storage.clear();getAuthToken.mockReturnValue("opaque-token-a");imageWorkspaceApi.history.mockResolvedValue(history());
 Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});
 decodeMode="ok";decoders=[];
 global.Image=class{
  set src(value){this.value=value;if(!value)return;decoders.push(this);
   const info=rasterInfo(value);this.naturalWidth=decodeMode==="wrong"?1:info?.width;this.naturalHeight=info?.height;
   if(decodeMode==="wait")return;
   Promise.resolve().then(()=>{if(decodeMode==="error")this.onerror?.();else this.onload?.();});
  }
  get src(){return this.value;}
 };
});
afterEach(()=>{global.Image=realImage;jest.restoreAllMocks();});
const saved=owner=>readWallpaperState(owner).state;
const bindOwner=(owner,token)=>{
 getAuthToken.mockReturnValue(token);
 act(()=>{window.dispatchEvent(new Event("omniverse:auth-changed"));});
 act(()=>expect(state.bindIdentity({id:owner},state.captureIdentity())).toBe(true));
};
test("actual benign PNG JPEG and static WebP headers agree with decoder receipt",async()=>{
 for(const fixture of Object.values(fixtures)){
  expect(rasterInfo(fixture.dataURL)).toEqual({mime:fixture.mime,width:16,height:10,byteSize:fixture.byteSize});
  await expect(decodeWallpaper(fixture.dataURL)).resolves.toEqual(fixture);
 }
 expect(rasterInfo(png.dataURL.replace("image/png","image/jpeg"))).toBeNull();
 expect(rasterInfo("data:image/png;base64,notvalid")).toBeNull();
 expect(rasterInfo("https://example.invalid/art.png")).toBeNull();
 decodeMode="wrong";await expect(decodeWallpaper(png.dataURL)).rejects.toThrow(/dimensions/);
 decodeMode="error";await expect(decodeWallpaper(png.dataURL)).rejects.toThrow(/decoded/);
});
test("file read bounds, exact data type and cancellation",async()=>{
 const bytes=Uint8Array.from(atob(png.dataURL.split(",")[1]),x=>x.charCodeAt(0));
 const file=new File([bytes],"fixture.png",{type:"image/png"});
 await expect(readWallpaperFile(file)).resolves.toBe(png.dataURL);
 await expect(readWallpaperFile(new File(["text"],"fixture.txt",{type:"text/plain"}))).rejects.toThrow(/PNG/);
 const ctrl=new AbortController();ctrl.abort();
 await expect(readWallpaperFile(file,ctrl.signal)).rejects.toThrow(/stopped/);
 decodeMode="wait";const next=new AbortController();const p=decodeWallpaper(png.dataURL,next.signal);next.abort();
 await expect(p).rejects.toThrow(/stopped/);
});
test("local exact atomic save and apply, favorites, repeat dedup and explicit delete",()=>{
 const result=changeWallpaperState("owner-a",{kind:"saveApply",image});
 expect(result.ok).toBe(true);expect(result.id).toMatch(/^custom-/);
 expect(saved("owner-a")).toMatchObject({activeId:result.id,recent:[result.id],customs:[{...image,id:result.id}]});
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image}).id).toBe(result.id);
 expect(saved("owner-a").customs).toHaveLength(1);
 expect(changeWallpaperState("owner-a",{kind:"favorite",id:result.id}).ok).toBe(true);
 expect(saved("owner-a").favorites).toEqual([result.id]);
 expect(changeWallpaperState("owner-a",{kind:"delete",id:result.id}).ok).toBe(true);
 expect(saved("owner-a")).toEqual({schema:1,activeId:DEFAULT_WALLPAPER,customs:[],favorites:[],recent:[]});
});
test("different account never reads legacy files or other scoped images",()=>{
 storage.setItem("omni_wp_custom",JSON.stringify([{id:"legacy",dataURL:png.dataURL,name:"UNASSIGNED"}]));
 storage.setItem("ai_wp_history","old opaque history");storage.setItem("omniverse_wallpaper","legacy");
 changeWallpaperState("owner-a",{kind:"saveApply",image});
 expect(saved("owner-b").customs).toEqual([]);expect(saved("owner-b").activeId).toBe(DEFAULT_WALLPAPER);
 expect(storage.getItem("omni_wp_custom")).toContain("UNASSIGNED");
 expect(storage.getItem("ai_wp_history")).toBe("old opaque history");
 expect([...Array(storage.length)].map((_,i)=>storage.key(i)).some(k=>k.includes("opaque-token"))).toBe(false);
});
test("malformed stored snapshot and quota failure retain prior data without false saves",()=>{
 const key=wallpaperStorageKey("owner-a");storage.setItem(key,"{broken");
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image}).ok).toBe(false);
 expect(storage.getItem(key)).toBe("{broken");
 storage.removeItem(key);changeWallpaperState("owner-a",{kind:"select",id:"omni-genesis"});
 const before=storage.getItem(key);
 jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("Full","QuotaExceededError");});
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image}).ok).toBe(false);
 expect(storage.getItem(key)).toEqual(before);
});
test("readback mismatch is unconfirmed, invalid id and mismatching dimension refused",()=>{
 const set=jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{});
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image}).ok).toBe(false);
 set.mockRestore();
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image:{...image,width:17}}).ok).toBe(false);
 expect(changeWallpaperState("owner-a",{kind:"select",id:"missing"}).ok).toBe(false);
 expect(storage.getItem(wallpaperStorageKey("owner-a"))).toBeNull();
});
test("verified scope binding and queued A→B→A revoke stale action and private background",()=>{
 render(<Harness/>);
 act(()=>expect(state.mutateWallpaper({kind:"saveApply",image}).ok).toBe(true));
 expect(screen.getByTestId("active")).toHaveTextContent("Blue fixture");
 const old=state.mutateWallpaper,oldTicket=state.captureIdentity();
 act(()=>{
  getAuthToken.mockReturnValue("opaque-token-a");window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"opaque-token-a",newValue:"opaque-token-b"}));
  window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"opaque-token-b",newValue:"opaque-token-a"}));
 });
 expect(screen.getByTestId("active")).not.toHaveTextContent("Blue fixture");
 expect(old({kind:"saveApply",image:{...image,name:"Stale"}}).ok).toBe(false);
 act(()=>expect(state.bindIdentity({id:"owner-a"},oldTicket)).toBe(false));
 bindOwner("owner-b","opaque-token-b");
 expect(state.wallpaperState.customs).toEqual([]);
 bindOwner("owner-a","opaque-token-new");
 expect(screen.getByTestId("active")).toHaveTextContent("Blue fixture");
});
test("curated art selectable even with unavailable account storage, original scenes preserved",()=>{
 storage.setItem("omniverse_wallpaper","sentient-city");
 render(<Harness bind={false}/>);
 expect(screen.getByTestId("active")).toHaveTextContent("Sentient City");
 act(()=>expect(state.setWallpaper("cortex-singularity")).toMatchObject({ok:true,sessionOnly:true}));
 expect(screen.getByTestId("active")).toHaveTextContent("Cortex Singularity");
 expect(WALLPAPERS.find(w=>w.id==="golden-gate-sunset")).toMatchObject({className:"wp-golden-gate-sunset",fx:"aurora"});
 expect(WALLPAPERS.find(w=>w.id==="sentient-city").fx).toBe("city");
 expect(storage.getItem("omniverse_wallpaper")).toBe("sentient-city");
});
test("motion and quality controls return real persistence outcomes",()=>{
 expect(setWallpaperMotion("paused")).toBe(true);
 expect(setWallpaperQuality("medium")).toBe(true);expect(getWallpaperQuality()).toBe("medium");
 expect(setWallpaperQuality("invalid")).toBe(false);
 expect(getWallpaperQuality()).toBe("medium");
});
test("AI saved history preview requires explicit save/apply; opens Image Gen instead of cloud route",async()=>{
 imageWorkspaceApi.history.mockResolvedValue(history([asset]));
 render(<Harness studio/>);
 fireEvent.click(screen.getByRole("button",{name:/AI Artwork/}));
 await screen.findByRole("button",{name:"Preview Blue fixture scene"});
 fireEvent.click(screen.getByRole("button",{name:"Open Image Gen"}));expect(openApp).toHaveBeenCalledWith("image");
 expect(imageWorkspaceApi.history).toHaveBeenCalledWith("opaque-token-a",expect.any(AbortSignal));
 expect(imageWorkspaceApi.generate).not.toHaveBeenCalled();expect(saved("owner-a").customs).toEqual([]);
 fireEvent.click(screen.getByRole("button",{name:"Preview Blue fixture scene"}));await screen.findByAltText("Wallpaper preview");
 expect(saved("owner-a").activeId).toBe(DEFAULT_WALLPAPER);
 fireEvent.click(screen.getByRole("button",{name:"Save and apply"}));
 await waitFor(()=>expect(saved("owner-a").customs).toHaveLength(1));
 expect(saved("owner-a").customs[0]).toMatchObject({aiGenerated:true,name:"Blue fixture scene",width:16,height:10});
 expect(saved("owner-a").activeId).toBe(saved("owner-a").customs[0].id);
 expect(storage.getItem("ai_wp_history")).toBeNull();
});
test("actual upload never auto-applies; only explicit Save and apply",async()=>{
 render(<Harness studio/>);
 const bytes=Uint8Array.from(atob(png.dataURL.split(",")[1]),x=>x.charCodeAt(0));
 fireEvent.change(screen.getByLabelText("Upload custom wallpaper"),{target:{files:[new File([bytes],"Local blue.png",{type:"image/png"})]}});
 await screen.findByAltText("Wallpaper preview");expect(saved("owner-a").customs).toHaveLength(0);
 fireEvent.click(screen.getByRole("button",{name:"Save and apply"}));
 await waitFor(()=>expect(saved("owner-a").customs).toHaveLength(1));
 expect(saved("owner-a").customs[0].name).toBe("Local blue");
 expect(screen.getByRole("button",{name:"Apply Local blue"})).toHaveAttribute("aria-pressed","true");
});
test("Custom and Favorites filters include correct custom cards; delete requires confirmation",async()=>{
 changeWallpaperState("owner-a",{kind:"saveApply",image});
 render(<Harness studio/>);
 fireEvent.click(screen.getByRole("button",{name:"Add to favorites: Blue fixture"}));
 fireEvent.click(screen.getByRole("button",{name:/Favs \(1\)/}));
 expect(screen.getByRole("button",{name:"Apply Blue fixture"})).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Apply Golden Gate Sunset"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:/Custom \(1\)/}));
 expect(screen.getByRole("button",{name:"Apply Blue fixture"})).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Apply Golden Gate Sunset"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Delete Blue fixture"}));
 const modal=screen.getByRole("alertdialog");expect(saved("owner-a").customs).toHaveLength(1);
 fireEvent.click(within(modal).getByRole("button",{name:"Cancel"}));expect(saved("owner-a").customs).toHaveLength(1);
 fireEvent.click(screen.getByRole("button",{name:"Delete Blue fixture"}));
 fireEvent.click(screen.getByRole("button",{name:"Confirm delete"}));
 expect(saved("owner-a").customs).toEqual([]);expect(saved("owner-a").activeId).toBe(DEFAULT_WALLPAPER);
});
test("late saved history and decoded preview cannot cross auth transition",async()=>{
 let resolveHistory;imageWorkspaceApi.history.mockImplementation(()=>new Promise(resolve=>{resolveHistory=resolve;}));
 render(<Harness studio/>);fireEvent.click(screen.getByRole("button",{name:/AI Artwork/}));
 await waitFor(()=>expect(resolveHistory).toEqual(expect.any(Function)));
 const signal=imageWorkspaceApi.history.mock.calls[0][1];
 bindOwner("owner-b","opaque-token-b");expect(signal.aborted).toBe(true);
 await act(async()=>resolveHistory(history([asset])));
 expect(screen.queryByRole("button",{name:"Preview Blue fixture scene"})).not.toBeInTheDocument();
 imageWorkspaceApi.history.mockResolvedValueOnce(history([asset]));
 fireEvent.click(screen.getByRole("button",{name:/AI Artwork/}));await screen.findByRole("button",{name:"Preview Blue fixture scene"});
 decodeMode="wait";fireEvent.click(screen.getByRole("button",{name:"Preview Blue fixture scene"}));
 await waitFor(()=>expect(decoders.length).toBeGreaterThan(0));const onload=decoders[0].onload;
 bindOwner("owner-a","opaque-token-new");
 await act(async()=>onload?.());expect(screen.queryByAltText("Wallpaper preview")).not.toBeInTheDocument();
 expect(saved("owner-b").customs).toEqual([]);expect(saved("owner-a").customs).toEqual([]);
});
test("failed history is not an empty gallery, invalid asset cannot be selected",async()=>{
 imageWorkspaceApi.history.mockRejectedValueOnce(Error("offline"));
 render(<Harness studio/>);fireEvent.click(screen.getByRole("button",{name:/AI Artwork/}));
 await screen.findByText(/Saved image history unavailable/);expect(screen.queryByText("No saved images yet.")).not.toBeInTheDocument();
 imageWorkspaceApi.history.mockResolvedValueOnce(history([{...asset,width:17}]));
 fireEvent.click(screen.getByRole("button",{name:"Refresh saved images"}));
 await screen.findByText(/Partial history/);expect(screen.queryByRole("button",{name:"Preview Blue fixture scene"})).not.toBeInTheDocument();
});

test("storage disabled entirely returns curated fallback without claiming persistence",()=>{
 expect(readWallpaperState("owner-a",null).status).toBe("unavailable");
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image},null).ok).toBe(false);
});
test("confirmed wallpaper scope refreshes when another tab changes its own local record",()=>{
 render(<Harness/>);
 const key=wallpaperStorageKey("owner-a");
 expect(changeWallpaperState("owner-a",{kind:"saveApply",image}).ok).toBe(true);
 act(()=>window.dispatchEvent(new StorageEvent("storage",{key,newValue:storage.getItem(key)})));
 expect(screen.getByTestId("active")).toHaveTextContent("Blue fixture");
});

test("StrictMode replay retains safe curated fallback and rejects stale identity tickets",()=>{
 render(<React.StrictMode><Harness bind={false}/></React.StrictMode>);
 act(()=>expect(state.setWallpaper("omni-genesis")).toMatchObject({ok:true,sessionOnly:true}));
 expect(screen.getByTestId("active")).toHaveTextContent("Omni Genesis");
 const ticket=state.captureIdentity();
 bindOwner("owner-a","opaque-token-a");
 act(()=>expect(state.bindIdentity({id:"old-owner"},ticket)).toBe(false));
 expect(state.wallpaperOwnerReady).toBe(true);
});

test("render between token switch and queued storage event immediately clears old preview",async()=>{
 imageWorkspaceApi.history.mockResolvedValue(history([asset]));
 const r=render(<Harness studio/>);
 fireEvent.click(screen.getByRole("button",{name:/AI Artwork/}));
 await screen.findByRole("button",{name:"Preview Blue fixture scene"});
 fireEvent.click(screen.getByRole("button",{name:"Preview Blue fixture scene"}));
 await screen.findByAltText("Wallpaper preview");
 getAuthToken.mockReturnValue("opaque-token-b");
 r.rerender(<Harness studio/>);
 expect(screen.queryByAltText("Wallpaper preview")).not.toBeInTheDocument();
 expect(state.wallpaperOwnerReady).toBe(false);
 expect(saved("owner-a").customs).toEqual([]);
});
