import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import Finance from "../apps/Finance";
import {api,getAuthToken} from "../lib/api";
import {utcDate} from "../lib/financeLedger";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),api:{get:jest.fn(),post:jest.fn(),delete:jest.fn()}}));
jest.mock("sonner",()=>({toast:{error:jest.fn(),success:jest.fn()}}));
jest.mock("recharts",()=>{
 const R=require("react"),wrap=({children})=>R.createElement("div",null,children);
 const chart=({data,children})=>R.createElement("svg",{"data-testid":"chart-data","data-series":JSON.stringify(data??[])},children);
 const Pie=({data,children})=>R.createElement("div",{"data-testid":"pie-data","data-series":JSON.stringify(data??[])},children);
 const noop=()=>null;
 return {ResponsiveContainer:wrap,AreaChart:chart,BarChart:chart,PieChart:wrap,Pie,Area:noop,Bar:wrap,XAxis:noop,YAxis:noop,Tooltip:noop,CartesianGrid:noop,Cell:noop};
});
const row=(id,amount,type="expense")=>({id,title:id,amount,type,date:utcDate(),category:"food"});
beforeEach(()=>{jest.resetAllMocks();getAuthToken.mockReturnValue("A");window.matchMedia=jest.fn(()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));api.get.mockResolvedValue({data:[row("Tea",25.12),row("Salary",10,"income")]});});
configure({asyncUtilTimeout:10000});
test("negative surplus, no fictional score/percent trends, actual daily chart",async()=>{
 render(<Finance/>);await screen.findByText("Tea");expect(screen.getByText("−₹15.12")).toBeInTheDocument();
 expect(screen.queryByText("AI Score")).toBeNull();expect(screen.queryByText("+8% vs last month")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Cashflow"}));await screen.findByText("Cashflow Timeline");
 const trend=screen.getAllByTestId("chart-data").map(x=>JSON.parse(x.dataset.series)).find(x=>x.length===7);
 expect(trend.map(x=>x.value)).toEqual([0,0,0,0,0,0,25.12]);
 expect(JSON.parse(screen.getByTestId("pie-data").dataset.series)[0].paise).toBe(2512);
});
test("cap and failure never show genuine zero or stale record",async()=>{
 api.get.mockResolvedValueOnce({data:Array.from({length:200},(_,i)=>row("old"+i,1))});
 render(<Finance/>);await screen.findByText(/Incomplete ledger/);
 expect(screen.queryByText("₹0.00")).toBeNull();
 api.get.mockRejectedValueOnce(Error("offline"));await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Refresh"})));
 expect(screen.getByRole("status")).toHaveTextContent("Transactions unavailable");expect(screen.queryByText("No transactions yet.")).toBeNull();
});
test("scope changes discard late request and display only new account",async()=>{
 let finish;api.get.mockImplementationOnce(()=>new Promise(r=>finish=r)).mockResolvedValueOnce({data:[row("New account",2)]});
 render(<Finance/>);const signal=api.get.mock.calls[0][1].signal;
 getAuthToken.mockReturnValue("B");await act(async()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await screen.findByText("New account");await act(async()=>finish({data:[row("Private A",99)]}));
 expect(signal.aborted).toBe(true);expect(screen.queryByText("Private A")).toBeNull();
 expect(api.get.mock.calls[1][1].expectedAuthScope).toBe("B");
});
test("strict entry validation, one in-flight write, mismatched receipt not called saved",async()=>{
 let finish;api.post.mockImplementationOnce(()=>new Promise(r=>finish=r));
 render(<Finance/>);await screen.findByText("Tea");fireEvent.click(screen.getByRole("button",{name:"Add"}));await screen.findByText("Add Entry");
 fireEvent.change(screen.getByTestId("txn-title"),{target:{value:"Test entry"}});
 fireEvent.change(screen.getByTestId("txn-amount"),{target:{value:"2.001"}});expect(screen.getByTestId("txn-add")).toBeDisabled();
 fireEvent.change(screen.getByTestId("txn-amount"),{target:{value:"2.05"}});fireEvent.click(screen.getByTestId("txn-add"));fireEvent.click(screen.getByTestId("txn-add"));
 expect(api.post).toHaveBeenCalledTimes(1);expect(api.post.mock.calls[0][1].amount).toBe(2.05);
 await act(async()=>finish({data:{...api.post.mock.calls[0][1],id:"wrong",amount:8}}));expect(await screen.findByRole("alert")).toHaveTextContent("Previous submission unconfirmed");expect(screen.getByTestId("txn-add")).toBeDisabled();
});
test("user-entered goal only, negative progress clamped",async()=>{
 render(<Finance/>);await screen.findByText("Tea");fireEvent.click(screen.getByRole("button",{name:"Goals"}));await screen.findByText("Progress Tracker");
 expect(screen.queryByText("Emergency Fund")).toBeNull();
 await act(async()=>fireEvent.change(screen.getByTestId("finance-target"),{target:{value:"100.00"}}));
 expect(screen.getByTestId("finance-target")).toHaveValue("100.00");
 expect(await screen.findByTestId("finance-goal-progress")).toHaveTextContent("0% of goal");
});

test("goal text distinguishes exceeded, exact and nearly reached targets",async()=>{
 api.get.mockResolvedValue({data:[row("Synthetic income",150,"income")]});render(<Finance/>);await screen.findByText("Synthetic income");fireEvent.click(screen.getByRole("button",{name:"Goals"}));await screen.findByText("Progress Tracker");
 const target=screen.getByTestId("finance-target"),progress=()=>screen.getByTestId("finance-goal-progress");
 fireEvent.change(target,{target:{value:"100.00"}});expect(progress()).toHaveTextContent("150% of goal · exceeded by ₹50.00");
 fireEvent.change(target,{target:{value:"150.00"}});expect(progress()).toHaveTextContent(/^100% of goal$/);
 fireEvent.change(target,{target:{value:"150.01"}});expect(progress()).toHaveTextContent(/^Under 100% of goal$/);
 fireEvent.change(target,{target:{value:"149.99"}});expect(progress()).toHaveTextContent("Over 100% of goal · exceeded by ₹0.01");
 expect(api.post).not.toHaveBeenCalled();expect(api.delete).not.toHaveBeenCalled();expect(api.get).toHaveBeenCalledTimes(1);
});
