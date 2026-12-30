import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import Clipboard from "../apps/Clipboard";
import {clipboardBoardApi,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),clipboardBoardApi:{list:jest.fn(),create:jest.fn(),remove:jest.fn(),legacyList:jest.fn(),legacyCreate:jest.fn(),legacyRemove:jest.fn()}}));
const item={id:"one",content:"  circuit list\n\tline 2  ",label:"Order notes",created_at:"2026-12-30T10:00:00Z"};
const board=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,limit:200,has_more,invalid_count});
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});
 Object.defineProperty(navigator,"clipboard",{configurable:true,value:{readText:jest.fn(),writeText:jest.fn()}});
 getAuthToken.mockReturnValue("A");clipboardBoardApi.list.mockResolvedValue(board([item]));
});
const change=token=>act(()=>{getAuthToken.mockReturnValue(token);window.dispatchEvent(new Event("omniverse:auth-changed"));});
test("failed initial read is unknown, not empty; retry restores real records",async()=>{
 clipboardBoardApi.list.mockRejectedValueOnce(Error("offline"));render(<Clipboard/>);
 await screen.findByText(/Clipboard unavailable/);expect(screen.queryByText("No saved snippets yet.")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await screen.findByTestId("clipboard-item-one");
 expect(clipboardBoardApi.list.mock.calls[1][0]).toBe("A");
});
test("explicit paste only; exact whitespace save and same-operation retry",async()=>{
 clipboardBoardApi.create.mockRejectedValueOnce(Error("lost receipt")).mockImplementationOnce(async(data)=>({id:"saved",...data,created_at:item.created_at}));
 navigator.clipboard.readText.mockResolvedValue(item.content);
 render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");expect(navigator.clipboard.readText).not.toHaveBeenCalled();
 fireEvent.click(screen.getByTestId("clipboard-paste"));await waitFor(()=>expect(screen.getByTestId("clipboard-input")).toHaveValue(item.content));
 fireEvent.change(screen.getByTestId("clipboard-label"),{target:{value:"  Notes "}});
 fireEvent.click(screen.getByTestId("clipboard-save"));await screen.findByRole("alert");
 await waitFor(()=>expect(screen.getByTestId("clipboard-save")).toBeEnabled());
 const first=clipboardBoardApi.create.mock.calls[0][0];expect(first.content).toBe(item.content);expect(first.label).toBe("  Notes ");
 expect(first.operation_id).toMatch(/^[0-9a-f-]{36}$/);
 act(()=>{fireEvent.click(screen.getByTestId("clipboard-save"));fireEvent.click(screen.getByTestId("clipboard-save"));});
 await screen.findByText("Snippet save confirmed.");expect(clipboardBoardApi.create).toHaveBeenCalledTimes(2);
 expect(clipboardBoardApi.create.mock.calls[1][0]).toEqual(first);
 expect(screen.getByTestId("clipboard-input")).toHaveValue("");
});
test("paste cannot overwrite newer draft or an account switch",async()=>{
 let resolve;navigator.clipboard.readText.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");
 fireEvent.click(screen.getByTestId("clipboard-paste"));fireEvent.change(screen.getByTestId("clipboard-input"),{target:{value:"newer draft"}});
 await act(async()=>resolve("stale synthetic paste"));expect(screen.getByTestId("clipboard-input")).toHaveValue("newer draft");
 navigator.clipboard.readText.mockImplementationOnce(()=>new Promise(r=>resolve=r));fireEvent.click(screen.getByTestId("clipboard-paste"));
 clipboardBoardApi.list.mockResolvedValueOnce(board([]));change("B");await screen.findByText("No saved snippets yet.");
 await act(async()=>resolve("stale account A paste"));expect(screen.getByTestId("clipboard-input")).toHaveValue("");
 expect(screen.queryByTestId("clipboard-item-one")).not.toBeInTheDocument();
});
test("copy only explicit, full unmodified text; confirm deletion with exact receipt",async()=>{
 navigator.clipboard.writeText.mockResolvedValue();clipboardBoardApi.remove.mockResolvedValue({ok:true,id:"one"});
 render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Copy snippet Order notes"}));await screen.findByText("Copied to this device.");
 expect(navigator.clipboard.writeText).toHaveBeenCalledWith(item.content);
 fireEvent.click(screen.getByRole("button",{name:"Delete snippet Order notes"}));expect(clipboardBoardApi.remove).not.toHaveBeenCalled();
 fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"Cancel"}));
 fireEvent.click(screen.getByRole("button",{name:"Delete snippet Order notes"}));
 clipboardBoardApi.list.mockResolvedValueOnce(board([]));fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"Delete snippet"}));
 await screen.findByText("Snippet deletion confirmed.");await screen.findByText("No saved snippets yet.");
 expect(clipboardBoardApi.remove).toHaveBeenCalledWith("one","A",expect.any(AbortSignal));
});
test("mismatched save receipt does not clear draft or report success",async()=>{
 clipboardBoardApi.create.mockResolvedValue({...item,content:"different"});
 render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");fireEvent.change(screen.getByTestId("clipboard-input"),{target:{value:"expected"}});fireEvent.click(screen.getByTestId("clipboard-save"));
 await screen.findByRole("alert");expect(screen.getByTestId("clipboard-input")).toHaveValue("expected");expect(screen.queryByText("Snippet save confirmed.")).not.toBeInTheDocument();
});
test("legacy fallback only for unavailable new route; legacy uncertain save not replayed",async()=>{
 clipboardBoardApi.list.mockRejectedValue({response:{status:404}});clipboardBoardApi.legacyList.mockResolvedValue([item]);clipboardBoardApi.legacyCreate.mockRejectedValue(Error("lost"));
 render(<Clipboard/>);await screen.findByText(/Older clipboard server/);fireEvent.change(screen.getByTestId("clipboard-input"),{target:{value:"new snippet"}});
 fireEvent.click(screen.getByTestId("clipboard-save"));await screen.findByRole("alert");await waitFor(()=>expect(screen.getByTestId("clipboard-save")).toBeEnabled());
 fireEvent.click(screen.getByTestId("clipboard-save"));await screen.findByText(/cannot safely retry/);
 expect(clipboardBoardApi.legacyCreate).toHaveBeenCalledTimes(1);expect(clipboardBoardApi.create).not.toHaveBeenCalled();
});
test("legacy deletion only verified by complete refreshed snapshot",async()=>{
 clipboardBoardApi.list.mockRejectedValue({response:{status:404}});clipboardBoardApi.legacyList.mockResolvedValue([item]);
 clipboardBoardApi.legacyRemove.mockResolvedValue({ok:true});render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");
 fireEvent.click(screen.getByRole("button",{name:"Delete snippet Order notes"}));clipboardBoardApi.legacyList.mockResolvedValue([]);
 fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"Delete snippet"}));
 await screen.findByText("Snippet deletion confirmed by refresh.");expect(clipboardBoardApi.legacyRemove).toHaveBeenCalledTimes(1);
});
test("account change aborts mutation and ignores delayed receipt",async()=>{
 let resolve;clipboardBoardApi.create.mockImplementationOnce(()=>new Promise(r=>resolve=r));render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");
 fireEvent.change(screen.getByTestId("clipboard-input"),{target:{value:"private synthetic A"}});fireEvent.click(screen.getByTestId("clipboard-save"));
 const call=clipboardBoardApi.create.mock.calls[0];clipboardBoardApi.list.mockResolvedValueOnce(board([]));change("B");await screen.findByText("No saved snippets yet.");
 expect(call[2].aborted).toBe(true);await act(async()=>resolve({id:"saved",...call[0],created_at:item.created_at}));
 expect(screen.queryByText("Snippet save confirmed.")).not.toBeInTheDocument();expect(screen.getByTestId("clipboard-input")).toHaveValue("");
});
test("confirmed save supersedes an older in-flight list response",async()=>{
 let resolve;clipboardBoardApi.list.mockResolvedValueOnce(board([item])).mockImplementationOnce(()=>new Promise(r=>resolve=r));
 clipboardBoardApi.create.mockImplementationOnce(async data=>({id:"new",...data,created_at:item.created_at}));
 render(<Clipboard/>);await screen.findByTestId("clipboard-item-one");fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
 await screen.findByText(/Refreshing saved snippets/);const signal=clipboardBoardApi.list.mock.calls[1][1];
 clipboardBoardApi.list.mockResolvedValueOnce(board([{...item,id:"new",content:"new snippet",label:""}]));fireEvent.change(screen.getByTestId("clipboard-input"),{target:{value:"new snippet"}});fireEvent.click(screen.getByTestId("clipboard-save"));
 await screen.findByTestId("clipboard-item-new");expect(signal.aborted).toBe(true);
 await act(async()=>resolve(board([item])));expect(screen.queryByTestId("clipboard-item-one")).not.toBeInTheDocument();
});
test("five-second polling never overlaps an outstanding list",async()=>{
 jest.useFakeTimers();
 try{
  let resolve;clipboardBoardApi.list.mockImplementationOnce(()=>new Promise(r=>resolve=r));
  render(<Clipboard/>);expect(clipboardBoardApi.list).toHaveBeenCalledTimes(1);
  act(()=>jest.advanceTimersByTime(15000));expect(clipboardBoardApi.list).toHaveBeenCalledTimes(1);
  await act(async()=>resolve(board([item])));expect(screen.getByTestId("clipboard-item-one")).toBeInTheDocument();
  await act(async()=>jest.advanceTimersByTime(5000));expect(clipboardBoardApi.list).toHaveBeenCalledTimes(2);
 }finally{jest.useRealTimers();}
});
test("legacy incomplete snapshot disables ambiguous deletion",async()=>{
 clipboardBoardApi.list.mockRejectedValue({response:{status:404}});
 clipboardBoardApi.legacyList.mockResolvedValue(Array.from({length:200},(_,i)=>({...item,id:String(i),label:i===0?"First":""})));
 render(<Clipboard/>);await screen.findByText(/Latest 200 snippets/);
 expect(screen.getByRole("button",{name:"Delete snippet First"})).toBeDisabled();
 expect(clipboardBoardApi.legacyRemove).not.toHaveBeenCalled();
});
