import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import Watchlist from "../apps/Watchlist";
import {getAuthToken,watchlistApi} from "../lib/api";
import {normalizeWatchlist,confirmWatchlist} from "../lib/watchlistEvidence";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),watchlistApi:{list:jest.fn(),save:jest.fn()}}));
const {webcrypto}=require("crypto");
const id="40f8e92a-fb5d-4d05-901f-0c60d489bc99",op="40f8e92a-fb5d-4d05-901f-0c60d489bc98";
const row={id,title:"A fictional theatre",kind:"film",status:"planned",year:"2026",service:"Personal note",notes:"Watch later"};
const page=(items=[],revision=items.length?1:0,operation_id=revision?op:null)=>({schema:1,persistent:true,items,revision,operation_id});
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:webcrypto});
 getAuthToken.mockReturnValue("a");watchlistApi.list.mockResolvedValue(page());watchlistApi.save.mockImplementation(async req=>page(req.items,req.revision+1,req.operation_id));
 localStorage.setItem("omni_watchlist",JSON.stringify(["legacy"]));
});
afterEach(()=>localStorage.clear());
const ready=async(items=[])=>{watchlistApi.list.mockResolvedValue(page(items));render(<Watchlist/>);await screen.findByText(items.length?items[0].title:/Your watchlist is empty/);};
const add=async()=>{fireEvent.click(screen.getByRole("button",{name:/Add title/}));fireEvent.change(screen.getByLabelText("Title"),{target:{value:"New fictional film"}});await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Save title"})));};
test("an empty saved list is truthful and legacy data remains untouched",async()=>{
 await ready();expect(screen.queryByText(/Continue Watching/)).not.toBeInTheDocument();expect(localStorage.getItem("omni_watchlist")).toBe('["legacy"]');expect(document.querySelector("img,iframe,video,audio")).toBeNull();
});
test("explicit add receives matching receipt",async()=>{
 await ready();await add();await screen.findByText("New fictional film");expect(watchlistApi.save.mock.calls[0][0]).toMatchObject({revision:0,items:[{title:"New fictional film",status:"planned",kind:"film"}]});
});
test("edit and actual status filter preserve identity and notes",async()=>{
 await ready([row]);fireEvent.click(screen.getByRole("button",{name:"Edit "+row.title}));fireEvent.change(screen.getByLabelText("Status"),{target:{value:"watched"}});fireEvent.click(screen.getByRole("button",{name:"Save title"}));await screen.findByText("Watchlist saved.");expect(watchlistApi.save.mock.calls[0][0].items).toEqual([{...row,status:"watched"}]);fireEvent.click(screen.getByRole("button",{name:"To watch"}));expect(screen.queryByText(row.title)).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Watched"}));expect(screen.getByText(row.title)).toBeInTheDocument();
});
test("remove requires explicit confirmation",async()=>{
 await ready([row]);fireEvent.click(screen.getByRole("button",{name:"Remove "+row.title}));expect(watchlistApi.save).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"Keep title"}));expect(screen.getByText(row.title)).toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Remove "+row.title}));fireEvent.click(screen.getByRole("button",{name:"Confirm removal"}));await screen.findByText(/Your watchlist is empty/);expect(watchlistApi.save.mock.calls[0][0].items).toEqual([]);
});
test("a missing receipt keeps the exact request for retry",async()=>{
 await ready();watchlistApi.save.mockResolvedValueOnce(page());await add();await screen.findByText(/Save not confirmed/);expect(screen.queryByText("Watchlist saved.")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Retry same change"}));await screen.findByText("New fictional film");expect(watchlistApi.save.mock.calls[0][0]).toEqual(watchlistApi.save.mock.calls[1][0]);
});
test("storage unavailable is not displayed as empty",async()=>{
 watchlistApi.list.mockResolvedValue({...page(),persistent:false});render(<Watchlist/>);await screen.findByText(/Watchlist storage unavailable/);expect(screen.queryByText(/Your watchlist is empty/)).not.toBeInTheDocument();expect(screen.getByRole("button",{name:/Add title/})).toBeDisabled();
});
test("queued old response cannot repopulate the changed session",async()=>{
 let resolve;watchlistApi.list.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));render(<Watchlist/>);getAuthToken.mockReturnValue("b");act(()=>window.dispatchEvent(new Event("omniverse:auth-changed")));await screen.findByText(/Your watchlist is empty/);await act(async()=>resolve(page([row])));expect(screen.queryByText(row.title)).not.toBeInTheDocument();
});
test("A to B to A invalidates an older pending save",async()=>{
 await ready();let resolve;watchlistApi.save.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));await add();
 act(()=>{getAuthToken.mockReturnValue("b");window.dispatchEvent(new Event("omniverse:auth-changed"));getAuthToken.mockReturnValue("a");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await screen.findByText(/Your watchlist is empty/);let req=watchlistApi.save.mock.calls[0][0];await act(async()=>resolve(page(req.items,1,req.operation_id)));expect(screen.queryByText("New fictional film")).not.toBeInTheDocument();
});
test("reject malformed, duplicate, unverified or mismatched snapshots",()=>{
 expect(normalizeWatchlist(page([row,row]))).toBeNull();expect(normalizeWatchlist(page([{...row,title:" "}]))).toBeNull();expect(normalizeWatchlist(page([row],0,null))).toBeNull();expect(confirmWatchlist(page([row]),{operation_id:op,revision:0,items:[{...row,year:""}]})).toBeNull();expect(confirmWatchlist(page([row]),{operation_id:op,revision:0,items:[row]})).toMatchObject({items:[row]});
});
test("StrictMode repeated setup remains ready",async()=>{
 render(<React.StrictMode><Watchlist/></React.StrictMode>);await screen.findByText(/Your watchlist is empty/);await add();await screen.findByText("New fictional film");
});
