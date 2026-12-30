import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import {TextEncoder} from "util";
import {createHash,randomUUID} from "crypto";
import CodeEditor from "../apps/CodeEditor";
import {codeStudioApi,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({codeStudioApi:{propose:jest.fn(),saveSnapshot:jest.fn()},getAuthToken:jest.fn()}));
const sha=b=>createHash("sha256").update(b).digest("hex");
const receipt=req=>{
 const b=Buffer.from(req.content_base64,"base64");
 return {schema:1,stored:true,operation_id:req.operation_id,entry:{id:"fixture",name:req.name,parent:"root",
 type:"file",storage:"stored-upload",size:b.length,sha256:sha(b)}};
};
const editor=()=>screen.getByLabelText("Source code");
const prompt=()=>screen.getByPlaceholderText("Ask Cortex for a code proposal…");
function request(instruction="Compute a square"){
 fireEvent.change(prompt(),{target:{value:instruction}});
 fireEvent.click(screen.getByRole("button",{name:"Request code proposal"}));
}
beforeEach(()=>{
 jest.clearAllMocks();getAuthToken.mockReturnValue("session-A");global.TextEncoder=TextEncoder;
 Object.defineProperty(globalThis,"crypto",{configurable:true,value:{randomUUID,subtle:{digest:async(_,b)=>Uint8Array.from(createHash("sha256").update(Buffer.from(b)).digest()).buffer}}});
 window.matchMedia=()=>({matches:false,addListener:()=>{},removeListener:()=>{}});
});
test("actual editor syntax checks and snapshots edited bytes, not starter",async()=>{
 codeStudioApi.saveSnapshot.mockImplementation(async req=>receipt(req));
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const square = 3*3;"}});
 fireEvent.click(screen.getByTestId("code-run"));
 expect(await screen.findByText(/Syntax valid. Source was not executed/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Snapshot filename"),{target:{value:"square.js"}});
 fireEvent.click(screen.getByRole("button",{name:"Save new snapshot"}));
 expect(await screen.findByText(/Snapshot stored and checksum-verified: square.js/)).toBeInTheDocument();
 const [req,scope]=codeStudioApi.saveSnapshot.mock.calls[0];
 expect(scope).toBe("session-A");
 expect(Buffer.from(req.content_base64,"base64").toString()).toBe("const square = 3*3;");
 fireEvent.change(editor(),{target:{value:"const square = 4*4;"}});
 expect(screen.getByRole("status")).toHaveTextContent("Editor changes not saved");
});
test("proposal never overwrites source before explicit apply, no default source sharing, undo works",async()=>{
 codeStudioApi.propose.mockResolvedValue({schema:1,language:"javascript",status:"proposal",code:"const x = 9;"});
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const old = 1;"}});
 request();
 expect(await screen.findByLabelText("Proposed source")).toHaveTextContent("const x = 9;");
 expect(editor()).toHaveValue("const old = 1;");
 expect(codeStudioApi.propose.mock.calls[0][0].source).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Apply reviewed proposal"}));
 expect(editor()).toHaveValue("const x = 9;");
 expect(codeStudioApi.saveSnapshot).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Undo last replacement"}));
 expect(editor()).toHaveValue("const old = 1;");
});
test("stale proposal cannot overwrite edits made during request; opt-in source only",async()=>{
 let resolve;codeStudioApi.propose.mockImplementation(()=>new Promise(r=>resolve=r));
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const before = 1;"}});
 fireEvent.click(screen.getByLabelText("Include current source in provider request"));request();
 expect(codeStudioApi.propose.mock.calls[0][0].source).toBe("const before = 1;");
 fireEvent.change(editor(),{target:{value:"const after = 2;"}});
 await act(async()=>resolve({schema:1,language:"javascript",status:"proposal",code:"const x = 9;"}));
 expect(screen.getByRole("button",{name:"Apply reviewed proposal"})).toBeDisabled();
 expect(editor()).toHaveValue("const after = 2;");
});
test("lost save receipt retries exact operation and exact old bytes despite newer edits",async()=>{
 codeStudioApi.saveSnapshot.mockRejectedValueOnce(Error("offline")).mockImplementationOnce(async req=>receipt(req));
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const x = 1;"}});
 fireEvent.click(screen.getByRole("button",{name:"Save new snapshot"}));
 await screen.findByText(/No verified save receipt/);
 fireEvent.change(editor(),{target:{value:"const x = 2;"}});
 fireEvent.click(screen.getByRole("button",{name:"Retry previous snapshot"}));
 await screen.findByText(/Snapshot stored and checksum-verified/);
 expect(codeStudioApi.saveSnapshot.mock.calls[1][0]).toEqual(codeStudioApi.saveSnapshot.mock.calls[0][0]);
 expect(screen.getByRole("status")).toHaveTextContent("Editor changes not saved");
});
test("account change clears editor and ignores old proposal",async()=>{
 let resolve;codeStudioApi.propose.mockImplementation(()=>new Promise(r=>resolve=r));
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const privateFixture = 1;"}});
 request();
 getAuthToken.mockReturnValue("session-B");act(()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await act(async()=>resolve({schema:1,language:"javascript",status:"proposal",code:"const oldAccount = 9;"}));
 expect(editor()).not.toHaveValue("const privateFixture = 1;");
 expect(screen.queryByLabelText("Proposed source")).not.toBeInTheDocument();
});
test("failed malformed or unavailable proposal is not mistaken for an edit",async()=>{
 codeStudioApi.propose.mockResolvedValue({schema:1,language:"javascript",status:"unavailable",code:null});
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const keep = 1;"}});
 request();
 await screen.findByText(/No usable code proposal received/);
 expect(editor()).toHaveValue("const keep = 1;");
});
test("local source import is inert text and can be undone",async()=>{
 render(<CodeEditor/>);
 fireEvent.change(editor(),{target:{value:"const previous = 1;"}});
 fireEvent.change(screen.getByLabelText("Open source file"),{target:{files:[new File(["const imported = 2;"],"example.js",{type:"text/plain"})]}});
 await screen.findByText(/Source loaded as text. Nothing was executed/);
 expect(editor()).toHaveValue("const imported = 2;");
 fireEvent.click(screen.getByRole("button",{name:"Undo last replacement"}));
 expect(editor()).toHaveValue("const previous = 1;");
});
test("uncertain response with mismatched hash cannot become a save success",async()=>{
 codeStudioApi.saveSnapshot.mockImplementation(async req=>{
   const response=receipt(req);response.entry.sha256="0".repeat(64);return response;
 });
 render(<CodeEditor/>);
 fireEvent.click(screen.getByRole("button",{name:"Save new snapshot"}));
 await screen.findByText(/No verified save receipt/);
 expect(screen.getByRole("status")).toHaveTextContent("Editor changes not saved");
});
