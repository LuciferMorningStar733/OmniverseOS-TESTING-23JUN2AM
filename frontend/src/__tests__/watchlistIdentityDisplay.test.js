import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import Watchlist from "../apps/Watchlist";
import {getAuthToken,watchlistApi} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),watchlistApi:{list:jest.fn(),save:jest.fn()}}));
const base={title:"Fixture remake",kind:"film",status:"planned",year:"1984",service:"",notes:""};
const entries=[
 {...base,id:"40f8e92a-fb5d-4d05-901f-0c60d489bc01"},
 {...base,id:"40f8e92a-fb5d-4d05-901f-0c60d489bc02",year:"2021"},
 {...base,id:"40f8e92a-fb5d-4d05-901f-0c60d489bc03",year:"2021",status:"watched"},
 {...base,id:"40f8e92a-fb5d-4d05-901f-0c60d489bc04",title:"Unique fixture",year:"2026"}
];
const names=[
 "Fixture remake (Film, 1984; same-title entry 1 of 3)",
 "Fixture remake (Film, 2021; same-title entry 2 of 3)",
 "Fixture remake (Film, 2021; same-title entry 3 of 3)"
];
test("same-title watchlist records are distinguishable in controls and confirmation",async()=>{
 getAuthToken.mockReturnValue("fixture");watchlistApi.list.mockResolvedValue({schema:1,persistent:true,items:entries,revision:1,operation_id:"40f8e92a-fb5d-4d05-901f-0c60d489bc05"});
 render(<Watchlist/>);await screen.findByText("Unique fixture");
 for(const name of names){
  expect(screen.getByRole("button",{name:"Edit "+name,exact:true})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Remove "+name,exact:true})).toBeInTheDocument();
 }
 expect(screen.getByRole("button",{name:"Edit Unique fixture",exact:true})).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Remove Unique fixture",exact:true})).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Watched"}));
 const target=screen.getByRole("button",{name:"Remove "+names[2],exact:true});act(()=>target.focus());expect(target).toHaveFocus();
 expect(screen.queryByRole("button",{name:"Remove "+names[0],exact:true})).not.toBeInTheDocument();
 fireEvent.click(target);
 const confirmation=(_,el)=>el.tagName==="P"&&el.textContent==="Remove “"+names[2]+"” from your watchlist?";
 expect(screen.getByText(confirmation)).toBeInTheDocument();
 expect(watchlistApi.save).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Keep title"}));expect(screen.queryByText(confirmation)).not.toBeInTheDocument();
 expect(watchlistApi.save).not.toHaveBeenCalled();expect(watchlistApi.list).toHaveBeenCalledTimes(1);
});
