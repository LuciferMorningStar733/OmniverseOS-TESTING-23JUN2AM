import React from "react";
import {act,render,screen,fireEvent} from "@testing-library/react";
import WarRoom from "../apps/WarRoom";
import Adversary from "../apps/Adversary";
import DeadReckoning from "../apps/DeadReckoning";
import {warRoomApi,adversaryApi,trajectoryApi,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),
 warRoomApi:{list:jest.fn(),load:jest.fn(),review:jest.fn(),rename:jest.fn(),remove:jest.fn()},
 adversaryApi:{list:jest.fn(),load:jest.fn(),review:jest.fn(),rename:jest.fn(),remove:jest.fn()},
 trajectoryApi:{list:jest.fn(),load:jest.fn(),review:jest.fn(),rename:jest.fn(),remove:jest.fn()},
}));
jest.mock("sonner",()=>({toast:{error:jest.fn(),success:jest.fn()}}));
const err="History unavailable; not confirmed empty.";
describe.each([["War Room",WarRoom,warRoomApi],["Adversary",Adversary,adversaryApi],["Dead Reckoning",DeadReckoning,trajectoryApi]])("%s history truthfulness",(_name,App,api)=>{
 beforeEach(()=>{jest.clearAllMocks();getAuthToken.mockReturnValue("fixture");window.matchMedia=jest.fn(()=>({matches:true}));});
 const show=async()=>{await act(async()=>render(<App/>));fireEvent.click(screen.getByTitle("Show history"));};
 const noActions=()=>{expect(api.load).not.toHaveBeenCalled();expect(api.review).not.toHaveBeenCalled();expect(api.rename).not.toHaveBeenCalled();expect(api.remove).not.toHaveBeenCalled();};
 test.each(["rejected","non-array"])("unavailable %s response cannot say no runs",async(kind)=>{
  if(kind==="rejected")api.list.mockRejectedValueOnce(Error("synthetic offline"));else api.list.mockResolvedValueOnce({items:[]});
  await show();
  const warning=await screen.findByText(err);
  expect(screen.queryByText(/No runs yet/)).not.toBeInTheDocument();expect(screen.queryByText(/Start your first run/)).not.toBeInTheDocument();
  expect(warning).toHaveAttribute("role","alert");expect(screen.getAllByText(err)).toHaveLength(1);
  expect(screen.queryByText(/synthetic offline/)).not.toBeInTheDocument();noActions();
 });
 test("pending history says loading, confirmed empty says no runs",async()=>{
  let resolve;api.list.mockImplementationOnce(()=>new Promise(r=>resolve=r));
  await show();expect(screen.getByText("loading…")).toBeInTheDocument();expect(screen.queryByText(/No runs yet/)).not.toBeInTheDocument();expect(screen.queryByText(err)).not.toBeInTheDocument();
  await act(async()=>resolve([]));
  expect(await screen.findByText(/No runs yet/)).toBeInTheDocument();expect(screen.queryByText("loading…")).not.toBeInTheDocument();expect(screen.queryByText(err)).not.toBeInTheDocument();noActions();
 });
 test("already confirmed empty history keeps original guidance",async()=>{
  api.list.mockResolvedValueOnce([]);await show();expect(await screen.findByText(/No runs yet/)).toBeInTheDocument();expect(screen.queryByText(err)).not.toBeInTheDocument();noActions();
 });
});
