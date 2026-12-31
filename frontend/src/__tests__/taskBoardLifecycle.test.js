import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import Tasks from "../apps/Tasks";
import {taskBoardApi,getAuthToken} from "../lib/api";
import {normalizeTaskBoard} from "../lib/taskBoardEvidence";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),taskBoardApi:{list:jest.fn(),create:jest.fn(),move:jest.fn(),remove:jest.fn()}}));
const task=(id,title,status="todo")=>({id,title,status,status_editable:true,description:"Keep this",priority:"medium"});
const board=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,has_more,invalid_count,limit:200});
const one=task("one","Read chapter"),old=task("old","Legacy task","old-state");
const change=token=>act(()=>{getAuthToken.mockReturnValue(token);window.dispatchEvent(new Event("omniverse:auth-changed"));});
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});getAuthToken.mockReturnValue("A");taskBoardApi.list.mockResolvedValue(board([one]));
 window.matchMedia=q=>({matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
test("loading/failed source is unknown, not an empty board; retry shows real records",async()=>{
 let reject;taskBoardApi.list.mockImplementationOnce(()=>new Promise((_,r)=>reject=r));render(<Tasks/>);
 expect(screen.getByText("Loading workspace tasks…")).toBeInTheDocument();expect(screen.queryByText("No Tasks Pending")).not.toBeInTheDocument();
 await act(async()=>reject(Error("offline")));await screen.findByText(/Failed to load tasks/);expect(screen.queryByText("No Tasks Pending")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Retry"}));await screen.findByText("Read chapter");expect(taskBoardApi.list.mock.calls[1][0]).toBe("A");
});
test("legacy and capped records remain visible; status move transmits only compared status",async()=>{
 taskBoardApi.list.mockResolvedValueOnce(board([one,old],true,2));taskBoardApi.move.mockResolvedValue({...old,status:"doing"});taskBoardApi.list.mockResolvedValue(board([one,{...old,status:"doing"}]));
 render(<Tasks/>);await screen.findByText("Legacy task");expect(screen.getByText("Needs classification")).toBeInTheDocument();expect(screen.getByText(/Showing latest 200 tasks/)).toBeInTheDocument();
 const card=screen.getByTestId("task-card-old");fireEvent.click(within(card).getByRole("button",{name:"Move task to In Progress: Legacy task"}));
 await waitFor(()=>expect(taskBoardApi.move).toHaveBeenCalledWith("old",{status:"doing",expected_status:"old-state"},"A",expect.any(AbortSignal)));
 await screen.findByText(/Change confirmed/);await waitFor(()=>expect(taskBoardApi.list).toHaveBeenCalledTimes(2));
});
test("uncertain create retries the same operation identity, single-flight, then clears only exact receipt",async()=>{
 taskBoardApi.create.mockRejectedValueOnce(Error("lost receipt")).mockImplementationOnce(async(data)=>({id:"created",...data}));
 render(<Tasks/>);await screen.findByText("Read chapter");const input=screen.getByTestId("task-input");fireEvent.change(input,{target:{value:"Review notes"}});
 fireEvent.click(screen.getByTestId("task-add"));await screen.findByRole("alert");await waitFor(()=>expect(screen.getByTestId("task-add")).toBeEnabled());
 const first=taskBoardApi.create.mock.calls[0][0];expect(first.operation_id).toMatch(/^[0-9a-f-]{36}$/);expect(input).toHaveValue("Review notes");
 act(()=>{fireEvent.click(screen.getByTestId("task-add"));fireEvent.click(screen.getByTestId("task-add"));});
 await waitFor(()=>expect(input).toHaveValue(""));expect(taskBoardApi.create).toHaveBeenCalledTimes(2);expect(taskBoardApi.create.mock.calls[1][0]).toEqual(first);
});
test("mismatched create or move receipt cannot claim saved success",async()=>{
 taskBoardApi.create.mockResolvedValue({id:"wrong",title:"Incorrect",description:"",status:"todo",priority:"medium"});
 render(<Tasks/>);await screen.findByText("Read chapter");fireEvent.change(screen.getByTestId("task-input"),{target:{value:"Right title"}});fireEvent.click(screen.getByTestId("task-add"));
 await screen.findByRole("alert");expect(taskBoardApi.create).toHaveBeenCalledTimes(1);expect(screen.getByTestId("task-input")).toHaveValue("Right title");expect(screen.queryByText(/Change confirmed/)).not.toBeInTheDocument();
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move task to In Progress: Read chapter"})).toBeEnabled());taskBoardApi.move.mockResolvedValue({...one,status:"done"});fireEvent.click(screen.getByRole("button",{name:"Move task to In Progress: Read chapter"}));await screen.findByRole("alert");expect(screen.queryByText(/Change confirmed/)).not.toBeInTheDocument();
});
test("deletion requires an explicit confirmation and exact receipt",async()=>{
 taskBoardApi.remove.mockResolvedValue({ok:true,id:"one"});render(<Tasks/>);await screen.findByText("Read chapter");
 fireEvent.click(screen.getByRole("button",{name:"Delete task: Read chapter"}));expect(taskBoardApi.remove).not.toHaveBeenCalled();
 fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"Cancel"}));expect(taskBoardApi.remove).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Delete task: Read chapter"}));fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"Delete task"}));
 await waitFor(()=>expect(taskBoardApi.remove).toHaveBeenCalledWith("one","A",expect.any(AbortSignal)));await screen.findByText(/Change confirmed/);
});
test("account switch clears old records, input, confirmation and ignores late mutation",async()=>{
 let resolve;taskBoardApi.create.mockImplementationOnce(()=>new Promise(r=>resolve=r));render(<Tasks/>);await screen.findByText("Read chapter");
 fireEvent.change(screen.getByTestId("task-input"),{target:{value:"Old private title"}});fireEvent.click(screen.getByTestId("task-add"));
 const promise=taskBoardApi.create.mock.calls[0],signal=promise[2];taskBoardApi.list.mockResolvedValueOnce(board([task("two","New account task")]));change("B");
 await screen.findByText("New account task");expect(signal.aborted).toBe(true);expect(screen.queryByText("Read chapter")).not.toBeInTheDocument();expect(screen.getByTestId("task-input")).toHaveValue("");
 await act(async()=>resolve({id:"late",...promise[0]}));expect(screen.queryByText(/Change confirmed/)).not.toBeInTheDocument();expect(taskBoardApi.list).toHaveBeenCalledTimes(2);
});
test("Cortex refresh supersedes in-flight list and rejects late obsolete records",async()=>{
 let resolve;taskBoardApi.list.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce(board([one]));render(<Tasks/>);const signal=taskBoardApi.list.mock.calls[0][1];
 act(()=>window.dispatchEvent(new Event("cortex:tasks-changed")));await screen.findByText("Read chapter");expect(signal.aborted).toBe(true);await act(async()=>resolve(board([old])));expect(screen.queryByText("Legacy task")).not.toBeInTheDocument();
});
test("malformed server list fails closed; valid null state remains visible",()=>{
 expect(normalizeTaskBoard([one])).toBeNull();expect(normalizeTaskBoard(board([one,one]))).toBeNull();
 expect(normalizeTaskBoard(board([{...old,status:null}])).items[0].status).toBeNull();
});

test("task move controls identify both visible record and destination",async()=>{
 const two=task("two","Practise keyboard");taskBoardApi.list.mockResolvedValue(board([one,two]));render(<Tasks/>);await screen.findByText("Practise keyboard");
 const a=screen.getByTestId("task-card-one"),b=screen.getByTestId("task-card-two");
 const aMove=screen.getByRole("button",{name:"Move task to In Progress: Read chapter"}),bMove=screen.getByRole("button",{name:"Move task to In Progress: Practise keyboard"});
 expect(a).toContainElement(aMove);expect(b).toContainElement(bMove);expect(aMove).toHaveTextContent("In Progress");expect(bMove).toHaveTextContent("In Progress");
 expect(within(a).getByRole("button",{name:"Move task to Done: Read chapter"})).toBeInTheDocument();expect(within(b).getByRole("button",{name:"Move task to Done: Practise keyboard"})).toBeInTheDocument();
 act(()=>bMove.focus());expect(bMove).toHaveFocus();expect(taskBoardApi.move).not.toHaveBeenCalled();expect(taskBoardApi.create).not.toHaveBeenCalled();expect(taskBoardApi.remove).not.toHaveBeenCalled();
});
