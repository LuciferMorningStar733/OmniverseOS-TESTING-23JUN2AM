import React from "react";
import {render,screen,fireEvent} from "@testing-library/react";
import PhotosApp from "../apps/PhotosApp";
import {photoLibraryApi,imageWorkspaceApi,getAuthToken} from "../lib/api";
import fixtures from "./wallpaperRasterFixtures.json";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),photoLibraryApi:{list:jest.fn(),upload:jest.fn(),asset:jest.fn(),favorite:jest.fn(),remove:jest.fn()},imageWorkspaceApi:{history:jest.fn(),generate:jest.fn()}}));
const f=fixtures.PNG,artwork={id:"fixture-art",prompt:"Saved geometric artwork",image_b64:f.dataURL.split(",")[1],mime:"image/png",byte_size:f.byteSize,width:16,height:10,created_at:"2026-12-30T12:00:00+00:00",provider:"Fixture local runtime"};
const history=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,has_more,invalid_count,limit:12});
beforeEach(()=>{jest.resetAllMocks();getAuthToken.mockReturnValue("fixture");photoLibraryApi.list.mockResolvedValue({schema:1,persistent:true,items:[],invalid_count:0,offset:0,limit:24,next_offset:null,has_more:false,capped:false});});
const open=async response=>{imageWorkspaceApi.history.mockResolvedValue(response);render(<PhotosApp/>);await screen.findByText("No photos match this view.");fireEvent.click(screen.getAllByRole("button",{name:"AI Artwork · saved"})[0]);};
const noOperations=()=>{expect(imageWorkspaceApi.generate).not.toHaveBeenCalled();expect(photoLibraryApi.asset).not.toHaveBeenCalled();expect(photoLibraryApi.upload).not.toHaveBeenCalled();expect(photoLibraryApi.favorite).not.toHaveBeenCalled();expect(photoLibraryApi.remove).not.toHaveBeenCalled();};
test.each([["complete",false,"No saved artwork matches this search.","Change or clear your search."],["partial",true,"No matching saved artwork in this partial view.","Change or clear your search. Additional or unavailable saved artwork may exist."]])("artwork %s search mismatch never tells user to generate first",async(_name,hasMore,title,hint)=>{
 await open(history([artwork],hasMore));await screen.findByRole("button",{name:"View Saved geometric artwork"});
 const search=screen.getByRole("textbox",{name:"Search photos"});fireEvent.change(search,{target:{value:"unmatched fixture"}});
 expect(screen.getByText(title)).toBeInTheDocument();expect(screen.getByText(hint)).toBeInTheDocument();expect(screen.queryByText("Generate and save in Image Gen first.")).not.toBeInTheDocument();
 fireEvent.change(search,{target:{value:""}});expect(await screen.findByRole("button",{name:"View Saved geometric artwork"})).toBeInTheDocument();expect(screen.queryByText(title)).not.toBeInTheDocument();expect(imageWorkspaceApi.history).toHaveBeenCalledTimes(1);noOperations();
});
test.each([["omitted",false,1],["additional",true,0]])("artwork zero verified items in %s partial history remains uncertain",async(_name,hasMore,invalid)=>{
 await open(history([],hasMore,invalid));expect(await screen.findByText("No verified artwork in this partial view.")).toBeInTheDocument();
 expect(screen.getByText("Additional or unavailable saved artwork may exist.")).toBeInTheDocument();expect(screen.queryByText("Generate and save in Image Gen first.")).not.toBeInTheDocument();noOperations();
});
test("confirmed empty artwork history retains onboarding",async()=>{
 await open(history());expect(await screen.findByText("No saved artwork in this view.")).toBeInTheDocument();expect(screen.getByText("Generate and save in Image Gen first.")).toBeInTheDocument();noOperations();
});
