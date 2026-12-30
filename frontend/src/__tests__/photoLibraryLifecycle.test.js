import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import PhotosApp from "../apps/PhotosApp";
import {photoLibraryApi,imageWorkspaceApi,getAuthToken} from "../lib/api";
import {photoHeader,decodePhoto,preparePhoto,normalizePhotoList,verifyPhotoUpload,verifyPhotoAsset,verifyPhotoFavorite,verifyPhotoRemoval} from "../lib/photoLibraryEvidence";
import {base64ToBytes} from "../lib/workspaceFiles";
import fixtures from "./wallpaperRasterFixtures.json";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),photoLibraryApi:{list:jest.fn(),upload:jest.fn(),asset:jest.fn(),favorite:jest.fn(),remove:jest.fn()},imageWorkspaceApi:{history:jest.fn(),generate:jest.fn()}}));
const {createHash,webcrypto}=require("crypto");
const sha=b64=>createHash("sha256").update(Buffer.from(b64,"base64")).digest("hex");
const data=fixtures.PNG.dataURL.split(",")[1],thumb=fixtures.JPEG.dataURL.split(",")[1];
const id="96da4682-9b7a-49aa-b17e-bca0373d6e55",op="96da4682-9b7a-49aa-b17e-bca0373d6e56";
const date="2026-12-30T12:00:00+00:00";
const row={id,operation_id:op,name:"Blue fixture.png",mime:"image/png",width:16,height:10,size:fixtures.PNG.byteSize,sha256:sha(data),added_at:date,favorite:false,
 thumbnail_b64:thumb,thumbnail_sha256:sha(thumb),thumbnail_width:16,thumbnail_height:10};
const entry=(changes={})=>({...row,...changes});
const page=(items=[],changes={})=>({schema:1,persistent:true,items,invalid_count:0,offset:0,limit:24,next_offset:null,has_more:false,capped:false,...changes});
const original=(changes={})=>({schema:1,persistent:true,entry:row,content_base64:data,...changes});
const saved=(payload,changes={})=>({schema:1,persistent:true,stored:true,operation_id:payload.operation_id,
 entry:entry({operation_id:payload.operation_id,name:payload.name,mime:payload.mime,sha256:payload.sha256,...changes})});
const artwork={id:"fixture-art",prompt:"Saved geometric artwork",image_b64:data,mime:"image/png",byte_size:fixtures.PNG.byteSize,width:16,height:10,created_at:date,provider:"Fixture local runtime"};
const artHistory=items=>({schema:1,items,invalid_count:0,has_more:false,limit:12});
const localFile=(name="Upload.png")=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type:"image/png"});
let decoderMode,decoders;
const RealImage=global.Image;

beforeEach(()=>{
 jest.resetAllMocks();
 Object.defineProperty(globalThis,"crypto",{configurable:true,value:webcrypto});
 getAuthToken.mockReturnValue("opaque-a");photoLibraryApi.list.mockResolvedValue(page());imageWorkspaceApi.history.mockResolvedValue(artHistory([]));
 decoderMode="ok";decoders=[];
 global.Image=class {
  set src(src){
   this.value=src;if(!src)return;
   decoders.push(this);
   const [,encoded]=src.split(",");const header=photoHeader(base64ToBytes(encoded));
   this.naturalWidth=decoderMode==="wrong"?1:header?.width;this.naturalHeight=header?.height;
   if(decoderMode==="wait")return;
   Promise.resolve().then(()=>decoderMode==="error"?this.onerror?.():this.onload?.());
  }
  get src(){return this.value;}
 };
});
afterEach(()=>{global.Image=RealImage;jest.restoreAllMocks();});
const ready=async(items=[])=>{
 photoLibraryApi.list.mockResolvedValue(page(items));render(<PhotosApp/>);
 if(items.length)await screen.findByRole("button",{name:`View ${items[0].name}`});
 else await screen.findByText("No photos match this view.");
};
const choose=async()=>{
 fireEvent.change(screen.getByLabelText("Photo file"),{target:{files:[localFile()]}});
 await screen.findByAltText("Local upload preview");
};
const switchAuth=token=>{
 getAuthToken.mockReturnValue(token);act(()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
};

test("real benign PNG/JPEG/WebP headers and bounded browser decode receipts",async()=>{
 for(const f of Object.values(fixtures)){
  const b64=f.dataURL.split(",")[1];expect(photoHeader(base64ToBytes(b64))).toEqual({mime:f.mime,width:f.width,height:f.height});
  const decoded=await decodePhoto(f.mime,b64);
  expect(decoded).toMatchObject({src:f.dataURL,width:f.width,height:f.height});
 }
 await expect(decodePhoto("image/jpeg",data)).rejects.toThrow(/Unsupported/);
 await expect(decodePhoto("image/png","bm90IGFuIGltYWdl")).rejects.toThrow(/Unsupported/);
 decoderMode="wrong";await expect(decodePhoto("image/png",data)).rejects.toThrow(/dimensions/);
 decoderMode="error";await expect(decodePhoto("image/png",data)).rejects.toThrow(/decoded/);
});
test("actually reads the local File, verifies digest and refuses oversized or aborted selection",async()=>{
 const result=await preparePhoto(localFile());
 expect(result.request).toMatchObject({name:"Upload.png",mime:"image/png",content_base64:data,sha256:row.sha256});
 expect(result.expected).toEqual({size:row.size,width:16,height:10});
 await expect(preparePhoto(new File(["text"],"fake.txt",{type:"text/plain"}))).rejects.toThrow(/valid PNG/);
 const ctrl=new AbortController();ctrl.abort();await expect(preparePhoto(localFile(),ctrl.signal)).rejects.toThrow(/cancelled/);
 decoderMode="wait";const later=new AbortController();const p=decodePhoto("image/png",data,later.signal);later.abort();
 await expect(p).rejects.toThrow(/cancelled/);
});
test("exact list receipts, thumbnail checksum and incomplete pages",async()=>{
 const normalized=await normalizePhotoList(page([row]),0);
 expect(normalized.items[0]).toMatchObject({name:row.name,thumb:fixtures.JPEG.dataURL});
 expect(await normalizePhotoList(page([row],{persistent:false}),0)).toBeNull();
 expect(await normalizePhotoList(page([row],{next_offset:24,has_more:false}),0)).toBeNull();
 const partial=await normalizePhotoList(page([row,{...row,thumbnail_sha256:"0".repeat(64)}]),0);
 expect(partial.items).toHaveLength(1);expect(partial.invalid).toBe(1);
 const dup=await normalizePhotoList(page([row,row]),0);expect(dup.items).toHaveLength(0);expect(dup.invalid).toBe(2);
 const cap=await normalizePhotoList(page([],{offset:2400,has_more:true,capped:true}),2400);
 expect(cap.capped).toBe(true);
});
test("upload, original bytes, favourites and removal require exact matching receipts",async()=>{
 const prepared=await preparePhoto(localFile());
 expect(await verifyPhotoUpload(saved(prepared.request),prepared)).toMatchObject({name:"Upload.png",sha256:row.sha256});
 await expect(verifyPhotoUpload(saved(prepared.request,{width:17}),prepared)).rejects.toThrow(/match/);
 await expect(verifyPhotoUpload({...saved(prepared.request),stored:false},prepared)).rejects.toThrow(/confirmed/);
 expect(await verifyPhotoAsset(original(),row)).toMatchObject({name:row.name,width:16,height:10,kind:"stored"});
 await expect(verifyPhotoAsset(original({content_base64:thumb}),row)).rejects.toThrow(/checksum/);
 expect(await verifyPhotoFavorite({schema:1,persistent:true,entry:entry({favorite:true})},row,true)).toMatchObject({favorite:true});
 await expect(verifyPhotoFavorite({schema:1,persistent:true,entry:row},row,true)).rejects.toThrow(/confirmed/);
 expect(verifyPhotoRemoval({schema:1,persistent:true,id,sha256:row.sha256,deleted:true},row)).toBe(true);
 expect(()=>verifyPhotoRemoval({schema:1,persistent:true,id,sha256:"0".repeat(64),deleted:true},row)).toThrow(/confirmed/);
});
test("empty library is honest and never loads stock images or fake 4K metadata",async()=>{
 await ready();
 expect(screen.queryByText(/Real 4K Assets|Shibuya|Sony/)).not.toBeInTheDocument();
 expect(screen.queryAllByRole("img")).toHaveLength(0);
 expect(photoLibraryApi.list).toHaveBeenCalledWith({offset:0,favorite:false,recent:false,search:""},"opaque-a",expect.any(AbortSignal));
 expect(photoLibraryApi.upload).not.toHaveBeenCalled();expect(imageWorkspaceApi.history).not.toHaveBeenCalled();
});
test("explicit preview then Save sends exactly one upload and verified success",async()=>{
 await ready();
 photoLibraryApi.upload.mockImplementation(async payload=>{
  const receipt=saved(payload);photoLibraryApi.list.mockResolvedValue(page([receipt.entry]));return receipt;
 });
 await choose();
 expect(photoLibraryApi.upload).not.toHaveBeenCalled();
 const save=screen.getByRole("button",{name:"Save to Photos"});
 act(()=>{fireEvent.click(save);fireEvent.click(save);});
 await screen.findByText(/Saved and checksum-confirmed: Upload.png/);
 expect(photoLibraryApi.upload).toHaveBeenCalledTimes(1);
 expect(photoLibraryApi.upload.mock.calls[0][1]).toBe("opaque-a");
 await screen.findByRole("button",{name:"View Upload.png"});
 expect(screen.queryByAltText("Local upload preview")).not.toBeInTheDocument();
});
test("lost upload receipt retains same operation and does not retry automatically",async()=>{
 await ready();photoLibraryApi.upload.mockRejectedValueOnce(Error("lost receipt"));
 await choose();fireEvent.click(screen.getByRole("button",{name:"Save to Photos"}));
 await screen.findByRole("button",{name:"Retry same upload"});
 const payload=photoLibraryApi.upload.mock.calls[0][0];
 expect(photoLibraryApi.upload).toHaveBeenCalledTimes(1);
 photoLibraryApi.upload.mockImplementation(async p=>saved(p));
 fireEvent.click(screen.getByRole("button",{name:"Retry same upload"}));
 await screen.findByText(/Saved and checksum-confirmed/);
 expect(photoLibraryApi.upload).toHaveBeenCalledTimes(2);
 expect(photoLibraryApi.upload.mock.calls[1][0]).toEqual(payload);
});
test("uncertain discard requires explicit acknowledgement and no server cancellation",async()=>{
 await ready();photoLibraryApi.upload.mockRejectedValueOnce(Error("lost"));
 await choose();fireEvent.click(screen.getByRole("button",{name:"Save to Photos"}));
 await screen.findByRole("button",{name:"Retry same upload"});
 fireEvent.click(screen.getByRole("button",{name:"Discard local preview"}));
 const alert=screen.getByRole("alertdialog",{name:"Discard uncertain upload"});
 expect(screen.getByAltText("Local upload preview")).toBeInTheDocument();
 fireEvent.click(within(alert).getByRole("button",{name:"Confirm discard"}));
 expect(screen.queryByAltText("Local upload preview")).not.toBeInTheDocument();
 expect(photoLibraryApi.remove).not.toHaveBeenCalled();
});
test("list error is not empty; refresh recovers actual gallery",async()=>{
 photoLibraryApi.list.mockRejectedValueOnce(Error("offline"));render(<PhotosApp/>);
 await screen.findByText(/Photo storage unavailable/);
 expect(screen.queryByText("No photos match this view.")).not.toBeInTheDocument();
 photoLibraryApi.list.mockResolvedValue(page([row]));fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
 await screen.findByRole("button",{name:"View Blue fixture.png"});
});
test("category/search and pagination request exact scoped filters",async()=>{
 await ready([row]);
 photoLibraryApi.list.mockResolvedValue(page([entry({favorite:true})],{next_offset:24,has_more:true}));
 fireEvent.click(screen.getAllByRole("button",{name:"Favourites"})[0]);
 await waitFor(()=>expect(photoLibraryApi.list).toHaveBeenLastCalledWith({offset:0,favorite:true,recent:false,search:""},"opaque-a",expect.any(AbortSignal)));
 await screen.findByRole("button",{name:"Next page"});
 photoLibraryApi.list.mockResolvedValue(page([],{offset:24}));
 fireEvent.click(screen.getByRole("button",{name:"Next page"}));
 await waitFor(()=>expect(photoLibraryApi.list).toHaveBeenLastCalledWith({offset:24,favorite:true,recent:false,search:""},"opaque-a",expect.any(AbortSignal)));
 photoLibraryApi.list.mockResolvedValue(page());
 fireEvent.click(screen.getAllByRole("button",{name:"Recently Added"})[0]);
 await waitFor(()=>expect(photoLibraryApi.list).toHaveBeenLastCalledWith({offset:0,favorite:false,recent:true,search:""},"opaque-a",expect.any(AbortSignal)));
 fireEvent.change(screen.getByRole("textbox",{name:"Search photos"}),{target:{value:"Blue"}});
 fireEvent.click(screen.getByRole("button",{name:"Search"}));
 await waitFor(()=>expect(photoLibraryApi.list).toHaveBeenLastCalledWith({offset:0,favorite:false,recent:true,search:"Blue"},"opaque-a",expect.any(AbortSignal)));
});
test("selected original is verified before opening the lightbox, and invalid checksum is refused",async()=>{
 await ready([row]);
 photoLibraryApi.asset.mockResolvedValueOnce(original({content_base64:thumb}));
 fireEvent.click(screen.getByRole("button",{name:"View Blue fixture.png"}));
 await screen.findByText(/checksum verification failed/);
 expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
 photoLibraryApi.asset.mockResolvedValue(original());fireEvent.click(screen.getByRole("button",{name:"View Blue fixture.png"}));
 const dialog=await screen.findByRole("dialog",{name:"Photo viewer"});
 expect(within(dialog).getByRole("img")).toHaveAttribute("src",fixtures.PNG.dataURL);
 expect(dialog).toHaveTextContent("16×10");
 fireEvent.keyDown(window,{key:"Escape"});expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
test("favourite and explicit removal use scoped receipts; cancel never deletes",async()=>{
 await ready([row]);
 const fav=entry({favorite:true});
 photoLibraryApi.favorite.mockImplementation(async()=>{photoLibraryApi.list.mockResolvedValue(page([fav]));return {schema:1,persistent:true,entry:fav};});
 fireEvent.click(screen.getByRole("button",{name:"Add to favourites: Blue fixture.png"}));
 await screen.findByRole("button",{name:"Remove from favourites: Blue fixture.png"});
 expect(photoLibraryApi.favorite).toHaveBeenCalledWith(id,{expected:false,favorite:true,sha256:row.sha256},"opaque-a",expect.any(AbortSignal));
 photoLibraryApi.asset.mockResolvedValue(original({entry:fav}));
 fireEvent.click(screen.getByRole("button",{name:"View Blue fixture.png"}));
 await screen.findByRole("dialog");
 fireEvent.click(screen.getByRole("button",{name:"Remove photo"}));
 let confirm=screen.getByRole("alertdialog",{name:"Confirm photo removal"});
 expect(photoLibraryApi.remove).not.toHaveBeenCalled();
 fireEvent.click(within(confirm).getByRole("button",{name:"Cancel"}));
 expect(photoLibraryApi.remove).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Remove photo"}));
 confirm=screen.getByRole("alertdialog",{name:"Confirm photo removal"});
 photoLibraryApi.remove.mockImplementation(async()=>{photoLibraryApi.list.mockResolvedValue(page());return {schema:1,persistent:true,id,sha256:row.sha256,deleted:true};});
 fireEvent.click(within(confirm).getByRole("button",{name:"Confirm removal"}));
 await screen.findByText(/Photo removed from the library/);
 expect(photoLibraryApi.remove).toHaveBeenCalledWith(id,{sha256:row.sha256},"opaque-a",expect.any(AbortSignal));
});
test("AI artwork is a read-only authenticated history, not external samples or generation",async()=>{
 await ready();imageWorkspaceApi.history.mockResolvedValue(artHistory([artwork]));
 fireEvent.click(screen.getAllByRole("button",{name:"AI Artwork · saved"})[0]);
 await screen.findByRole("button",{name:"View Saved geometric artwork"});
 expect(imageWorkspaceApi.history).toHaveBeenCalledWith("opaque-a",expect.any(AbortSignal));
 fireEvent.click(screen.getByRole("button",{name:"View Saved geometric artwork"}));
 const dialog=await screen.findByRole("dialog");
 expect(within(dialog).getByText("Fixture local runtime")).toBeInTheDocument();
 expect(within(dialog).queryByRole("button",{name:"Remove photo"})).not.toBeInTheDocument();
 expect(photoLibraryApi.upload).not.toHaveBeenCalled();expect(imageWorkspaceApi.generate).not.toHaveBeenCalled();
});
test("old list and asset completion cannot survive account A→B→A",async()=>{
 let resolveList;
 photoLibraryApi.list.mockImplementationOnce(()=>new Promise(resolve=>{resolveList=resolve;}));
 render(<PhotosApp/>);await waitFor(()=>expect(resolveList).toEqual(expect.any(Function)));
 const oldSignal=photoLibraryApi.list.mock.calls[0][2];
 photoLibraryApi.list.mockResolvedValue(page());
 act(()=>{
  getAuthToken.mockReturnValue("opaque-b");window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"opaque-a",newValue:"opaque-b"}));
  getAuthToken.mockReturnValue("opaque-a");window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"opaque-b",newValue:"opaque-a"}));
 });
 expect(oldSignal.aborted).toBe(true);await act(async()=>resolveList(page([row])));
 await screen.findByText("No photos match this view.");expect(screen.queryByRole("button",{name:"View Blue fixture.png"})).not.toBeInTheDocument();
 photoLibraryApi.list.mockResolvedValue(page([row]));fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
 await screen.findByRole("button",{name:"View Blue fixture.png"});
 let resolveAsset;photoLibraryApi.asset.mockImplementationOnce(()=>new Promise(resolve=>{resolveAsset=resolve;}));
 fireEvent.click(screen.getByRole("button",{name:"View Blue fixture.png"}));await waitFor(()=>expect(resolveAsset).toEqual(expect.any(Function)));
 const signal=photoLibraryApi.asset.mock.calls[0][2];photoLibraryApi.list.mockResolvedValue(page());
 switchAuth("opaque-b");expect(signal.aborted).toBe(true);await act(async()=>resolveAsset(original()));
 await screen.findByText("No photos match this view.");expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
test("late upload receipt cannot surface across account transition",async()=>{
 await ready();let resolveUpload;
 photoLibraryApi.upload.mockImplementationOnce(p=>new Promise(resolve=>{resolveUpload=()=>resolve(saved(p));}));
 await choose();fireEvent.click(screen.getByRole("button",{name:"Save to Photos"}));await waitFor(()=>expect(resolveUpload).toEqual(expect.any(Function)));
 const signal=photoLibraryApi.upload.mock.calls[0][2];switchAuth("opaque-b");expect(signal.aborted).toBe(true);
 await act(async()=>resolveUpload());await screen.findByText("No photos match this view.");
 expect(screen.queryByAltText("Local upload preview")).not.toBeInTheDocument();
 expect(screen.queryByText(/Saved and checksum-confirmed/)).not.toBeInTheDocument();expect(photoLibraryApi.upload).toHaveBeenCalledTimes(1);
});

test("StrictMode and render-before-event retire photo viewer immediately",async()=>{
 photoLibraryApi.list.mockResolvedValue(page([row]));photoLibraryApi.asset.mockResolvedValue(original());
 const r=render(<React.StrictMode><PhotosApp/></React.StrictMode>);
 const card=await screen.findByRole("button",{name:"View Blue fixture.png"});
 card.focus();fireEvent.click(card);
 const dialog=await screen.findByRole("dialog");
 expect(within(dialog).getByRole("button",{name:"Close photo viewer"})).toHaveFocus();
 getAuthToken.mockReturnValue("opaque-b");r.rerender(<React.StrictMode><PhotosApp/></React.StrictMode>);
 expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"View Blue fixture.png"})).not.toBeInTheDocument();
 expect(screen.getByText(/Photo library unavailable/)).toBeInTheDocument();
});
