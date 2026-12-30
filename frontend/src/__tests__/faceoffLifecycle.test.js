import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import ModelFaceOff from "../apps/ModelFaceOff";
import {faceOffApi,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({faceOffApi:{run:jest.fn()},getAuthToken:jest.fn()}));
jest.mock("sonner",()=>({toast:{success:jest.fn(),error:jest.fn(),warning:jest.fn()}}));
jest.setTimeout(30000);configure({asyncUtilTimeout:10000});
const models={gemini:"gemini-2.5-flash",deepseek:"deepseek-chat",groq:"openai/gpt-oss-20b",cerebras:"llama-3.3-70b"};
const row=(provider,opts={})=>({provider,requested_model:models[provider],reported_model:null,status:"responded",text:provider+" answer",elapsed_ms:123,prompt_tokens:null,output_tokens:null,finish_reason:null,...opts});
const result=(items=Object.keys(models).map(p=>row(p)))=>({schema:1,results:items});
function run(p="Compare two desks"){
 fireEvent.change(screen.getByLabelText("Comparison prompt"),{target:{value:p}});
 fireEvent.click(screen.getByRole("button",{name:"RUN FACE-OFF"}));
}
beforeEach(()=>{jest.clearAllMocks();getAuthToken.mockReturnValue("fixture-A");});
test("actual results display requested and reported model, genuine counts and latency only",async()=>{
 faceOffApi.run.mockResolvedValue(result([
 row("gemini",{text:"Google answer",reported_model:"gemini-revision",prompt_tokens:20,output_tokens:7,elapsed_ms:400}),
 row("deepseek",{text:"Deep answer",elapsed_ms:200}),
 row("groq",{status:"partial",text:"Partial answer",elapsed_ms:50,finish_reason:"length"}),
 row("cerebras",{status:"not_configured",text:null,elapsed_ms:null}),
 ]));
 const {container}=render(<ModelFaceOff/>);await act(async()=>run());
 expect(await screen.findByText("Google answer")).toBeInTheDocument();
 expect(container).toHaveTextContent("Reported model: gemini-revision");
 expect(screen.getByText("Provider returned a different model identifier.")).toBeInTheDocument();
 expect(container).toHaveTextContent("Provider token counts: input 20 · output 7");
 expect(container).toHaveTextContent("Provider token counts: input unknown · output unknown");
 expect(screen.getByText("PARTIAL ANSWER")).toBeInTheDocument();
 expect(screen.getByText("No provider configured")).toBeInTheDocument();
 expect(screen.getByRole("status")).toHaveTextContent("DeepSeek quickest observed response (0.20s");
 expect(screen.getByRole("status")).toHaveTextContent("2/4 full responses · 1 partial · 1 unavailable");
 expect(screen.getByRole("status")).toHaveTextContent("not factual agreement");
 expect(screen.queryByText(/HIGH CONSENSUS|4850|128000/)).not.toBeInTheDocument();
 expect(faceOffApi.run.mock.calls[0][0]).toBe("Compare two desks");
 expect(faceOffApi.run.mock.calls[0][1]).toBe("fixture-A");
});
test("legacy response rejected, no fake all-success or old answers",async()=>{
 faceOffApi.run.mockResolvedValue({results:[{provider:"gemini",text:"unverified answer",model:"gemini"}]});
 render(<ModelFaceOff/>);run();
 expect(await screen.findByRole("alert")).toHaveTextContent("could not be verified");
 expect(screen.queryByText("unverified answer")).not.toBeInTheDocument();
 expect(screen.getByRole("status")).toHaveTextContent("0/4 full responses");
 expect(screen.getAllByText("No verified comparison response")).toHaveLength(4);
});
test("cancel invalidates stale promise and subsequent retry is independent",async()=>{
 let resolve;
 faceOffApi.run.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce(result());
 render(<ModelFaceOff/>);run();
 const firstSignal=faceOffApi.run.mock.calls[0][2];
 fireEvent.click(screen.getByRole("button",{name:"Cancel comparison"}));
 expect(firstSignal.aborted).toBe(true);
 expect(screen.getByRole("alert")).toHaveTextContent("cancelled locally");
 run("Compare blue and red");
 await screen.findByText("gemini answer");
 await act(async()=>resolve(result(Object.keys(models).map(p=>row(p,{text:"stale old result"})))));
 expect(screen.queryByText("stale old result")).not.toBeInTheDocument();
 expect(screen.getByText("gemini answer")).toBeInTheDocument();
});
test("account change clears prior prompt and suppresses delayed results",async()=>{
 let resolve;faceOffApi.run.mockImplementation(()=>new Promise(r=>resolve=r));
 render(<ModelFaceOff/>);run("private synthetic prompt");
 getAuthToken.mockReturnValue("fixture-B");
 act(()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await act(async()=>resolve(result(Object.keys(models).map(p=>row(p,{text:"prior account answer"})))));
 expect(screen.getByLabelText("Comparison prompt")).toHaveValue("");
 expect(screen.queryByText("prior account answer")).not.toBeInTheDocument();
 expect(faceOffApi.run.mock.calls[0][2].aborted).toBe(true);
});
test("provider output displayed as inert text, not markup or links",async()=>{
 const text="<img src=x> [a](https://example.invalid)";
 faceOffApi.run.mockResolvedValue(result(Object.keys(models).map(p=>row(p,{text:p==="gemini"?text:p}))));
 const {container}=render(<ModelFaceOff/>);run();
 await screen.findByText(text);
 expect(container.querySelector("img")).toBeNull();
 expect(container.querySelector("a")).toBeNull();
});
