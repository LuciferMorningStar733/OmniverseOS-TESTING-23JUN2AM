import React from "react";
import {fireEvent,render,screen} from "@testing-library/react";
import QuickLookModal from "../components/QuickLookModal";
const mockOpen=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>({openApp:mockOpen})}));
beforeEach(()=>{mockOpen.mockClear();window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});});
const key=code=>fireEvent.keyDown(window,{code,key:code==="Space"?" ":code});
test("Space opens an explicitly illustrative preview, not a real workspace file",()=>{
 render(<QuickLookModal/>);expect(screen.queryByText("Project_DNA_Architecture.md")).not.toBeInTheDocument();
 key("Space");
 expect(screen.getByText("Project_DNA_Architecture.md")).toBeInTheDocument();
 expect(screen.getByText("SAMPLE PREVIEW")).toBeInTheDocument();
 expect(screen.getByText("Markdown example · Not a workspace file")).toBeInTheDocument();
 expect(screen.getByText("Illustrative text, not measured system performance.")).toBeInTheDocument();
 expect(screen.queryByText(/14\.2 KB/)).not.toBeInTheDocument();
 expect(mockOpen).not.toHaveBeenCalled();
});
test("Open Files accurately identifies existing file manager action",()=>{
 render(<QuickLookModal/>);key("Space");
 expect(screen.queryByRole("button",{name:"Open in Files"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Open Files"}));
 expect(mockOpen).toHaveBeenCalledTimes(1);expect(mockOpen).toHaveBeenCalledWith("files");
 expect(screen.queryByText("Project_DNA_Architecture.md")).not.toBeInTheDocument();
});
test("existing dismissal and input protection remain unchanged",()=>{
 render(<><input aria-label="Text fixture"/><QuickLookModal/></>);
 screen.getByRole("textbox",{name:"Text fixture"}).focus();key("Space");
 expect(screen.queryByText("Project_DNA_Architecture.md")).not.toBeInTheDocument();
 screen.getByRole("textbox",{name:"Text fixture"}).blur();
 key("Space");expect(screen.getByText("Project_DNA_Architecture.md")).toBeInTheDocument();
 key("Escape");expect(screen.queryByText("Project_DNA_Architecture.md")).not.toBeInTheDocument();
 key("Space");key("Space");expect(screen.queryByText("Project_DNA_Architecture.md")).not.toBeInTheDocument();
 expect(mockOpen).not.toHaveBeenCalled();
});
