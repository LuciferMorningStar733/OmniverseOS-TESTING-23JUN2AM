import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import WarRoom from "../apps/WarRoom";
import {warRoomApi,getAuthToken} from "../lib/api";
import {clearCrossToolContext} from "../lib/crossToolBridge";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),warRoomApi:{review:jest.fn(),followup:jest.fn(),list:jest.fn(),create:jest.fn(),save:jest.fn(),load:jest.fn(),rename:jest.fn(),remove:jest.fn()}}));
jest.mock("sonner",()=>({toast:{error:jest.fn(),success:jest.fn()}}));
const now=new Date("2027-01-08T12:00:00Z").getTime();
const dateAt=ms=>new Date(now+ms).toISOString();
const items=[
 ["Future fixture",dateAt(3600000)],
 ["Malformed fixture","not-a-date"],
 ["Non-string fixture",{}],
 ["Numeric fixture",42],
 ["Missing fixture",null],
 ["Blank fixture",""],
 ["Absent fixture",undefined],
 ["Recent fixture",dateAt(-30000)],
 ["Minutes fixture",dateAt(-180000)],
 ["Hours fixture",dateAt(-7200000)],
 ["Days fixture",dateAt(-2*86400000)],
 ["Previous year fixture","2026-11-01T12:00:00Z"],
 ["Older current-year fixture","2027-01-01T12:00:00Z"]
].map(([title,updated_at],i)=>({app_type:"warroom",session_id:"fixture-"+i,title,updated_at}));
beforeEach(()=>{
 jest.resetAllMocks();clearCrossToolContext();
 jest.spyOn(Date,"now").mockReturnValue(now);
 getAuthToken.mockReturnValue("fixture-scope");
 window.matchMedia=jest.fn(()=>({matches:true}));
 warRoomApi.list.mockResolvedValue(items);
});
afterEach(()=>{
 Date.now.mockRestore();clearCrossToolContext();
 for(const name of ["review","followup","create","save","load","rename","remove"])expect(warRoomApi[name]).not.toHaveBeenCalled();
});
async function openHistory(){
 render(<WarRoom/>);await act(async()=>fireEvent.click(screen.getByTitle("Show history")));
 await screen.findByText("Recent fixture");
}
const row=title=>screen.getByText(title,{exact:true}).parentElement;
test("actual War Room history does not mislabel future timestamp as just now",async()=>{
 await openHistory();expect(row("Future fixture")).not.toHaveTextContent("just now");
 expect(row("Future fixture")).toHaveTextContent("Future timestamp · "+new Date(dateAt(3600000)).toLocaleString([],{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}));
});
test("actual history labels missing and invalid timestamps honestly",async()=>{
 await openHistory();
 for(const title of ["Malformed fixture","Non-string fixture","Numeric fixture"]) {
   expect(row(title)).not.toHaveTextContent("Invalid Date");
   expect(row(title)).toHaveTextContent("Timestamp unavailable");
 }
 for(const title of ["Missing fixture","Blank fixture","Absent fixture"])expect(row(title)).toHaveTextContent("Time not recorded");
});
test("older history preserves previous year and current-year month/day",async()=>{
 await openHistory();
 expect(row("Previous year fixture")).toHaveTextContent(new Date("2026-11-01T12:00:00Z").toLocaleDateString([],{year:"numeric",month:"short",day:"numeric"}));
 expect(row("Older current-year fixture")).toHaveTextContent(new Date("2027-01-01T12:00:00Z").toLocaleDateString([],{month:"short",day:"numeric"}));
 expect(row("Older current-year fixture")).not.toHaveTextContent("2027");
});
test("existing recent history relative labels remain correct",async()=>{
 await openHistory();
 for(const [title,label] of [["Recent fixture","just now"],["Minutes fixture","3m ago"],["Hours fixture","2h ago"],["Days fixture","2d ago"]])expect(row(title)).toHaveTextContent(label);
});
