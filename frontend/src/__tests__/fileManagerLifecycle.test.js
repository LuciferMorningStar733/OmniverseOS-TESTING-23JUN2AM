import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {TextEncoder} from "util";
import {createHash,randomUUID} from "crypto";
import FileManager from "../apps/FileManager";
import {workspaceFiles} from "../lib/api";
import {MAX_FILE_BYTES} from "../lib/workspaceFiles";

jest.mock("../lib/api",()=>({workspaceFiles:{list:jest.fn(),create:jest.fn(),download:jest.fn()}}));
const sha=b=>createHash("sha256").update(b).digest("hex");
const root="root";
const folder={id:"folder1",name:"Reports",type:"folder",parent:root,storage:"folder",size:null,sha256:null};
const bytes=Buffer.from("Hello workspace");
const binary=(parent=root)=>({id:"file1",name:"note.txt",parent,type:"file",storage:"stored-upload",
  size:bytes.length,sha256:sha(bytes),media_type:"text/plain",updated_at:"2026-12-30T12:00:00Z"});
const listing=(parent,items=[])=>({schema:1,parent,items,next_offset:null,capped:false,max_file_bytes:MAX_FILE_BYTES});
const createReceipt=(request,entry)=>({schema:1,stored:true,operation_id:request.operation_id,entry});
let clickSpy;
beforeEach(()=>{
  jest.clearAllMocks();global.TextEncoder=TextEncoder;
  Object.defineProperty(globalThis,"crypto",{configurable:true,value:{randomUUID,subtle:{digest:jest.fn(async(_,bytes)=>Uint8Array.from(createHash("sha256").update(Buffer.from(bytes)).digest()).buffer)}}});
  workspaceFiles.list.mockImplementation(parent=>Promise.resolve(listing(parent)));
  URL.createObjectURL=jest.fn(()=>"blob:fixture");URL.revokeObjectURL=jest.fn();
  clickSpy=jest.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
});
afterEach(()=>clickSpy.mockRestore());
test("actual empty workspace and loading failure never fabricate local files",async()=>{
  render(<FileManager/>);
  await screen.findByText("This workspace folder is empty.");
  expect(screen.queryByText("package.json")).not.toBeInTheDocument();
  expect(screen.queryByText("Integrity: 100% Verified")).not.toBeInTheDocument();
  workspaceFiles.list.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("Workspace unavailable: offline");
  expect(screen.queryByText("This workspace folder is empty.")).not.toBeInTheDocument();
});
test("load actual folder, upload bytes, verify receipt, refresh listing and download checked bytes",async()=>{
  let entries=[];
  workspaceFiles.list.mockImplementation(parent=>Promise.resolve(listing(parent,parent===root?[folder]:entries)));
  workspaceFiles.create.mockImplementation(async req=>{
    expect(req.parent).toBe(folder.id);
    expect(Buffer.from(req.content_base64,"base64")).toEqual(bytes);
    const entry=binary(folder.id);entries=[entry];
    return createReceipt(req,entry);
  });
  render(<FileManager/>);
  await screen.findByRole("button",{name:/Reports.*Directory/});
  fireEvent.click(screen.getByRole("button",{name:/Reports.*Directory/}));
  fireEvent.click(screen.getByRole("button",{name:"Open folder"}));
  await screen.findByText("This workspace folder is empty.");
  expect(workspaceFiles.list).toHaveBeenCalledWith(folder.id,0);
  fireEvent.change(screen.getByLabelText("Upload file"),{target:{files:[new File([bytes],"note.txt",{type:"text/plain"})]}});
  await screen.findByText(/Stored and checksum-verified: note.txt/);
  const row=await screen.findByRole("button",{name:/note.txt/});
  expect(workspaceFiles.create).toHaveBeenCalledTimes(1);
  workspaceFiles.download.mockResolvedValue({schema:1,id:"file1",name:"note.txt",size:bytes.length,sha256:sha(bytes),storage:"stored-upload",content_base64:bytes.toString("base64")});
  fireEvent.click(row);fireEvent.click(screen.getByRole("button",{name:"Download"}));
  await screen.findByText(/Verified file bytes passed to your browser download/);
  expect(workspaceFiles.download).toHaveBeenCalledWith("file1");
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);expect(URL.createObjectURL.mock.calls[0][0].type).toBe("application/octet-stream");expect(clickSpy).toHaveBeenCalledTimes(1);
});
test("an uncertain upload never shows a fake row; retry reuses operation id",async()=>{
  let stored=null;
  workspaceFiles.list.mockImplementation(parent=>Promise.resolve(listing(parent,stored?[stored]:[])));
  workspaceFiles.create.mockImplementationOnce(async req=>{stored=binary();throw Error("connection lost");})
    .mockImplementationOnce(async req=>createReceipt(req,stored));
  render(<FileManager/>);
  await screen.findByText("This workspace folder is empty.");
  fireEvent.change(screen.getByLabelText("Upload file"),{target:{files:[new File([bytes],"note.txt",{type:"text/plain"})]}});
  await screen.findByText(/No verified receipt/);
  expect(screen.queryByRole("button",{name:/note.txt/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/Retry previous operation/}));
  await screen.findByText(/Stored and checksum-verified/);
  expect(workspaceFiles.create.mock.calls[0][0].operation_id).toBe(workspaceFiles.create.mock.calls[1][0].operation_id);
  expect(await screen.findByRole("button",{name:/note.txt/})).toBeInTheDocument();
});
test("download rejects corrupted bytes and does not launch browser",async()=>{
  workspaceFiles.list.mockResolvedValue(listing(root,[binary()]));
  workspaceFiles.download.mockResolvedValue({schema:1,id:"file1",name:"note.txt",size:bytes.length,
    sha256:sha(bytes),storage:"stored-upload",content_base64:Buffer.alloc(bytes.length).toString("base64")});
  render(<FileManager/>);
  fireEvent.click(await screen.findByRole("button",{name:/note.txt/}));
  fireEvent.click(screen.getByRole("button",{name:"Download"}));
  await screen.findByText("File integrity check failed");
  expect(clickSpy).not.toHaveBeenCalled();expect(URL.createObjectURL).not.toHaveBeenCalled();
});
test("new folder action confirms persisted metadata, supports mobile accessible controls",async()=>{
  let created=[];
  workspaceFiles.list.mockImplementation(parent=>Promise.resolve(listing(parent,created)));
  workspaceFiles.create.mockImplementation(async req=>{
    expect(req.type).toBe("folder");expect(req.content_base64).toBeUndefined();
    created=[folder];return createReceipt(req,folder);
  });
  render(<FileManager/>);
  await screen.findByText("This workspace folder is empty.");
  fireEvent.click(screen.getByRole("button",{name:"New folder"}));
  fireEvent.change(screen.getByRole("textbox",{name:"Folder name"}),{target:{value:"Reports"}});
  fireEvent.click(screen.getByRole("button",{name:"Create folder"}));
  await screen.findByText("Created folder: Reports");
  expect(await screen.findByRole("button",{name:/Reports.*Directory/})).toBeInTheDocument();
});
test("StrictMode delayed stale listing cannot replace newer actual records",async()=>{
  let resolveOld;
  workspaceFiles.list.mockImplementationOnce(()=>new Promise(r=>resolveOld=r)).mockResolvedValueOnce(listing(root,[binary()]));
  render(<React.StrictMode><FileManager/></React.StrictMode>);
  await screen.findByRole("button",{name:/note.txt/});
  await act(async()=>resolveOld(listing(root,[{...binary(),id:"stale",name:"Stale.txt"}])));
  expect(screen.queryByRole("button",{name:/Stale.txt/})).not.toBeInTheDocument();
});

test("root pagination loads additional real rows without pretending the first page is complete",async()=>{
  workspaceFiles.list.mockImplementation((parent,offset)=>Promise.resolve(offset===0?
    {...listing(parent,[folder]),next_offset:100}:listing(parent,[binary()])));
  render(<FileManager/>);
  await screen.findByRole("button",{name:/Reports.*Directory/});
  fireEvent.click(screen.getByRole("button",{name:"Load more records"}));
  await screen.findByRole("button",{name:/note.txt/});
  expect(workspaceFiles.list).toHaveBeenCalledWith(root,100);
  expect(screen.queryByRole("button",{name:"Load more records"})).not.toBeInTheDocument();
});

test("File Manager identifies a selected item outside the current filter",async()=>{
 workspaceFiles.list.mockResolvedValue(listing(root,[folder,binary()]));render(<FileManager/>);
 const filter=screen.getByPlaceholderText("Filter loaded files...");const note=await screen.findByRole("button",{name:/note.txt/});
 fireEvent.click(note);expect(note).toHaveAttribute("aria-pressed","true");expect(screen.getByRole("button",{name:"Download"})).toBeInTheDocument();
 fireEvent.change(filter,{target:{value:"note"}});expect(screen.getByRole("button",{name:/note.txt/})).toHaveAttribute("aria-pressed","true");expect(screen.queryByText(/outside current filter/)).not.toBeInTheDocument();
 fireEvent.change(filter,{target:{value:"Reports"}});expect(screen.queryByRole("button",{name:/note.txt/})).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"Download"})).toBeInTheDocument();
 expect(screen.getByRole("status")).toHaveTextContent("Selected outside current filter: note.txt. Toolbar actions still apply to this selection.");
 fireEvent.click(screen.getByRole("button",{name:/Reports.*Directory/}));expect(screen.queryByText(/outside current filter/)).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"Open folder"})).toBeInTheDocument();
 fireEvent.change(filter,{target:{value:"note"}});expect(screen.getByRole("status")).toHaveTextContent("Selected outside current filter: Reports. Toolbar actions still apply to this selection.");expect(screen.getByRole("button",{name:"Open folder"})).toBeInTheDocument();
 fireEvent.change(filter,{target:{value:""}});expect(screen.getByRole("button",{name:/Reports.*Directory/})).toHaveAttribute("aria-pressed","true");expect(screen.queryByText(/outside current filter/)).not.toBeInTheDocument();
 expect(workspaceFiles.download).not.toHaveBeenCalled();expect(workspaceFiles.create).not.toHaveBeenCalled();expect(workspaceFiles.list).toHaveBeenCalledTimes(1);
});
