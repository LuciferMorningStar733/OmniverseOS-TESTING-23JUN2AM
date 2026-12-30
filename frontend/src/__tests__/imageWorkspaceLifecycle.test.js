import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import ImageGen from "../apps/ImageGen";
import {getAuthToken,imageWorkspaceApi} from "../lib/api";
import {imageAsset,imageJobReceipt,normalizeImageHistory,normalizePending} from "../lib/imageWorkspaceEvidence";
import fixture from "./imageWorkspaceFixture.json";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),imageWorkspaceApi:{
 status:jest.fn(),history:jest.fn(),legacyHistory:jest.fn(),pending:jest.fn(),generate:jest.fn(),job:jest.fn(),operation:jest.fn()
}}));
const id="96da4682-9b7a-49aa-b17e-bca0373d6e55",op="96da4682-9b7a-49aa-b17e-bca0373d6e56";
const date="2026-12-30T12:00:00Z";
const config={schema:1,status:"configured",local_available:true,cloud_available:false,runtime:"server_local",selected_model:"Configured local FLUX",message:"Cached model configured; generation not pre-verified."};
const params={operation_id:op,generation_id:id,prompt:"Blue fixture",engine:"local",width:1024,height:1024,steps:4};
const image={...fixture,id,operation_id:op,prompt:params.prompt,provider:"Server-local PyTorch",model:"Configured local FLUX",runtime:"server_local",created_at:date};
const job=(p,status="completed",persisted=true)=>({...p,generation_id:id,seed:12,created_at:date,status,worker_observed:true,persisted,
 ...(status==="completed"?{image:{...image,id,prompt:p.prompt,operation_id:p.operation_id}}:{})});
const history=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,has_more,invalid_count,limit:12});
const pending=(items=[],has_more=false)=>({schema:1,items,has_more});
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});
 getAuthToken.mockReturnValue("fixture-A");imageWorkspaceApi.status.mockResolvedValue(config);imageWorkspaceApi.history.mockResolvedValue(history());imageWorkspaceApi.pending.mockResolvedValue(pending());
});
afterEach(()=>jest.useRealTimers());
async function ready(){
 render(<ImageGen/>);await screen.findByText(config.message);
 const prompt=screen.getByRole("textbox",{name:"Image prompt"});fireEvent.change(prompt,{target:{value:"Blue fixture"}});
 const button=screen.getByRole("button",{name:"Generate"});await waitFor(()=>expect(button).toBeEnabled());
 return button;
}
test("actual PNG receipt validates exact MIME,size,dimensions, job operation and prompt",()=>{
 expect(imageAsset(image)).toMatchObject({mime:"image/png",width:1024});
 expect(imageAsset({...image,mime:"image/jpeg"})).toBeNull();
 expect(imageAsset({...image,byte_size:42})).toBeNull();
 expect(imageAsset({...image,width:256})).toBeNull();
 expect(imageAsset({...image,image_b64:"evil",url:"https://example.invalid"})).toBeNull();
 expect(imageJobReceipt(job(params),params)).toMatchObject({status:"completed",persisted:true});
 expect(imageJobReceipt(job({...params,prompt:"wrong"}),params)).toBeNull();
 expect(imageJobReceipt({...job(params),image:{...image,operation_id:id}},params)).toBeNull();
 expect(normalizeImageHistory(history([image,image])).invalid).toBe(2);
 expect(normalizePending(pending([{...params,id,generation_id:undefined},{...params,id,generation_id:undefined}]))).toBeNull();
});
test("explicit local generation succeeds only with matching receipt, no duplicate request",async()=>{
 imageWorkspaceApi.generate.mockImplementation(async payload=>job(payload));
 const button=await ready();act(()=>{fireEvent.click(button);fireEvent.click(button);});
 await screen.findByText("Image generated and history confirmed.");
 expect(imageWorkspaceApi.generate).toHaveBeenCalledTimes(1);
 const [payload,scope,signal]=imageWorkspaceApi.generate.mock.calls[0];
 expect(payload).toMatchObject({prompt:"Blue fixture",engine:"local",width:1024,height:1024,steps:4});
 expect(payload.operation_id).toMatch(/^[0-9a-f-]{36}$/);expect(scope).toBe("fixture-A");expect(signal).toBeInstanceOf(AbortSignal);
 expect(screen.getAllByRole("img",{name:"Blue fixture"}).some(x=>x.getAttribute("src").startsWith("data:image/png;base64,"))).toBe(true);
});
test("lost generation receipt retains operation; resume checks same UUID without re-submit",async()=>{
 imageWorkspaceApi.generate.mockRejectedValue(Error("lost receipt"));
 const button=await ready();fireEvent.click(button);
 await screen.findByText(/Job receipt unconfirmed/);const payload=imageWorkspaceApi.generate.mock.calls[0][0];
 expect(screen.getByRole("button",{name:"Generate"})).toBeDisabled();
 imageWorkspaceApi.operation.mockResolvedValue(job(payload));
 fireEvent.click(screen.getByRole("button",{name:"Resume checking"}));
 await screen.findByText("Image generated and history confirmed.");
 expect(imageWorkspaceApi.operation).toHaveBeenCalledWith(payload.operation_id,"fixture-A",expect.any(AbortSignal));
 expect(imageWorkspaceApi.generate).toHaveBeenCalledTimes(1);
});
test("wrong job/prompt/asset cannot become a completed result",async()=>{
 imageWorkspaceApi.generate.mockImplementation(async p=>job({...p,prompt:"Other fixture"}));
 fireEvent.click(await ready());await screen.findByText(/Job receipt unconfirmed/);
 expect(screen.queryByText(/Image generated and history confirmed/)).not.toBeInTheDocument();
 expect(screen.queryByRole("img",{name:"Other fixture"})).not.toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Generate"})).toBeDisabled();
});
test("valid image with unconfirmed history is honest and remains viewable",async()=>{
 imageWorkspaceApi.generate.mockImplementation(async p=>job(p,"completed",false));
 fireEvent.click(await ready());await screen.findByText(/Image generated; history save not confirmed/);
 expect(screen.getAllByRole("img",{name:"Blue fixture"}).length).toBeGreaterThan(0);
 expect(screen.queryByText(/history confirmed\./)).not.toBeInTheDocument();
});
test("stop checking aborts polling only; resume original job, no duplicate",async()=>{
 imageWorkspaceApi.generate.mockImplementation(async p=>job(p,"queued",false));
 fireEvent.click(await ready());await screen.findByText("Queued on server…");
 const [payload,,signal]=imageWorkspaceApi.generate.mock.calls[0];fireEvent.click(screen.getByRole("button",{name:"Stop checking"}));
 expect(signal.aborted).toBe(true);await screen.findByText(/server job may still be running/);
 imageWorkspaceApi.operation.mockResolvedValue(job(payload));fireEvent.click(screen.getByRole("button",{name:"Resume checking"}));
 await screen.findByText("Image generated and history confirmed.");expect(imageWorkspaceApi.generate).toHaveBeenCalledTimes(1);
});
test("account switch cancels old pending receipt and clears prompt, no old image leak",async()=>{
 let finish;imageWorkspaceApi.generate.mockImplementationOnce(p=>new Promise(r=>{finish=()=>r(job(p));}));
 fireEvent.click(await ready());const call=imageWorkspaceApi.generate.mock.calls[0];
 act(()=>{getAuthToken.mockReturnValue("fixture-B");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"Image prompt"})).toHaveValue(""));
 expect(call[2].aborted).toBe(true);await act(async()=>finish());expect(screen.queryByText("Image generated and history confirmed.")).not.toBeInTheDocument();
 expect(screen.queryByRole("img",{name:"Blue fixture"})).not.toBeInTheDocument();
});
test("queued cross-tab identity transition aborts same-token old generation",async()=>{
 let finish;imageWorkspaceApi.generate.mockImplementationOnce(p=>new Promise(r=>{finish=()=>r(job(p));}));
 fireEvent.click(await ready());const call=imageWorkspaceApi.generate.mock.calls[0];
 act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"fixture-A",newValue:"fixture-B"})));
 expect(call[2].aborted).toBe(true);await waitFor(()=>expect(screen.getByRole("textbox",{name:"Image prompt"})).toHaveValue(""));
 await act(async()=>finish());expect(screen.queryByText("Image generated and history confirmed.")).not.toBeInTheDocument();
});
test("older backend fallback read-only PNG history, never auto fetch legacy external URL or generate",async()=>{
 imageWorkspaceApi.status.mockRejectedValue({response:{status:404}});imageWorkspaceApi.pending.mockRejectedValue({response:{status:404}});
 imageWorkspaceApi.history.mockRejectedValue({response:{status:404}});
 imageWorkspaceApi.legacyHistory.mockResolvedValue([{...image,prompt:"Historic fixture"},{id:"old",prompt:"Legacy",url:"https://example.invalid/image"}]);
 render(<ImageGen/>);await screen.findByText(/Older server: read-only/);
 expect(screen.getByRole("button",{name:"Generate"})).toBeDisabled();expect(screen.getAllByRole("img",{name:"Historic fixture"}).every(x=>x.getAttribute("src").startsWith("data:image/png;base64,"))).toBe(true);
 expect(screen.queryByRole("img",{name:"Legacy"})).not.toBeInTheDocument();
 expect(imageWorkspaceApi.generate).not.toHaveBeenCalled();
});
test("existing pending operation is discoverable after remount; only checks on explicit resume",async()=>{
 imageWorkspaceApi.pending.mockResolvedValue(pending([{...params,id,generation_id:undefined}]));
 imageWorkspaceApi.operation.mockResolvedValue(job(params));render(<ImageGen/>);
 const resume=await screen.findByRole("button",{name:"Resume Blue fixture"});
 expect(imageWorkspaceApi.operation).not.toHaveBeenCalled();expect(screen.getByRole("button",{name:"Generate"})).toBeDisabled();
 fireEvent.click(resume);await screen.findByText("Image generated and history confirmed.");
 expect(imageWorkspaceApi.operation).toHaveBeenCalledWith(op,"fixture-A",expect.any(AbortSignal));
 expect(imageWorkspaceApi.generate).not.toHaveBeenCalled();
});
test("history failure is unavailable, not false empty; no fallback on auth failure",async()=>{
 imageWorkspaceApi.history.mockRejectedValue({response:{status:401}});
 render(<ImageGen/>);await screen.findByText(/History unavailable/);expect(screen.queryByText("No recorded images yet.")).not.toBeInTheDocument();
 expect(imageWorkspaceApi.legacyHistory).not.toHaveBeenCalled();
});
test("unconfigured engine never launches cloud or local generation",async()=>{
 imageWorkspaceApi.status.mockResolvedValue({...config,status:"setup_required",local_available:false,selected_model:null,message:"Local model unavailable"});
 render(<ImageGen/>);await screen.findByText("Local model unavailable");fireEvent.change(screen.getByRole("textbox",{name:"Image prompt"}),{target:{value:"Fixture"}});
 expect(screen.getByRole("button",{name:"Generate"})).toBeDisabled();expect(imageWorkspaceApi.generate).not.toHaveBeenCalled();
});

test("queued job polls by exact job receipt, then completes",async()=>{
 imageWorkspaceApi.generate.mockImplementation(async p=>job(p,"queued",false));
 const button=await ready();fireEvent.click(button);await screen.findByText("Queued on server…");
 const payload=imageWorkspaceApi.generate.mock.calls[0][0];
 imageWorkspaceApi.job.mockResolvedValueOnce(job(payload));
 await screen.findByText("Image generated and history confirmed.",{},{timeout:4000});
 expect(imageWorkspaceApi.job).toHaveBeenCalledWith(id,"fixture-A",expect.any(AbortSignal));expect(imageWorkspaceApi.generate).toHaveBeenCalledTimes(1);
});
test("poll budget expiry retains original operation and never submits duplicate",async()=>{
 jest.useFakeTimers();
 imageWorkspaceApi.generate.mockImplementation(async p=>job(p,"queued",false));
 fireEvent.click(await ready());await screen.findByText("Queued on server…");
 const payload=imageWorkspaceApi.generate.mock.calls[0][0];imageWorkspaceApi.job.mockResolvedValue(job(payload,"generating",false));
 for(let i=0;i<25;i++)await act(async()=>{jest.advanceTimersByTime(1201);await Promise.resolve();await Promise.resolve();});
 expect(await screen.findByText(/Resume checking the same job/)).toBeInTheDocument();
 expect(imageWorkspaceApi.generate).toHaveBeenCalledTimes(1);expect(imageWorkspaceApi.job).toHaveBeenCalledTimes(25);
 expect(screen.getByRole("button",{name:"Generate"})).toBeDisabled();
 expect(screen.getByRole("button",{name:"Resume checking"})).toBeEnabled();
});
