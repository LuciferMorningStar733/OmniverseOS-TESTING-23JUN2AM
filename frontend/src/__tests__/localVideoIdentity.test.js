import React from "react";
import {fireEvent,render,screen} from "@testing-library/react";
import Videos from "../apps/Videos";
import {getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn()}));
const same=()=>new File([new Uint8Array([1,2,3])],"clip.mp4",{type:"video/mp4"});
const add=(...files)=>fireEvent.change(screen.getByLabelText("Choose local videos"),{target:{files}});
let create,revoke,oldCreate,oldRevoke;
beforeEach(()=>{
 getAuthToken.mockReturnValue("a");let n=0;
 oldCreate=URL.createObjectURL;oldRevoke=URL.revokeObjectURL;
 create=jest.fn(()=>`blob:identity-${++n}`);revoke=jest.fn();
 URL.createObjectURL=create;URL.revokeObjectURL=revoke;
 jest.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>{});
 jest.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>{});
});
afterEach(()=>{jest.restoreAllMocks();URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;});
test("same-name same-size videos get distinct presentable session identities, and open the intended file",()=>{
 render(<Videos/>);const a=same(),b=same();add(a,b);
 expect(screen.getByRole("button",{name:"Open clip.mp4 (session item 1)"})).toBeInTheDocument();
 const second=screen.getByRole("button",{name:"Open clip.mp4 (session item 2)"});
 expect(screen.getByText("Session item 1")).toBeInTheDocument();
 expect(screen.getByText("Session item 2")).toBeInTheDocument();
 fireEvent.click(second);
 expect(create.mock.calls[0][0]).toBe(b);expect(create.mock.calls[0][0]).not.toBe(a);
 expect(second).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("heading",{name:"clip.mp4 (session item 2)"})).toBeInTheDocument();
 expect(screen.getByLabelText("Local video: clip.mp4 (session item 2)")).toBeInTheDocument();
});
test("removing a different same-name video leaves chosen media untouched and clear",()=>{
 render(<Videos/>);const a=same(),b=same();add(a,b);
 fireEvent.click(screen.getByRole("button",{name:"Open clip.mp4 (session item 2)"}));
 const active=screen.getByTestId("video-player");
 fireEvent.click(screen.getByRole("button",{name:"Remove clip.mp4 (session item 1)"}));
 expect(screen.getByTestId("video-player")).toBe(active);
 expect(active).toHaveAttribute("src","blob:identity-1");expect(revoke).not.toHaveBeenCalled();
 expect(screen.getByRole("button",{name:"Open clip.mp4"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("heading",{name:"clip.mp4"})).toBeInTheDocument();
});
test("adding a duplicate only updates labels; existing active object URL and selection remain",()=>{
 render(<Videos/>);const a=same(),b=same();add(a);
 fireEvent.click(screen.getByRole("button",{name:"Open clip.mp4"}));const active=screen.getByTestId("video-player");
 add(b);expect(screen.getByTestId("video-player")).toBe(active);
 expect(create).toHaveBeenCalledTimes(1);expect(revoke).not.toHaveBeenCalled();
 expect(screen.getByRole("button",{name:"Open clip.mp4 (session item 1)"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("heading",{name:"clip.mp4 (session item 1)"})).toBeInTheDocument();
 expect(screen.getByLabelText("Local video: clip.mp4 (session item 1)")).toBe(active);
});
test("unique local file names preserve existing labels",()=>{
 render(<Videos/>);add(new File(["x"],"one.mp4",{type:"video/mp4"}),new File(["y"],"two.mp4",{type:"video/mp4"}));
 expect(screen.getByRole("button",{name:"Open one.mp4"})).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Remove two.mp4"})).toBeInTheDocument();
});
